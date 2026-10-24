#!/usr/bin/env node
/** C18: headed, paired AB/BA windows using C17's sparse timestamp adapter.
 * No runtime instrumentation outside trace=1; no field readbacks or fences.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { withCampaignScope, withPersistentBrowser } from './campaign-scope.mjs';
import { stats, summarize } from './trace-analysis.mjs';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { rangeTiming } from '../../src/core-app/traceTiming.ts';

const ROOT = resolve(import.meta.dirname, '../..'), VIEWPORT = { width: 1280, height: 900 };
const { values } = parseArgs({ options: {
  'base-url': { type: 'string', default: 'http://127.0.0.1:5238' }, out: { type: 'string' },
  presets: { type: 'string', default: 'bois,torche,lance' }, rounds: { type: 'string', default: '2' },
} });
const json = (v) => JSON.stringify(v, null, 2) + '\n';
function command(file, args) { return execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout: 15000 }).trim(); }
function conditions() {
  const s = JSON.parse(command('portly', ['status', '--json']));
  return { at: new Date().toISOString(), load: os.loadavg(), freeMemoryBytes: os.freemem(),
    activeServers: [...s.projects.flatMap((p) => p.servers), ...s.temporaryServers].filter((s) => s.state === 'running'),
    cpuProcesses: command('ps', ['-A', '-o', 'pid,pcpu,pmem,comm', '-r']), thermal: command('pmset', ['-g', 'therm']) };
}
async function source() {
  const files = command('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src/core', 'src/core-app', 'scripts/refonte', 'core.html', 'vite.config.ts', 'package.json', 'package-lock.json']).split('\n');
  const hashes = {};
  for (const file of files) hashes[file] = createHash('sha256').update(await readFile(join(ROOT, file))).digest('hex');
  return { commit: command('git', ['rev-parse', 'HEAD']), branch: command('git', ['branch', '--show-current']), hashes };
}
async function ready(page) {
  await page.waitForFunction(() => window.__FLAME_CORE__ && window.__FLAME_TRACE__, null, { timeout: 120000 });
  // Tag compute UIDs in the EXISTING C17 trace, without touching pools or
  // adding timestamp queries. The C17 adapter calls every non-array 'light'.
  await page.evaluate(() => {
    const r = window.__FLAME_CORE__.renderer, original = r.compute;
    window.__C18_GROUPS__ = {};
    r.compute = function (...args) {
      const result = original.apply(this, args);
      if (r.backend.trackTimestamp && !Array.isArray(args[0])) {
        window.__C18_GROUPS__[r.backend.getTimestampUID(args[0])] = args[0].name;
      }
      return result;
    };
  });
}
async function measure(page, skip) {
  return page.evaluate(async (skip) => {
    const c = window.__FLAME_CORE__, trace = window.__FLAME_TRACE__;
    const visibility = [{ atMs: performance.now(), state: document.visibilityState }];
    const changed = () => visibility.push({ atMs: performance.now(), state: document.visibilityState });
    document.addEventListener('visibilitychange', changed);
    const wait = (ms, times = []) => new Promise((done) => {
      const start = performance.now();
      const tick = (t) => { times.push(t); if (t - start >= ms) done(); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    try {
      c.setRenderParams({ emptySpaceSkip: skip }); c.start();
      await wait(5000); await trace.reset(); window.__C18_GROUPS__ = {};
      const start = { quality: structuredClone(c.quality), simulationTime: c.solverForTools.simulationTime };
      const rafTimestampsMs = []; await wait(10000, rafTimestampsMs); c.stop();
      const raw = await trace.snapshot();
      for (const sample of raw.gpu) for (const entry of sample.compute) {
        if (entry.name !== 'simulation') entry.name = window.__C18_GROUPS__[entry.uid] ?? 'UNKNOWN';
      }
      return { start, endQuality: structuredClone(c.quality), conditions: trace.conditions,
        dims: c.solverForTools.grid.dims, params: { ...c.renderParams }, visibility,
        visibleAtEnd: document.visibilityState, canvas: { width: c.renderer.domElement.width, height: c.renderer.domElement.height },
        raw: { ...raw, rafTimestampsMs } };
    } finally { document.removeEventListener('visibilitychange', changed); }
  }, skip);
}
async function fidelity(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  return page.evaluate(async () => {
    const c = window.__FLAME_CORE__; c.stop(); c.setPaused(true);
    c.setRenderParams({ temporalBlend: 0 });
    const images = [];
    for (const skip of [0, 1, 0]) {
      c.setRenderParams({ emptySpaceSkip: skip }); c.renderFrame();
      // Snapshot in the same stack as renderFrame; only composed pixels.
      const blob = await new Promise((resolve) => c.renderer.domElement.toBlob(resolve, 'image/png'));
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext('2d'); context.drawImage(bitmap, 0, 0); bitmap.close();
      images.push({ canvas, pixels: context.getImageData(0, 0, canvas.width, canvas.height).data });
    }
    const { width, height } = images[0].canvas;
    const diffCanvas = document.createElement('canvas'); diffCanvas.width = width; diffCanvas.height = height;
    const ctx = diffCanvas.getContext('2d'), diff = ctx.createImageData(width, height);
    let sum = 0, max = 0, changedPixels = 0, controlMax = 0;
    for (let i = 0; i < diff.data.length; i += 4) {
      let pixelMax = 0;
      for (let channel = 0; channel < 3; channel++) {
        const delta = Math.abs(images[0].pixels[i + channel] - images[1].pixels[i + channel]);
        controlMax = Math.max(controlMax, Math.abs(images[0].pixels[i + channel] - images[2].pixels[i + channel]));
        sum += delta; max = Math.max(max, delta); pixelMax = Math.max(pixelMax, delta);
        diff.data[i + channel] = Math.min(255, delta * 8);
      }
      if (pixelMax) changedPixels++;
      diff.data[i + 3] = 255;
    }
    ctx.putImageData(diff, 0, 0);
    const sheet = document.createElement('canvas'); sheet.width = width * 3; sheet.height = height + 36;
    const sheetCtx = sheet.getContext('2d'); sheetCtx.fillStyle = '#121212'; sheetCtx.fillRect(0, 0, sheet.width, sheet.height);
    [images[0].canvas, images[1].canvas, diffCanvas].forEach((image, i) => {
      sheetCtx.drawImage(image, i * width, 36); sheetCtx.fillStyle = 'white'; sheetCtx.font = '18px sans-serif';
      sheetCtx.fillText(['skip 0', 'skip 1', 'Diff RGB ×8'][i], i * width + 12, 25);
    });
    return { width, height, max, mean: sum / (width * height * 3), changedPixels, controlMax,
      simulationTime: c.solverForTools.simulationTime, params: { ...c.renderParams },
      skip0: images[0].canvas.toDataURL(), skip1: images[1].canvas.toDataURL(), sheet: sheet.toDataURL() };
  });
}
function summary(pass) {
  const result = summarize(pass.raw);
  const samples = pass.raw.gpu.filter((s) => s.rafMs >= pass.raw.rafTimestampsMs[0] && s.rafMs < pass.raw.rafTimestampsMs.at(-1));
  result.occupancy = {};
  for (const name of ['core/occupancy-reduce', 'core/occupancy-dilate', 'core/light-volume']) {
    const timings = samples.map((s) => s.compute.filter((e) => e.name === name));
    assert.ok(timings.every((es) => es.length === (pass.skip || name === 'core/light-volume' ? 1 : 0)), `Groupe manquant ${name}`);
    if (timings[0]?.length) result.occupancy[name] = stats(timings.map((es) => es[0].ms));
  }
  if (pass.skip) result.occupancyUnion = stats(samples.map((s) => {
    const uids = s.compute.filter((e) => e.name.startsWith('core/occupancy')).map((e) => e.uid);
    return rangeTiming(s.ranges.filter((r) => uids.includes(r.uid))).unionMs;
  }));
  return result;
}
function markdown(report) {
  return ['| Recette | Tour | Skip | GPU rendu moyen ms | p95 rAF ms | Réduction ms | Dilatation ms | Union occupation ms | Valide |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |',
    ...report.passes.map((p) => {
      const f = (n) => n === undefined ? '—' : n.toFixed(3);
      return `| ${p.preset} | ${p.round} | ${p.skip} | ${f(p.summary?.gpu?.render.mean)} | ${f(p.summary?.raf.p95)} | ${f(p.summary?.occupancy['core/occupancy-reduce']?.mean)} | ${f(p.summary?.occupancy['core/occupancy-dilate']?.mean)} | ${f(p.summary?.occupancyUnion?.mean)} | ${p.valid} |`;
    })].join('\n') + '\n';
}
await withCampaignScope(async (resources) => {
  const presets = values.presets.split(','), rounds = Number(values.rounds);
  assert.ok(presets.every((p) => ['bois', 'torche', 'lance'].includes(p)));
  assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 4);
  await resources.acquire('GPU campaign lock', () => acquireCampaignLock('perf:core:empty-space'), (release) => release());
  const out = resolve(ROOT, values.out ?? `artifacts/refonte/C18/campaign-${Date.now()}`);
  await mkdir(out, { recursive: false });
  const report = { method: 'flame-core-empty-space-ab-ba-v1', startedAt: new Date().toISOString(), sourceBefore: await source(),
    machine: { cpu: os.cpus()[0].model, cpus: os.cpus().length, ram: os.totalmem(), version: os.version() },
    protocol: { viewport: VIEWPORT, dpr: 1, warmupMs: 5000, measureMs: 10000, rounds, presets,
      quality: 'C17 traceFreeze=1, maxSubsteps=2, recipe rays/scale, tier M; live fields, no reload within recipe; AB then BA',
      fidelity: 'Same held fields, time, camera and fixed jitter; temporal bypass; 0/1/0 repeat control; RGB codes of composed PNGs' },
    passes: [], fidelity: [], errors: [] };
  const save = async () => { await writeFile(join(out, 'campaign.json'), json(report)); await writeFile(join(out, 'summary.md'), markdown(report)); };
  try {
    await withPersistentBrowser(out, chromium, { headless: false, viewport: VIEWPORT, deviceScaleFactor: 1,
      reducedMotion: 'no-preference', args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0'],
      ignoreDefaultArgs: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] }, async (context, resources) => {
      report.browser = context.browser().version();
      const cdp = await resources.acquire('browser CDP', () => context.browser().newBrowserCDPSession(), (session) => session.detach()); report.gpu = (await cdp.send('SystemInfo.getInfo')).gpu; await resources.release(cdp);
      const page = context.pages()[0]; let browserErrors = [];
      page.on('pageerror', (e) => browserErrors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !m.location().url?.endsWith('/favicon.ico')) browserErrors.push(m.text()); });
      await page.goto(new URL('core.html?preset=bois&tier=S', values['base-url']).href);
      await page.waitForFunction(() => window.__FLAME_CORE__, null, { timeout: 120000 });
      report.normalPath = await page.evaluate(() => ({ trace: !!window.__FLAME_TRACE__, tracking: window.__FLAME_CORE__.renderer.backend.trackTimestamp,
        pools: Object.values(window.__FLAME_CORE__.renderer.backend.timestampQueryPool).filter(Boolean).length }));
      assert.deepEqual(report.normalPath, { trace: false, tracking: false, pools: 0 });
      for (const preset of presets) {
        resources.check();
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        const url = new URL(`core.html?preset=${preset}&tier=M&trace=1&traceFreeze=1`, values['base-url']);
        browserErrors = []; await page.bringToFront(); await page.goto(url.href); await ready(page);
        for (let round = 1; round <= rounds; round++) for (const skip of round % 2 ? [0, 1] : [1, 0]) {
          resources.check();
          console.log(`[C18] ${preset} tour ${round} skip ${skip}: chauffe 5 s, mesure 10 s`);
          const pass = { preset, round, skip, before: conditions() };
          Object.assign(pass, await measure(page, skip)); pass.browserErrors = [...browserErrors]; pass.afterLoad = os.loadavg();
          pass.summary = summary(pass); pass.invalidReasons = [];
          if (pass.visibility.some((v) => v.state !== 'visible') || pass.visibleAtEnd !== 'visible') pass.invalidReasons.push('Onglet masqué');
          if (pass.browserErrors.length || pass.raw.errors.length || pass.raw.droppedRecords) pass.invalidReasons.push('Erreur ou trace tronquée');
          if (!pass.conditions.gpuSupported || pass.summary.gpu?.total.count < 15) pass.invalidReasons.push('Couverture timestamps insuffisante');
          if (pass.raw.rafTimestampsMs.at(-1) - pass.raw.rafTimestampsMs[0] < 9900) pass.invalidReasons.push('Fenêtre trop courte');
          if (pass.raw.frames.some((f) => f.substeps === null)) pass.invalidReasons.push('Frame sans métriques');
          assert.deepEqual(pass.start.quality.ceiling, pass.endQuality.ceiling);
          pass.valid = !pass.invalidReasons.length; report.passes.push(pass);
          await writeFile(join(out, `${preset}-${round}-skip${skip}.json`), json(pass)); await save();
          console.log(`[C18] valide=${pass.valid} rendu=${pass.summary.gpu.render.mean.toFixed(3)} p95=${pass.summary.raf.p95.toFixed(2)}`);
          assert.ok(pass.valid, pass.invalidReasons.join('; '));
        }
        resources.check();
        const pixels = await fidelity(page);
        for (const name of ['skip0', 'skip1', 'sheet']) {
          await writeFile(join(out, `${preset}-${name}.png`), Buffer.from(pixels[name].split(',')[1], 'base64')); delete pixels[name];
        }
        report.fidelity.push({ preset, ...pixels }); await save();
        assert.equal(pixels.controlMax, 0, 'Capture témoin 0/0 instable');
        assert.ok(pixels.mean < 1, 'Différence RGB moyenne >=1');
        console.log(`[C18] ${preset} fidélité: max=${pixels.max}, moyenne=${pixels.mean.toFixed(6)}`);
      }
      });
  } catch (error) { report.errors.push(error.stack); process.exitCode = 1; }
  finally {
    report.sourceAfter = await source(); report.sourceUnchanged = JSON.stringify(report.sourceBefore.hashes) === JSON.stringify(report.sourceAfter.hashes);
    report.finishedAt = new Date().toISOString(); report.after = conditions();
    report.complete = !report.errors.length && report.sourceUnchanged && report.passes.length === presets.length * rounds * 2;
    if (!report.complete) process.exitCode = 1;
    await save(); console.log(`[C18] ${report.complete ? 'TERMINÉ' : 'INCOMPLET'} ${out}`);
  }

});
