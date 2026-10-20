#!/usr/bin/env node
/** C12: explicit, headed cadence campaign. Start the worktree server via Portly first. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PRESETS = ['bougie', 'bois', 'torche', 'brasier', 'lance', 'fumee'];
const TIERS = ['S', 'M', 'L'];
const WARMUP_MS = 5_000;
const MEASURE_MS = 10_000;
const VIEWPORT = { width: 1280, height: 900 };
const ARGS = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0'];
const { values } = parseArgs({ options: {
  'base-url': { type: 'string', default: 'http://localhost:5212' },
  presets: { type: 'string', default: PRESETS.join(',') },
  tiers: { type: 'string', default: TIERS.join(',') },
  out: { type: 'string' },
  label: { type: 'string', default: 'machine partagée' },
  'timeout-ms': { type: 'string', default: '120000' },
  help: { type: 'boolean' },
  'self-test': { type: 'boolean' },
} });

// Keep pauses, missed frames and outliers. HUD metrics are smoothed and cannot
// reconstruct either the median cadence or the p95 of individual intervals.
function statistics(intervals) {
  assert.ok(intervals.length > 0 && intervals.every((v) => Number.isFinite(v) && v > 0), 'Intervalles absents ou invalides.');
  const sorted = [...intervals].sort((a, b) => a - b);
  const rates = intervals.map((ms) => 1000 / ms).sort((a, b) => a - b);
  const median = (a) => a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
  const elapsedMs = intervals.reduce((a, b) => a + b, 0);
  return { frames: intervals.length, elapsedMs, medianFps: median(rates),
    meanFps: intervals.length * 1000 / elapsedMs, medianIntervalMs: median(sorted),
    p95IntervalMs: sorted[Math.ceil(sorted.length * 0.95) - 1], maxIntervalMs: sorted.at(-1),
    intervalsOver20Ms: intervals.filter((ms) => ms > 20).length,
    intervalsOver250Ms: intervals.filter((ms) => ms > 250).length };
}

function selection(value, allowed) {
  const items = value.split(',');
  assert.ok(items.length && items.every((item) => allowed.includes(item)), `Valeurs attendues : ${allowed.join(',')}.`);
  assert.equal(new Set(items).size, items.length, 'Sélection dupliquée.');
  return items;
}

function json(value) {
  return JSON.stringify(value, (_key, item) => typeof item === 'number' && !Number.isFinite(item) ? String(item) : item, 2) + '\n';
}

function command(file, args) {
  try { return execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout: 10_000 }).trim(); }
  catch { return null; }
}

async function sourceEvidence() {
  const tracked = command('git', ['ls-files', 'src/core', 'src/core-app', 'core.html', 'package-lock.json', 'vite.config.ts'])?.split('\n') ?? [];
  const files = [...new Set([...tracked, 'package.json', 'scripts/refonte/perf-campaign.mjs'])];
  const hashes = {};
  for (const file of files) hashes[file] = createHash('sha256').update(await readFile(join(ROOT, file))).digest('hex');
  return { commit: command('git', ['rev-parse', 'HEAD']), branch: command('git', ['branch', '--show-current']),
    worktreeStatus: command('git', ['status', '--short']), sha256: hashes };
}

// This script observes only CPU metadata and rAF timestamps: no field readback,
// additional renderer/device, queue fence, parameter change or screenshot.
async function measure(page, expected, timeoutMs) {
  await page.bringToFront();
  await page.waitForFunction(() => window.__FLAME_CORE__
    || /Impossible|GPU perdu/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: timeoutMs });
  const ready = await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    if (!core) throw new Error(document.querySelector('#status')?.textContent ?? 'Cœur absent.');
    return { preset: core.presetId, tier: core.gridTier, startupTimings: { ...core.startupTimings },
      navigationToReadyObservedMs: performance.now(),
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      canvas: { width: core.renderer.domElement.width, height: core.renderer.domElement.height },
      userAgent: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches };
  });
  assert.equal(ready.preset, expected.preset);
  assert.equal(ready.tier, expected.tier);
  assert.deepEqual(ready.viewport, { ...VIEWPORT, dpr: 1 });
  assert.deepEqual(ready.canvas, VIEWPORT);
  for (const phase of ['renderer-init', 'scene-setup', 'solver-compute', 'scene-compile', 'volume-compile', 'render-pipeline', 'seed-frame']) {
    assert.ok(Number.isFinite(ready.startupTimings[phase]) && ready.startupTimings[phase] >= 0, `startupTimings.${phase} absent.`);
  }

  const raw = await page.evaluate(({ warmupMs, measureMs, timeoutMs }) => new Promise((resolve, reject) => {
    const core = window.__FLAME_CORE__;
    const rafTimestampsMs = [];
    const coreFrames = [];
    const qualityChanges = [];
    const visibilityEvents = [{ atMs: performance.now(), state: document.visibilityState, focused: document.hasFocus() }];
    let firstRaf = null, measurementStart = null, previousQuality = '', raf;
    let qualityStart, qualityEnd, firstMetrics, lastMetrics;
    const onVisibility = () => visibilityEvents.push({ atMs: performance.now(), state: document.visibilityState, focused: document.hasFocus() });
    document.addEventListener('visibilitychange', onVisibility);
    const unsubscribe = core.onMetrics((metrics) => {
      if (measurementStart === null) return;
      const now = performance.now();
      const q = metrics.quality;
      // A compact snapshot at every actual core frame; retain full governor
      // state at boundaries and settings changes without cloning its window.
      coreFrames.push({ atMs: now, rafTimeMs: document.timeline.currentTime, fps: metrics.fps,
        smoothedIntervalMs: metrics.frameIntervalMs, cpuFrameMs: metrics.cpuFrameMs,
        substeps: metrics.substeps, simulationTime: metrics.simulationTime, droppedSeconds: metrics.droppedSeconds });
      firstMetrics ??= structuredClone(metrics);
      lastMetrics = { ...metrics, quality: undefined };
      qualityEnd = q; // Immutable governor state; serialized only at the end.
      const key = JSON.stringify([q.raySteps, q.renderScale, q.pressureCycles, q.suggestedTier]);
      if (key !== previousQuality) {
        qualityChanges.push({ atMs: now, quality: structuredClone(q) });
        previousQuality = key;
      }
    });
    const finish = (error) => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibility);
      if (error) { reject(new Error(error)); return; }
      resolve({ firstRafMs: firstRaf, measurementStartMs: measurementStart,
        warmupElapsedMs: measurementStart - firstRaf, rafTimestampsMs, coreFrames,
        qualityStart, qualityEnd, qualityChanges, firstMetrics, lastMetrics, visibilityEvents,
        navigationVisibilityEvents: window.__C12_VISIBILITY__,
        visibilityAtEnd: document.visibilityState, focusedAtEnd: document.hasFocus(),
        performanceEntries: performance.getEntries().filter((e) => e.name.startsWith('flame-core:')).map((e) => e.toJSON()),
        navigationEntry: performance.getEntriesByType('navigation')[0]?.toJSON() });
    };
    const timer = setTimeout(() => finish('Fenêtre rAF incomplète (onglet masqué, moteur arrêté ou délai dépassé).'), timeoutMs);
    const tick = (timestamp) => {
      firstRaf ??= timestamp;
      if (measurementStart === null && timestamp - firstRaf >= warmupMs) {
        measurementStart = timestamp;
        qualityStart = structuredClone(core.quality);
      }
      if (measurementStart !== null) rafTimestampsMs.push(timestamp);
      if (measurementStart !== null && timestamp - measurementStart >= measureMs) { finish(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }), { warmupMs: WARMUP_MS, measureMs: MEASURE_MS, timeoutMs });
  const intervals = raw.rafTimestampsMs.slice(1).map((time, index) => time - raw.rafTimestampsMs[index]);
  const stats = statistics(intervals);
  const invalidReasons = [];
  if (raw.visibilityEvents.some((event) => event.state !== 'visible') || raw.visibilityAtEnd !== 'visible') invalidReasons.push('Onglet masqué pendant la chauffe/mesure.');
  if (raw.navigationVisibilityEvents.some((event) => event.state !== 'visible')) invalidReasons.push('Onglet masqué pendant le démarrage.');
  if (!raw.lastMetrics || raw.coreFrames.length < 2 || !(raw.lastMetrics.simulationTime > raw.firstMetrics.simulationTime)) invalidReasons.push('Aucune progression mesurable du cœur.');
  if (raw.coreFrames.length < stats.frames - stats.intervalsOver250Ms - 2) invalidReasons.push('Cadence rAF sans frames correspondantes du cœur.');
  return { ...ready, startupTotalMs: Object.values(ready.startupTimings).reduce((sum, value) => sum + value, 0),
    valid: invalidReasons.length === 0, invalidReasons, statistics: stats, raw };
}

function summaryMarkdown(report) {
  const f = (v) => Number.isFinite(v) ? v.toFixed(2) : '—';
  const lines = ['| Recette | Tier | Cache | FPS médian | p95 intervalle (ms) | Préparation (ms) | Rayons / échelle / cycles (fin) | Suggestion | Valide |',
    '| --- | --- | --- | ---: | ---: | ---: | --- | --- | --- |'];
  for (const entry of report.cases) for (const pass of entry.passes) {
    const q = pass.raw?.qualityEnd;
    lines.push(`| ${entry.preset} | ${entry.tier} | ${pass.cache} | ${f(pass.statistics?.medianFps)} | ${f(pass.statistics?.p95IntervalMs)} | ${f(pass.startupTotalMs)} | ${q ? `${q.raySteps} / ${q.renderScale} / ${q.pressureCycles}` : '—'} | ${q?.suggestedTier ?? '—'} | ${pass.valid ? 'oui' : 'NON'} |`);
  }
  return lines.join('\n') + '\n';
}

async function main() {
  await acquireCampaignLock('perf:core'); // One GPU campaign per machine; released at exit.
  const presets = selection(values.presets, PRESETS);
  const tiers = selection(values.tiers, TIERS);
  const timeoutMs = Number(values['timeout-ms']);
  assert.ok(Number.isSafeInteger(timeoutMs) && timeoutMs >= 30_000, 'Délai >= 30000 ms requis.');
  const base = new URL(values['base-url']);
  assert.ok(['http:', 'https:'].includes(base.protocol));
  const runId = new Date().toISOString().replaceAll(':', '-');
  const out = resolve(ROOT, values.out ?? `artifacts/refonte/C12/${runId}`);
  // Refuse overwriting evidence from a previous invocation.
  await mkdir(dirname(out), { recursive: true });
  await mkdir(out);
  const sourceBefore = await sourceEvidence();
  const packageJson = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  const report = { schemaVersion: 1, method: 'flame-core-visible-raf-campaign-v1', runId,
    startedAt: new Date().toISOString(), label: values.label, sourceBefore,
    conditions: { page: 'core.html', baseUrl: base.href, viewport: VIEWPORT, dpr: 1,
      warmupMs: WARMUP_MS, measureMs: MEASURE_MS, presets, tiers, order: 'preset, tier, cold then warm; sequential',
      cacheProtocol: 'New persistent Chromium profile/process per case; warm = same-page reload, same profile/process. OS/driver/Vite caches are not cleared.',
      timingProtocol: '5 s after first observed rAF with initialized core; then >=10 s rAF. All positive intervals retained, p95 nearest rank, median of 1000/interval.',
      startupProtocol: 'startupTimings are wall durations including awaited GPU completion, not isolated GPU timings or first visible flame.',
      governor: 'Active; no overrides. Full start/end state and settings changes retained.',
      headless: false, launchArgs: ARGS, sharedMachine: true, reducedMotion: 'no-preference',
      node: process.version, playwright: packageJson.devDependencies.playwright, three: packageJson.dependencies.three,
      vite: packageJson.devDependencies.vite, platform: os.platform(), release: os.release(), arch: os.arch(),
      cpu: os.cpus()[0]?.model, logicalCpus: os.cpus().length, totalMemoryBytes: os.totalmem(),
      osVersion: os.version(), macOS: os.platform() === 'darwin' ? command('sw_vers', []) : null,
      loadAtStart: os.loadavg() }, cases: [], below55MedianInM: [], errors: [] };
  let activeContext;
  const interrupted = () => { void activeContext?.close(); };
  process.once('SIGINT', interrupted);
  process.once('SIGTERM', interrupted);
  const save = async () => {
    await writeFile(join(out, 'campaign.json'), json(report));
    await writeFile(join(out, 'summary.md'), summaryMarkdown(report));
  };
  try {
    await save();
    for (const preset of presets) for (const tier of tiers) {
      const entry = { preset, tier, passes: [] };
      report.cases.push(entry);
      const profile = await mkdtemp(join(out, '.profile-'));
      try {
        activeContext = await chromium.launchPersistentContext(profile, {
          headless: false, viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion: 'no-preference', args: ARGS,
          // Keep native visibility throttling; do not make hidden tabs benchmarkable.
          ignoreDefaultArgs: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'],
        });
        const browser = activeContext.browser();
        report.browserVersion ??= browser.version();
        if (!report.gpu) {
          const cdp = await browser.newBrowserCDPSession();
          const info = await cdp.send('SystemInfo.getInfo');
          report.gpu = info.gpu;
          report.browserCommandLine = await cdp.send('Browser.getBrowserCommandLine')
            .then((result) => result.arguments, (error) => ({ unavailable: error.message, explicitArgs: ARGS }));
          await cdp.detach();
        }
        await activeContext.addInitScript(() => {
          window.__C12_VISIBILITY__ = [{ atMs: performance.now(), state: document.visibilityState, focused: document.hasFocus() }];
          document.addEventListener('visibilitychange', () => window.__C12_VISIBILITY__.push({ atMs: performance.now(), state: document.visibilityState, focused: document.hasFocus() }));
        });
        const page = activeContext.pages()[0] ?? await activeContext.newPage();
        page.setDefaultTimeout(timeoutMs);
        const url = new URL('core.html', base);
        url.search = new URLSearchParams({ preset, tier }).toString();
        let browserErrors = [];
        page.on('pageerror', (error) => browserErrors.push({ type: 'pageerror', message: error.message }));
        page.on('console', (message) => {
          if (message.type() !== 'error') return;
          const location = message.location();
          const favicon404 = location.url && new URL(location.url, base).pathname === '/favicon.ico'
            && message.text().includes('404 (Not Found)');
          browserErrors.push({ type: 'console', message: message.text(), location, incidental: Boolean(favicon404) });
        });
        page.on('response', (response) => {
          if (response.status() < 400) return;
          browserErrors.push({ type: 'http', url: response.url(), status: response.status(),
            incidental: new URL(response.url()).pathname === '/favicon.ico' && response.status() === 404 });
        });
        for (const cache of ['cold', 'warm']) {
          browserErrors = [];
          const startedAt = new Date().toISOString();
          console.log(`[C12] ${preset}/${tier}/${cache}: démarrage, chauffe 5 s, mesure 10 s`);
          try {
            await page.bringToFront();
            if (cache === 'cold') await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
            else await page.reload({ waitUntil: 'domcontentloaded', timeout: timeoutMs });
            const pass = { cache, startedAt, url: url.href, loadBefore: os.loadavg(), ...await measure(page, { preset, tier }, timeoutMs), browserErrors };
            if (browserErrors.some((error) => !error.incidental)) { pass.valid = false; pass.invalidReasons.push('Erreur navigateur : voir browserErrors.'); }
            entry.passes.push(pass);
            if (tier === 'M' && pass.valid && pass.statistics.medianFps < 55) report.below55MedianInM.push({ preset, cache, ...pass.statistics });
            console.log(`[C12] ${preset}/${tier}/${cache}: ${pass.valid ? 'valide' : 'INVALIDE'}, médiane ${pass.statistics.medianFps.toFixed(2)} fps, p95 ${pass.statistics.p95IntervalMs.toFixed(2)} ms`);
          } catch (error) {
            entry.passes.push({ cache, startedAt, valid: false, error: error.stack ?? String(error), browserErrors });
            throw error;
          } finally {
            await writeFile(join(out, `${preset}-${tier}-${cache}.json`), json(entry.passes.at(-1)));
            await save();
          }
        }
      } finally {
        await activeContext?.close();
        activeContext = undefined;
        await rm(profile, { recursive: true, force: true });
      }
    }
  } catch (error) {
    report.errors.push(error.stack ?? String(error));
    process.exitCode = 1;
  } finally {
    report.finishedAt = new Date().toISOString();
    report.sourceAfter = await sourceEvidence();
    report.sourceUnchanged = JSON.stringify(sourceBefore.sha256) === JSON.stringify(report.sourceAfter.sha256);
    report.loadAtEnd = os.loadavg();
    report.complete = report.cases.length === presets.length * tiers.length
      && report.cases.every((entry) => entry.passes.length === 2 && entry.passes.every((pass) => pass.valid))
      && report.errors.length === 0 && report.sourceUnchanged;
    if (!report.complete) process.exitCode = 1;
    await save();
    process.removeListener('SIGINT', interrupted);
    process.removeListener('SIGTERM', interrupted);
    console.log(`[C12] ${report.complete ? 'TERMINÉ' : 'INCOMPLET'} : ${out}`);
  }
}

if (values.help) {
  console.log('npm run perf:core -- [--base-url http://localhost:5212] [--presets bougie,bois,torche,brasier,lance,fumee] [--tiers S,M,L] [--out nouveau-dossier] [--label texte] [--timeout-ms 120000]\nChromium visible, 1280×900 DPR 1, profil neuf par couple, rechargement à chaud, 5 s + 10 s par passage. Serveur Portly requis. --self-test : calculs CPU seulement.');
} else if (values['self-test']) {
  assert.equal(statistics([10, 20, 30, 40]).medianFps, (50 + 1000 / 30) / 2);
  assert.equal(statistics(Array.from({ length: 20 }, (_, i) => i + 1)).p95IntervalMs, 19);
  assert.equal(statistics([16, 16, 1000]).maxIntervalMs, 1000);
  assert.equal(statistics([16, 16, 1000]).intervalsOver250Ms, 1);
  assert.equal(statistics([20]).meanFps, 50);
  assert.throws(() => statistics([]));
  assert.throws(() => statistics([0, NaN]));
  assert.throws(() => selection('M,M', TIERS));
  assert.throws(() => selection('XL', TIERS));
  assert.deepEqual(selection('S,M,L', TIERS), TIERS);
  console.log('perf-campaign: OK (médiane, p95 nearest-rank, pauses conservées, sélections ; CPU seulement)');
} else {
  await main();
}
