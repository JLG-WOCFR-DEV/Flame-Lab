/**
 * C81 browser campaign: oxygen-limited combustion in Chrome (visible tab, WebGPU, M grid).
 *
 * Deterministic bench clock (scripts/recipes/capture.mjs installClock). The oxygen keys
 * are scene overrides applied before the first step. Readbacks happen with the animation
 * stopped, test-only; the frame loop never reads back.
 *
 *   transport a passive saturated packet in a converging velocity field, one GPU pass
 *   boite     the same fed Torche in its open domain, a domain closed by flags only,
 *             and a corridor bounded in z with a closed ceiling and both x ends open.
 *             Expansion is zero in every case. --box-oxygen sets the same demand and mixing.
 *   bascule   0 → positive → 0: velocity.w is 0 under the historic graphs, D grows with the
 *             model, the next historic projection zeroes it, reset() clears it; D in [0, 1]
 *   champ     vertical slices of the deficit, the reaction and the soot (PNG), model off and on
 *   cout      per-pass GPU time of the five passes that change (historic and oxygen variants)
 *             and of the whole step, alternated, between queue fences
 *
 * Usage: npm run oxygen:browser -- --port 5407 [--only boite,bascule] [--out dir]
 *        [--oxygen '{"bois":{"oxygenDemand":2,"sootFormation":4}}']
 * Requires the Portly server of this checkout (scripts/recipes/serve.mjs).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { installClock } from '../recipes/capture.mjs';
import { HIDE_UI, QUALITY, benchUrl } from '../recipes/config.mjs';
import { getPreset } from '../../src/core/presets.ts';
import { encodePng } from '../../src/core/persistence/png.ts';

const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 ? process.argv[index + 1] : fallback;
};
const PORT = Number(arg('port', '5407'));
const ONLY = arg('only', 'boite,bascule,champ,cout').split(',');
const OUT = arg('out', 'artifacts/refonte/C81/browser');
const OXYGEN = JSON.parse(arg('oxygen', '{}'));
/** Oxygen keys of a recipe: the command line first, then the recipe, else a lot default. */
const oxygenOf = (id) => {
  const recipe = getPreset(id).combustion;
  return OXYGEN[id] ?? (recipe.oxygenDemand ? { oxygenDemand: recipe.oxygenDemand, sootFormation: recipe.sootFormation ?? 0 } : { oxygenDemand: 2, sootFormation: 4 });
};
const OFF = { oxygenDemand: 0 };
const boxWind = Number(arg('box-wind', '0'));
assert.ok(Number.isFinite(boxWind));

await mkdir(OUT, { recursive: true });
let release;
while (!release) {
  try { release = await acquireCampaignLock('oxygène C81'); }
  catch (error) { console.log(error.message); await new Promise((r) => setTimeout(r, 4000)); }
}
const load = () => ({ loadAverage: os.loadavg().map((v) => Math.round(v * 100) / 100), cpus: os.cpus().length });
const report = { startedAt: new Date().toISOString(), commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim(), only: ONLY, oxygen: OXYGEN, host: load(), errors: [] };
let browser;

/** Opens a recipe on the bench with the clock installed and `combustion` applied before the first step. */
async function openRecipe(id, combustion, boundary = null, shell = null) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(benchUrl(PORT, id, undefined, { ...QUALITY, maxSubsteps: 2 }));
  await page.bringToFront();
  await page.addStyleTag({ content: HIDE_UI });
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__, null, { timeout: 120000 });
  await page.evaluate(installClock, { camera: getPreset(id).camera, overrides: { combustion, render: { renderScale: 0.5, raySteps: 96 } }, stepsPerFrame: 2 });
  if (boundary) await page.evaluate((flags) => { window.__FLAME_CORE__.solverForTools.setBoundary(flags); window.__FLAME_CORE__.resetSimulation(); }, boundary);
  if (shell) {
    await page.evaluate((faces) => {
      // Solid walls two cells thick on the chosen faces, merged with the recipe's solids.
      const b = window.__FLAME_CORE__, [nx, ny, nz] = b.solverForTools.grid.dims, mask = new Uint8Array(nx * ny * nz);
      for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        const wall = (faces.x && (x < 2 || x >= nx - 2)) || (faces.floor && y < 2) || (faces.top && y >= ny - 2) || (faces.z && (z < 2 || z >= nz - 2));
        if (wall) mask[x + nx * (y + ny * z)] = 255;
      }
      b.setObstacleMask(mask); b.resetSimulation();
    }, shell);
  }
  const cycles = Number(arg('cycles', '0'));
  if (cycles > 0) await page.evaluate((n) => { const b = window.__FLAME_CORE__; b.solver.pressureCycles = n; }, cycles);
  return { page, context, errors };
}

const advance = (page, t) => page.evaluate((s) => window.__RECIPES__.advance(s), t);

/** Fields as flat RGBA arrays (RGBA16F), read with the animation stopped, and the fluid mask. */
const readFields = (page) => page.evaluate(async () => {
  const b = window.__FLAME_CORE__, s = b.solverForTools, [nx, ny, nz] = s.grid.dims;
  const half = (n) => (n & 0x8000 ? -1 : 1) * ((n >> 10 & 31) === 0 ? (n & 1023) * 2 ** -24 : (n >> 10 & 31) === 31 ? NaN : (1 + (n & 1023) / 1024) * 2 ** ((n >> 10 & 31) - 15));
  const read = async (texture) => {
    const stride = Math.ceil(nx * 8 / 256) * 256 / 2, out = new Float32Array(nx * ny * nz * 4);
    for (let z = 0; z < nz; z++) {
      const raw = await b.renderer.backend.copyTextureToBuffer(texture, 0, 0, nx, ny, z);
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx * 4; x++) out[x + nx * 4 * (y + ny * z)] = half(raw[y * stride + x]);
    }
    return out;
  };
  const velocity = await read(s.velocity), scalars = await read(s.scalars);
  const mask = s.solidMask.image?.data;
  // Summaries in the page: the arrays stay there unless a slice is asked for.
  const n = nx * ny * nz;
  let fluid = 0, sumD = 0, maxD = 0, minD = Infinity, reaction = 0, soot = 0, outside = 0, finite = true, nonZeroW = 0, solidD = Infinity;
  const outward = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const d = velocity[i * 4 + 3];
    if (!Number.isFinite(d) || !Number.isFinite(scalars[i * 4 + 3])) finite = false;
    if (d !== 0) nonZeroW++;
    if (d < 0 || d > 1) outside++;
    if (mask && mask[i] > 127) { solidD = Math.min(solidD, d); continue; }
    const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny));
    if (x === 0) outward[0] = Math.max(outward[0], -velocity[i * 4]);
    if (x === nx - 1) outward[1] = Math.max(outward[1], velocity[i * 4]);
    if (y === 0) outward[2] = Math.max(outward[2], -velocity[i * 4 + 1]);
    if (y === ny - 1) outward[3] = Math.max(outward[3], velocity[i * 4 + 1]);
    if (z === 0) outward[4] = Math.max(outward[4], -velocity[i * 4 + 2]);
    if (z === nz - 1) outward[5] = Math.max(outward[5], velocity[i * 4 + 2]);
    fluid++; sumD += d; maxD = Math.max(maxD, d); minD = Math.min(minD, d);
    reaction += scalars[i * 4 + 3]; soot += scalars[i * 4 + 2];
  }
  window.__C81_FIELDS__ = { velocity, scalars, dims: [nx, ny, nz] };
  return { dims: [nx, ny, nz], outward, h: s.grid.cellSize, fluid, meanD: sumD / fluid, maxD, minD, outside, finite, nonZeroW,
    solidD: solidD === Infinity ? null : solidD, reactionVolume: reaction * s.grid.cellSize ** 3, sootVolume: soot * s.grid.cellSize ** 3,
    simulationTime: s.simulationTime };
});

/** Vertical slice through the domain centre: deficit, reaction and soot side by side (PNG). */
const sliceImage = async (page, file) => {
  const slice = await page.evaluate(() => {
    const { velocity, scalars, dims: [nx, ny, nz] } = window.__C81_FIELDS__, z = Math.floor(nz / 2);
    const pick = (data, c) => Array.from({ length: nx * ny }, (_, k) => data[((k % nx) + nx * (Math.floor(k / nx) + ny * z)) * 4 + c]);
    return { nx, ny, deficit: pick(velocity, 3), reaction: pick(scalars, 3), soot: pick(scalars, 2) };
  });
  const scale = 3, gap = 4, panels = [['deficit', 1], ['reaction', Math.max(1e-6, ...slice.reaction)], ['soot', Math.max(1e-6, ...slice.soot)]];
  const width = (slice.nx * scale + gap) * panels.length - gap, height = slice.ny * scale;
  const rgba = new Uint8Array(width * height * 4);
  panels.forEach(([key, max], p) => {
    for (let y = 0; y < slice.ny; y++) for (let x = 0; x < slice.nx; x++) {
      const v = Math.min(1, Math.max(0, slice[key][x + slice.nx * y] / max));
      // Deficit: blue (fresh) → red (spent); others: black → white.
      const colour = key === 'deficit' ? [255 * v, 40, 255 * (1 - v)] : [255 * v, 255 * v, 255 * v];
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const px = p * (slice.nx * scale + gap) + x * scale + dx, py = height - 1 - (y * scale + dy);
        rgba.set([...colour.map(Math.round), 255], (px + width * py) * 4);
      }
    }
  });
  await writeFile(file, await encodePng(width, height, rgba));
  return { max: Object.fromEntries(panels.map(([key, max]) => [key, max])) };
};

async function transport() {
  const { page, context, errors } = await openRecipe('torche', { oxygenDemand: 1, oxygenMix: 0 }, { topOpen: 0, sidesOpen: 0 });
  try {
    report.transport = await page.evaluate(async () => {
      const core = window.__FLAME_CORE__, solver = core.solverForTools;
      const backend = core.renderer.backend, [nx, ny, nz] = solver.grid.dims;
      const x = Math.floor(nx / 2), y = Math.floor(ny / 2), z = Math.floor(nz / 2);
      // Three full cells in the fluid interior, velocities (+1, 0, −1) toward the middle.
      // RGBA16F encodings of ±1 are exact. The test-only pass stops before reaction.
      const packet = new Uint16Array([0x3c00, 0, 0, 0x3c00, 0, 0, 0, 0x3c00, 0xbc00, 0, 0, 0x3c00]);
      solver.uniforms.dt.value = 1 / 60;
      const run = async (centreBits) => {
        packet[7] = centreBits;
        backend.device.queue.writeTexture({ texture: backend.get(solver.velocity).texture, origin: [x - 1, y, z] },
          packet, {}, [3, 1, 1]);
        core.renderer.compute(solver.oxygenGraphs().advectScalars);
        const raw = await backend.copyTextureToBuffer(solver.scalB, x - 1, y, 3, 1, z);
        const values = new Float16Array(raw.buffer, raw.byteOffset, 12);
        return [values[3], values[7], values[11]];
      };
      return { full: await run(0x3c00), half: await run(0x3800), h: solver.grid.cellSize };
    });
    console.log('transport', report.transport);
    assert.deepEqual(errors, []);
    assert.deepEqual(report.transport.full, [1, 1, 1], 'passive saturated packet conserves its deficit');
    // At k=0, each full donor sends min(face Courant, free capacity / 6).
    const transfer = Math.min(0.5 / (60 * report.transport.h), 0.5 / 6);
    const expected = [1 - transfer, 0.5 + 2 * transfer, 1 - transfer];
    for (const [i, value] of report.transport.half.entries()) {
      assert.ok(Math.abs(value - expected[i]) <= 2 ** -11, 'nonzero transfer within one local RGBA16F spacing');
    }
  } finally { await context.close(); }
}

async function boite() {
  report.boite = [];
  const all = [['torche', 'ouverte', null, null],
    ['torche', 'fermee', { topOpen: 0, sidesOpen: 0 }, null],
    ['torche', 'couloir', { topOpen: 0, sidesOpen: 1 }, { z: true }]];
  const cases = all.filter(([, label]) => arg('cases', 'ouverte,fermee,couloir').split(',').includes(label));
  const boxOxygen = JSON.parse(arg('box-oxygen', 'null'));
  for (const [id, label, boundary, shell] of cases) {
    const combustion = { ...(boxOxygen ?? oxygenOf(id)), expansion: 0 };
    const { page, context, errors } = await openRecipe(id, combustion, boundary, shell);
    await page.evaluate((x) => window.__FLAME_CORE__.setFlow({ wind: [x, 0, 0] }), boxWind);
    const run = { id, label, wind: [boxWind, 0, 0], boundary: boundary ?? getPreset(id).boundary, shell, combustion, samples: [], errors };
    for (const t of [1, 2, 4, 8, 15, 30, 45, 60, 90]) {
      await advance(page, t);
      const fields = await readFields(page);
      const file = join(OUT, `boite-${id}-${label}-${String(t).padStart(3, '0')}.png`);
      await page.screenshot({ path: file });
      run.samples.push({ t, file, ...fields });
      console.log('boite', id, label, t, JSON.stringify({ meanD: fields.meanD, maxD: fields.maxD, reaction: fields.reactionVolume, soot: fields.sootVolume }));
      if (label === 'fermee') assert.deepEqual(fields.outward, [0, 0, 0, 0, 0, 0], 'non-pénétration C82');
      assert.ok(fields.finite && fields.outside === 0, 'D fini, dans [0, 1]');
    }
    report.boite.push(run);
    assert.deepEqual(errors, []);
    await context.close();
  }
  const torch = (label) => report.boite.find((r) => r.id === 'torche' && r.label === label)?.samples;
  const open = torch('ouverte'), closed = torch('fermee'), corridor = torch('couloir');
  if (!open || !closed || !corridor) return;
  const peak = (s) => Math.max(...s.map((x) => x.reactionVolume));
  report.boiteVerdict = {
    closedLastOverInitial: closed.at(-1).reactionVolume / closed[0].reactionVolume,
    corridorLastOverInitial: corridor.at(-1).reactionVolume / corridor[0].reactionVolume,
    corridorLastOverOpen: corridor.at(-1).reactionVolume / open.at(-1).reactionVolume,
    closedLastOverPeak: closed.at(-1).reactionVolume / peak(closed),
    openLastOverPeak: open.at(-1).reactionVolume / peak(open),
    corridorLastOverPeak: corridor.at(-1).reactionVolume / peak(corridor),
    closedMeanD: closed.at(-1).meanD, openMeanD: open.at(-1).meanD, corridorMeanD: corridor.at(-1).meanD,
  };
  console.log('boite verdict', JSON.stringify(report.boiteVerdict));
}

async function bascule() {
  const id = 'torche', on = oxygenOf(id);
  const { page, context, errors } = await openRecipe(id, OFF);
  const rows = [];
  const sample = async (label) => { const f = await readFields(page); rows.push({ label, ...f }); console.log('bascule', label, JSON.stringify({ nonZeroW: f.nonZeroW, meanD: f.meanD, maxD: f.maxD })); return f; };
  await advance(page, 2);
  assert.equal((await sample('eteint 2 s')).nonZeroW, 0, 'graphes historiques : w = 0');
  await page.evaluate((c) => window.__FLAME_CORE__.setCombustion(c), on);
  await advance(page, 5);
  const lit = await sample('allume 5 s');
  assert.ok(lit.maxD > 0.05 && lit.outside === 0, 'le déficit monte avec le modèle');
  await page.evaluate((c) => window.__FLAME_CORE__.setCombustion(c), OFF);
  await advance(page, 5 + 1 / 60 + 1e-9);
  assert.equal((await sample('eteint +1 pas')).nonZeroW, 0, 'la projection historique remet D à 0');
  await page.evaluate((c) => window.__FLAME_CORE__.setCombustion(c), on);
  await advance(page, 6);
  const again = await sample('rallume 1 s');
  assert.ok(again.maxD > 0 && again.maxD <= 1);
  await page.evaluate(() => { const b = window.__FLAME_CORE__, r = window.__RECIPES__; b.resetSimulation(); r.simulationTime = 0; r.steps = 0; });
  await advance(page, 1 / 60 + 1e-9);
  const reset = await sample('reset +1 pas');
  assert.ok(reset.maxD < lit.maxD, 'reset() part de l’air frais');
  report.bascule = { rows, errors };
  assert.deepEqual(errors, []);
  await context.close();
}

async function champ() {
  report.champ = [];
  for (const id of ['brasier', 'bois', 'torche', 'fumee']) for (const [label, combustion] of [['eteint', OFF], ['allume', oxygenOf(id)]]) {
    const { page, context, errors } = await openRecipe(id, combustion);
    await advance(page, 8);
    const fields = await readFields(page);
    const file = join(OUT, `champ-${id}-${label}-008.png`);
    const slice = await sliceImage(page, file);
    report.champ.push({ id, label, combustion, file, ...fields, ...slice });
    console.log('champ', id, label, JSON.stringify({ meanD: fields.meanD, maxD: fields.maxD, reaction: fields.reactionVolume, soot: fields.sootVolume }));
    assert.deepEqual(errors, []);
    await context.close();
  }
}

async function cout() {
  report.cout = [];
  for (const [id, at] of [['bois', 8], ['brasier', 8], ['torche', 8], ['fumee', 8]]) {
    const { page, context, errors } = await openRecipe(id, oxygenOf(id));
    await advance(page, at);
    const before = load();
    const result = await page.evaluate(async () => {
      const b = window.__FLAME_CORE__, s = b.solverForTools, device = b.renderer.backend.device, N = 60;
      const fence = () => device.queue.onSubmittedWorkDone();
      const time = async (work) => { await fence(); const t0 = performance.now(); for (let i = 0; i < N; i++) work(); await fence(); return (performance.now() - t0) / N; };
      const historic = s.passes, oxygen = s.oxygenGraphs();
      const react = s.maccormack ? 'reactFromC' : 'reactFromB';
      const names = ['advectScalars', ...(s.maccormack ? ['maccormack'] : []), react, 'advectVelocity', 'project'];
      const parts = [];
      for (const name of names) {
        parts.push([`${name}:historique`, () => time(() => b.renderer.compute(historic[name]))]);
        parts.push([`${name}:oxygene`, () => time(() => b.renderer.compute(oxygen[name]))]);
      }
      const combustion = { ...s.combustion };
      const step = (on) => async () => { s.setCombustion(on ? combustion : { oxygenDemand: 0 }); const r = await time(() => s.step(1 / 60)); s.setCombustion(combustion); return r; };
      parts.push(['step:historique', step(false)], ['step:oxygene', step(true)]);
      for (const [, run] of parts) await run();
      const rounds = [];
      for (let r = 0; r < 8; r++) {
        const row = {};
        for (const [name, run] of r % 2 ? [...parts].reverse() : parts) row[name] = await run();
        rounds.push(row);
      }
      return { rounds, hidden: document.hidden, dims: s.grid.dims, maccormack: s.maccormack };
    });
    const median = (key) => { const v = result.rounds.map((r) => r[key]).sort((a, b) => a - b); return (v[3] + v[4]) / 2; };
    const keys = Object.keys(result.rounds[0]);
    const entry = { id, at, dims: result.dims, maccormack: result.maccormack, hidden: result.hidden, loadBefore: before, loadAfter: load(),
      medianMs: Object.fromEntries(keys.map((k) => [k, median(k)])), rounds: result.rounds };
    report.cout.push(entry);
    console.log('cout', id, JSON.stringify(entry.medianMs), JSON.stringify(entry.loadAfter));
    assert.equal(result.hidden, false);
    assert.deepEqual(errors, []);
    await context.close();
  }
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: false,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] });
  report.browser = browser.version();
  for (const [name, run] of Object.entries({ transport, boite, bascule, champ, cout })) if (ONLY.includes(name)) await run();
} catch (error) {
  report.errors.push(String(error.stack ?? error));
  console.error(error);
} finally {
  await browser?.close().catch(() => {});
  await release?.();
  report.finishedAt = new Date().toISOString();
  report.hostAfter = load();
  await writeFile(join(OUT, `report-${ONLY.join('-')}.json`), JSON.stringify(report, null, 2) + '\n');
}
if (report.errors.length) process.exitCode = 1;
