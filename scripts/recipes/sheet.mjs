#!/usr/bin/env node
/**
 * Comparison sheet: crops of captures laid out in a labelled grid, written as
 * one PNG a reviewer can read alone. Static page in headless Chromium: no
 * WebGPU, no server, no campaign lock.
 *
 *   node scripts/recipes/sheet.mjs <spec.json> --out <file.png>
 *
 * spec: { title, notes: [..], columns: [..], width?, rows: [{ label, crop: [x0, y0, x1, y1], images: [paths] }] }
 * Paths are relative to the spec file. Crops are in source pixels, never resampled up or down
 * beyond the common cell width.
 */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { PNG } from './analysis.mjs';

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function crop(image, [x0, y0, x1, y1]) {
  assert.ok(x0 >= 0 && y0 >= 0 && x1 <= image.width && y1 <= image.height && x1 > x0 && y1 > y0, 'Cadre hors image.');
  const out = new PNG({ width: x1 - x0, height: y1 - y0 });
  for (let y = y0; y < y1; y++) image.data.copy(out.data, 4 * (y - y0) * out.width, 4 * (y * image.width + x0), 4 * (y * image.width + x1));
  return out;
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' } } });
  assert.ok(positionals.length === 1 && values.out, 'Usage : sheet.mjs <spec.json> --out <fichier.png>');
  const specPath = resolve(positionals[0]), spec = JSON.parse(await readFile(specPath, 'utf8'));
  const cell = spec.cell ?? 420;
  const rows = [];
  for (const row of spec.rows) {
    assert.equal(row.images.length, spec.columns.length, `Ligne « ${row.label} » : une image par colonne.`);
    const cells = [];
    for (const path of row.images) {
      const image = PNG.sync.read(await readFile(resolve(dirname(specPath), path)));
      const data = PNG.sync.write(crop(image, row.crop ?? [0, 0, image.width, image.height])).toString('base64');
      cells.push(`<td><img src="data:image/png;base64,${data}" alt=""></td>`);
    }
    rows.push(`<tr><th scope="row">${esc(row.label)}</th>${cells.join('')}</tr>`);
  }
  const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><style>
body{margin:0;padding:24px;background:#16171a;color:#e8e6e1;font:15px/1.4 system-ui,sans-serif;width:max-content}
h1{font-size:22px;margin:0 0 6px}p{margin:2px 0;color:#b9b6ae;max-width:${spec.columns.length * (cell + 8) + 150}px}
table{border-collapse:separate;border-spacing:8px;margin-top:14px}
thead th{font-size:16px;text-align:left;padding:0 2px 2px}
tbody th{width:140px;text-align:left;vertical-align:top;font-weight:600;padding-top:4px;white-space:pre-line}
td{padding:0;background:#000}img{display:block;width:${cell}px;height:auto;image-rendering:auto}
</style><h1>${esc(spec.title)}</h1>${(spec.notes ?? []).map((note) => `<p>${esc(note)}</p>`).join('')}
<table><thead><tr><th></th>${spec.columns.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></html>`;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });
    await writeFile(resolve(values.out), await page.locator('body').screenshot({ animations: 'disabled' }));
  } finally { await browser.close(); }
  console.log(`[sheet] ${resolve(values.out)}`);
}
main().catch((error) => { console.error(`[sheet] ${error.stack}`); process.exitCode = 1; });
