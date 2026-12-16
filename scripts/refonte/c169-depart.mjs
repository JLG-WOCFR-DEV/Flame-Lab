// C169.0: freeze the studio's starting point before any interface change.
// Headless Chrome on the real GPU, profile Équilibré, controlled clock: every
// animation frame is released by this script and receives a timestamp exactly
// 1/60 s after the previous one. Pointer and keyboard actions happen between
// frames, at a known frame number. Nothing in src/ changes for this témoin.
//
// Usage (server started with Portly first):
//   node scripts/refonte/c169-depart.mjs --port 5767 [--out artifacts/refonte/C169/depart] [--only bois-face,...]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: args } = parseArgs({ options: {
  port: { type: 'string', default: '5767' },
  out: { type: 'string', default: 'artifacts/refonte/C169/depart' },
  only: { type: 'string' },
} });
const BASE = `http://127.0.0.1:${args.port}/`;
const OUT = resolve(args.out);
const FPS = 60;
const SETTLE_FRAMES = 3 * FPS;

const desktop = { width: 1440, height: 900, deviceScaleFactor: 1, isMobile: false, hasTouch: false };
const mobile = { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
// Bois: the recipe camera is already three-quarter (≈ 38° off the axis); « face » keeps its distance and height on the axis.
const front = (pose) => {
  const [x, y, z] = pose.position, [tx, , tz] = pose.target;
  return { ...pose, position: [tx, y, tz + Math.hypot(x - tx, z - tz)] };
};
const RUNS = [
  { id: 'bois-face', preset: 'bois', view: front, device: desktop, holds: [1, 5] },
  { id: 'bois-trois-quarts', preset: 'bois', view: null, device: desktop, holds: [1, 5] },
  { id: 'bois-face-mobile', preset: 'bois', view: front, device: mobile, holds: [1] },
  { id: 'brasier', preset: 'brasier', view: null, device: desktop, holds: [1, 5] },
  { id: 'bougie', preset: 'bougie', view: null, device: desktop, holds: [1, 5] },
].filter((run) => !args.only || args.only.split(',').includes(run.id));

/** Page side: gate requestAnimationFrame behind a frame budget and log the core's state. */
function installGate() {
  localStorage.setItem('flame-lab:render-profile:v1', 'balanced');
  const native = window.requestAnimationFrame.bind(window);
  const queue = [];
  const gate = window.__C169__ = { budget: 0, frames: 0, clock: 0, toolInputs: [], errors: [] };
  window.requestAnimationFrame = (callback) => { queue.push(callback); return queue.length; };
  window.cancelAnimationFrame = () => {};
  const pump = (wall) => {
    // A released frame counts even when nothing asked for it (loading, pauses of the loop).
    if (gate.budget > 0) {
      gate.clock = gate.clock ? gate.clock + 1000 / 60 : wall;
      const batch = queue.splice(0);
      for (const callback of batch) { try { callback(gate.clock); } catch (error) { gate.errors.push(String(error)); } }
      gate.budget -= 1;
      gate.frames += 1;
    }
    native(pump);
  };
  native(pump);
}

/** Page side: projected CSS position of world points with the live camera (framing offset included). */
function project(points) {
  const core = window.__FLAME_CORE__, camera = core.camera;
  camera.updateMatrixWorld();
  const rect = core.renderer.domElement.getBoundingClientRect();
  const v = camera.matrixWorldInverse.elements, p = camera.projectionMatrix.elements;
  const mul = (m, [x, y, z, w]) => [m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    m[2] * x + m[6] * y + m[10] * z + m[14] * w, m[3] * x + m[7] * y + m[11] * z + m[15] * w];
  return points.map((point) => {
    const c = mul(p, mul(v, [...point, 1]));
    return [rect.left + (c[0] / c[3] + 1) / 2 * rect.width, rect.top + (1 - c[1] / c[3]) / 2 * rect.height].map((n) => +n.toFixed(3));
  });
}

/** Page side: everything needed to restore the moment. */
function snapshot() {
  const core = window.__FLAME_CORE__, canvas = core.renderer.domElement, rect = canvas.getBoundingClientRect();
  const storage = Object.fromEntries(Object.keys(localStorage).sort().map((key) => [key, localStorage.getItem(key)]));
  const open = [...document.querySelectorAll('[aria-expanded="true"]')].map((el) => el.getAttribute('aria-label') || el.textContent.trim().slice(0, 40));
  const pressed = [...document.querySelectorAll('.tool-dock [aria-pressed="true"], .extra-tools [aria-pressed="true"]')].map((el) => el.textContent.trim());
  return {
    frame: window.__C169__.frames, simulationTime: +core.solverForTools.simulationTime.toFixed(5),
    preset: core.presetId ?? core.preset?.id, tier: core.solverForTools.grid.tier, renderProfile: core.renderProfile ?? null,
    camera: core.getCameraPose(), framingOffset: core.camera.view?.enabled ? +(core.camera.view.offsetY / core.camera.view.fullHeight).toFixed(5) : 0,
    canvas: { css: [rect.width, rect.height], cssOrigin: [rect.left, rect.top], physical: [canvas.width, canvas.height] },
    devicePixelRatio: window.devicePixelRatio, rendererPixelRatio: core.renderer.getPixelRatio(),
    viewport: [window.innerWidth, window.innerHeight], paused: core.isPaused,
    bottomBar: (() => { const b = document.querySelector('.studio-bottom')?.getBoundingClientRect(); return b && [b.top, b.height]; })(),
    inspectorOpen: !document.getElementById('simple-settings')?.hidden, open, pressed,
    activity: core.metrics?.activity ?? null, storage,
  };
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const report = { lot: 'C169.0', base: BASE, browser: browser.version(), host: { platform: os.platform(), release: os.release(), cpus: os.cpus().length, load: os.loadavg() },
  date: new Date().toISOString(), clock: '1/60 s par image, images libérées par le script', runs: [] };
await mkdir(OUT, { recursive: true });

for (const run of RUNS) {
  const dir = join(OUT, run.id);
  await mkdir(dir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: run.device.width, height: run.device.height }, deviceScaleFactor: run.device.deviceScaleFactor,
    isMobile: run.device.isMobile, hasTouch: run.device.hasTouch, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text().slice(0, 300)); });
  await page.addInitScript(installGate);
  const entry = { id: run.id, preset: run.preset, device: run.device, url: `${BASE}?preset=${run.preset}&tier=M`, actions: [], states: {}, landmarks: {}, holds: [] };
  const frames = async (n) => {
    await page.evaluate((n) => { window.__C169__.budget += n; }, n);
    await page.waitForFunction(() => window.__C169__.budget === 0, null, { polling: 5 });
  };
  const act = async (name, fn) => {
    const at = await page.evaluate(() => ({ frame: window.__C169__.frames, simulationTime: +window.__FLAME_CORE__.solverForTools.simulationTime.toFixed(5) }));
    entry.actions.push({ name, ...at });
    await fn();
  };
  const state = async (name, shot = true) => {
    entry.states[name] = { ...await page.evaluate(snapshot), landmarksCss: await page.evaluate(project, landmarks) };
    if (shot) await page.screenshot({ path: join(dir, `${name}.png`) });
  };
  /** Landmark positions on every frame of a UI change; frame 0 is just before it. */
  const trace = async (name, points, change, count = 20) => {
    const rows = [await page.evaluate(project, points)];
    await change();
    for (let i = 0; i < count; i++) { await frames(1); rows.push(await page.evaluate(project, points)); }
    const drift = rows.map((row) => Math.max(...row.map(([x, y], k) => Math.hypot(x - rows[0][k][0], y - rows[0][k][1]))));
    entry.landmarks[name] = { points, rows, maxDriftPx: +Math.max(...drift).toFixed(3), driftByFrame: drift.map((d) => +d.toFixed(3)) };
  };

  await page.goto(entry.url);
  await frames(1);
  // The studio warms up on its own frames; release them until it is ready.
  for (let i = 0; i < 600 && !(await page.evaluate(() => document.querySelector('.studio')?.dataset.phase === 'ready')); i++) await frames(5);
  assert.equal(await page.evaluate(() => document.querySelector('.studio')?.dataset.phase), 'ready', `${run.id}: studio prêt`);
  await page.evaluate(() => {
    const core = window.__FLAME_CORE__, set = core.setToolInput.bind(core);
    core.setToolInput = (input) => { window.__C169__.toolInputs.push({ frame: window.__C169__.frames, simulationTime: core.solverForTools.simulationTime, input: input && structuredClone(input) }); return set(input); };
  });
  const recipe = await page.evaluate(() => ({ camera: window.__FLAME_CORE__.getCameraPose(), solids: window.__FLAME_CORE__.preset.solids, brushes: window.__FLAME_CORE__.preset.brushes.map((b) => ({ id: b.id, kind: b.kind, a: b.a, b: b.b, radius: b.radius })), worldHeight: window.__FLAME_CORE__.preset.worldHeight }));
  entry.recipeCamera = recipe.camera;
  // Three landmarks on the wood: top of each log's ends or middle; without three solids, fuel brushes then floor points.
  const top = (s, t) => s.a.map((v, i) => v + (s.b[i] - v) * t).map((v, i) => i === 1 ? v + s.radius : v);
  const fuel = recipe.brushes.filter((b) => b.kind === 'fuel');
  const landmarks = recipe.solids.length >= 3 ? [top(recipe.solids[0], 0.1), top(recipe.solids[1], 0.9), top(recipe.solids[2], 0.5)]
    : [...fuel.slice(0, 3).map((b) => b.a), ...[[-0.25, 0, 0.1], [0.25, 0, 0.1], [0, 0, -0.25]].map((p) => p.map((v) => v * recipe.worldHeight))].slice(0, 3);
  entry.landmarkSource = recipe.solids.length >= 3 ? 'solides (bûches)' : fuel.length >= 3 ? 'pinceaux de combustible' : `${fuel.length} pinceau(x) de combustible + points du sol`;
  // Aim point: the first log's middle top, or the first fuel brush.
  const aim = recipe.solids.length ? top(recipe.solids[0], 0.5) : fuel[0]?.a ?? [0, 0, 0];

  const pose = run.view ? run.view(recipe.camera) : recipe.camera;
  await act('pose caméra et remise à zéro', async () => page.evaluate((pose) => { const core = window.__FLAME_CORE__; core.setCameraPose(pose); core.resetSimulation(); }, pose));
  await frames(SETTLE_FRAMES);
  await state('01-repos');

  const effects = page.locator('button[aria-controls="extra-tools"]');
  await trace('ouverture-effets', landmarks, () => act('ouvrir Effets', () => effects.click()));
  await state('02-effets');
  await act('fermer Effets (Échap)', () => page.keyboard.press('Escape'));
  await frames(2);
  const water = page.locator('.tool-dock').getByRole('button', { name: /Arrosoir/ });
  await trace('selection-eau-inspecteur', landmarks, () => act('choisir Arrosoir', () => water.click()));
  await state('03-eau-selectionnee');
  await trace('fermeture-inspecteur', landmarks, () => act('fermer l’inspecteur (Échap)', () => page.keyboard.press('Escape')));
  await state('04-inspecteur-ferme');

  const cdp = run.device.hasTouch ? await context.newCDPSession(page) : null;
  for (const seconds of run.holds) {
    const name = `appui-${seconds}s`;
    await act(`${name} : remise à zéro`, () => page.evaluate(() => window.__FLAME_CORE__.resetSimulation()));
    await frames(SETTLE_FRAMES);
    const [[x, y]] = await page.evaluate(project, [aim]);
    const hold = { seconds, aimWorld: aim, aimCss: [x, y] };
    await act(`${name} : appui en (${x.toFixed(1)}, ${y.toFixed(1)})`, async () => {
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
      else { await page.mouse.move(x, y); await page.mouse.down(); }
    });
    // Landmarks on every frame from the press to 5 s after the release: notices may move the image.
    const path = [await page.evaluate(project, landmarks)];
    const step = async (n) => { for (let i = 0; i < n; i++) { await frames(1); path.push(await page.evaluate(project, landmarks)); } };
    await step(1);
    await state(`${name}-a-appui`);
    await step(seconds * FPS - 1);
    await state(`${name}-b-avant-relachement`);
    await act(`${name} : relâchement`, async () => {
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.mouse.up();
    });
    await step(FPS);
    await state(`${name}-c-relache-plus-1s`);
    await step(4 * FPS);
    await state(`${name}-d-relache-plus-5s`);
    const drift = path.map((row) => Math.max(...row.map(([x, y], k) => Math.hypot(x - path[0][k][0], y - path[0][k][1]))));
    hold.landmarks = { maxDriftPx: +Math.max(...drift).toFixed(3), firstMoveFrame: drift.findIndex((d) => d > 1), driftEvery10Frames: drift.filter((_, i) => i % 10 === 0).map((d) => +d.toFixed(2)) };
    hold.toolInputs = await page.evaluate(() => window.__C169__.toolInputs.splice(0));
    hold.firstActive = hold.toolInputs.find((t) => t.input?.active) ?? null;
    hold.released = hold.toolInputs.findLast((t) => t.input === null || t.input?.active === false) ?? null;
    entry.holds.push(hold);
  }
  entry.gateErrors = await page.evaluate(() => window.__C169__.errors);
  entry.errors = [...new Set(errors)];
  report.runs.push(entry);
  console.log(run.id, JSON.stringify({ ready: true, landmarks: Object.fromEntries(Object.entries(entry.landmarks).map(([k, v]) => [k, v.maxDriftPx])),
    holds: entry.holds.map((h) => ({ s: h.seconds, aimed: Boolean(h.firstActive), point: h.firstActive?.input?.point?.map((v) => +v.toFixed(3)), driftPx: h.landmarks.maxDriftPx, firstMoveFrame: h.landmarks.firstMoveFrame })),
    framing: entry.states['01-repos'].framingOffset, canvas: entry.states['01-repos'].canvas, errors: entry.errors.length }));
  await context.close();
}
await browser.close();
await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`[C169.0] ${report.runs.length} parcours, rapport ${join(OUT, 'report.json')}`);
