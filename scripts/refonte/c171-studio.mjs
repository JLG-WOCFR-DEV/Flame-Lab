// C171.5: the « Bûches qui se consument » button of the studio (Ambiance, Bois only), headless Chrome, real GPU.
// On and off rebuild the recipe, off gives the historical Bois back, the estimated strength follows the burn
// curve, the paddle falls back to the historical Bois, other recipes have no button. GPU time of one step and
// one image each way (queue drained), in alternating windows.
// Usage (Portly server first): npm run c171:studio:browser -- --port 5311 [--out file.json]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5767' }, out: { type: 'string', default: 'artifacts/refonte/C171/studio/report.json' } } });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(60000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const ready = () => page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
const state = () => page.evaluate(() => { const core = window.__FLAME_CORE__; return { mode: core.foyerMode ?? null, ambience: core.ambienceId, wood: Boolean(core.solverForTools.woodField), brushes: core.preset.brushes.length, paddle: Boolean(core.paddle), fire: core.metrics.activity.fire }; });
const button = page.getByRole('button', { name: /Bûches qui se consument/ });
const toggle = async () => {
  if (!await button.isVisible()) await page.getByRole('button', { name: /^Ambiance/ }).click();
  await button.click(); await page.waitForTimeout(100); await ready();
};
const timed = () => page.evaluate(async () => {
  const core = window.__FLAME_CORE__, queue = core.renderer.backend.device.queue, times = [];
  core.setPaused(true);
  for (let k = 0; k < 50; k++) { const t = performance.now(); core.stepSimulation(); core.renderFrame(); await queue.onSubmittedWorkDone(); if (k >= 10) times.push(performance.now() - t); }
  core.setPaused(false);
  return times.sort((a, b) => a - b)[times.length >> 1];
});
const report = { lot: 'C171.5', browser: browser.version(), ms: { historique: [], buches: [] } };
try {
  await page.goto(`http://127.0.0.1:${values.port}/?preset=bois&tier=M`); await ready();
  report.before = await state();
  report.ms.historique.push(await timed());
  await toggle(); report.on = await state(); report.pressed = await button.getAttribute('aria-pressed');
  await page.evaluate(() => { const core = window.__FLAME_CORE__; core.setPaused(true); });
  await page.evaluate(async () => { const core = window.__FLAME_CORE__; for (let k = 0; k < 900; k++) { core.stepSimulation(); if (k % 10 === 0) { core.renderFrame(); await new Promise((r) => requestAnimationFrame(r)); } } core.setPaused(false); });
  await page.waitForTimeout(300); report.burning = await state();
  report.ms.buches.push(await timed());
  await toggle(); report.off = await state(); report.ms.historique.push(await timed());
  await toggle(); report.ms.buches.push(await timed());
  // C201: the clearing comes with the logs and leaves with them, unless a décor was picked by hand.
  const decor = page.getByRole('radio', { name: /^Clairière/ }); report.decors = [await decor.getAttribute('aria-checked')];
  await page.getByRole('radio', { name: /^Forge/ }).click(); await toggle(); report.decors.push((await state()).ambience); await toggle(); report.decors.push((await state()).ambience, await decor.getAttribute('aria-checked'));
  // The paddle is not combined with burning wood: the historical Bois comes back with it, no error.
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const core = window.__FLAME_CORE__; core.stop(); core.configurePaddle('bois', 'M', true, null); });
  report.paddle = await state();
  await page.goto(`http://127.0.0.1:${values.port}/?preset=torche&tier=S`); await ready();
  await page.getByRole('button', { name: /^Ambiance/ }).click(); report.torche = await button.count();
} finally { await browser.close(); await mkdir(dirname(values.out), { recursive: true }); await writeFile(values.out, JSON.stringify({ ...report, errors }, null, 2) + '\n'); }
console.log(JSON.stringify({ ...report, errors }));
assert.deepEqual(errors, []);
assert.deepEqual([report.before.mode, report.before.wood, report.before.brushes], [null, false, 3]);
assert.deepEqual([report.on.mode, report.on.wood, report.on.brushes, report.pressed], ['buches', true, 1, 'true']);
assert.ok(report.burning.fire > 0.4, 'force estimée après l’amorce');
assert.deepEqual([report.off.mode, report.off.wood, report.off.brushes], [null, false, 3]);
assert.deepEqual([report.paddle.mode, report.paddle.wood, report.paddle.paddle], [null, false, true]);
assert.equal(report.torche, 0);
assert.deepEqual([report.before.ambience, report.on.ambience, report.off.ambience], ['studio', 'clairiere', 'studio']);
assert.deepEqual(report.decors, ['true', 'forge', 'forge', 'false']);
console.log('[C171.5] studio PASS');
