import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, basename } from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';
import { acquireCampaignLock } from '../refonte/flame-server-guard.mjs';
import { tolerateLockProbes } from './lock.mjs';
import { METHOD, TIMES, VIEWPORT, FRAMING_OFFSET, QUALITY, ENSEMBLE_QUALITY, RECIPES, C25, HIDE_UI, benchUrl } from './config.mjs';
import { assertGridCalibration, gridGeometry } from './geometry.mjs';

export const ROOT = resolve(import.meta.dirname, '../..');
export const hash = (value) => createHash('sha256').update(value).digest('hex');
export const json = (value) => JSON.stringify(value, null, 2) + '\n';
// C125: on a loaded machine the Portly CLI loses its app for a few seconds ("Cannot reach Portly",
// "Portly is not running and could not be launched"). Two complete campaigns were invalidated that
// way on 1 December 2026, each by its final `portly stop`. Portly commands are retried after a wait;
// any other command, and any other Portly error, still fails at once.
const PORTLY_UNREACHABLE = /Cannot reach Portly|Portly is not running/;
const command = (file, args) => {
  for (let attempt = 0; ; attempt += 1) {
    try { return execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout: 30000 }).trim(); }
    catch (error) {
      if (file !== 'portly' || attempt >= 8 || !PORTLY_UNREACHABLE.test(`${error.stderr ?? ''}${error.message}`)) throw error;
      console.log(`[recipes] Portly injoignable (${args[0]}), nouvel essai dans 10 s.`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);
    }
  }
};
const status = () => JSON.parse(command('portly', ['status', '--json']));

/** True when Portly holds the project at this root and, when a server is named, that server with this port and command. */
export function portlyHolds(state, { project, root, server = null, port = null, serverCommand = null }) {
  const found = state?.projects?.find((p) => p.name === project && p.root === root);
  if (!found) return false;
  return server === null || found.servers.some((s) => s.name === server && s.port === port && s.command === serverCommand);
}

/**
 * Run a Portly registration. A first attempt may succeed while its answer is lost (the CLI loses its
 * app for a few seconds); the retry then fails on a duplicate. If Portly holds exactly what was asked,
 * the registration is done; otherwise the error stands.
 */
export function registerOnce(run, holds) {
  try { run(); } catch (error) { if (!holds()) throw error; }
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// FLAME_LOT names the Portly project and the Vite cache when the checkout directory
// is not the lot name (generated worktree paths). Default: the directory name.
const LOT = process.env.FLAME_LOT ?? basename(ROOT);
assert.match(LOT, /^[\w-]+$/, 'FLAME_LOT : lettres, chiffres, tirets.');
const PROJECT = `Flame ${LOT}`, SERVER = `${PROJECT}/recipes`;
const SERVER_COMMAND = LOT === basename(ROOT) ? 'node scripts/recipes/serve.mjs' : `node scripts/recipes/serve.mjs ${LOT}`;

// C125: tracked files AND new files not yet committed (never the ignored ones). The first C125
// references were captured before its three new source files were committed: their list of
// fingerprints did not hold them.
export const SOURCE_PATHS = ['src', 'public', 'crates/flame-core', 'crates/flame-wasm', 'scripts/recipes',
  'scripts/refonte/first-pixel-analysis.mjs', 'scripts/refonte/flame-server-guard.mjs',
  'scripts/build-provenance', 'scripts/rust/wasm-plugin.mjs', 'scripts/rust/paths.mjs',
  'core.html', 'vite.config.ts', 'package.json', 'package-lock.json'];
export const sourceFilesCommand = () => ['ls-files', '--cached', '--others', '--exclude-standard', ...SOURCE_PATHS];
async function sourceHashes() {
  const files = [...new Set(command('git', sourceFilesCommand()).split('\n').filter(Boolean))].sort();
  return Object.fromEntries(await Promise.all(files.map(async (file) => [file, hash(await readFile(join(ROOT, file)))])));
}

// Injected only in a dedicated browser context. All control uses the exposed
// façade; observations use onMetrics.simulationTime and DOM screenshots only.
// No solver, TSL field, renderer, GPU buffer/texture or readback access here.
export async function installClock({ camera, framingOffset = 0, overrides, stepsPerFrame = 1 }) {
  const core = window.__FLAME_CORE__;
  core.stop();
  core.setPaused(true);
  core.setCameraPose(camera);
  core.setFramingOffset(framingOffset);
  if (overrides) core.applyOverrides(overrides);
  const raf = window.requestAnimationFrame.bind(window);
  let syntheticMs = 0, active = false, target = 0, frameSteps = 1, resolveStop, rejectStop;
  const state = window.__RECIPES__ = { simulationTime: 0, hidden: false, error: null, steps: 0 };
  window.requestAnimationFrame = (callback) => raf((wallTime) => {
    // The native visible rAF still schedules work. Only its timestamp changes;
    // slow GPU frames never alter the fixed-step sequence or its render count.
    // Each frame grants exactly min(stepsPerFrame, remaining) fixed steps; the
    // 1 ms phase margin stays in the accumulator, so no step is ever dropped.
    if (active) {
      frameSteps = Math.min(stepsPerFrame, Math.round((target - state.simulationTime) * 60));
      syntheticMs += frameSteps * 1000 / 60;
    }
    callback(active ? syntheticMs : wallTime);
  });
  const fail = (message) => {
    core.stop(); active = false; state.error = message; rejectStop?.(new Error(message));
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { state.hidden = true; fail('Onglet masqué pendant la capture.'); }
  });
  // The campaign window is visible on a shared Mac: a real click on
  // « Réinitialiser » or a recipe, a key on a focused control, or a drag on
  // the canvas would reset or move the scene. Campaigns drive the façade
  // only, so every trusted input is absorbed before the page sees it.
  state.blockedInputs = 0; state.inputs = [];
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick',
    'contextmenu', 'wheel', 'touchstart', 'keydown', 'keyup', 'keypress', 'input', 'change', 'submit']) {
    window.addEventListener(type, (event) => {
      if (!event.isTrusted) return;
      event.stopImmediatePropagation(); event.preventDefault();
      if (++state.blockedInputs <= 20) {
        const target = event.target;
        state.inputs.push({ type, target: target?.id || target?.textContent?.trim().slice(0, 32) || target?.tagName || null,
          simulationTime: state.simulationTime, active });
      }
    }, { capture: true, passive: false });
  }
  // Drain the callback queued before installing the timestamp wrapper.
  await new Promise((resolve) => raf(() => raf(resolve)));
  core.resetSimulation();
  // Any later rebuild or reset is named in the clock failure below.
  state.calls = {};
  for (const name of ['resetSimulation', 'setPreset', 'setTier', 'warmup']) {
    const original = core[name].bind(core);
    core[name] = (...args) => { state.calls[name] = (state.calls[name] ?? 0) + 1; return original(...args); };
  }
  core.onMetrics(({ simulationTime }) => {
    if (!active) return;
    if (!Number.isFinite(simulationTime) || Math.abs(simulationTime - state.simulationTime - frameSteps / 60) > 1e-7) {
      const calls = Object.entries(state.calls).map(([name, count]) => `${name} ×${count}`).join(', ') || 'aucun';
      fail(`Horloge non déterministe : ${state.simulationTime} → ${simulationTime} (appels de reconstruction : ${calls} ; entrées bloquées : ${state.blockedInputs})`);
      return;
    }
    state.simulationTime = simulationTime;
    state.steps += frameSteps;
    if (simulationTime + 1e-8 >= target) {
      core.stop(); core.setPaused(true); active = false;
      resolveStop({ simulationTime, steps: state.steps, visible: !document.hidden, blockedInputs: state.blockedInputs });
    }
  });
  state.advance = (seconds) => new Promise((resolve, reject) => {
    if (active || state.error || document.hidden || !(seconds > state.simulationTime)) {
      reject(new Error(state.error ?? 'Avancement invalide.')); return;
    }
    target = seconds; resolveStop = resolve; rejectStop = reject;
    // A 1 ms phase margin guarantees one fixed step on the first callback;
    // The frozen substep budget and pause reset prevent an extra step on resume.
    syntheticMs = performance.now() + 1;
    active = true; core.setPaused(false); core.start();
  });
}

// `members` (C47) replaces `rounds`: round r applies members[r-1].overridesById[id]
// in memory and records it on the run. `ensemble` is the caller's metadata.
export async function captureCampaign({ out, ids, rounds, port, engine, regression = false, times = TIMES, members = null, ensemble = null }) {
  assert.ok(!(members && regression), 'Ensemble et régression C25 sont exclusifs.');
  if (members) rounds = members.length;
  const quality = members ? ENSEMBLE_QUALITY : QUALITY;
  await mkdir(out, { recursive: false }); // Refuse existing proofs before acquiring any resource.
  tolerateLockProbes();
  let release;
  while (!release) {
    try { release = await acquireCampaignLock('recettes C37'); }
    catch (error) {
      if (!error.message.startsWith('Campagne GPU déjà active')) throw error;
      console.log(`[recipes] ${error.message} Nouvelle tentative dans 5 s.`); await delay(5000);
    }
  }
  const report = { method: METHOD, startedAt: new Date().toISOString(),
    viewport: VIEWPORT, dpr: 1, framingOffset: FRAMING_OFFSET, quality, engineQuery: engine ?? null, regression,
    injectedOverrides: regression ? C25 : null, ensemble,
    times, ids, rounds, calibration: RECIPES,
    host: { platform: os.platform(), release: os.release(), cpu: os.cpus()[0].model }, runs: [], errors: [] };
  let browser, serverOwned = false;
  const save = () => writeFile(join(out, 'capture.json'), json(report));
  const interrupted = () => {
    report.errors.push('Campagne interrompue par un signal.');
    // Closing the page rejects the pending advance; normal finally cleanup
    // then stops Portly and releases the lock, including on Ctrl-C.
    void browser?.close().catch(() => {});
  };
  process.on('SIGINT', interrupted); process.on('SIGTERM', interrupted);
  try {
    report.uptimeBefore = command('uptime', []);
    report.commit = command('git', ['rev-parse', 'HEAD']);
    report.sourceBefore = await sourceHashes();
    const initial = status();
    const project = initial.projects.find((p) => p.name === PROJECT);
    if (project) assert.equal(project.root, ROOT, 'Projet Portly rattaché à un autre worktree.');
    else registerOnce(() => command('portly', ['add-project', '--name', PROJECT, '--path', ROOT, '--json']),
      () => portlyHolds(status(), { project: PROJECT, root: ROOT }));
    const registered = project?.servers.find((s) => s.name === 'recipes');
    if (registered) {
      assert.equal(registered.port, port); assert.equal(registered.command, SERVER_COMMAND);
    } else {
      report.portBefore = JSON.parse(command('portly', ['port', String(port), '--json']));
      registerOnce(() => command('portly', ['add-server', '--project', PROJECT, '--name', 'recipes', '--command', SERVER_COMMAND, '--port', String(port), '--json']),
        () => portlyHolds(status(), { project: PROJECT, root: ROOT, server: 'recipes', port, serverCommand: SERVER_COMMAND }));
    }
    serverOwned = true;
    if (registered?.state !== 'running') command('portly', ['start', SERVER, '--json']);
    for (let attempt = 0; attempt < 60; attempt++) {
      const server = status().projects.find((p) => p.name === PROJECT)?.servers.find((s) => s.name === 'recipes');
      if (server?.state === 'running' && server.healthy) { report.server = server; break; }
      await delay(500);
    }
    assert.ok(report.server?.healthy, 'Serveur Portly non sain.');
    assert.equal((await fetch(`http://127.0.0.1:${port}/core.html`)).status, 200);
    report.serverLogs = command('portly', ['logs', SERVER, '--tail', '20', '--json']);
    browser = await chromium.launch({ channel: 'chrome', headless: process.env.FLAME_HEADED !== '1', // C83: no window unless FLAME_HEADED=1 is asked
      args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] });
    report.browser = browser.version(); report.headless = process.env.FLAME_HEADED !== '1';
    const cdp = await browser.newBrowserCDPSession();
    const { gpu } = await cdp.send('SystemInfo.getInfo');
    await cdp.detach();
    report.gpu = { devices: gpu.devices, renderer: gpu.auxAttributes?.glRenderer, webgpu: gpu.featureStatus?.webgpu };
    assert.ok(report.gpu.devices[0]?.deviceString &&
      !/swiftshader|software renderer|llvmpipe/i.test(report.gpu.devices[0].deviceString),
    'GPU matériel requis.');
    for (let round = 1; round <= rounds; round++) for (const id of ids) {
      assert.equal(report.errors.length, 0, 'Campagne interrompue.');
      const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
      const page = await context.newPage();
      const overrides = members ? members[round - 1].overridesById[id] : regression ? C25 : null;
      const run = { id, round, url: benchUrl(port, id, engine, quality), frames: [], errors: [], warnings: [], overrides };
      if (members) run.member = members[round - 1].label;
      report.runs.push(run);
      const directory = `${round}-${id}`;
      await mkdir(join(out, directory));
      page.on('pageerror', (e) => run.errors.push(e.message));
      page.on('console', (e) => { if (e.type() === 'error') run.errors.push(e.text()); if (e.type() === 'warning') run.warnings.push(e.text()); });
      try {
        await page.goto(run.url);
        await page.bringToFront();
        await page.waitForFunction(() => window.__FLAME_CORE__ && window.__FLAME_TRACE__, null, { timeout: 120000 });
        const instantiatedEngine = await page.evaluate(() => window.__FLAME_CORE__.engineId);
        assert.equal(instantiatedEngine, engine ?? 'tsl', 'Le moteur instancié diffère du moteur demandé.');
        run.engine = instantiatedEngine;
        await page.addStyleTag({ content: HIDE_UI });
        run.conditions = await page.evaluate(() => ({ ...window.__FLAME_TRACE__.conditions,
          visibility: document.visibilityState, viewport: [innerWidth, innerHeight, devicePixelRatio] }));
        assert.equal(run.conditions.engine, run.engine, 'La trace doit identifier la même instance.');
        assert.equal(run.conditions.freeze, true); assert.equal(run.conditions.gpuRequested, false);
        assert.deepEqual(run.conditions.viewport, [1280, 900, 1]); assert.equal(run.conditions.visibility, 'visible');
        await page.evaluate(installClock, { camera: RECIPES[id].camera, framingOffset: FRAMING_OFFSET,
          overrides, stepsPerFrame: quality.maxSubsteps });
        const geometry = await page.evaluate(() => {
          const core = window.__FLAME_CORE__;
          return { grid: core.solverForTools.grid, camera: core.getCameraPose(), profile: core.renderProfile };
        });
        run.grid = gridGeometry(geometry.grid);
        run.camera = geometry.camera;
        run.profile = geometry.profile;
        if (run.engine === 'tsl') {
          assert.equal(geometry.profile, 'balanced');
          assertGridCalibration(id, run.grid);
        }
        const snapshot = async (time, metadata) => {
          const file = `${directory}/${String(time).replace('.', '_')}s.png`;
          const bytes = await page.screenshot({ path: join(out, file), animations: 'allow' });
          return { time, ...metadata, file, sha256: hash(bytes) };
        };
        run.background = await snapshot(0, { simulationTime: 0 });
        for (const time of times) {
          const metadata = await page.evaluate((t) => Promise.race([
            window.__RECIPES__.advance(t),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Avancement bloqué (180 s murales).')), 180000)),
          ]), time);
          assert.ok(Math.abs(time - metadata.simulationTime) < 1e-7, 'Arrêt simulé incorrect.');
          assert.equal(metadata.steps, Math.round(time * 60)); assert.equal(metadata.visible, true);
          run.frames.push(await snapshot(time, metadata));
          console.log(`[recipes] ${round}/${rounds} ${id} ${time}s (${metadata.steps} pas)`);
          await save();
        }
        run.observer = await page.evaluate(() => ({ hidden: window.__RECIPES__.hidden, error: window.__RECIPES__.error,
          status: document.getElementById('status')?.textContent }));
        assert.equal(run.observer.hidden, false); assert.equal(run.observer.error, null);
        assert.ok(!/GPU perdu|Impossible/.test(run.observer.status));
        assert.equal(run.errors.length, 0, run.errors.join('\n'));
      } finally { await context.close(); }
    }
  } catch (error) { report.errors.push(error.stack); }
  finally {
    try { await browser?.close(); } catch (error) { report.errors.push(`Fermeture navigateur : ${error.message}`); }
    try {
      if (serverOwned) {
        report.stop = JSON.parse(command('portly', ['stop', SERVER, '--json']));
        for (let attempt = 0; attempt < 40; attempt++) {
          report.serverAfter = status().projects.find((p) => p.name === PROJECT)?.servers.find((s) => s.name === 'recipes');
          if (report.serverAfter?.state === 'stopped') break;
          await delay(250);
        }
      }
    } catch (error) { report.errors.push(`Arrêt Portly : ${error.message}`); }
    try {
      report.sourceAfter = await sourceHashes();
      report.sourceUnchanged = JSON.stringify(report.sourceBefore) === JSON.stringify(report.sourceAfter);
    } catch (error) { report.errors.push(`Empreintes finales : ${error.message}`); }
    try { report.uptimeAfter = command('uptime', []); }
    catch (error) { report.errors.push(`Charge finale : ${error.message}`); }
    report.complete = !report.errors.length && report.sourceUnchanged && report.serverAfter?.state === 'stopped'
      && report.runs.length === ids.length * rounds && report.runs.every((r) => r.frames.length === times.length && !r.errors.length);
    report.finishedAt = new Date().toISOString();
    process.off('SIGINT', interrupted); process.off('SIGTERM', interrupted);
    release();
    await save();
  }
  assert.ok(report.complete, report.errors.join('\n') || 'Campagne incomplète.');
  return report;
}
