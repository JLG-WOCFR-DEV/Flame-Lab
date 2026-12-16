// C171.1 / C171.2: the witness log (?foyer=temoin) against the historical Bois,
// on the bench (core.html), Chrome headless, real GPU, Équilibré, grid M.
// Deterministic clock (scripts/recipes/clock.mjs); screenshots at fixed
// simulated times; explicit wood readbacks taken with the animation stopped,
// test-only, never from the product or its frame loop.
//
// Checks: the priming brush is gone after hold + fade; afterwards the wood
// alone burns (released wood > 0); without priming (temoin-froid) the log
// never heats nor releases anything; the wood runs out (exhaustion); the
// historical Bois has no wood field. Images per variant and time.
//
// C171.4: the end moved from 240 s to 330 s: the glowing reserve now outlives the flames.
// Usage (Portly server first): node scripts/refonte/c171-temoin.mjs --port 5767 [--out dir] [--times 2,6,10,20,40] [--end 330]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { installClock } from '../recipes/capture.mjs';
import { HIDE_UI, QUALITY, benchUrl } from '../recipes/config.mjs';

const { values: args } = parseArgs({ options: {
  port: { type: 'string', default: '5767' },
  out: { type: 'string', default: 'artifacts/refonte/C171/temoin' },
  times: { type: 'string', default: '2,6,10,20,40' },
  end: { type: 'string', default: '330' },
} });
const OUT = resolve(args.out);
const TIMES = args.times.split(',').map(Number);
const END = Number(args.end);
await mkdir(OUT, { recursive: true });
/** Closer than the recipe camera: the log fills the frame (same for every variant). */
const CAMERA = { position: [0.62, 0.36, 0.86], target: [0, 0.16, 0], fov: 40 };

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const report = { lot: 'C171.1', browser: browser.version(), date: new Date().toISOString(), camera: CAMERA, variants: {} };

async function run(variant) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(benchUrl(Number(args.port), 'bois', undefined, { ...QUALITY, maxSubsteps: 2 }));
  url.searchParams.set('tier', 'M');
  if (variant !== 'historique') url.searchParams.set('foyer', variant);
  await page.goto(url.href);
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__, null, { timeout: 180000 });
  await page.addStyleTag({ content: HIDE_UI });
  await page.evaluate(installClock, { camera: CAMERA, overrides: null, stepsPerFrame: 2 });
  const state = () => page.evaluate(async () => {
    const core = window.__FLAME_CORE__, solver = core.solverForTools, field = solver.woodField;
    const brushes = core.recipeBrushes.map((b) => ({ id: b.id, enabled: b.enabled, fuelRate: b.fuelRate }));
    if (!field) return { field: false, brushes, time: solver.simulationTime };
    const [bx, by, bz] = field.dims, stride = Math.ceil(bx * 16 / 256) * 256 / 4;
    let wood = 0, released = 0, burning = 0, hot = 0, charred = 0, cells = 0, thetaMax = 0, spent = 0, spentReleasing = 0;
    for (let z = 0; z < bz; z++) {
      const raw = await core.renderer.backend.copyTextureToBuffer(field.texture, 0, 0, bx, by, z);
      for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) {
        const o = y * stride + x * 4, w = raw[o], theta = raw[o + 1], e = raw[o + 2], c = raw[o + 3];
        if (!(w > 0) && !(c > 0)) continue;
        cells += 1; wood += w; released += e;
        if (e > 1e-5) burning += 1;
        if (theta > 0.45) hot += 1;
        if (c > 0.5) charred += 1;
        thetaMax = Math.max(thetaMax, theta);
        if (w < 1e-3) { spent += 1; if (e > 2e-4) spentReleasing += 1; }
      }
    }
    const { fire, soaked } = core.metrics.activity;
    return { field: true, brushes, time: solver.simulationTime, cells, wood, released, burning, hot, charred, thetaMax, spent, spentReleasing, activity: { fire, soaked } };
  });
  const result = { samples: [], errors };
  for (const t of [...TIMES, END]) {
    await page.evaluate((s) => window.__RECIPES__.advance(s), t);
    const sample = { at: t, ...(await state()) };
    result.samples.push(sample);
    await page.screenshot({ path: join(OUT, `${variant}-${String(t).padStart(3, '0')}s.png`) });
    console.log(variant, JSON.stringify({ at: t, ...sample, brushes: sample.brushes.map((b) => `${b.id}:${b.enabled ? b.fuelRate.toFixed(2) : 'off'}`).join(',') }));
  }
  await context.close();
  return result;
}

for (const variant of ['historique', 'temoin', 'temoin-froid']) report.variants[variant] = await run(variant);
// The studio reads ?foyer= too (coreHost): ready, the variant built, no page error.
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
  await page.goto(`http://127.0.0.1:${args.port}/?preset=bois&tier=M&foyer=temoin`);
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  report.studio = { ...(await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    return { priming: core.preset.priming?.id ?? null, wood: Boolean(core.solverForTools.woodField), brushes: core.preset.brushes.map((b) => b.id) };
  })), errors };
  await context.close();
}
await browser.close();
await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');

const { historique, temoin, 'temoin-froid': froid } = report.variants;
for (const [name, v] of Object.entries(report.variants)) assert.deepEqual(v.errors, [], `${name} : erreurs de page`);
assert.deepEqual(report.studio, { priming: 'amorce', wood: true, brushes: ['amorce'], errors: [] }, 'studio : variante construite sans erreur');
assert.ok(historique.samples.every((s) => !s.field), 'historique : aucun champ de bois (Bois inchangé)');
// Priming: 8 s at full strength, then 3 s of fade (foyer.ts FOYER_PRIMING).
const after = temoin.samples.filter((s) => s.at > 11);
assert.ok(after.length > 0 && after.every((s) => s.brushes.every((b) => !b.enabled)), 'témoin : amorce éteinte après 11 s');
assert.ok(after.some((s) => s.released > 0 && s.burning > 0), 'témoin : le bois brûle seul après l’amorce');
// Exhaustion: release tapers as the wood runs out (solidFuel.ts `depletion`), so it is
// judged against thresholds: total release under 5 % of its peak, at most 1 % of the
// cells still releasing, and no cell short of wood (w < 1e-3) above 2.5 % of the full rate.
const last = temoin.samples.at(-1), peak = Math.max(...temoin.samples.map((s) => s.released));
assert.ok(last.released < peak * 0.05 && last.burning <= last.cells * 0.01,
  `témoin : épuisement (débit ${last.released.toExponential(2)} contre ${peak.toExponential(2)}, ${last.burning} cellules)`);
assert.ok(last.spent > 0 && last.spentReleasing === 0, `témoin : ${last.spent} cellules vides, ${last.spentReleasing} libèrent encore`);
assert.ok(froid.samples.every((s) => s.released === 0 && s.thetaMax === 0 && s.brushes.length === 0), 'témoin froid : rien ne chauffe');
console.log(`[C171.1] PASS, rapport ${join(OUT, 'report.json')}`);
