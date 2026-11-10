/**
 * C67 browser checks of the six spells (visible tab, WebGPU, grid M, TSL).
 *
 * Bench core.html, one fresh page per scenario, fixed steps
 * (scripts/recipes/capture.mjs installClock). Each spell is cast through the
 * public façade only (core.castSpell), on the Brasier (recipe camera, after
 * 2 s of fire) and on an empty scene: the corridor (no permanent brush, no
 * score), from its eye. A Brasier control without spell gives the reference
 * cell counts. In the corridor the smother is cast on a wall of flames.
 *
 * Between steps, outside the frame loop (test only): explicit readbacks of the
 * scalar field: peak fuel and heat, burning cells (heat > 0.25), top of the
 * burning cells, finiteness. WebGPU errors from the console, page errors and
 * the device's uncapturederror. One screenshot per spell and scene.
 *
 * Cell counts are statistics of the visual heat field (grid M only). Nothing
 * here qualifies a look, a cadence or a physical behaviour. All effects are visual.
 *
 * Usage: npm run spells:browser -- [--port 5388] [--out dir] [--only brasier|couloir]
 * Requires the running Portly server « Flame C67/recipes » (scripts/recipes/serve.mjs).
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { installClock } from '../recipes/capture.mjs';
import { HIDE_UI, QUALITY, benchUrl } from '../recipes/config.mjs';
import { getPreset } from '../../src/core/presets.ts';
import { SPELLS, SPELL_SETTINGS } from '../../src/core/spells/grimoire.ts';

const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 ? process.argv[index + 1] : fallback;
};
const PORT = Number(arg('port', '5388'));
const OUT = arg('out', 'artifacts/refonte/C67/spells');
const ONLY = arg('only', null);
const DT = 1 / 60;

await mkdir(OUT, { recursive: true });
let release;
while (!release) {
  try { release = await acquireCampaignLock('sorts C67'); }
  catch (error) { console.log(error.message); await new Promise((r) => setTimeout(r, 15000)); }
}
const report = {
  startedAt: new Date().toISOString(), port: PORT, quality: QUALITY, tier: 'M', dt: DT, settings: SPELL_SETTINGS,
  host: { platform: os.platform(), release: os.release(), cpu: os.cpus()[0].model, sharedMachine: true,
    uptimeBefore: execFileSync('uptime', { encoding: 'utf8' }).trim() },
  errors: [], samples: [], casts: [],
};
const save = () => writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
let browser;

async function openBench(context, recipe, camera) {
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error' || /webgpu|wgsl|validation/i.test(m.text()) && m.type() === 'warning') report.errors.push(m.text()); });
  await page.goto(benchUrl(PORT, recipe, undefined, QUALITY));
  await page.bringToFront();
  await page.addStyleTag({ content: HIDE_UI });
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__, null, { timeout: 180000 });
  await page.evaluate(() => {
    const device = window.__FLAME_CORE__.renderer.backend.device;
    window.__C67_GPU_ERRORS__ = [];
    device.addEventListener('uncapturederror', (event) => window.__C67_GPU_ERRORS__.push(String(event.error?.message ?? event.error)));
  });
  await page.evaluate(installClock, { camera, overrides: null, stepsPerFrame: 1 });
  return page;
}

const advance = (page, time) => page.evaluate((t) => Promise.race([
  window.__RECIPES__.advance(t),
  new Promise((_, reject) => setTimeout(() => reject(new Error('Avancement bloqué (240 s murales).')), 240000)),
]), time);

/** Through the façade only; the compiled spell (closures) stays in the page. */
const cast = (page, id, aim) => page.evaluate(({ id, aim }) => {
  const result = window.__FLAME_CORE__.castSpell(id, aim);
  const { spell, ...rest } = result;
  return { ...rest, anchor: spell ? [...spell.anchor] : null,
    flight: spell?.flight ? { launch: [...spell.flight.launch], impact: [...spell.flight.impact], steps: spell.flight.steps } : null };
}, { id, aim });

/** Explicit readback between steps (test only): heat statistics. */
const readScalars = (page) => page.evaluate(async () => {
  const core = window.__FLAME_CORE__, solver = core.solverForTools;
  const [nx, ny, nz] = solver.grid.dims, h = solver.grid.cellSize, min = solver.bounds.min;
  const stride = Math.ceil(nx * 8 / 256) * 256 / 2;
  const half = (n) => (n & 0x8000 ? -1 : 1) * ((n >> 10 & 31) === 0 ? (n & 1023) * 2 ** -24
    : (n >> 10 & 31) === 31 ? (n & 1023 ? NaN : Infinity) : (1 + (n & 1023) / 1024) * 2 ** ((n >> 10 & 31) - 15));
  let peakFuel = 0, peakHeat = 0, burning = 0, finite = true, top = 0, cx = 0, cz = 0;
  for (let z = 0; z < nz; z++) {
    const raw = await core.renderer.backend.copyTextureToBuffer(solver.scalars, 0, 0, nx, ny, z);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const fuel = half(raw[y * stride + x * 4]), heat = half(raw[y * stride + x * 4 + 1]);
      if (!Number.isFinite(fuel) || !Number.isFinite(heat)) finite = false;
      peakFuel = Math.max(peakFuel, fuel); peakHeat = Math.max(peakHeat, heat);
      if (heat > 0.25) {
        burning += 1;
        top = Math.max(top, min.y + (y + 0.5) * h);
        cx += min.x + (x + 0.5) * h; cz += min.z + (z + 0.5) * h;
      }
    }
  }
  const spells = window.__FLAME_CORE__.metrics?.spells ?? null;
  return { peakFuel, peakHeat, burning, finite, top, centroid: burning ? [cx / burning, cz / burning] : null,
    spells: spells && { active: spells.active, slots: spells.slots }, gpuErrors: [...window.__C67_GPU_ERRORS__],
    dispatchesPerStep: solver.dispatchesPerStep };
});

async function sample(page, scene, scenario, time, file) {
  await advance(page, time);
  const png = file ? await page.screenshot({ path: join(OUT, file), animations: 'allow' }) : null;
  const scalars = await readScalars(page);
  assert.ok(scalars.finite, `${scene} ${scenario} : valeur non finie à ${time} s`);
  assert.deepEqual(scalars.gpuErrors, [], `${scene} ${scenario} : erreur WebGPU`);
  const entry = { scene, scenario, time: +time.toFixed(4), file, bytes: png?.length ?? null, ...scalars };
  report.samples.push(entry);
  console.log(`[C67] ${scene} ${scenario} ${time.toFixed(2)} s : ${scalars.burning} cellules > 0,25, haut ${scalars.top.toFixed(2)} m, chaleur ${scalars.peakHeat.toFixed(2)}, combustible ${scalars.peakFuel.toFixed(2)}, sorts ${scalars.spells?.active ?? '—'}/${scalars.spells?.slots ?? '—'}`);
  await save();
  return entry;
}

async function checkObserver(page) {
  const observer = await page.evaluate(() => ({ hidden: window.__RECIPES__.hidden, error: window.__RECIPES__.error, blocked: window.__RECIPES__.blockedInputs }));
  assert.equal(observer.hidden, false, 'onglet masqué');
  assert.equal(observer.error, null, observer.error ?? '');
}

// Seconds after the cast for the screenshot.
const SHOT = { mur: 3, cercle: 2, tourbillon: 3, souffle: 1, etouffement: 2 };

const SCENES = {
  brasier: {
    camera: getPreset('brasier').camera, warm: 2, origin: getPreset('brasier').camera.position,
    points: { boule: [-0.2, 0.15, -0.2], mur: [0, 0, 0], cercle: [0, 0, 0], tourbillon: [0, 0, 0], souffle: [0, 0.4, 0], etouffement: [0, 0.6, 0] },
  },
  couloir: {
    camera: getPreset('couloir').camera, warm: 0.2, origin: getPreset('couloir').camera.position,
    points: { boule: [-1.4, 1.45, 0.1], mur: [-0.6, 1.2, -0.2], cercle: [-0.6, 1.2, -0.2], tourbillon: [-0.6, 1.2, -0.2], souffle: [-1.4, 1.4, -0.2], etouffement: [-0.6, 0.35, -0.2] },
  },
};

async function play(context, scene) {
  const setup = SCENES[scene];
  if (scene === 'brasier') {
    const page = await openBench(context, scene, setup.camera);
    report.engine = await page.evaluate(() => window.__FLAME_CORE__.engineId);
    assert.equal(report.engine, 'tsl');
    for (const t of [2, 2.5, 3, 4, 5, 7, 9]) await sample(page, scene, 'temoin', t, t === 4 ? 'brasier-temoin-4s.png' : null);
    await checkObserver(page); await page.close();
  }
  for (const { id } of SPELLS) {
    const page = await openBench(context, scene, setup.camera);
    if (setup.warm > 0) await sample(page, scene, id, setup.warm, null);
    const aim = { origin: setup.origin, point: setup.points[id] };
    let prior = null;
    if (scene === 'couloir' && id === 'etouffement') {
      // An empty scene has nothing to smother: a wall of flames first, smothered after 2 s.
      prior = await cast(page, 'mur', { origin: setup.origin, point: setup.points.mur });
      assert.equal(prior.ok, true, prior.message);
      report.casts.push({ scene, id: 'mur', before: 'etouffement', aim: { origin: setup.origin, point: setup.points.mur }, ...prior });
      await sample(page, scene, id, setup.warm + 2, null);
    }
    const start = setup.warm + (prior ? 2 : 0);
    const result = await cast(page, id, aim);
    report.casts.push({ scene, id, aim, time: start, ...result });
    assert.equal(result.ok, true, `${scene} ${id} refusé : ${result.message}`);
    // Refusals at the same step change nothing: the same spell again (cooldown), and on the
    // Brasier a five-slot spell next to a five-slot one (slots).
    const again = await cast(page, id, aim);
    assert.deepEqual([again.ok, again.reason], [false, 'recharge'], again.message);
    report.refusals = [...(report.refusals ?? []), { scene, id, reason: again.reason, message: again.message }];
    if (scene === 'brasier' && result.slots === 5) {
      const other = await cast(page, id === 'souffle' ? 'tourbillon' : 'souffle', aim);
      assert.deepEqual([other.ok, other.reason], [false, 'places'], other.message);
      report.refusals.push({ scene, id: id === 'souffle' ? 'tourbillon' : 'souffle', with: id, reason: other.reason, message: other.message });
    }
    const flight = result.flight ? result.flight.steps * DT : 0;
    const shotAt = id === 'boule' ? flight + 0.1 : SHOT[id];
    const end = result.steps * DT;
    // Whole steps only: the fixed clock stops on a step, never between two.
    const steps = (t) => Math.round(t / DT);
    const startStep = steps(start), shotStep = steps(shotAt);
    const offsets = [...new Set([0.25, 0.5, 1, shotAt, end / 2, end, end + 1].filter((t) => t <= end + 1).map(steps))].sort((a, b) => a - b);
    for (const k of offsets) await sample(page, scene, id, (startStep + k) * DT, k === shotStep ? `${scene}-${id}.png` : null);
    await checkObserver(page);
    if (scene === 'couloir' && id === 'etouffement') {
      report.reset = await page.evaluate(() => {
        const core = window.__FLAME_CORE__;
        core.resetSimulation();
        const state = core.metrics?.spells ?? null;
        const next = core.castSpell('boule', { origin: [-2.4, 1.5, -0.2], point: [-1.4, 1.45, 0.1] });
        core.dispose(); core.dispose();
        return { activeAfterReset: state?.casts.filter((c) => c.id !== null && c.endStep > 0).length ?? null, castAfterReset: next.ok };
      });
    }
    await page.close();
  }
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: false,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] });
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  for (const scene of ['brasier', 'couloir']) if (!ONLY || ONLY === scene) await play(context, scene);
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (error) {
  report.pass = false;
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  report.host.uptimeAfter = execFileSync('uptime', { encoding: 'utf8' }).trim();
  await save();
  await browser?.close();
  release();
}
console.log(`[C67] ${report.pass ? 'PASS' : 'ÉCHEC'} ${report.failure ?? ''}`);
