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
 *                  trusted events), real time. C73: the spells are six plain
 *                  buttons. Open « Sorts » (G), click the six buttons in a row
 *                  without waiting (never a refusal for room), keys 1 to 6, a
 *                  click in the scene moves the target while a drag orbits,
 *                  recipe change during a spell through the compact recipe
 *                  button (no ghost state), reset during a spell, 1280 px and
 *                  375 px. No scalar readback in this part.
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
  const stride = nx * 4;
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
const spellsState = (page) => page.evaluate(() => {
  const state = window.__FLAME_CORE__?.metrics?.spells;
  return state && { active: state.active, slots: state.slots, casts: state.casts.map((c) => c.id), preset: window.__FLAME_CORE__.presetId };
});
const message = (page) => page.evaluate(() => document.querySelector('.spells-message')?.textContent ?? '');
const live = (page) => page.evaluate(() => document.querySelector('p.sr-only[role="status"]')?.textContent ?? '');
const target = (page) => page.evaluate(() => { const m = document.querySelector('.spell-target'); return m && { on: m.hasAttribute('data-on'), left: m.style.left, top: m.style.top }; });
async function resetCore(page) {
  await page.evaluate(() => window.__FLAME_CORE__.resetSimulation());
  await wait(150);
}
async function ready(page, preset) {
  await page.waitForFunction((preset) => document.querySelector('.studio')?.dataset.phase === 'ready' && window.__FLAME_CORE__?.presetId === preset, preset, { timeout: 240000 });
}
async function chooseRecipe(page, label, preset) {
  await page.locator('.recipes-trigger').click();
  await page.locator('#recipes-catalogue').getByRole('button', { name: label, exact: true }).click();
  await ready(page, preset);
}

async function studio(context) {
  const page = await context.newPage();
  watchErrors(page);
  await page.goto(`http://127.0.0.1:${PORT}/index.html`);
  await page.bringToFront();
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 240000 });
  // Compact recipes: one button, the catalogue closed until asked.
  report.studio = { catalogueHiddenAtStart: await page.locator('#recipes-catalogue').isHidden() };
  assert.equal(report.studio.catalogueHiddenAtStart, true);
  await chooseRecipe(page, 'Arène', 'arene');
  report.studio.catalogueHiddenAfterChoice = await page.locator('#recipes-catalogue').isHidden();
  assert.equal(report.studio.catalogueHiddenAfterChoice, true);
  await watchDevice(page);
  report.studio.engine = await page.evaluate(() => window.__FLAME_CORE__.engineId);
  await page.keyboard.press('g');
  await page.getByRole('region', { name: 'Sorts' }).waitFor({ timeout: 5000 });
  report.studio.dock = await page.getByRole('button', { name: /^Sorts/ }).getAttribute('aria-pressed');
  report.studio.targetAtOpen = await target(page);
  assert.deepEqual(report.studio.targetAtOpen, { on: true, left: '50%', top: '50%' });
  await wait(1200);
  await page.screenshot({ path: join(OUT, 'sorts-1280.png') });
  const buttons = page.locator('.spells-row button');
  assert.equal(await buttons.count(), 6);
  // Six buttons in a row, no waiting: every spell is cast, none refused for room.
  report.studio.row = [];
  await resetCore(page);
  for (const { id, label } of SPELLS) {
    await buttons.filter({ hasText: label }).click();
    await wait(120);
    const entry = { id, live: await live(page), message: await message(page), state: await spellsState(page) };
    report.studio.row.push(entry);
    console.log(`[C73] bouton ${id} : ${entry.live} · ${JSON.stringify(entry.state)}`);
    assert.equal(entry.live, `${label} lancé.`, id);
    assert.equal(entry.message, '', `${id} : aucun message de refus`);
    assert.ok(entry.state.casts.includes(id) && entry.state.active <= 2 && entry.state.slots <= 6, id);
  }
  await wait(900);
  await page.screenshot({ path: join(OUT, 'sorts-en-cours.png') });
  // The same button again while it recharges: said on the button and in one short line, never « places ».
  // (The recharging button is aria-disabled, which Playwright would wait on: a real pointer click is forced.)
  await buttons.filter({ hasText: 'Étouffement' }).click({ force: true });
  await wait(300);
  report.studio.cooldown = { message: await message(page), wait: await page.locator('.spells-row button[data-wait]').count() };
  assert.match(report.studio.cooldown.message, /se recharge/);
  assert.ok(report.studio.cooldown.wait >= 1);
  // Keys 1 to 6.
  report.studio.keys = [];
  for (const [index, { id, label }] of SPELLS.entries()) {
    await resetCore(page);
    await page.keyboard.press(String(index + 1));
    await wait(150);
    const entry = { id, live: await live(page), state: await spellsState(page) };
    report.studio.keys.push(entry);
    assert.equal(entry.live, `${label} lancé.`, `touche ${index + 1}`);
  }
  // A click moves the target; a drag orbits the camera and leaves the target.
  const box = await page.locator('#flame-viewport').boundingBox();
  const px = box.x + box.width * 0.62, py = box.y + box.height * 0.36;
  await page.mouse.click(px, py);
  await wait(100);
  report.studio.targetAfterClick = await target(page);
  assert.ok(Math.abs(parseFloat(report.studio.targetAfterClick.left) - 62) < 1.5 && Math.abs(parseFloat(report.studio.targetAfterClick.top) - 36) < 1.5);
  const cameraBefore = await page.evaluate(() => window.__FLAME_CORE__.camera.position.toArray());
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.34, { steps: 12 });
  await page.mouse.up({ button: 'right' });
  await wait(300);
  const cameraAfter = await page.evaluate(() => window.__FLAME_CORE__.camera.position.toArray());
  report.studio.drag = { target: await target(page), moved: Math.hypot(...cameraAfter.map((v, i) => v - cameraBefore[i])) };
  assert.deepEqual(report.studio.drag.target, report.studio.targetAfterClick, 'un glissement ne déplace pas la cible');
  assert.ok(report.studio.drag.moved > 0.05, 'un glissement fait tourner la vue');
  // Reset during a spell: nothing left, read before any new cast.
  await resetCore(page);
  await page.keyboard.press('4');
  await wait(400);
  const duringReset = await spellsState(page);
  await resetCore(page);
  report.studio.reset = { during: duringReset, after: await spellsState(page) };
  assert.equal(report.studio.reset.after.active, 0);
  // Recipe change during a spell, through the compact button: no ghost state.
  await page.keyboard.press('4');
  await wait(400);
  const duringChange = await spellsState(page);
  await chooseRecipe(page, 'Brasier', 'brasier');
  await wait(300);
  report.studio.change = { during: duringChange, after: await spellsState(page), message: await message(page) };
  assert.equal(report.studio.change.after.active, 0);
  assert.deepEqual(report.studio.change.after.casts, [null, null]);
  await page.screenshot({ path: join(OUT, 'changement-recette-brasier.png') });
  await chooseRecipe(page, 'Arène', 'arene');
  // 375 px: nothing overflows; buttons of 44 px at least; the catalogue fits.
  await page.setViewportSize({ width: 375, height: 812 });
  await wait(600);
  if (!(await page.locator('#grimoire-panel').isVisible())) await page.keyboard.press('g');
  await wait(300);
  const out = () => {
    const off = (el) => { const r = el.getBoundingClientRect(); return r.left < -0.5 || r.right > innerWidth + 0.5; };
    return {
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth || [...document.querySelectorAll('.spells, .spells button, .tool-dock, .recipes-trigger, .recipes-catalogue:not([hidden])')].some(off),
      buttons: [...document.querySelectorAll('.spells-row button')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }),
      bottom: Math.round(document.querySelector('.studio-bottom').getBoundingClientRect().height),
    };
  };
  report.studio.narrow = await page.evaluate(out);
  await page.screenshot({ path: join(OUT, 'sorts-375.png') });
  assert.equal(report.studio.narrow.overflow, false, 'débordement à 375 px');
  assert.ok(report.studio.narrow.buttons.every(([w, h]) => w >= 44 && h >= 44));
  await page.locator('.recipes-trigger').click();
  await wait(200);
  report.studio.narrowCatalogue = await page.evaluate(out);
  await page.screenshot({ path: join(OUT, 'recettes-375.png') });
  assert.equal(report.studio.narrowCatalogue.overflow, false, 'catalogue : débordement à 375 px');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#recipes-catalogue').isHidden(), true, 'Échap ferme le catalogue');
  // Keyboard-only use: focus a spell button, Enter casts.
  await resetCore(page);
  await buttons.filter({ hasText: 'Mur de flammes' }).focus();
  await page.keyboard.press('Enter');
  await wait(250);
  report.studio.panelKeyboard = { live: await live(page), state: await spellsState(page) };
  assert.equal(report.studio.panelKeyboard.live, 'Mur de flammes lancé.');
  await page.setViewportSize({ width: 1280, height: 900 });
  await wait(400);
  await page.locator('.recipes-trigger').click();
  await wait(200);
  await page.screenshot({ path: join(OUT, 'recettes-1280.png') });
  await page.keyboard.press('Escape');
  report.studio.gpuErrors = await page.evaluate(() => [...window.__C68_GPU_ERRORS__]);
  assert.deepEqual(report.studio.gpuErrors, []);
  await page.close();
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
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
