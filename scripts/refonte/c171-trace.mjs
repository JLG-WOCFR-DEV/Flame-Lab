// C171.3: water leaves a local trace on the burning witness log (?foyer=temoin),
// on the bench (core.html), Chrome headless, real GPU, Équilibré, grid M.
// Deterministic clock (scripts/recipes/clock.mjs). Two runs from the same start:
// « sec » (no water) and « mouille » (one second of water on the top of the log
// at 20 s, through the arc of C170.3). Wood readbacks are test-only, with the
// animation stopped, never from the product or its frame loop.
//
// Checks: the arc lands on the log; the rest of the log keeps burning (C171.3b); the trace stays on the side the water hit
// (log texels facing away stay dry); in the wet zone the wood releases less and
// is cooler than the same cells of the dry run; it never goes back (char kept);
// the trace dries only while the simulation runs; a reset clears it. Images at
// the end of the dose, +1 s and +5 s after it, plus the opposite side at the end.
//
// Usage (Portly server first): node scripts/refonte/c171-trace.mjs --port 5767 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { installClock } from '../recipes/capture.mjs';
import { HIDE_UI, QUALITY, benchUrl } from '../recipes/config.mjs';

const { values: args } = parseArgs({ options: {
  port: { type: 'string', default: '5767' },
  out: { type: 'string', default: 'artifacts/refonte/C171/trace' },
  x: { type: 'string', default: '-0.15' },
  dose: { type: 'string', default: '1' },
} });
const OUT = resolve(args.out);
await mkdir(OUT, { recursive: true });
/** Same camera as c171-temoin.mjs; the opposite one looks at the far side of the log. */
const CAMERA = { position: [0.62, 0.36, 0.86], target: [0, 0.16, 0], fov: 40 };
const OPPOSITE = { position: [-0.62, 0.36, -0.86], target: [0, 0.16, 0], fov: 40 };
const DOSE = { start: 20, end: 20 + Math.round(Number(args.dose) * 60) / 60 };
const TIMES = [DOSE.end, DOSE.end + 1, DOSE.end + 5];
/**
 * Aimed point: the front of the witness log, left of its middle, the side seen
 * by the camera where it burns at 20 s (C171.1: a[-0.3,0.11,0] b[0.3,0.11,0]
 * r 0.065; it burns mostly underneath and on its left half, the top barely).
 */
const TARGET = [Number(args.x), 0.11, 0.065];

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const report = { lot: 'C171.3', browser: browser.version(), date: new Date().toISOString(), camera: CAMERA, opposite: OPPOSITE, dose: DOSE, runs: {} };

/** Wood field readback, split by a list of wet cell indices (box-local, x fastest). */
const fieldState = (page, mask) => page.evaluate(async (mask) => {
  const core = window.__FLAME_CORE__, solver = core.solverForTools, field = solver.woodField;
  const [bx, by, bz] = field.dims, stride = Math.ceil(bx * 16 / 256) * 256 / 4;
  const inMask = new Set(mask ?? []);
  const zone = { cells: 0, released: 0, theta: 0, charred: 0 }, rest = { cells: 0, released: 0, theta: 0 };
  const raw = [];
  for (let z = 0; z < bz; z++) raw.push(await core.renderer.backend.copyTextureToBuffer(field.texture, 0, 0, bx, by, z));
  const cells = [];
  for (let z = 0; z < bz; z++) for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) {
    const o = y * stride + x * 4, w = raw[z][o], theta = raw[z][o + 1], e = raw[z][o + 2], c = raw[z][o + 3];
    if (!(w > 0) && !(c > 0)) continue;
    const index = x + bx * (y + by * z);
    cells.push(index);
    const into = inMask.has(index) ? zone : rest;
    into.cells += 1; into.released += e; into.theta += theta;
    if (into === zone) zone.charred += c;
  }
  // Wet cells: the CPU mirror of what the GPU pyrolysis reads (wetNearest at the cell centre).
  const wet = core.wetness?.wetness, { min } = solver.bounds, h = solver.grid.cellSize, [ox, oy, oz] = field.offset;
  const wetCells = [];
  if (wet) for (const index of cells) {
    const x = index % bx, y = Math.floor(index / bx) % by, z = Math.floor(index / (bx * by));
    const p = [min.x + (x + ox + 0.5) * h, min.y + (y + oy + 0.5) * h, min.z + (z + oz + 0.5) * h];
    if (wet.sample(wet.nearest(p), p) > 0.5) wetCells.push(index);
  }
  return { time: solver.simulationTime, zone, rest, wetCells, total: wet ? Array.from(wet.values).reduce((a, b) => a + b, 0) : 0 };
}, mask);

/** Wetness of the log texels, split by the side they face (towards the water or away from it). */
const sides = (page, normal) => page.evaluate(({ normal }) => {
  const wet = window.__FLAME_CORE__.wetness.wetness, out = { facing: 0, away: 0, otherLogs: 0 };
  const W = wet.width / wet.frames.length;
  for (let log = 0; log < wet.frames.length; log++) for (let j = 0; j < 16; j++) for (let i = 0; i < W; i++) {
    const value = wet.values[j * wet.width + log * W + i];
    if (log !== 0) { out.otherLogs = Math.max(out.otherLogs, value); continue; }
    const f = wet.frames[0], sectors = 16, a = (j + 0.5) / sectors * 2 * Math.PI;
    // Bark texels only (the sawn ends face along the axis).
    if (i < 4 || i >= W - 4) continue;
    const n = [0, 1, 2].map((k) => f.e1[k] * Math.cos(a) + f.e2[k] * Math.sin(a));
    const facing = n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2];
    if (facing > 0.5) out.facing = Math.max(out.facing, value);
    if (facing < 0) out.away = Math.max(out.away, value);
  }
  return out;
}, { normal });

async function run(name, water, mask) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(benchUrl(Number(args.port), 'bois', undefined, { ...QUALITY, maxSubsteps: 2 }));
  url.searchParams.set('tier', 'M');
  url.searchParams.set('foyer', 'temoin');
  await page.goto(url.href);
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__, null, { timeout: 180000 });
  await page.addStyleTag({ content: HIDE_UI });
  await page.evaluate(installClock, { camera: CAMERA, overrides: null, stepsPerFrame: 2 });
  // A page error inside the frame loop would leave the clock waiting forever: fail at once.
  const failed = new Promise((_, reject) => page.on('pageerror', reject));
  failed.catch(() => {});
  const advance = (s) => Promise.race([page.evaluate((t) => window.__RECIPES__.advance(t), s), failed]);
  const result = { samples: [], errors };
  await advance(DOSE.start);
  if (water) {
    result.aim = await page.evaluate((target) => {
      const core = window.__FLAME_CORE__, v = core.camera.position.clone().set(...target).project(core.camera);
      const aim = core.pickWater(v.x, v.y);
      if (!aim) return null;
      const forward = core.camera.getWorldDirection(core.camera.position.clone());
      core.setToolInput({ tool: 'eau', active: true, point: aim.impact.point, cameraForward: [forward.x, forward.y, forward.z] });
      return { id: aim.impact.id, point: aim.impact.point, normal: aim.impact.normal, blocked: aim.blocked, log: core.wetness.wetness.logOf(aim.impact.id) };
    }, TARGET);
    console.log(name, 'visée', JSON.stringify(result.aim));
  }
  await advance(DOSE.end);
  if (water) await page.evaluate(() => {
    const core = window.__FLAME_CORE__, forward = core.camera.getWorldDirection(core.camera.position.clone());
    core.setToolInput({ tool: 'eau', active: false, point: [0, 0, 0], cameraForward: [forward.x, forward.y, forward.z] });
  });
  for (const t of TIMES) {
    if (t > DOSE.end) await advance(t);
    const sample = { at: t, ...(await fieldState(page, mask)) };
    if (water) sample.sides = await sides(page, result.aim.normal);
    result.samples.push(sample);
    await page.screenshot({ path: join(OUT, `${name}-${(t - DOSE.start).toFixed(2)}s.png`) });
    const { wetCells, ...shown } = sample;
    console.log(name, JSON.stringify({ ...shown, wetCells: wetCells.length }));
  }
  // The far side, same simulated time (the camera moves, the simulation does not).
  // The paused bench draws only while the clock runs: one more simulated step (1/60 s) draws the far side.
  await page.evaluate((camera) => { window.__FLAME_CORE__.setCameraPose(camera); }, OPPOSITE);
  await advance(TIMES.at(-1) + 1 / 60);
  await page.screenshot({ path: join(OUT, `${name}-dos.png`) });
  if (water) {
    // Paused: nothing dries. A reset clears the trace.
    const before = await page.evaluate(() => Array.from(window.__FLAME_CORE__.wetness.wetness.values).reduce((a, b) => a + b, 0));
    await page.waitForTimeout(1500);
    const after = await page.evaluate(() => Array.from(window.__FLAME_CORE__.wetness.wetness.values).reduce((a, b) => a + b, 0));
    result.paused = { before, after };
    result.reset = await page.evaluate(() => {
      const core = window.__FLAME_CORE__;
      core.resetSimulation();
      const wet = core.wetness.wetness;
      return { values: Array.from(wet.values).reduce((a, b) => a + b, 0), bytes: Array.from(wet.bytes).reduce((a, b) => a + b, 0) };
    });
  }
  await context.close();
  return result;
}

const mouille = report.runs.mouille = await run('mouille', true, null);
// The wet zone of the dose (end of the dose), read in the dry run on the same cells.
const mask = mouille.samples[0].wetCells;
const sec = report.runs.sec = await run('sec', false, mask);
// Mouille again with the mask, for zone figures computed the same way (deterministic clock).
const mouilleZone = report.runs.mouilleZone = await run('mouille', true, mask);
await browser.close();
for (const r of Object.values(report.runs)) for (const s of r.samples) s.wetCells = s.wetCells.length;
report.mask = mask.length;
await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');

for (const [name, r] of Object.entries(report.runs)) assert.deepEqual(r.errors, [], `${name} : erreurs de page`);
assert.ok(mouille.aim && mouille.aim.log === 0 && !mouille.aim.blocked, `visée sur la bûche : ${JSON.stringify(mouille.aim)}`);
assert.ok(mask.length > 0, 'une zone mouillée existe à la fin de la dose');
const first = mouilleZone.samples[0], dryFirst = sec.samples[0];
assert.ok(first.sides.facing > 0.5 && first.sides.away === 0, `trace du côté arrosé seulement : ${JSON.stringify(first.sides)}`);
for (const [k, wet] of mouilleZone.samples.entries()) {
  const dry = sec.samples[k];
  assert.ok(wet.zone.released < dry.zone.released, `${wet.at} s : zone mouillée, libération ${wet.zone.released.toExponential(2)} contre ${dry.zone.released.toExponential(2)} au sec`);
  assert.ok(wet.zone.theta < dry.zone.theta, `${wet.at} s : zone mouillée plus froide`);
}
// C171.3b: the water cools around its impact only; the rest of the log keeps burning.
for (const [k, wet] of mouilleZone.samples.entries()) {
  const dry = sec.samples[k];
  assert.ok(wet.rest.released > dry.rest.released * 0.75, `${wet.at} s : reste de la bûche ${wet.rest.released.toFixed(3)} contre ${dry.rest.released.toFixed(3)} au sec`);
}
assert.ok(first.zone.charred >= 0 && mouilleZone.samples.every((s, k) => k === 0 || s.zone.charred >= mouilleZone.samples[k - 1].zone.charred - 1e-6), 'charbon jamais repris');
assert.ok(mouilleZone.samples.at(-1).total < first.total, 'la trace sèche quand la simulation tourne');
assert.equal(mouille.paused.after, mouille.paused.before, 'en pause, rien ne sèche');
assert.deepEqual(mouille.reset, { values: 0, bytes: 0 }, 'réinitialiser efface la trace');
console.log(`[C171.3] PASS, zone ${mask.length} cellules, rapport ${join(OUT, 'report.json')}`);
