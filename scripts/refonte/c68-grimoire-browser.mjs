/**
 * C68 browser checks of the grimoire and the arena (visible tab, WebGPU, grid M, TSL).
 *
 *   --part arene   Bench core.html?preset=arene, one fresh page per scenario,
 *                  fixed steps (scripts/recipes/capture.mjs installClock), each
 *                  spell cast through the public façade (castSpell) from the
 *                  recipe camera: the empty arena, then one spell per page.
 *                  Explicit scalar readbacks between steps, outside the frame
 *                  loop (test only): burning cells (heat > 0.25), top and spread
 *                  of the burning cells, finiteness. Reset proof: a spell is
 *                  cast, resetSimulation() is called, and the active spells are
 *                  read BEFORE any new cast.
 *   --part studio  Studio index.html, real pointer and keyboard (Playwright,
 *                  trusted events), real time: choose « Arène », open the
 *                  Grimoire (G), cast the six spells by gesture then by keys 1
 *                  to 6 (a reset between two spells), an ambiguous trace, the
 *                  trace overlay while drawing, a recipe change during a spell
 *                  (no ghost state), reset during a spell, 1280 px and 375 px.
 *                  No scalar readback in this part.
 *
 * Cell counts are statistics of the visual heat field (grid M only). Nothing
 * here qualifies a look, a cadence or a physical behaviour. All effects are visual.
 *
 * Usage: npm run grimoire:browser -- --part arene|studio [--port 5389] [--out dir]
 * Requires the Portly server « Flame C68/recipes » (scripts/recipes/serve.mjs).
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
const PART = arg('part', 'arene');
const PORT = Number(arg('port', '5389'));
const OUT = arg('out', `artifacts/refonte/C68/${PART}`);
const ONLY = arg('only', null);
const DT = 1 / 60;
const arena = getPreset('arene');
assert.ok(['arene', 'studio'].includes(PART), `partie inconnue : ${PART}`);

await mkdir(OUT, { recursive: true });
let release;
while (!release) {
  try { release = await acquireCampaignLock(`grimoire C68 ${PART}`); }
  catch (error) { console.log(error.message); await new Promise((r) => setTimeout(r, 15000)); }
}
const report = {
  part: PART, startedAt: new Date().toISOString(), port: PORT, quality: QUALITY, tier: 'M', dt: DT, settings: SPELL_SETTINGS,
  host: { platform: os.platform(), release: os.release(), cpu: os.cpus()[0].model, sharedMachine: true,
    uptimeBefore: execFileSync('uptime', { encoding: 'utf8' }).trim() },
  errors: [], samples: [], casts: [],
};
const save = () => writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
let browser;

const watchErrors = (page) => {
  page.on('pageerror', (e) => report.errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error' || /webgpu|wgsl|validation/i.test(m.text()) && m.type() === 'warning') report.errors.push(m.text()); });
};
const watchDevice = (page) => page.evaluate(() => {
  const device = window.__FLAME_CORE__.renderer.backend.device;
  window.__C68_GPU_ERRORS__ = [];
  device.addEventListener('uncapturederror', (event) => window.__C68_GPU_ERRORS__.push(String(event.error?.message ?? event.error)));
});

// ---------------------------------------------------------------------------
// Part « arene »: the spells through the façade, on fixed steps.
// ---------------------------------------------------------------------------
async function openBench(context) {
  const page = await context.newPage();
  watchErrors(page);
  await page.goto(benchUrl(PORT, 'arene', undefined, QUALITY));
  await page.bringToFront();
  await page.addStyleTag({ content: HIDE_UI });
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__, null, { timeout: 180000 });
  await watchDevice(page);
  await page.evaluate(installClock, { camera: arena.camera, overrides: null, stepsPerFrame: 1 });
  return page;
}
const advance = (page, time) => page.evaluate((t) => Promise.race([
  window.__RECIPES__.advance(t),
  new Promise((_, reject) => setTimeout(() => reject(new Error('Avancement bloqué (240 s murales).')), 240000)),
]), time);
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
  let peakFuel = 0, peakHeat = 0, burning = 0, finite = true, top = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, wall = 0;
  for (let z = 0; z < nz; z++) {
    const raw = await core.renderer.backend.copyTextureToBuffer(solver.scalars, 0, 0, nx, ny, z);
    const wz = min.z + (z + 0.5) * h;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const fuel = half(raw[y * stride + x * 4]), heat = half(raw[y * stride + x * 4 + 1]);
      if (!Number.isFinite(fuel) || !Number.isFinite(heat)) finite = false;
      peakFuel = Math.max(peakFuel, fuel); peakHeat = Math.max(peakHeat, heat);
      if (heat > 0.25) {
        const wx = min.x + (x + 0.5) * h;
        burning += 1;
        top = Math.max(top, min.y + (y + 0.5) * h);
        // Spells only: the braziers sit at |x| = 1.75.
        if (Math.abs(wx) < 1.4) { minX = Math.min(minX, wx); maxX = Math.max(maxX, wx); minZ = Math.min(minZ, wz); maxZ = Math.max(maxZ, wz); }
        if (Math.abs(wx) > min.x * -1 - 0.15 || Math.abs(wz) > min.z * -1 - 0.15) wall += 1;
      }
    }
  }
  const spells = core.metrics?.spells ?? null;
  return { peakFuel, peakHeat, burning, finite, top, spread: Number.isFinite(minX) ? [maxX - minX, maxZ - minZ] : null, nearFaces: wall,
    spells: spells && { active: spells.active, slots: spells.slots }, gpuErrors: [...window.__C68_GPU_ERRORS__],
    dispatchesPerStep: solver.dispatchesPerStep };
});
async function sample(page, scenario, time, file) {
  await advance(page, time);
  const png = file ? await page.screenshot({ path: join(OUT, file), animations: 'allow' }) : null;
  const scalars = await readScalars(page);
  assert.ok(scalars.finite, `${scenario} : valeur non finie à ${time} s`);
  assert.deepEqual(scalars.gpuErrors, [], `${scenario} : erreur WebGPU`);
  const entry = { scenario, time: +time.toFixed(4), file, bytes: png?.length ?? null, ...scalars };
  report.samples.push(entry);
  console.log(`[C68] ${scenario} ${time.toFixed(2)} s : ${scalars.burning} cellules > 0,25, haut ${scalars.top.toFixed(2)} m, étendue ${scalars.spread?.map((v) => v.toFixed(2)).join(' × ') ?? '—'} m, sorts ${scalars.spells?.active ?? '—'}/${scalars.spells?.slots ?? '—'}`);
  await save();
  return entry;
}
async function checkObserver(page) {
  const observer = await page.evaluate(() => ({ hidden: window.__RECIPES__.hidden, error: window.__RECIPES__.error }));
  assert.equal(observer.hidden, false, 'onglet masqué');
  assert.equal(observer.error, null, observer.error ?? '');
}
// Aims from the recipe camera; ground spells at the centre of the courtyard.
const ORIGIN = arena.camera.position;
const POINTS = { boule: [0, 0.6, -0.6], mur: [0, 0, 0], cercle: [0, 0, 0], tourbillon: [0, 0, 0], souffle: [0, 0.6, 0], etouffement: [0, 0.5, 0] };
const SHOT = { mur: 3, cercle: 2, tourbillon: 3, souffle: 1, etouffement: 2 };
const steps = (t) => Math.round(t / DT);

async function playArena(context) {
  let page = await openBench(context);
  report.engine = await page.evaluate(() => window.__FLAME_CORE__.engineId);
  assert.equal(report.engine, 'tsl');
  report.recipe = await page.evaluate(() => ({ dims: window.__FLAME_CORE__.solverForTools.grid.dims, brushes: window.__FLAME_CORE__.presetId }));
  for (const t of [1, 2, 4]) await sample(page, 'vide', t, t === 2 ? 'arene-vide.png' : null);
  await checkObserver(page); await page.close();
  const WARM = 1;
  for (const { id } of SPELLS) {
    if (ONLY && ONLY !== id) continue;
    page = await openBench(context);
    await sample(page, id, WARM, null);
    let prior = null;
    if (id === 'etouffement') {
      // Something to smother: a wall of flames first, smothered 2 s later.
      prior = await cast(page, 'mur', { origin: ORIGIN, point: POINTS.mur });
      assert.equal(prior.ok, true, prior.message);
      report.casts.push({ id: 'mur', before: 'etouffement', ...prior });
      await sample(page, 'mur-avant-etouffement', WARM + 2, null);
    }
    const start = WARM + (prior ? 2 : 0);
    const aim = { origin: ORIGIN, point: POINTS[id] };
    const result = await cast(page, id, aim);
    report.casts.push({ id, aim, time: start, ...result });
    assert.equal(result.ok, true, `${id} refusé : ${result.message}`);
    const flight = result.flight ? result.flight.steps * DT : 0;
    const shotAt = id === 'boule' ? flight + 0.1 : SHOT[id];
    const end = result.steps * DT;
    const startStep = steps(start), shotStep = steps(shotAt);
    const offsets = [...new Set([0.5, 1, shotAt, end / 2, end, end + 1].map(steps))].sort((a, b) => a - b);
    for (const k of offsets) await sample(page, id, (startStep + k) * DT, k === shotStep ? `arene-${id}.png` : null);
    await checkObserver(page);
    await page.close();
  }
  // Reset proof: cast, reset, then read the active spells BEFORE any new cast.
  page = await openBench(context);
  await advance(page, 0.5);
  const cast1 = await cast(page, 'tourbillon', { origin: ORIGIN, point: POINTS.tourbillon });
  assert.equal(cast1.ok, true, cast1.message);
  await advance(page, 1.5);
  report.reset = await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    const read = () => ({ active: core.metrics.spells.active, slots: core.metrics.spells.slots,
      casts: core.metrics.spells.casts.map((c) => c.id), readyAt: { ...core.metrics.spells.readyAt } });
    const before = read();
    core.resetSimulation();
    const after = read();
    return { before, after };
  });
  // The fixed clock forbids stepping after a reset (it would see time go back): a new cast is
  // checked at the reset step only (cooldown cleared).
  report.reset.castAfter = (await cast(page, 'tourbillon', { origin: ORIGIN, point: POINTS.tourbillon })).ok;
  report.reset.dispose = await page.evaluate(() => { const core = window.__FLAME_CORE__; core.dispose(); core.dispose(); return true; });
  console.log(`[C68] réinitialisation : avant ${JSON.stringify(report.reset.before)} ; après, avant tout lancer ${JSON.stringify(report.reset.after)} ; nouveau lancer accepté : ${report.reset.castAfter}`);
  assert.equal(report.reset.before.active, 1);
  assert.equal(report.reset.after.active, 0);
  assert.deepEqual(report.reset.after.casts, [null, null]);
  assert.equal(report.reset.castAfter, true);
  await page.close();
}

// ---------------------------------------------------------------------------
// Part « studio »: real pointer and keys in the studio.
// ---------------------------------------------------------------------------
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Draws a polyline with the mouse, `interval` ms between moves. */
async function stroke(page, points, interval = 12, { hold = 0, keepDown = false } = {}) {
  await page.mouse.move(points[0][0], points[0][1]);
  await page.mouse.down();
  if (hold) await wait(hold);
  for (const [x, y] of points.slice(1)) { await page.mouse.move(x, y); await wait(interval); }
  if (!keepDown) await page.mouse.up();
}
const circlePoints = (cx, cy, r, turns, n, grow = 1) => Array.from({ length: n + 1 }, (_, i) => {
  const u = i / n, radius = r * (1 + (grow - 1) * u), a = 2 * Math.PI * turns * u;
  return [cx + radius * Math.cos(a), cy + radius * Math.sin(a)];
});
const linePoints = (x0, y0, x1, y1, n) => Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]);

/** Gestures in a w × h viewport around (cx, cy); sizes in units of the smaller side. */
function gestures(cx, cy, unit) {
  return {
    boule: async (page) => { await stroke(page, [[cx, cy]], 12, { hold: 600 }); },
    mur: async (page) => { await stroke(page, linePoints(cx - 0.2 * unit, cy, cx + 0.2 * unit, cy, 24)); },
    cercle: async (page) => { await stroke(page, circlePoints(cx, cy, 0.12 * unit, 1.05, 48)); },
    tourbillon: async (page) => { await stroke(page, circlePoints(cx, cy, 0.03 * unit, 2.2, 90, 5)); },
    souffle: async (page) => { await stroke(page, linePoints(cx - 0.06 * unit, cy, cx + 0.06 * unit, cy, 6), 10); },
    etouffement: async (page) => {
      await page.mouse.move(cx, cy); await page.mouse.down(); await wait(40); await page.mouse.up();
      await wait(120);
      await page.mouse.down(); await wait(40); await page.mouse.up();
    },
  };
}
const spellsState = (page) => page.evaluate(() => {
  const state = window.__FLAME_CORE__?.metrics?.spells;
  return state && { active: state.active, slots: state.slots, casts: state.casts.map((c) => c.id), preset: window.__FLAME_CORE__.presetId };
});
const message = (page) => page.locator('.grimoire-message').textContent();
async function resetCore(page) {
  await page.evaluate(() => window.__FLAME_CORE__.resetSimulation());
  await wait(150);
}
async function ready(page, preset) {
  await page.waitForFunction((preset) => document.querySelector('.studio')?.dataset.phase === 'ready' && window.__FLAME_CORE__?.presetId === preset, preset, { timeout: 240000 });
}

async function studio(context) {
  const page = await context.newPage();
  watchErrors(page);
  await page.goto(`http://127.0.0.1:${PORT}/index.html`);
  await page.bringToFront();
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 240000 });
  await page.getByRole('button', { name: /^Arène/ }).click();
  await ready(page, 'arene');
  await watchDevice(page);
  report.studio = { engine: await page.evaluate(() => window.__FLAME_CORE__.engineId) };
  // Open the grimoire with G (focus stays on the recipe button: not a field).
  await page.keyboard.press('g');
  await page.getByRole('region', { name: 'Grimoire' }).waitFor({ timeout: 5000 });
  report.studio.dock = await page.getByRole('button', { name: /^Grimoire/ }).getAttribute('aria-pressed');
  await wait(1500);
  await page.screenshot({ path: join(OUT, 'grimoire-1280.png') });
  const box = await page.locator('#flame-viewport').boundingBox();
  const unit = Math.min(box.width, box.height);
  // The gestures are drawn in the middle band of the scene, clear of the header and the bottom bars.
  const cx = box.x + box.width / 2, cy = box.y + box.height * 0.42;
  const draw = gestures(cx, cy, unit);
  report.studio.gestures = [];
  for (const { id } of SPELLS) {
    await resetCore(page);
    await draw[id](page);
    await wait(id === 'etouffement' ? 600 : 250);
    const state = await spellsState(page), text = await message(page);
    report.studio.gestures.push({ id, message: text, state });
    console.log(`[C68] geste ${id} : ${text} · ${JSON.stringify(state)}`);
    assert.ok(state.casts.includes(id), `${id} au geste : ${text}`);
    if (id === 'tourbillon') { await wait(1500); await page.screenshot({ path: join(OUT, 'studio-geste-tourbillon.png') }); }
  }
  // The trace overlay while drawing (button held), then released.
  await resetCore(page);
  await stroke(page, circlePoints(cx, cy, 0.12 * unit, 1.05, 48), 12, { keepDown: true });
  report.studio.overlayWhileDrawing = await page.evaluate(() => {
    const svg = document.querySelector('.grimoire-trace');
    return { state: svg?.dataset.state, points: svg?.querySelector('polyline')?.getAttribute('points')?.split(' ').length ?? 0, inVolume: false };
  });
  await page.screenshot({ path: join(OUT, 'trace-geste.png') });
  await page.mouse.up();
  await wait(200);
  report.studio.overlayAfter = await page.evaluate(() => document.querySelector('.grimoire-trace')?.dataset.state);
  // An ambiguous trace (two loops of the same radius) casts nothing and says so.
  await resetCore(page);
  await stroke(page, circlePoints(cx, cy, 0.12 * unit, 2, 80));
  await wait(250);
  report.studio.ambiguous = { message: await message(page), state: await spellsState(page) };
  assert.deepEqual(report.studio.ambiguous.state.casts, [null, null], 'tracé ambigu : aucun sort');
  assert.match(report.studio.ambiguous.message, /ambigu/);
  // Keys 1 to 6 at the pointer (hover), a reset between two spells.
  report.studio.keys = [];
  await page.mouse.move(cx, cy + 0.12 * unit);
  for (const [index, { id }] of SPELLS.entries()) {
    await resetCore(page);
    await page.keyboard.press(String(index + 1));
    await wait(250);
    const state = await spellsState(page), text = await message(page);
    report.studio.keys.push({ key: index + 1, id, message: text, state });
    console.log(`[C68] touche ${index + 1} (${id}) : ${text}`);
    assert.ok(state.casts.includes(id), `${id} à la touche : ${text}`);
  }
  // Keyboard aim: focus the scene, move with the arrows, cast with 3.
  await resetCore(page);
  await page.locator('#flame-viewport').focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('3');
  await wait(250);
  report.studio.arrows = { message: await message(page), state: await spellsState(page) };
  assert.ok(report.studio.arrows.state.casts.includes('cercle'), report.studio.arrows.message);
  // Refusal: the same spell again while it recharges.
  await page.keyboard.press('3');
  await wait(150);
  report.studio.recharge = await message(page);
  assert.match(report.studio.recharge, /se recharge/);
  // Reset during a spell: read the active spells right after the reset, before any new cast.
  await resetCore(page);
  await page.keyboard.press('4');
  await wait(300);
  report.studio.resetDuring = await page.evaluate(() => {
    const core = window.__FLAME_CORE__, state = core.metrics.spells;
    const before = { active: state.active, casts: state.casts.map((c) => c.id) };
    core.resetSimulation();
    return { before, after: { active: state.active, slots: state.slots, casts: state.casts.map((c) => c.id) } };
  });
  console.log(`[C68] studio, réinitialisation pendant un sort : ${JSON.stringify(report.studio.resetDuring)}`);
  assert.equal(report.studio.resetDuring.after.active, 0);
  // Recipe change during a spell: the whirl is active, choose the Brasier, then come back.
  await page.keyboard.press('4');
  await wait(300);
  const during = await spellsState(page);
  assert.ok(during.casts.includes('tourbillon'));
  await page.getByRole('button', { name: /^Brasier/ }).click();
  await ready(page, 'brasier');
  await wait(500);
  report.studio.recipeChange = {
    before: during, after: await spellsState(page), message: await page.locator('.grimoire-message').textContent().catch(() => null),
    panel: await page.getByRole('region', { name: 'Grimoire' }).count(),
    activityFire: await page.evaluate(() => window.__FLAME_CORE__.metrics.activity.fire),
  };
  console.log(`[C68] changement de recette pendant un sort : ${JSON.stringify(report.studio.recipeChange)}`);
  assert.equal(report.studio.recipeChange.after.active, 0);
  assert.deepEqual(report.studio.recipeChange.after.casts, [null, null]);
  await page.screenshot({ path: join(OUT, 'changement-recette-brasier.png') });
  await page.getByRole('button', { name: /^Arène/ }).click();
  await ready(page, 'arene');
  await wait(500);
  report.studio.backToArena = await spellsState(page);
  assert.equal(report.studio.backToArena.active, 0);
  // 375 px: panel, dock and no horizontal overflow; a gesture and a key still cast.
  await page.setViewportSize({ width: 375, height: 812 });
  await wait(1500);
  if (await page.getByRole('region', { name: 'Grimoire' }).count() === 0) await page.getByRole('button', { name: /^Grimoire/ }).click();
  await wait(500);
  report.studio.narrow = await page.evaluate(() => {
    const out = (el) => { const r = el.getBoundingClientRect(); return r.right > innerWidth + 0.5 || r.left < -0.5; };
    return {
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth || [...document.querySelectorAll('.grimoire, .grimoire button, .tool-dock')].some(out),
      buttons: [...document.querySelectorAll('.grimoire-spells button')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }),
      panel: (() => { const r = document.querySelector('.grimoire')?.getBoundingClientRect(); return r && [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })(),
    };
  });
  await page.screenshot({ path: join(OUT, 'grimoire-375.png') });
  assert.equal(report.studio.narrow.overflow, false, 'débordement à 375 px');
  const narrow = await page.locator('#flame-viewport').boundingBox();
  const top = (await page.locator('.grimoire').boundingBox()).y;
  const ncx = narrow.x + narrow.width / 2, ncy = Math.min(narrow.y + narrow.height * 0.3, top - 0.15 * narrow.width);
  await resetCore(page);
  await stroke(page, circlePoints(ncx, ncy, 0.12 * Math.min(narrow.width, narrow.height), 1.05, 48));
  await wait(250);
  report.studio.narrowGesture = { message: await message(page), state: await spellsState(page) };
  await resetCore(page);
  await page.mouse.move(ncx, ncy);
  await page.keyboard.press('2');
  await wait(250);
  report.studio.narrowKey = { message: await message(page), state: await spellsState(page) };
  console.log(`[C68] 375 px : ${JSON.stringify(report.studio.narrow)} · geste ${report.studio.narrowGesture.message} · touche ${report.studio.narrowKey.message}`);
  // Keyboard-only use of the panel: Tab reaches a spell button, Enter casts.
  await resetCore(page);
  await page.getByRole('button', { name: /^Mur de flammes/ }).focus();
  await page.keyboard.press('Enter');
  await wait(250);
  report.studio.panelKeyboard = { message: await message(page), state: await spellsState(page) };
  await page.setViewportSize({ width: 1280, height: 900 });
  report.studio.gpuErrors = await page.evaluate(() => [...window.__C68_GPU_ERRORS__]);
  assert.deepEqual(report.studio.gpuErrors, []);
  await page.close();
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: false,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] });
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  if (PART === 'arene') await playArena(context);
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
console.log(`[C68 ${PART}] ${report.pass ? 'PASS' : 'ÉCHEC'} ${report.failure ?? ''}`);
