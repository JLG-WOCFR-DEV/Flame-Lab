import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const root = resolve('artifacts/plan-codex-2026-10-16/3.1/source-order');
const report = JSON.parse(await readFile(join(root, 'heights/report.json'))), h = JSON.parse(await readFile(join(root, 'heights/review.json')));
const cells = await Promise.all(report.scenes.map(async s => {
  const image = await readFile(join(root, 'heights', `${s.id}-6s-beauty.png`)), metric = h.scenes.find(r => r.id === s.id);
  return `<figure><figcaption>${s.label} · moyenne ${(metric.meanTip * 100).toFixed(1)} % · ${metric.metric}</figcaption><img src="data:image/png;base64,${image.toString('base64')}"></figure>`;
}));
const html = join(root, 'overview.html');
await writeFile(html, `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;padding:16px;width:1320px;background:#141416;color:#eee;font:16px system-ui}h1{font-size:25px;margin:0 0 8px}p{color:#bbb;margin:0 0 15px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:0}figcaption{padding:6px 0 9px}img{display:block;width:100%}</style><h1>Quatre Sources · recette indépendante de la carte précédente</h1><p>Fluide 1280×900/DPR1. Images à 6 s ; moyennes mesurées à 3/6 s. Calibrage de hauteur encore ouvert ; Impulsion atteint la zone du plafond. Fumée soufflée est froide et horizontale. Aucun GO du look ni preuve physique.</p><div class="grid">${cells.join('')}</div>`);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try { const page = await browser.newPage({ viewport: { width: 1320, height: 900 }, deviceScaleFactor: 1 }); await page.goto(pathToFileURL(html).href);
  await page.locator('img').evaluateAll(images => Promise.all(images.map(i => i.decode()))); await page.screenshot({ path: join(root, 'overview.png'), fullPage: true });
} finally { await browser.close(); }
console.log(join(root, 'overview.png'));
