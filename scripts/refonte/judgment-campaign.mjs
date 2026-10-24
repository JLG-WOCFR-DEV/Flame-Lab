#!/usr/bin/env node
/** C23: explicitly requested image captures; native studio clock/governor. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { withCampaignScope, withPersistentBrowser } from './campaign-scope.mjs';
import { acquireCampaignLock, competingFlameServers } from './flame-server-guard.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const PROJECT = 'Flame Core C23', SERVER = `${PROJECT}/studio`;
const STUDIO_COMMAND = 'node scripts/refonte/serve-judgment.mjs';
const VIEWPORT = { width: 1280, height: 900 };
const { values } = parseArgs({ options: { port: { type: 'string', default: '5223' },
  out: { type: 'string', default: 'artifacts/refonte/C23' }, help: { type: 'boolean' } } });
const out = resolve(ROOT, values.out), port = Number(values.port);
const json = (v) => JSON.stringify(v, null, 2) + '\n';
const hash = (v) => createHash('sha256').update(v).digest('hex');
const command = (file, args) => execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout: 20000 }).trim();
const status = () => JSON.parse(command('portly', ['status', '--json']));
const servers = (s) => [...s.projects.flatMap((p) => p.servers), ...(s.temporaryServers ?? [])];
function isolated(s) {
  const other = competingFlameServers(servers(s), { root: ROOT, allowedPorts: [5199, port] })
    .filter((s) => /\bC2[12]\b/.test(s.projectName));
  assert.equal(other.length, 0, `Campagne GPU C21/C22 active : ${other.map((s) => s.projectName).join(', ')}`);
}
async function source() {
  const files = command('git', ['ls-files', 'src', 'electron', 'index.html', 'vite.config.ts', 'package-lock.json']).split('\n').filter(Boolean);
  return Object.fromEntries(await Promise.all(files.map(async (f) => [f, hash(await readFile(join(ROOT, f)))])));
}
// Installed only in this campaign's isolated page, after the studio is ready.
// No field readback, private kernel call, camera edit or quality override.
function installCapture() {
  const c = window.__FLAME_CORE__, canvas = c.renderer.domElement;
  const state = window.__C23__ = { still: null, frames: [], events: [], visibility: [], nextSequence: 80 };
  const metadata = (m) => ({ simulationTime: m.simulationTime, atMs: performance.now(), capturedAt: new Date().toISOString(),
    quality: structuredClone(c.quality), renderParams: structuredClone(c.renderParams), camera: c.getCameraPose(),
    view: c.camera.view && { ...c.camera.view }, dims: [...m.dims], tier: m.tier, preset: m.preset });
  state.visibility.push({ atMs: performance.now(), state: document.visibilityState });
  const visibility = () => state.visibility.push({ atMs: performance.now(), state: document.visibilityState });
  document.addEventListener('visibilitychange', visibility);
  const unsubscribe = c.onMetrics((m) => {
    try {
      if (state.nextSequence <= 100 && m.simulationTime + 1e-8 >= state.nextSequence / 10) {
        const target = state.nextSequence++ / 10;
        // Snapshot the composed native frame immediately, before its canvas is cleared.
        state.frames.push({ target, ...metadata(m), png: canvas.toDataURL('image/png') });
      }
      const next = state.events.length === 0 ? 4 : state.events.length === 1 ? 8 : 12;
      if (state.events.length < 3 && m.simulationTime + 1e-8 >= next) {
        c.stop();
        state.still = { target: next, ...metadata(m) };
        state.events.push(state.still);
      }
    } catch (e) { c.stop(); state.error = e.stack; }
  });
  state.dispose = () => { unsubscribe(); document.removeEventListener('visibilitychange', visibility); };
}
async function main(resources) {
  assert.ok(Number.isInteger(port) && port >= 5200 && port <= 65535);
  await resources.acquire('GPU campaign lock', () => acquireCampaignLock('planche de jugement (C23)'), (release) => release());
  await mkdir(out, { recursive: true });
  // Never silently overwrite a prior proof set.
  try { await readFile(join(out, 'capture-manifest.json')); throw new Error('Sortie déjà capturée : choisir --out.'); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const report = { method: 'C23-native-studio-simulation-time-v1', startedAt: new Date().toISOString(),
    commit: command('git', ['rev-parse', 'HEAD']), viewport: VIEWPORT, dpr: 1, mode: 'development',
    sequence: { from: 8, to: 10, interval: 0.1, frames: 21, clock: 'simulation' },
    note: 'Arrêts explicites pour les trois captures studio ; séquence native continue de 8 à 10 s après la capture à 8 s. Aucun relevé de performance.',
    sourceBefore: await source(), portlyBefore: status(), runs: [], errors: [] };
  isolated(report.portlyBefore);
  let owned = false;
  const save = () => writeFile(join(out, 'capture-manifest.json'), json(report));
  try {
    const project = report.portlyBefore.projects.find((p) => p.name === PROJECT);
    if (project) assert.equal(project.root, ROOT);
    else command('portly', ['add-project', '--name', PROJECT, '--path', ROOT, '--json']);
    let registered = project?.servers.find((s) => s.name === 'studio');
    if (registered) {
      assert.equal(registered.port, port);
      // Reuse only the dedicated dev server of this checkout, never a preview of a stale dist/.
      assert.equal(registered.command?.trim(), STUDIO_COMMAND, `Serveur ${SERVER} enregistré avec une autre commande.`);
    }
    else {
      report.portBefore = JSON.parse(command('portly', ['port', String(port), '--json']));
      command('portly', ['add-server', '--project', PROJECT, '--name', 'studio', '--command', STUDIO_COMMAND, '--port', String(port), '--json']);
    }
    if (registered?.state !== 'running') { command('portly', ['start', SERVER, '--json']); owned = true; }
    for (let i = 0; i < 40; i++) {
      if (servers(status()).some((s) => s.projectName === PROJECT && s.name === 'studio' && s.state === 'running' && s.healthy)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    assert.equal((await fetch(`http://localhost:${port}/`)).status, 200);
    await withPersistentBrowser(out, chromium, { headless: false, viewport: VIEWPORT, deviceScaleFactor: 1,
      args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] }, async (context, resources) => {
      report.browser = context.browser().version();
      await context.addInitScript(() => localStorage.clear());
      const page = context.pages()[0];
      report.host = { platform: os.platform(), release: os.release(), cpu: os.cpus()[0].model, load: os.loadavg() };
      for (const [preset, tier] of [['bougie', 'M'], ['bougie', 'L'], ['bois', 'M'], ['torche', 'M']]) {
        resources.check();
        isolated(status());
        const run = { preset, tier, url: `http://localhost:${port}/?preset=${preset}&tier=${tier}`, stills: [], errors: [], warnings: [] };
        report.runs.push(run);
        const onError = (e) => run.errors.push(e.message);
        const onConsole = (m) => { if (m.type() === 'error') run.errors.push(m.text()); else if (m.type() === 'warning') run.warnings.push(m.text()); };
        page.on('pageerror', onError); page.on('console', onConsole);
        // Each recipe starts without any prior scene/autosave/audio preference.
        await context.clearCookies();
        await page.goto(run.url);
        await page.bringToFront();
        await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 120000 });
        run.initial = await page.evaluate(() => {
          const c = window.__FLAME_CORE__;
          return { preset: c.presetId, tier: c.gridTier, camera: c.getCameraPose(), userAgent: navigator.userAgent,
            visibility: document.visibilityState, canvas: { width: c.renderer.domElement.width, height: c.renderer.domElement.height },
            adapter: c.renderer.backend.device.adapterInfo && { ...c.renderer.backend.device.adapterInfo },
            simulationTime: c.solverForTools.simulationTime, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches };
        });
        assert.equal(run.initial.preset, preset); assert.equal(run.initial.tier, tier);
        assert.equal(run.initial.visibility, 'visible'); assert.ok(run.initial.simulationTime < 4);
        await page.evaluate(installCapture);
        for (const target of [4, 8, 12]) {
          resources.check();
          await page.waitForFunction((t) => window.__C23__.error || window.__C23__.still?.target === t, target, { timeout: 180000 });
          const error = await page.evaluate(() => window.__C23__.error);
          assert.ok(!error, error);
          const file = `${preset}-${tier}-${target}s.png`;
          await page.screenshot({ path: join(out, file) });
          const meta = await page.evaluate(() => window.__C23__.still);
          assert.ok(Math.abs(meta.simulationTime - target) <= 1 / 30 + 1e-7);
          run.stills.push({ ...meta, file, sha256: hash(await readFile(join(out, file))) });
          console.log(`[C23] ${file} t=${meta.simulationTime.toFixed(4)}`);
          if (target !== 12) await page.evaluate(() => { window.__C23__.still = null; window.__FLAME_CORE__.start(); });
        }
        run.sequence = await page.evaluate(() => window.__C23__.frames);
        assert.equal(run.sequence.length, 21);
        await mkdir(join(out, `${preset}-${tier}-sequence`), { recursive: true });
        for (const [i, frame] of run.sequence.entries()) {
          assert.ok(Math.abs(frame.simulationTime - frame.target) <= 1 / 30 + 1e-7);
          const bytes = Buffer.from(frame.png.split(',')[1], 'base64');
          delete frame.png;
          frame.file = `${preset}-${tier}-sequence/${String(i).padStart(2, '0')}.png`;
          frame.sha256 = hash(bytes);
          await writeFile(join(out, frame.file), bytes);
        }
        run.visibility = await page.evaluate(() => { const s = window.__C23__; s.dispose(); return s.visibility; });
        assert.ok(run.visibility.every((e) => e.state === 'visible'));
        page.off('pageerror', onError); page.off('console', onConsole);
        assert.equal(run.errors.length, 0, run.errors.join('\n'));
        // A C21/C22 campaign started during this run would have shared the GPU: stop, the set is incomplete.
        isolated(status());
        await save();
      }
    });
  } catch (e) { report.errors.push(e.stack); process.exitCode = 1; }
  finally {
    if (owned) report.stop = JSON.parse(command('portly', ['stop', SERVER, '--json']));
    report.portlyAfter = status(); report.sourceAfter = await source();
    try { isolated(report.portlyAfter); report.isolatedAfter = true; }
    catch (e) { report.isolatedAfter = false; report.errors.push(e.message); }
    report.sourceUnchanged = JSON.stringify(report.sourceBefore) === JSON.stringify(report.sourceAfter);
    report.finishedAt = new Date().toISOString();
    report.complete = !report.errors.length && report.isolatedAfter && report.sourceUnchanged && report.runs.length === 4 && report.runs.every((r) => r.stills.length === 3 && r.sequence?.length === 21 && !r.errors.length);
    if (!report.complete) process.exitCode = 1;
    await save();
    console.log(`[C23] ${report.complete ? 'Captures terminées' : 'INCOMPLET'} : ${out}`);
  }
}
if (values.help) console.log('node scripts/refonte/judgment-campaign.mjs [--port 5223] [--out artifacts/refonte/C23]\nChromium visible, Portly dédié arrêté en finally, quatre vues studio. Ne pas chevaucher les campagnes C21/C22.');
else await withCampaignScope(main);
