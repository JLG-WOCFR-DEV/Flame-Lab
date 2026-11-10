/**
 * C66 browser checks of the carried flamethrower in the corridor (visible tab,
 * WebGPU, grid M, TSL).
 *
 *   --part play    Bench core.html?preset=couloir, one fresh page per scenario,
 *                  fixed steps (scripts/recipes/capture.mjs installClock), the
 *                  view and the tool driven through the public façade only:
 *                    veilleuse  pilot alone, trigger released, 3 s
 *                    gaz-froid  pilot out, trigger held, 3 s
 *                    portee     straight jet down the corridor, 4 s held
 *                    balayage   jet held 10 s while turning left and right
 *                    paroi      jet against the side wall 3 s, then cut 2 s
 *                  Screenshots and explicit scalar readbacks between steps,
 *                  outside the frame loop (test only): peak fuel/heat, burning
 *                  cells (heat > 0.25), reach of the burning cells along the
 *                  aim, heat inside the wall, finiteness. WebGPU errors from the
 *                  console, page errors and the device's uncapturederror.
 *   --part tune    Straight jet only, for candidate exit speeds and burn rates
 *                  (the speed is written into the session's jet slot, test only):
 *                  reach of the burning cells after 2 and 3 s held.
 *   --part studio  Studio index.html: choose « Couloir », check the dock, the
 *                  gauge and the keyboard (Space, V, Z), screenshots at 1280 px
 *                  and 375 px. No scalar readback.
 *
 * Reach is a cell statistic of the visual heat field (grid M only), not a
 * flame length measurement; nothing here qualifies a look, a cadence or a
 * physical behaviour. All effects are visual.
 *
 * Usage: npm run couloir:browser -- --part play|studio [--port 5386] [--out dir]
 * Requires the Portly server "Flame C66/recipes" (scripts/recipes/serve.mjs).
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
import { CARRIED } from '../../src/core/tools.ts';

const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 ? process.argv[index + 1] : fallback;
};
const PART = arg('part', 'play');
const PORT = Number(arg('port', '5386'));
const OUT = arg('out', `artifacts/refonte/C66/${PART}`);
const DT = 1 / 60;
const preset = getPreset('couloir');
assert.ok(['play', 'studio', 'tune'].includes(PART), `partie inconnue : ${PART}`);

await mkdir(OUT, { recursive: true });
let release;
while (!release) {
  try { release = await acquireCampaignLock(`couloir C66 ${PART}`); }
  catch (error) { console.log(error.message); await new Promise((r) => setTimeout(r, 15000)); }
}
const report = {
  part: PART, startedAt: new Date().toISOString(), port: PORT, quality: QUALITY, tier: 'M', dt: DT, carried: CARRIED,
  host: { platform: os.platform(), release: os.release(), cpu: os.cpus()[0].model, sharedMachine: true,
    uptimeBefore: execFileSync('uptime', { encoding: 'utf8' }).trim() },
  errors: [],
};
const save = () => writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
let browser;

const HOLD = { tool: 'porte', active: true, point: [0, 1.5, 0], cameraForward: [1, 0, 0] };
const REST = { ...HOLD, active: false };

async function openBench(context, camera) {
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error' || /webgpu|wgsl|validation/i.test(m.text()) && m.type() === 'warning') report.errors.push(m.text()); });
  await page.goto(benchUrl(PORT, 'couloir', undefined, QUALITY));
  await page.bringToFront();
  await page.addStyleTag({ content: HIDE_UI });
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__, null, { timeout: 120000 });
  await page.evaluate(() => {
    const device = window.__FLAME_CORE__.renderer.backend.device;
    window.__C66_GPU_ERRORS__ = [];
    device.addEventListener('uncapturederror', (event) => window.__C66_GPU_ERRORS__.push(String(event.error?.message ?? event.error)));
  });
  await page.evaluate(installClock, { camera, overrides: null, stepsPerFrame: 1 });
  await page.evaluate(() => {
    window.__FLAME_CORE__.onMetrics((metrics) => {
      const c = metrics.carried;
      window.__C66__ = c && { tank: c.tank, level: c.level, dry: c.dry, pilot: c.pilot, blocked: c.blocked, firing: c.firing,
        fuelRate: c.fuelRate, nozzle: [...c.nozzle], aim: [...c.aim], jet: metrics.activity.jet, simulationTime: metrics.simulationTime };
    });
  });
  return page;
}

const advance = (page, time) => page.evaluate((t) => Promise.race([
  window.__RECIPES__.advance(t),
  new Promise((_, reject) => setTimeout(() => reject(new Error('Avancement bloqué (180 s murales).')), 180000)),
]), time);

const drive = (page, { tool, view, pilot }) => page.evaluate(({ tool, view, pilot }) => {
  const core = window.__FLAME_CORE__;
  if (pilot !== undefined) core.setCarriedPilot(pilot);
  if (view !== undefined) core.setFirstPersonInput(view);
  if (tool !== undefined) core.setToolInput(tool);
}, { tool, view, pilot });

/** Explicit readback between steps (test only): heat statistics in world space. */
const readScalars = (page, wallZ) => page.evaluate(async ({ wallZ }) => {
  const core = window.__FLAME_CORE__, solver = core.solverForTools;
  const [nx, ny, nz] = solver.grid.dims, h = solver.grid.cellSize, min = solver.bounds.min;
  const stride = Math.ceil(nx * 8 / 256) * 256 / 2;
  const half = (n) => (n & 0x8000 ? -1 : 1) * ((n >> 10 & 31) === 0 ? (n & 1023) * 2 ** -24
    : (n >> 10 & 31) === 31 ? (n & 1023 ? NaN : Infinity) : (1 + (n & 1023) / 1024) * 2 ** ((n >> 10 & 31) - 15));
  const carried = window.__C66__;
  const nozzle = carried?.nozzle ?? [0, 0, 0], aim = carried?.aim ?? [1, 0, 0];
  let peakFuel = 0, peakHeat = 0, burning = 0, finite = true, reach = 0, wallHeat = 0, wallBurning = 0;
  const reaches = [];
  for (let z = 0; z < nz; z++) {
    const raw = await core.renderer.backend.copyTextureToBuffer(solver.scalars, 0, 0, nx, ny, z);
    const wz = min.z + (z + 0.5) * h;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const fuel = half(raw[y * stride + x * 4]), heat = half(raw[y * stride + x * 4 + 1]);
      if (!Number.isFinite(fuel) || !Number.isFinite(heat)) finite = false;
      peakFuel = Math.max(peakFuel, fuel); peakHeat = Math.max(peakHeat, heat);
      if (Math.abs(wz) > wallZ) { wallHeat = Math.max(wallHeat, heat); if (heat > 0.25) wallBurning += 1; }
      if (heat > 0.25) {
        burning += 1;
        const wx = min.x + (x + 0.5) * h, wy = min.y + (y + 0.5) * h;
        const t = (wx - nozzle[0]) * aim[0] + (wy - nozzle[1]) * aim[1] + (wz - nozzle[2]) * aim[2];
        reaches.push(t); reach = Math.max(reach, t);
      }
    }
  }
  reaches.sort((a, b) => a - b);
  return { peakFuel, peakHeat, burning, finite, reach, reach95: reaches.length ? reaches[Math.floor(0.95 * (reaches.length - 1))] : 0,
    wallHeat, wallBurning, carried, gpuErrors: [...window.__C66_GPU_ERRORS__],
    dispatchesPerStep: core.solverForTools.dispatchesPerStep };
}, { wallZ });

async function checkObserver(page) {
  const observer = await page.evaluate(() => ({ hidden: window.__RECIPES__.hidden, error: window.__RECIPES__.error, blocked: window.__RECIPES__.blockedInputs }));
  assert.equal(observer.hidden, false, 'onglet masqué');
  assert.equal(observer.error, null, observer.error ?? '');
  return observer;
}

async function sample(page, scenario, time, file) {
  await advance(page, time);
  const png = file ? await page.screenshot({ path: join(OUT, file), animations: 'allow' }) : null;
  const scalars = await readScalars(page, 1.22);
  assert.ok(scalars.finite, `${scenario} : valeur non finie à ${time} s`);
  assert.deepEqual(scalars.gpuErrors, [], `${scenario} : erreur WebGPU`);
  const entry = { scenario, time, file, bytes: png?.length ?? null, ...scalars };
  report.samples.push(entry);
  console.log(`[C66] ${scenario} ${time} s : chaleur ${scalars.peakHeat.toFixed(2)}, combustible ${scalars.peakFuel.toFixed(2)}, ${scalars.burning} cellules, portée ${scalars.reach.toFixed(2)} m (95 % ${scalars.reach95.toFixed(2)}), réservoir ${scalars.carried?.tank.toFixed(3)}`);
  await save();
  return entry;
}

const STILL = { yaw: 0, pitch: 0, move: 0, turn: 0, tilt: 0 };
// Straight down the corridor, the jet axis through the middle of the doorway (z = −0.2).
const STRAIGHT = { position: [-2.6, 1.5, -0.4], target: [-1.6, 1.5, -0.4], fov: 70 };

async function play(context) {
  report.samples = [];
  const corridor = preset.camera;

  // Pilot alone: tool held, trigger released.
  let page = await openBench(context, corridor);
  report.engine = await page.evaluate(() => window.__FLAME_CORE__.engineId);
  assert.equal(report.engine, 'tsl');
  await drive(page, { tool: REST, view: STILL, pilot: true });
  for (const t of [1, 3]) await sample(page, 'veilleuse', t, t === 3 ? 'veilleuse-seule.png' : null);
  await checkObserver(page); await page.close();

  // Cold gas: pilot out, trigger held.
  page = await openBench(context, corridor);
  await drive(page, { tool: HOLD, view: STILL, pilot: false });
  for (const t of [1, 3]) await sample(page, 'gaz-froid', t, t === 3 ? 'gaz-sans-veilleuse.png' : null);
  await checkObserver(page); await page.close();

  // Straight jet down the corridor, through the doorway region.
  page = await openBench(context, STRAIGHT);
  await drive(page, { tool: HOLD, view: STILL, pilot: true });
  for (const t of [0.5, 1, 2, 3, 4]) await sample(page, 'portee', t, t === 2 || t === 4 ? `jet-droit-${t}s.png` : null);
  await checkObserver(page); await page.close();

  // Held 10 s while sweeping: turn right 0.5 s, then alternate every second (±0.8 rad).
  page = await openBench(context, corridor);
  await drive(page, { tool: HOLD, view: { ...STILL, turn: 1 }, pilot: true });
  const switches = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5];
  const events = [...new Set([...switches, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])].sort((x, y) => x - y);
  const shots = new Set([2, 5, 8, 10]);
  let sign = 1;
  for (const t of events) {
    if (Number.isInteger(t)) await sample(page, 'balayage', t, shots.has(t) ? `jet-tenu-${t}s.png` : null);
    else await advance(page, t);
    if (switches.includes(t)) { sign = -sign; await drive(page, { view: { ...STILL, turn: sign } }); }
  }
  await drive(page, { view: STILL });
  await checkObserver(page); await page.close();

  // Against the side wall (inner face z = 1.2) from 1.4 m, then cut.
  page = await openBench(context, { position: [-1.6, 1.5, -0.2], target: [-1.6, 1.45, 0.8], fov: 70 });
  await drive(page, { tool: HOLD, view: STILL, pilot: true });
  for (const t of [1, 2, 3]) await sample(page, 'paroi', t, t === 3 ? 'jet-contre-paroi.png' : null);
  await drive(page, { tool: REST });
  for (const t of [3.5, 4, 5]) await sample(page, 'coupe', t, t === 5 ? 'jet-coupe-2s.png' : null);
  await checkObserver(page);
  // Reset restores a full tank; dispose twice.
  report.reset = await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    core.resetSimulation();
    const tank = window.__FLAME_CORE__.carried?.state?.tank ?? null;
    core.dispose(); core.dispose();
    return { tankAfterReset: tank };
  });
  await page.close();

  const by = (name) => report.samples.filter((s) => s.scenario === name);
  report.summary = {
    veilleuse: { peakHeat: by('veilleuse').at(-1).peakHeat, burning: by('veilleuse').at(-1).burning, peakFuel: by('veilleuse').at(-1).peakFuel },
    gazFroid: { peakHeat: Math.max(...by('gaz-froid').map((s) => s.peakHeat)), burning: Math.max(...by('gaz-froid').map((s) => s.burning)), peakFuel: by('gaz-froid').at(-1).peakFuel },
    portee: { reach: Math.max(...by('portee').map((s) => s.reach)), reach95: by('portee').at(-1).reach95, burning: by('portee').at(-1).burning },
    balayage: { minBurning: Math.min(...by('balayage').map((s) => s.burning)), tankEnd: by('balayage').at(-1).carried?.tank, firingEnd: by('balayage').at(-1).carried?.firing },
    paroi: { wallHeat: Math.max(...by('paroi').map((s) => s.wallHeat)), wallBurning: Math.max(...by('paroi').map((s) => s.wallBurning)), burning: by('paroi').at(-1).burning },
    coupe: { burningAfter2s: by('coupe').at(-1).burning, peakHeatAfter2s: by('coupe').at(-1).peakHeat },
  };
}

async function tune(context) {
  report.samples = [];
  report.candidates = [];
  const candidates = JSON.parse(arg('candidates', '[[15,12],[18,12],[18,9],[15,8],[18,6]]'));
  for (const [speed, burnRate, flow = null] of candidates) {
    const page = await openBench(context, STRAIGHT);
    await page.evaluate(({ speed, burnRate, flow }) => {
      const core = window.__FLAME_CORE__;
      core.carried.jet.speed = speed; // test only: the session's own slot
      core.setCombustion({ burnRate });
      if (flow) core.setFlow(flow);
    }, { speed, burnRate, flow });
    await drive(page, { tool: HOLD, view: STILL, pilot: true });
    const name = `tune-${speed}-${burnRate}${flow ? `-${Object.entries(flow).map(([k, v]) => `${k}${v}`).join('-')}` : ''}`;
    const a = await sample(page, name, 2, null);
    const b = await sample(page, name, 3, `${name}-3s.png`);
    report.candidates.push({ speed, burnRate, flow, reach2: a.reach, reach3: b.reach, reach95: b.reach95, burning: b.burning });
    await checkObserver(page); await page.close();
  }
}

async function studio(context) {
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${PORT}/index.html`);
  await page.bringToFront();
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 180000 });
  await page.getByRole('button', { name: /^Couloir/ }).click();
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && window.__FLAME_CORE__?.presetId === 'couloir', null, { timeout: 180000 });
  const dock = page.getByRole('group', { name: 'Outils visuels' });
  report.studio = {
    carriedPressed: await dock.getByRole('button', { name: /Lance porté/ }).getAttribute('aria-pressed'),
    lookLabel: await dock.getByRole('button', { name: /Regard/ }).count(),
    meter: await page.getByRole('meter', { name: 'Réservoir visuel' }).getAttribute('aria-valuenow'),
  };
  await page.locator('#flame-viewport').focus();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(OUT, 'studio-veilleuse.png') });
  await page.keyboard.down('Space');
  await page.waitForTimeout(3000);
  report.studio.firing = await page.evaluate(() => window.__FLAME_CORE__.carried?.state?.firing ?? null);
  await page.screenshot({ path: join(OUT, 'studio-jet.png') });
  await page.keyboard.up('Space');
  await page.waitForTimeout(400);
  report.studio.meterAfter = await page.getByRole('meter', { name: 'Réservoir visuel' }).getAttribute('aria-valuenow');
  const before = await page.evaluate(() => window.__FLAME_CORE__.getCameraPose().position);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1000);
  await page.keyboard.up('KeyW');
  report.studio.walked = await page.evaluate((p) => {
    const q = window.__FLAME_CORE__.getCameraPose().position;
    return Math.hypot(q[0] - p[0], q[2] - p[2]);
  }, before);
  await page.keyboard.press('KeyV');
  await page.waitForTimeout(300);
  report.studio.pilotAfterV = await page.evaluate(() => window.__FLAME_CORE__.carriedPilot);
  report.studio.status = await page.locator('.carried-gauge-status').textContent();
  await page.keyboard.press('KeyV');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(1500);
  report.studio.narrowOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth
    || [...document.querySelectorAll('.carried-gauge, .tool-dock')].some((el) => el.getBoundingClientRect().right > innerWidth + 0.5 || el.getBoundingClientRect().left < -0.5));
  await page.screenshot({ path: join(OUT, 'studio-375.png') });
  await page.close();
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: false,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] });
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  if (PART === 'play') await play(context);
  else if (PART === 'tune') await tune(context);
  else await studio(context);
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
console.log(`[C66 ${PART}] ${report.pass ? 'PASS' : 'ÉCHEC'} ${report.failure ?? ''}`);
