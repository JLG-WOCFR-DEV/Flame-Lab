#!/usr/bin/env node
/** C17: explicit bench-only, bounded v2 GPU timestamps and one-variable A/Bs. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { summarize } from './trace-analysis.mjs';
import { acquireCampaignLock } from './flame-server-guard.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const VIEWPORT = { width: 1280, height: 900 };
const EXPERIMENTS = {
  // baseline keeps the recipe defaults (Bois ships at 0.5 since C17): compare
  // explicit scales, never baseline against a variant equal to the default.
  baseline: {}, ray48: { traceRaySteps: '48' }, scale50: { traceRenderScale: '0.5' }, scale75: { traceRenderScale: '0.75' },
  bloomOff: { traceBloom: '0' }, tierS: { tier: 'S' }, dpr2: { traceDpr: '2' },
  canvasHalf: { traceWidth: '640', traceHeight: '450' }, max1: { traceMaxSubsteps: '1' },
  pause: { tracePause: '1' }, gpuOff: { traceGpu: '0' },
  adaptive: { traceFreeze: '0' },
};
const { values } = parseArgs({ options: {
  engine: { type: 'string' }, 'dev-port': { type: 'string' }, port: { type: 'string' },
  'base-url': { type: 'string', default: 'http://127.0.0.1:5237' }, out: { type: 'string' },
  presets: { type: 'string', default: 'bois' }, experiments: { type: 'string', default: Object.keys(EXPERIMENTS).join(',') },
  rounds: { type: 'string', default: '2' }, 'hold-calm': { type: 'boolean' }, help: { type: 'boolean' },
} });
const json = (value) => JSON.stringify(value, (_k, v) => typeof v === 'number' && !Number.isFinite(v) ? String(v) : v, 2) + '\n';
function command(file, args) {
  try { return execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout: 15_000 }).trim(); }
  catch (error) { return { error: error.message }; }
}
function conditions() {
  const status = JSON.parse(command('portly', ['status', '--json']));
  const servers = [...status.projects.flatMap((p) => p.servers), ...status.temporaryServers];
  const keys = ['projectName', 'name', 'id', 'directory', 'state', 'healthy', 'pid', 'port', 'startedAt'];
  return { at: new Date().toISOString(), load: os.loadavg(), freeMemoryBytes: os.freemem(),
    activeServers: servers.filter((s) => s.state === 'running').map((s) => Object.fromEntries(keys.map((key) => [key, s[key]]))),
    cpuProcesses: command('ps', ['-A', '-o', 'pid,pcpu,pmem,comm', '-r']), thermal: command('pmset', ['-g', 'therm']) };
}
async function source() {
  const files = command('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src/core', 'src/core-app', 'scripts/refonte', 'core.html', 'vite.config.ts', 'package.json', 'package-lock.json']).split('\n');
  const hashes = {};
  for (const file of files) hashes[file] = createHash('sha256').update(await readFile(join(ROOT, file))).digest('hex');
  return { commit: command('git', ['rev-parse', 'HEAD']), branch: command('git', ['branch', '--show-current']), hashes };
}

async function measure(page) {
  await page.waitForFunction(() => window.__FLAME_TRACE__ || /Impossible|GPU perdu/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 120_000 });
  return page.evaluate(async () => {
    const core = window.__FLAME_CORE__, trace = window.__FLAME_TRACE__;
    if (!core || !trace) throw new Error(document.querySelector('#status')?.textContent ?? 'Trace absente.');
    if(core.engineId!=='tsl'||trace.conditions.engine!=='tsl') throw Error('Moteur TSL réel requis.');
    const visibility = [...window.__C17_VISIBILITY__];
    const record = () => visibility.push({ atMs: performance.now(), state: document.visibilityState, focus: document.hasFocus() });
    document.addEventListener('visibilitychange', record);
    const waitRaf = (ms, times = []) => new Promise((done) => {
      const start = performance.now();
      const tick = (t) => { times.push(t); if (t - start >= ms) done(); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    try {
      await waitRaf(5_000);
      await trace.reset();
      const start = { quality: structuredClone(core.quality), simulationTime: core.solverForTools.simulationTime };
      await new Promise(done => { let count=0; const off=core.onMetrics(()=>{if(++count===600){core.stop();off();done();}}); });
      const raw = await trace.snapshot();
      return { conditions: trace.conditions, preset: core.presetId, tier: core.gridTier,
        dims: core.solverForTools.grid.dims, viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
        canvas: { width: core.canvas.width, height: core.canvas.height,
          cssWidth: core.canvas.clientWidth, cssHeight: core.canvas.clientHeight },
        start, endQuality: structuredClone(core.quality), visibility, visibleAtEnd: document.visibilityState,
        raw: { ...raw, rafTimestampsMs: raw.frames.map(f=>f.rafMs) } };
    } finally { document.removeEventListener('visibilitychange', record); }
  });
}
function markdown(report) {
  const lines = ['| Recette | Tour | Variante | p95 rAF ms | >20 ms % | CPU p95 ms | GPU calcul moyen ms | GPU rendu moyen ms | Échantillons GPU | Valide |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |'];
  const f = (v) => v == null ? '—' : v.toFixed(2);
  for (const p of report.passes) lines.push(`| ${p.preset} | ${p.round} | ${p.experiment} | ${f(p.summary?.raf.p95)} | ${f(p.summary?.over20Percent)} | ${f(p.summary?.cpu.p95)} | ${f(p.summary?.gpu?.compute?.mean)} | ${f(p.summary?.gpu?.render?.mean)} | ${p.summary?.gpu?.total.count ?? 0} | ${p.valid ? 'oui' : 'NON'} |`);
  return lines.join('\n') + '\n';
}
async function main() {
  await acquireCampaignLock('perf:core:trace'); // One GPU campaign per machine; released at exit.
  const presets = values.presets.split(','), experiments = values.experiments.split(','), rounds = Number(values.rounds);
  assert.ok(presets.every((p) => ['bois', 'torche', 'lance', 'bougie'].includes(p)));
  assert.ok(experiments.every((e) => e in EXPERIMENTS) && experiments.includes('baseline'));
  assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 4);
  const out = resolve(ROOT, values.out ?? `artifacts/refonte/C17/trace-${Date.now()}`);
  await mkdir(out); // Never overwrite evidence.
  const report = { method: 'flame-core-trace-campaign-v1', startedAt: new Date().toISOString(), sourceBefore: await source(),
    conditions: { viewport: VIEWPORT, warmupMs: 5000, measureFrames: 600, rounds, experiments,
      protocol: 'Same Chromium profile/process; page navigation per case. Held quality settings, reverse order on even rounds, baseline at round end. No OS/driver cache purge.',
      machine: { cpu: os.cpus()[0].model, cpus: os.cpus().length, ram: os.totalmem(), version: os.version() } }, passes: [], errors: [] };
  const save = async () => { await writeFile(join(out, 'campaign.json'), json(report)); await writeFile(join(out, 'summary.md'), markdown(report)); };
  const profile = await mkdtemp(join(out, '.profile-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, { headless: false, viewport: VIEWPORT, deviceScaleFactor: 1,
      reducedMotion: 'no-preference', args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0'],
      ignoreDefaultArgs: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
    report.browser = context.browser().version();
    const cdp = await context.browser().newBrowserCDPSession();
    report.gpu = (await cdp.send('SystemInfo.getInfo')).gpu;
    await cdp.detach();
    await context.addInitScript(() => {
      window.__C17_VISIBILITY__ = [{ atMs: performance.now(), state: document.visibilityState, focus: document.hasFocus() }];
      document.addEventListener('visibilitychange', () => window.__C17_VISIBILITY__.push({ atMs: performance.now(), state: document.visibilityState, focus: document.hasFocus() }));
    });
    const page = context.pages()[0];
    // Guard the normal path in a real initialized page before any trace run.
    await page.goto(new URL('core.html?preset=bois&tier=S', values['base-url']).href);
    await page.waitForFunction(() => window.__FLAME_CORE__, null, { timeout: 120_000 });
    report.normalPath = await page.evaluate(() => ({ trace: Boolean(window.__FLAME_TRACE__),
      tracking: window.__FLAME_CORE__.renderer.backend.trackTimestamp,
      pools: Object.values(window.__FLAME_CORE__.renderer.backend.timestampQueryPool).filter(Boolean).length }));
    assert.deepEqual(report.normalPath, { trace: false, tracking: false, pools: 0 });
    let browserErrors = [];
    page.on('pageerror', (error) => browserErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error' && !message.location().url?.endsWith('/favicon.ico')) browserErrors.push(message.text());
    });
    for (const preset of presets) for (let round = 1; round <= rounds; round++) {
      const order = round % 2 ? [...experiments] : [...experiments].reverse();
      if (order.at(-1) !== 'baseline') order.push('baseline');
      for (let index = 0; index < order.length; index++) {
        const experiment = order[index];
        const url = new URL('core.html', values['base-url']);
        url.search = new URLSearchParams({ preset, tier: 'M', trace: '1', traceFreeze: '1', ...EXPERIMENTS[experiment] }).toString();
        browserErrors = [];
        const pass = { preset, round, experiment, url: url.href, before: conditions() };
        console.log(`[C17] ${preset}/${round}/${experiment}: chauffe 5 s, mesure 600 images`);
        try {
          await page.bringToFront();
          await page.goto(url.href, { waitUntil: 'domcontentloaded' });
          Object.assign(pass, await measure(page));
          pass.summary = summarize(pass.raw);
          pass.browserErrors = [...browserErrors];
          pass.afterLoad = os.loadavg();
          pass.invalidReasons = [];
          if (pass.visibility.some((e) => e.state !== 'visible') || pass.visibleAtEnd !== 'visible') pass.invalidReasons.push('Onglet masqué.');
          if (pass.browserErrors.length || pass.raw.errors.length || pass.raw.droppedRecords) pass.invalidReasons.push('Erreur ou enregistrement tronqué.');
          if (!pass.conditions.gpuSupported) pass.invalidReasons.push('timestamp-query indisponible.');
          if (experiment !== 'gpuOff' && pass.summary.gpu?.total.count < 15) pass.invalidReasons.push('Couverture GPU insuffisante.');
          if (pass.raw.frames.length !== 600) pass.invalidReasons.push('Fenêtre incomplète.');
          if(pass.raw.engine!=='tsl'||pass.raw.readbacks.outsideSnapshot!==0) pass.invalidReasons.push('Moteur ou lecture GPU incorrect.');
          if (pass.raw.frames.some((f) => f.substeps === null)) pass.invalidReasons.push('Frame sans métriques du cœur.');
          pass.valid = pass.invalidReasons.length === 0;
          console.log(`[C17] ${pass.valid ? 'valide' : 'INVALIDE'} p95=${pass.summary.raf.p95.toFixed(2)}, GPU=${pass.summary.gpu?.total.mean.toFixed(2) ?? 'off'} ms`);
        } catch (error) { pass.valid = false; pass.error = error.stack; throw error; }
        finally { report.passes.push(pass); await writeFile(join(out, `${preset}-${round}-${index}-${experiment}.json`), json(pass)); await save(); }
        assert.ok(pass.valid, pass.invalidReasons.join(' '));
      }
    }
  } catch (error) { report.errors.push(error.stack); process.exitCode = 1; }
  finally {
    await context?.close();
    await rm(profile, { force: true, recursive: true });
    report.sourceAfter = await source();
    report.sourceUnchanged = JSON.stringify(report.sourceBefore.hashes) === JSON.stringify(report.sourceAfter.hashes);
    report.finishedAt = new Date().toISOString();
    report.complete = !report.errors.length && report.sourceUnchanged;
    report.after = conditions();
    if (!report.complete) process.exitCode = 1;
    await save();
    console.log(`[C17] ${report.complete ? 'TERMINÉ' : 'INCOMPLET'} ${out}`);
  }
}
if (values.help) console.log('C44 : --engine paired|tsl|wasm (10 paires, six recettes ; --port 5346 --dev-port 5344 ; --hold-calm : porte de calme tenue, C58).\n' + 'npm run perf:core:trace -- [--base-url http://127.0.0.1:5237] [--out nouveau-dossier] [--presets bois,lance] [--rounds 2] [--experiments baseline,ray48,scale50,scale75,bloomOff,tierS,dpr2,canvasHalf,max1,pause,gpuOff]');
else if (values.engine) {
  const { runEngineCampaign } = await import('./engine-campaign.mjs');
  await runEngineCampaign('trace', { ...values, rounds: process.argv.includes('--rounds') ? values.rounds : '10', presets: process.argv.includes('--presets') ? values.presets : undefined, });
}
else { assert.ok(!values['hold-calm'], '--hold-calm exige --engine.'); await main(); }
