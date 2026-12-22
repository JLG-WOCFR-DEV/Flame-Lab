// C176.2: the « Ajouter une bûche » button of the studio, headless Chrome, real GPU: click and key B, « Rallumer
// le feu » on a cold hearth, other recipes without the button, no overlap on a phone.
// Usage (Portly server first): npm run c176:studio:browser -- --port 5311 [--out folder]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5767' }, out: { type: 'string', default: 'artifacts/refonte/C176/studio' } } });
await mkdir(values.out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const errors = [];

async function run(name, viewport, hasTouch) {
  const page = await (await browser.newContext({ viewport, hasTouch, isMobile: hasTouch })).newPage(); page.setDefaultTimeout(60000);
  page.on('pageerror', (e) => errors.push(`${name} ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name} ${m.text()}`); });
  const ready = () => page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  const state = () => page.evaluate(() => { const core = window.__FLAME_CORE__; return { feed: core.logFeed, logs: core.metrics.fx.logs, shown: core.addedLogs.filter((mesh) => mesh.visible).length }; });
  const landed = (count) => page.waitForFunction((n) => window.__FLAME_CORE__.metrics.fx.logs >= n, count);
  const add = page.getByRole('button', { name: /Ajouter une bûche/ });
  const out = {};
  await page.goto(`http://127.0.0.1:${values.port}/?preset=bois&tier=S`); await ready();
  out.historical = await add.count();
  await page.getByRole('button', { name: /^Ambiance/ }).click();
  await page.getByRole('button', { name: /Bûches qui se consument/ }).click();
  await page.waitForTimeout(100); await ready();
  // The panel was open during the rebuild: the entry framing must not take it for the header.
  out.distance = await page.evaluate(() => { const { position, target } = window.__FLAME_CORE__.getCameraPose(); return Math.hypot(...position.map((v, i) => v - target[i])); });
  await page.keyboard.press('Escape'); await add.waitFor();
  await add.click(); await landed(1); out.first = await state();
  if (!hasTouch) { await page.keyboard.press('b'); await landed(2); } else { await add.click(); await landed(2); }
  await page.waitForTimeout(100); out.second = await state();
  await page.screenshot({ path: join(values.out, `${name}.png`) });
  // Nothing on top of the button, nothing out of the screen.
  out.layout = await add.evaluate((node) => { const r = node.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { inside: r.x >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, free: node.contains(hit), overflow: document.documentElement.scrollWidth > innerWidth }; });
  out.railClear = await page.evaluate(() => { const rail = document.querySelector('.tool-dock').getBoundingClientRect(), card = document.querySelector('.recipes-corner').getBoundingClientRect(); return rail.top >= card.bottom && rail.bottom <= innerHeight; });
  // A hearth gone cold (clock moved, no need to burn four minutes here): the same button starts the fire again.
  await page.evaluate(() => { window.__FLAME_CORE__.solver.simulationTime = 1000; });
  const relight = page.getByRole('button', { name: /Rallumer le feu/ });
  await relight.waitFor(); out.cold = await state();
  await relight.click(); await add.waitFor(); await page.waitForTimeout(200); out.reset = await state();
  await page.close();
  return out;
}
const report = { lot: 'C176.2', browser: browser.version() };
try {
  [report.desktop, report.phone] = await Promise.all([run('bureau', { width: 1280, height: 800 }, false), run('mobile', { width: 390, height: 844 }, true)]);
} finally { await browser.close(); await writeFile(join(values.out, 'report.json'), JSON.stringify({ ...report, errors }, null, 2) + '\n'); }
console.log(JSON.stringify({ ...report, errors }, null, 1));
assert.deepEqual(errors, []);
for (const out of [report.desktop, report.phone]) {
  assert.equal(out.historical, 0);
  assert.deepEqual([out.first.feed.count, out.first.shown, out.second.feed.count, out.second.shown], [1, 1, 2, 2]);
  assert.ok(out.distance < 5, `caméra à ${out.distance} m`);
  assert.equal(out.railClear, true);
  assert.deepEqual(out.layout, { inside: true, free: true, overflow: false });
  assert.equal(out.cold.feed.lit, false);
  assert.deepEqual([out.reset.feed.count, out.reset.shown, out.reset.feed.lit], [0, 0, true]);
}
console.log('[C176.2] studio PASS');
