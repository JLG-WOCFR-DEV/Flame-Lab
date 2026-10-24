#!/usr/bin/env node
/** C22: compositor screencast only, offline image analysis after each cold/warm pair. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { withCampaignScope, withPersistentBrowser, withScreencast, createCaptureWrites } from './campaign-scope.mjs';
import { DETECTOR, detectorFor, PNG, referenceMask, coverage, firstStable, stats } from './first-pixel-analysis.mjs';
import { acquireCampaignLock, competingFlameServers } from './flame-server-guard.mjs';
const ROOT = resolve(import.meta.dirname, '../..');
const PRESETS = ['bougie', 'bois', 'torche', 'brasier', 'lance', 'fumee'];
const VIEWPORT = { width: 1280, height: 900 };
// Visibility preserves layout, framing and preview loading/animation logic.
const CSS = `html, body { background: #0b0b0e !important; }
body * { visibility: hidden !important; }
canvas#stage, canvas#flame-viewport { visibility: visible !important; }
[data-flame-preview], [data-flame-preview] *, #preview { visibility: hidden !important; }`;
const direct = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const { values } = direct ? parseArgs({ options: {
  'base-url': { type: 'string', default: 'http://localhost:5222' },
  out: { type: 'string' }, presets: { type: 'string', default: PRESETS.join(',') },
  surfaces: { type: 'string', default: 'studio,bench' }, rounds: { type: 'string', default: '3' },
  'analyze-only': { type: 'boolean' }, help: { type: 'boolean' },
} }) : { values: {} };
const json = (v) => JSON.stringify(v, null, 2) + '\n';
const command = (file, args) => {
  try { return execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout: 15000 }).trim(); }
  catch (e) { return { error: e.message }; }
};
function conditions() {
  const status = JSON.parse(command('portly', ['status', '--json']));
  const active = [...status.projects.flatMap((p) => p.servers), ...status.temporaryServers].filter((s) => s.state === 'running');
  return { at: new Date().toISOString(), load: os.loadavg(), freeMemory: os.freemem(),
    activeServers: active.map(({ id, directory, projectName, name, pid, port, healthy }) => ({ id, directory, projectName, name, pid, port, healthy })),
    processes: command('ps', ['-A', '-o', 'pid,pcpu,pmem,comm', '-r']), thermal: command('pmset', ['-g', 'therm']) };
}
async function hashes(directory) {
  const out = {};
  async function visit(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await visit(path);
      else out[relative(ROOT, path)] = createHash('sha256').update(await readFile(path)).digest('hex');
    }
  }
  await visit(directory);
  return out;
}
export function initObserver() {
  const raw = window.__C22__ = { timeOrigin: performance.timeOrigin, firstRafMs: null, firstRafCallbackMs: null,
    visibility: [{ atMs: performance.now(), state: document.visibilityState }], referenceTimerMs: null };
  requestAnimationFrame((t) => { raw.firstRafMs = t; raw.firstRafCallbackMs = performance.now(); });
  document.addEventListener('visibilitychange', () => raw.visibility.push({ atMs: performance.now(), state: document.visibilityState }));
  setTimeout(() => { raw.referenceTimerMs = performance.now(); }, Math.max(0, 10000 - performance.now()));
}
export async function capture(page, cdp, url, directory, mode) {
  return withCampaignScope(async (resources) => {
    await mkdir(join(directory, 'frames'), { recursive: true });
    const frames = [], writes = createCaptureWrites(), errors = [], consoleErrors = [];
    const onError = (e) => errors.push(e.message);
    const onConsole = (e) => { if (e.type() === 'error') consoleErrors.push(e.text()); };
    const pageListeners = await resources.acquire('page error listeners', async () => {
      page.on('pageerror', onError); page.on('console', onConsole); return Symbol();
    }, () => { page.off('pageerror', onError); page.off('console', onConsole); });
    let frameError;
    const onFrame = ({ data, metadata, sessionId }) => {
      // ACK immediately. No image decoding or application calls in this handler.
      writes.add(cdp.send('Page.screencastFrameAck', { sessionId }).catch((e) => { frameError = e.message; }));
      const file = `frames/${String(frames.length).padStart(5, '0')}.png`;
      frames.push({ file, metadata, receivedEpochMs: Date.now() });
      writes.add(writeFile(join(directory, file), Buffer.from(data, 'base64')));
    };
    let raw;
    await withScreencast(cdp, onFrame, () => writes.flush(), async () => {
      if (mode === 'cold') await page.goto(url, { waitUntil: 'commit', timeout: 30000 });
      else await page.reload({ waitUntil: 'commit', timeout: 30000 });
      // At "commit" the parser may not have created <head> yet: wait for it (1 ms polling) before injecting.
      await page.waitForFunction(() => document.head !== null, null, { polling: 1, timeout: 30000 });
      await page.addStyleTag({ content: CSS });
      const styleInjectedMs = await page.evaluate(() => performance.now());
      // All startup images come from CDP, including the reference around 10 s.
      const now = await page.evaluate(() => performance.now());
      await page.waitForTimeout(Math.max(0, 11000 - now));
      raw = await page.evaluate(() => {
        const core = window.__FLAME_CORE__;
        const canvas = document.querySelector('#flame-viewport, #stage');
        return { observer: window.__C22__, endedMs: performance.now(), visibility: document.visibilityState,
          viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio }, userAgent: navigator.userAgent,
          canvas: canvas && { width: canvas.width, height: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight },
          previews: [...document.querySelectorAll('[data-flame-preview], #preview')].map((e) => ({ visibility: getComputedStyle(e).visibility })),
          core: core && { preset: core.presetId, tier: core.gridTier, running: core.isRunning, paused: core.isPaused,
            startupTimings: core.startupTimings, startupPreparationMs: core.startupPreparationMs,
            simulationTime: core.solverForTools.simulationTime, quality: structuredClone(core.quality) },
          entries: performance.getEntries().filter((e) => ['mark', 'measure', 'navigation', 'paint', 'resource'].includes(e.entryType)).map((e) => e.toJSON()) };
      });
      raw.styleInjectedMs = styleInjectedMs;
    });
    await resources.release(pageListeners);
    assert.ok(raw?.observer, 'Observateur initial absent.');
    raw.frames = frames.map((f) => ({ ...f, navigationMs: f.metadata.timestamp * 1000 - raw.observer.timeOrigin }));
    Object.assign(raw, { url, mode, errors, consoleErrors, frameError });
    await writeFile(join(directory, 'raw.json'), json(raw));
    return raw;
  });
}
export async function analyze(directory, raw) {
  const frames = raw.frames.filter((f) => f.navigationMs >= raw.styleInjectedMs && Number.isFinite(f.navigationMs));
  const reference = frames.reduce((a, b) => Math.abs(a.navigationMs - DETECTOR.referenceMs) <= Math.abs(b.navigationMs - DETECTOR.referenceMs) ? a : b);
  const ref = PNG.sync.read(await readFile(join(directory, reference.file)));
  const preset = new URL(raw.url).searchParams.get('preset');
  const surface = new URL(raw.url).pathname === '/core.html' ? 'bench' : 'studio';
  // Fixed calibration ROIs exclude warm props/ground. They never use startup markers.
  const ceilings = { bougie: 350, bois: 410, torche: 540, brasier: 570, lance: 470, fumee: 560 };
  const roi = [0, 0, 1280, Math.min(900, ceilings[preset] + (surface === 'bench' ? 166 : 0))];
  const detector = detectorFor(preset);
  const mask = referenceMask(ref, detector, roi);
  const reasons = [];
  if (Math.abs(reference.navigationMs - DETECTOR.referenceMs) > DETECTOR.referenceToleranceMs) reasons.push('Référence trop éloignée de 10 s.');
  if (!Number.isFinite(raw.observer.firstRafMs)) reasons.push('Premier rAF absent.');
  if (mask.length < DETECTOR.minimumMaskPixels) reasons.push('Masque chaud insuffisant.');
  if (raw.visibility !== 'visible' || raw.observer.visibility.some((e) => e.state !== 'visible')) reasons.push('Onglet masqué.');
  if (raw.errors.length || raw.consoleErrors.length || raw.frameError) reasons.push('Erreur page/capture.');
  if (!raw.core?.running || raw.core.paused || raw.core.simulationTime <= 0) reasons.push('Simulation inactive.');
  if (JSON.stringify(raw.viewport) !== JSON.stringify({ ...VIEWPORT, dpr: 1 }) || ref.width !== 1280 || ref.height !== 900) reasons.push('Viewport/DPR incorrect.');
  if (raw.previews.some((p) => p.visibility !== 'hidden')) reasons.push('Aperçu non masqué.');
  if (raw.styleInjectedMs >= (raw.entries.find((e) => e.name === 'flame-preview:first-visible')?.startTime ?? Infinity)) reasons.push('Style injecté trop tard.');
  let stable = 0;
  for (const frame of frames) {
    const image = PNG.sync.read(await readFile(join(directory, frame.file)));
    assert.equal(image.width, ref.width); assert.equal(image.height, ref.height);
    frame.coverage = coverage(image, mask, detector);
    stable = frame.coverage >= DETECTOR.coverage ? stable + 1 : 0;
    if (stable >= DETECTOR.stableFrames) break;
  }
  const i = firstStable(frames, detector), selected = i === null ? null : frames[i], previous = i > 0 ? frames[i - 1] : null;
  if (i === null) reasons.push('Aucune séquence stable de trois images.');
  if (selected && (!previous || previous.coverage >= DETECTOR.coverage)) reasons.push('Transition sans image précédente négative.');
  await writeFile(join(directory, 'reference.png'), await readFile(join(directory, reference.file)));
  const maskImage = new PNG({ width: ref.width, height: ref.height });
  for (const offset of mask) maskImage.data.set([255, 255, 255, 255], offset);
  await writeFile(join(directory, 'mask.png'), PNG.sync.write(maskImage));
  if (selected) {
    await writeFile(join(directory, 'selected.png'), await readFile(join(directory, selected.file)));
    if (previous) await writeFile(join(directory, 'previous.png'), await readFile(join(directory, previous.file)));
  }
  const result = { valid: !reasons.length, reasons, detector, roi, maskPixels: mask.length,
    reference: { file: reference.file, navigationMs: reference.navigationMs },
    firstRafMs: raw.observer.firstRafMs, selected, previous,
    confirmation: i === null ? null : frames[i + DETECTOR.stableFrames - 1],
    navigationMs: selected?.navigationMs ?? null,
    fromFirstRafMs: selected ? selected.navigationMs - raw.observer.firstRafMs : null,
    meetsCriterion: !reasons.length && selected.navigationMs - raw.observer.firstRafMs < 2000,
    frameCount: frames.length, frames: frames.map(({ file, navigationMs, coverage }) => ({ file, navigationMs, coverage })),
    markers: raw.entries.filter((e) => e.entryType === 'mark' && /flame-preview|preview-hidden/.test(e.name)) };
  await writeFile(join(directory, 'analysis.json'), json(result));
  return result;
}
function summary(report) {
  const lines = ['| Recette | Interface | Cache | n valide | Depuis navigation ms : médiane [min–max] | Depuis 1er rAF ms : médiane [min–max] | <2 s |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: |'];
  const format = (s) => s ? `${s.median.toFixed(1)} [${s.min.toFixed(1)}–${s.max.toFixed(1)}]` : '—';
  for (const preset of report.presets) for (const surface of report.surfaces) for (const mode of ['cold', 'warm']) {
    const cases = report.runs.filter((r) => r.preset === preset && r.surface === surface && r.mode === mode);
    const valid = cases.filter((r) => r.analysis.valid);
    lines.push(`| ${preset} | ${surface} | ${mode} | ${valid.length}/${cases.length} | ${format(stats(valid.map((r) => r.analysis.navigationMs)))} | ${format(stats(valid.map((r) => r.analysis.fromFirstRafMs)))} | ${valid.filter((r) => r.analysis.meetsCriterion).length}/${cases.length} |`);
  }
  if (report.invalidated) lines.unshift(`**Campagne invalidée : ${report.invalidated}.** Ces temps ne qualifient rien.`, '');
  return lines.join('\n') + '\n';
}
/** Every required measurement must exist and qualify; returns the reason when one does not. */
function invalidRunsReason(report) {
  const expected = [];
  for (let round = 1; round <= report.rounds; round++) for (const preset of report.presets) for (const surface of report.surfaces) {
    for (const mode of ['cold', 'warm']) expected.push(`${String(round).padStart(2, '0')}-${preset}-${surface}-${mode}`);
  }
  const present = new Set(report.runs.map((r) => r.id));
  const missing = expected.filter((id) => !present.has(id));
  const unexpected = [...present].filter((id) => !expected.includes(id));
  const invalid = report.runs.filter((r) => !r.analysis?.valid).map((r) => r.id);
  const reasons = [
    missing.length && `${missing.length} mesure(s) absente(s) : ${missing.join(', ')}`,
    unexpected.length && `${unexpected.length} mesure(s) hors matrice : ${unexpected.join(', ')}`,
    invalid.length && `${invalid.length} mesure(s) invalide(s) : ${invalid.join(', ')}`,
  ].filter(Boolean);
  return reasons.length ? reasons.join(' ; ') : null;
}
async function main(resources) {
  const out = resolve(ROOT, values.out ?? `artifacts/refonte/C22/campaign-${Date.now()}`);
  if (values['analyze-only']) {
    const report = JSON.parse(await readFile(join(out, 'campaign.json'), 'utf8'));
    for (const run of report.runs) run.analysis = await analyze(join(out, run.id), JSON.parse(await readFile(join(out, run.id, 'raw.json'), 'utf8')));
    report.detector = DETECTOR;
    // Reanalysis re-judges the captures only: an invalidation from the capture itself (competitor, rebuilt dist) stands.
    if (report.invalidatedBy === 'runs') { delete report.invalidated; delete report.invalidatedBy; }
    const reason = invalidRunsReason(report);
    if (reason && !report.invalidated) Object.assign(report, { invalidated: reason, invalidatedBy: 'runs' });
    await writeFile(join(out, 'campaign.json'), json(report));
    await writeFile(join(out, 'summary.md'), summary(report));
    if (report.invalidated) throw new Error(`Campagne invalidée : ${report.invalidated}`);
    return;
  }
  const presets = values.presets.split(','), surfaces = values.surfaces.split(','), rounds = Number(values.rounds);
  assert.ok(presets.every((p) => PRESETS.includes(p)) && new Set(presets).size === presets.length);
  assert.ok(surfaces.every((s) => ['studio', 'bench'].includes(s)) && new Set(surfaces).size === surfaces.length);
  assert.ok(Number.isInteger(rounds) && rounds > 0 && rounds <= 3);
  const base = new URL(values['base-url']);
  assert.ok(['localhost', '127.0.0.1'].includes(base.hostname) && Number(base.port) >= 5200);
  await resources.acquire('GPU campaign lock', () => acquireCampaignLock('premier pixel (C22)'), (release) => release());
  // Any other Flame server may host a concurrent GPU campaign; only this one and the main dev server (5199) are tolerated.
  const competitors = (snapshot) => competingFlameServers(snapshot.activeServers.map((s) => ({ ...s, state: 'running' })),
    { root: ROOT, allowedPorts: [Number(base.port), 5199] }).map((s) => `${s.projectName}:${s.port}`);
  const initial = conditions();
  assert.ok(initial.activeServers.some((s) => s.port === Number(base.port) && s.healthy && s.directory === ROOT), 'Serveur Portly sain dédié au worktree requis.');
  // Timings are published as production ones: the served port must be this checkout's Vite preview of dist/.
  const portly = JSON.parse(command('portly', ['status', '--json']));
  const served = [...portly.projects.flatMap((p) => p.servers), ...(portly.temporaryServers ?? [])]
    .find((s) => s.port === Number(base.port) && s.state === 'running');
  assert.ok(served && served.directory === ROOT && /^node scripts\/refonte\/serve-first-pixel\.mjs\s*$/.test(served.command ?? ''),
    `Le port ${base.port} doit servir l’aperçu de production C22 (node scripts/refonte/serve-first-pixel.mjs) de cette copie.`);
  await readFile(join(ROOT, 'dist/index.html')); // Preview serves dist/: refuse a missing build.
  assert.deepEqual(competitors(initial), [], 'Autre serveur Flame actif.');
  await mkdir(resolve(out, '..'), { recursive: true }); // artifacts/ is ignored: absent on a clean checkout.
  await mkdir(out); // Refuse to overwrite a campaign.
  const report = { method: 'flame-core-c22-screencast-first-simulated-pixel-v1', startedAt: new Date().toISOString(),
    commit: command('git', ['rev-parse', 'HEAD']), branch: command('git', ['branch', '--show-current']),
    source: await hashes(join(ROOT, 'src/core')), build: await hashes(join(ROOT, 'dist')),
    scriptHashes: await hashes(join(ROOT, 'scripts/refonte')), machine: { cpu: os.cpus()[0].model, cpus: os.cpus().length,
      totalMemory: os.totalmem(), os: os.version(), architecture: os.arch(), power: command('pmset', ['-g', 'batt']) },
    baseUrl: base.href, viewport: VIEWPORT, dpr: 1, channel: 'chrome', headless: false, css: CSS,
    presets, surfaces, rounds, detector: DETECTOR, faintSourceDetector: detectorFor('fumee'), conditionsBefore: initial, runs: [] };
  const save = async () => { await writeFile(join(out, 'campaign.json'), json(report)); await writeFile(join(out, 'summary.md'), summary(report)); };
  // Concurrent GPU work or a rebuilt dist/ would corrupt the timings: stop and mark the campaign invalid.
  const invalidate = async (reason, by = 'capture') => {
    Object.assign(report, { invalidated: reason, invalidatedBy: by }); await save(); throw new Error(`Campagne invalidée : ${reason}`);
  };
  const checkCompetitors = async (when) => {
    const found = competitors(conditions());
    if (found.length) await invalidate(`serveur Flame concurrent ${when} : ${found.join(', ')}`);
  };
  await save();
  for (let round = 1; round <= rounds; round++) for (const preset of presets) for (const surface of surfaces) {
    await checkCompetitors('avant la paire');

    const pair = [];
    await withPersistentBrowser(out, chromium, { channel: 'chrome', headless: false, viewport: VIEWPORT,
        deviceScaleFactor: 1, reducedMotion: 'no-preference', args: ['--window-position=0,0'],
        ignoreDefaultArgs: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] }, async (context, resources, profile) => {
      const browser = context.browser();
      report.browser = browser.version();
      const info = await resources.acquire('browser CDP', () => browser.newBrowserCDPSession(), (session) => session.detach());
      report.gpu ??= (await info.send('SystemInfo.getInfo')).gpu;
      const processes = await info.send('SystemInfo.getProcessInfo');
      const browserPid = processes.processInfo.find((p) => p.type === 'browser')?.id;
      await resources.release(info);
      await context.addInitScript(initObserver);
      const page = context.pages()[0];
      await page.bringToFront();
      const cdp = await resources.acquire('page CDP', () => context.newCDPSession(page), (session) => session.detach());
      const url = new URL(surface === 'studio' ? '/' : '/core.html', base);
      url.searchParams.set('preset', preset);
      for (const mode of ['cold', 'warm']) {
        resources.check();
        const id = `${String(round).padStart(2, '0')}-${preset}-${surface}-${mode}`;
        console.log(`[C22] capture ${id}`);
        const raw = await capture(page, cdp, url.href, join(out, id), mode);
        pair.push({ id, preset, surface, mode, round, browserPid, profileToken: profile.split('/').at(-1), raw });
      }
      await resources.release(cdp);
    });
    // A competitor that appeared during the pair discards it before it is reported.
    await checkCompetitors('pendant la paire');
    for (const { raw, ...run } of pair) {
      run.analysis = await analyze(join(out, run.id), raw);
      report.runs.push(run);
      console.log(`[C22] ${run.id} ${run.analysis.valid ? 'valide' : run.analysis.reasons.join('; ')} nav=${run.analysis.navigationMs?.toFixed(1)} rAF=${run.analysis.fromFirstRafMs?.toFixed(1)} masque=${run.analysis.maskPixels}`);
    }
    await save();
  }
  report.endedAt = new Date().toISOString(); report.conditionsAfter = conditions();
  report.sourceAfter = await hashes(join(ROOT, 'src/core'));
  report.buildAfter = await hashes(join(ROOT, 'dist'));
  if (JSON.stringify(report.sourceAfter) !== JSON.stringify(report.source)) await invalidate('src/core modifié pendant la campagne');
  if (JSON.stringify(report.buildAfter) !== JSON.stringify(report.build)) await invalidate('dist/ servi modifié pendant la campagne');
  if (competitors(report.conditionsAfter).length) await invalidate('serveur Flame concurrent en fin de campagne');
  // Every required measurement must qualify: one invalid capture fails the whole campaign (runs stay recorded).
  const invalidRuns = invalidRunsReason(report);
  if (invalidRuns) await invalidate(invalidRuns, 'runs');
  await save();
  console.log(`[C22] ${report.runs.length} mesures : ${relative(ROOT, out)}`);
}
if (direct && values.help) console.log('node scripts/refonte/first-pixel-campaign.mjs [--base-url http://localhost:5222] [--out artifacts/refonte/C22/name] [--presets bois] [--surfaces studio,bench] [--rounds 3] [--analyze-only]');
else if (direct) await withCampaignScope(main);
