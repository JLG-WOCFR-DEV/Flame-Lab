// C171.5: the three logs burning on their own wood (?foyer=buches) against the
// historical Bois, on the bench (core.html), Chrome headless, real GPU, Équilibré,
// grid M, deterministic clock. Variants run side by side in their own pages; wood
// readbacks are test-only, with the animation stopped, never in the product loop.
//
// Each wood cell belongs to the log whose surface is nearest (woodWetness.ts `nearest`).
// Checks: priming gone, then the wood alone burns; every log takes part and no
// log burns as one block (a cold or fresh share remains on each while it burns);
// each log keeps a different state at its two ends; images per time.
//
// Usage (Portly server first): npm run c171:buches:browser -- --port 5311 [--out dir] [--times …] [--only buches] [--tier L]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { getPreset } from '../../src/core/presets.ts';
import { WoodWetness, logFrame } from '../../src/core/sim/woodWetness.ts';
import { installClock } from '../recipes/capture.mjs';
import { HIDE_UI, QUALITY, benchUrl } from '../recipes/config.mjs';

const { values: args } = parseArgs({ options: {
  port: { type: 'string', default: '5767' }, out: { type: 'string', default: 'artifacts/refonte/C171/buches' },
  times: { type: 'string', default: '8,20,60,120,180,240' }, only: { type: 'string', default: '' }, water: { type: 'string', default: '' }, tier: { type: 'string', default: 'M' },
  solid: { type: 'string', default: '' }, // C188: wood parameters to try, JSON, from the first step
} });
const OUT = resolve(args.out), TIMES = args.times.split(',').map(Number);
await mkdir(OUT, { recursive: true });
const CAMERA = getPreset('bois').camera;
const NEAR = { position: [0.95, 0.5, 1.2], target: [0, 0.2, 0], fov: 40 };
const FRAMES = getPreset('bois').solids.map((solid, piece) => ({ piece, frame: logFrame(solid) }));
const wetness = new WoodWetness(FRAMES);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const report = { lot: 'C171.5', browser: browser.version(), date: new Date().toISOString(), camera: CAMERA, near: NEAR, variants: {} };

/** Per log: cells, release, burning and glowing cells, wood left, mean char of each third along the axis. */
function perLog(cells) {
  const logs = FRAMES.map(() => ({ cells: 0, released: 0, burning: 0, ember: 0, fresh: 0, wood: 0, thirds: [[0, 0], [0, 0], [0, 0]] }));
  for (const [x, y, z, w, theta, e, c] of cells) {
    const k = wetness.nearest([x, y, z]), log = logs[k], { mid, axis, half } = FRAMES[k].frame;
    const along = ((x - mid[0]) * axis[0] + (y - mid[1]) * axis[1] + (z - mid[2]) * axis[2]) / half;
    const third = log.thirds[along < -1 / 3 ? 0 : along > 1 / 3 ? 2 : 1];
    log.cells += 1; log.released += e; log.wood += w; third[0] += c; third[1] += 1;
    if (e > 1e-5) log.burning += 1;
    if (c >= 0.3 && (theta >= 0.35 || e > 5e-4)) log.ember += 1;
    if (c === 0 && theta < 0.1) log.fresh += 1;
  }
  return logs.map((log) => ({ ...log, wood: log.wood / log.cells, thirds: log.thirds.map(([sum, n]) => Number((sum / n).toFixed(3))) }));
}

async function run(variant) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage(); page.setDefaultTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(benchUrl(Number(args.port), 'bois', undefined, { ...QUALITY, maxSubsteps: 2 }));
  url.searchParams.set('tier', args.tier);
  if (variant !== 'historique') url.searchParams.set('foyer', variant);
  await page.goto(url.href);
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__);
  await page.addStyleTag({ content: HIDE_UI });
  await page.evaluate(installClock, { camera: CAMERA, overrides: null, stepsPerFrame: 2 });
  if (args.solid && variant !== 'historique') await page.evaluate((solid) => window.__FLAME_CORE__.solverForTools.setSolidFuel(solid), JSON.parse(args.solid));
  const samples = [];
  for (const t of TIMES) {
    await page.evaluate((s) => window.__RECIPES__.advance(s), t);
    const raw = await page.evaluate(async () => {
      const core = window.__FLAME_CORE__, solver = core.solverForTools, field = solver.woodField;
      const brushes = core.recipeBrushes.filter((b) => b.enabled && b.fuelRate > 0).length;
      if (!field) return { brushes, cells: null };
      const [bx, by, bz] = field.dims, stride = bx * 4, out = [];
      const h = solver.grid.cellSize, { min } = solver.bounds, o0 = field.offset;
      for (let z = 0; z < bz; z++) {
        const data = await core.renderer.backend.copyTextureToBuffer(field.texture, 0, 0, bx, by, z);
        for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) {
          const o = y * stride + x * 4; if (!(data[o] > 0) && !(data[o + 3] > 0)) continue;
          out.push([min.x + (o0[0] + x + 0.5) * h, min.y + (o0[1] + y + 0.5) * h, min.z + (o0[2] + z + 0.5) * h, data[o], data[o + 1], data[o + 2], data[o + 3]]);
        }
      }
      return { brushes, cells: out };
    });
    const name = `${variant}-${String(t).padStart(3, '0')}s`;
    await page.screenshot({ path: join(OUT, `${name}.png`) });
    await page.evaluate((pose) => { const core = window.__FLAME_CORE__; core.setCameraPose(pose); core.renderFrame(); core.renderFrame(); }, NEAR);
    await page.waitForTimeout(120); await page.screenshot({ path: join(OUT, `${name}-pres.png`) });
    await page.evaluate((pose) => { const core = window.__FLAME_CORE__; core.setCameraPose(pose); core.renderFrame(); }, CAMERA);
    const logs = raw.cells && perLog(raw.cells);
    samples.push({ at: t, brushes: raw.brushes, logs });
    if (logs) console.log(`${variant} ${t}s amorce ${raw.brushes} débit ${logs.map((l) => l.released.toFixed(2)).join('/')} brûle ${logs.map((l) => l.burning).join('/')} braise ${logs.map((l) => l.ember).join('/')} intact ${logs.map((l) => Math.round(l.fresh / l.cells * 100)).join('/')} % bois ${logs.map((l) => l.wood.toFixed(2)).join('/')} tiers ${logs.map((l) => l.thirds.join(',')).join(' | ')}`);
  }
  // Water on one log: the trace stays on it, whatever the cells it shares with its neighbour (C171.0).
  let water;
  if (args.water && variant !== 'historique') {
    const at = Number(args.water);
    water = await page.evaluate(async ({ at, from }) => {
      const core = window.__FLAME_CORE__;
      const v = core.camera.position.clone().set(...from).project(core.camera);
      const aim = core.pickWater(v.x, v.y);
      core.setToolInput({ tool: 'eau', active: true, point: aim.impact.point, cameraForward: [0, 0, -1] });
      await window.__RECIPES__.advance(at + 1.5);
      core.setToolInput(null);
      const { wetness } = core.wetness, width = wetness.width / wetness.frames.length;
      const soaked = wetness.frames.map((_, log) => { let n = 0; for (let j = 0; j < wetness.height; j++) for (let i = 0; i < width; i++) if (wetness.values[j * wetness.width + log * width + i] > 0.02) n++; return n; });
      return { hit: aim.impact.id, soaked };
    }, { at, from: [0.2, 0.135, -0.07] });
    await page.screenshot({ path: join(OUT, `${variant}-eau.png`) });
    console.log(`${variant} eau sur ${water.hit} : texels mouillés ${water.soaked.join('/')}`);
  }
  await context.close();
  return { samples, errors, water };
}
try {
  const variants = args.only ? args.only.split(',') : ['historique', 'buches'];
  for (const variant of variants) report.variants[variant] = await run(variant);
} finally { await browser.close(); await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
for (const [name, v] of Object.entries(report.variants)) assert.deepEqual(v.errors, [], `${name} : erreurs de page`);
const alone = (report.variants.buches?.samples ?? []).filter((s) => s.at > 11);
if (alone.length) {
  assert.ok(alone.every((s) => s.brushes === 0), 'amorce éteinte après 11 s');
  assert.ok(alone.some((s) => s.logs.every((l) => l.burning > 20)), 'les trois bûches brûlent en même temps');
  const peak = alone.reduce((a, b) => (b.logs.reduce((n, l) => n + l.released, 0) > a.logs.reduce((n, l) => n + l.released, 0) ? b : a));
  assert.ok(peak.logs.every((l) => l.fresh / l.cells > 0.05), 'aucune bûche ne brûle en bloc au plus fort du feu');
  assert.ok(peak.logs.some((l) => Math.abs(l.thirds[0] - l.thirds[2]) > 0.05), 'les deux bouts d’une bûche n’en sont pas au même point');
}
for (const { water } of Object.values(report.variants)) if (water) {
  const hit = Number(water.hit.split('-')[1]);
  assert.ok(water.soaked[hit] > 0 && water.soaked.every((n, log) => log === hit || n === 0), `eau : ${JSON.stringify(water)}`);
}
console.log(`[C171.5] PASS, rapport ${join(OUT, 'report.json')}`);
