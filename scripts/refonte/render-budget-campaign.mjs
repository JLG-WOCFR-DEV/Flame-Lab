// C83: GPU budget per pass of the studio render profiles, headless Chrome on the real GPU, held quality.
// Bench only: timestamps on the existing device (src/core-app/traceTsl.ts), read after
// each window, never inside it. One-variable A/Bs on top of each profile's ceiling.
//
// C83 review: every variant replays the SAME simulated steps from the same field. Before
// each window the simulation is reset (C72: same jitter sequence) and advanced by `warm`
// frames of exactly one step each with the base solver; the field hash (read once, outside
// the window) proves it identical. The window then runs `frames` frames of exactly one
// step each with the variant. Rounds alternate A/B and B/A (the witness first, then last).
// Totals are the union of the frame's GPU ranges (render-budget-analysis.mjs); the raw
// ranges are archived. A window that stops producing frames (device loss, stopped engine)
// is rejected after a bounded wait; Chrome is closed and the lock released in `finally`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { roundOrder, summarizeBudget, withTimeout } from './render-budget-analysis.mjs';

// render: FlameRenderParams patch; solver: maccormack / pressureCycles; bloomScale.
export const VARIANTS = {
  base: {},
  glow0: { render: { fireGlow: 0 } },
  ms0: { render: { multiScatter: 0 } },
  oct1: { render: { detailOctaves: 1 } },
  oct2: { render: { detailOctaves: 2 } },
  floor0: { render: { floorShadow: 0 } },
  sharp0: { render: { sharpen: 0 } },
  skip0: { render: { emptySpaceSkip: 0 } },
  mac0: { solver: { maccormack: false } },
  p1: { solver: { pressureCycles: 1 } },
  steps96: { render: { raySteps: 96 } },
  steps128: { render: { raySteps: 128 } },
  steps192: { render: { raySteps: 192 } },
  old: { render: { detailOctaves: 2, raySteps: 192 } },
  light16: { render: { lightSteps: 16 } },
  scale50: { render: { renderScale: 0.5 } },
  scale70: { render: { renderScale: 0.7 } },
  bloom50: { bloomScale: 0.5 },
  stride2: { render: { lightUpdateStride: 2 } },
};

async function main() {
  const { values } = parseArgs({ options: {
    port: { type: 'string' }, out: { type: 'string' },
    presets: { type: 'string', default: 'bois,brasier' }, profiles: { type: 'string', default: 'balanced,detailed,ultra' },
    variants: { type: 'string', default: 'base,oct1,oct2,steps192' }, rounds: { type: 'string', default: '2' },
    frames: { type: 'string', default: '120' }, warm: { type: 'string', default: '150' },
  } });
  const port = Number(values.port), out = values.out;
  assert.ok(Number.isInteger(port) && port >= 5200 && out, 'Usage: render-budget-campaign.mjs --port <Portly> --out <dossier>');
  const presets = values.presets.split(','), profiles = values.profiles.split(','), variants = values.variants.split(',');
  const rounds = Number(values.rounds), frames = Number(values.frames), warmFrames = Number(values.warm);
  assert.ok(variants.every((v) => v in VARIANTS) && variants[0] === 'base');
  assert.ok(frames >= 30 && frames <= 590 && warmFrames >= 30 && rounds >= 1);
  await mkdir(join(out, 'raw'), { recursive: true });
  const report = { method: 'flame-core-c83-render-budget-v2', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
    host: os.cpus()[0].model, cores: os.cpus().length, memoryGiB: os.totalmem() / 2 ** 30, startedAt: new Date().toISOString(),
    protocol: { frames, warmFrames, rounds, variants, order: 'A/B then B/A', replay: 'resetSimulation + warm frames of exactly one step, base solver; field hash checked',
      held: 'profile ceiling, maxSubsteps 1, one step per frame, governor frozen', total: 'union of GPU ranges per frame (rangeTiming)',
      viewport: '1280x900 DPR 1', headless: true }, runs: [], rejected: [] };
  // One GPU campaign at a time on this machine: wait for the lock instead of measuring under contention.
  let release;
  while (!release) {
    try { release = await acquireCampaignLock('C83 budget de rendu'); }
    catch (error) { if (!error.message.startsWith('Campagne GPU déjà active')) throw error; console.log(error.message); await new Promise((r) => setTimeout(r, 10000)); }
  }
  let browser;
  const save = () => writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const stop = (signal) => { report.interrupted = signal; browser?.close().catch(() => {}).finally(() => { release?.(); save().finally(() => process.exit(130)); }); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: [
      '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-webgpu-developer-features', '--window-position=0,0', '--window-size=1280,900',
    ] });
    report.browser = browser.version();
    const { RENDER_PROFILES } = await import('../../src/core/renderProfiles.ts');
    for (const preset of presets) for (const profile of profiles) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
      try {
        const page = await context.newPage(), errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        page.on('crash', () => errors.push('Page plantée.'));
        const base = 'http://127.0.0.1:' + port;
        await page.route(base + '/seed-profile', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Profil</title>' }));
        await page.goto(base + '/seed-profile');
        await page.evaluate(async (id) => {
          const { saveStudioProfile } = await import('/src/app/studioProfiles.ts');
          saveStudioProfile(id, location.href);
        }, profile);
        await page.goto(base + '/?tier=M&preset=' + preset);
        await page.bringToFront();
        await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready',
          null, { timeout: 120000 });
        const meta = await page.evaluate(installPageHarness, RENDER_PROFILES[profile].bloomScale);
        assert.equal(meta.supported, true, 'timestamp-query absent');
        assert.deepEqual([meta.preset, meta.profile, meta.tier, meta.visibility], [preset, profile, 'M', 'visible']);
        const call = (name, args) => withTimeout(page.evaluate(({ n, a }) => window.__C83__[n](a), { n: name, a: args }),
          60000 + (warmFrames + frames) * 1000, `Fenêtre ${preset}/${profile}/${name} sans réponse.`);
        // Compile every variant's pipelines once, outside any measured window.
        for (const name of variants) await call('run', { v: VARIANTS[name], frames: 30, warm: 30, compileOnly: true });
        let fieldHash = null;
        for (let round = 0; round < rounds; round += 1) {
          for (const name of roundOrder(variants, round)) {
            const loadBefore = os.loadavg();
            let raw;
            try { raw = await call('run', { v: VARIANTS[name], frames, warm: warmFrames }); }
            catch (error) {
              report.rejected.push({ preset, profile, round, variant: name, reason: error.message, errors: errors.slice() });
              await save();
              throw error;
            }
            fieldHash ??= raw.field.hash;
            const summary = summarizeBudget(raw.ranges, raw.calls);
            const steps = raw.substeps.filter((s) => s !== null);
            const iv = raw.raf.slice(1).map((t, i) => t - raw.raf[i]).sort((a, b) => a - b);
            const row = { preset, profile, round, variant: name, loadBefore, loadAfter: os.loadavg(), meta,
              field: raw.field, sameField: raw.field.hash === fieldHash, startTime: raw.startTime, endTime: raw.simulationTime,
              oneStepPerFrame: steps.length === raw.raf.length && steps.every((s) => s === 1),
              gpu: summary, fps: iv.length * 1000 / (raw.raf.at(-1) - raw.raf[0]), medianIntervalMs: median(iv),
              params: raw.params, solver: raw.solver, canvas: raw.canvas, visibility: raw.visibility, errors: errors.slice() };
            report.runs.push(row);
            const file = `raw/${preset}-${profile}-${round}-${name}.json`;
            await writeFile(join(out, file), JSON.stringify({ ranges: raw.ranges, calls: raw.calls, raf: raw.raf, substeps: raw.substeps }));
            row.rawFile = file;
            console.log(preset, profile, round, name, 'union', summary.unionMedianMs?.toFixed(2), 'marche', summary.marchMedianMs?.toFixed(2),
              'somme', summary.sumMedianMs?.toFixed(2), row.sameField ? 'champ=' : 'CHAMP≠', row.oneStepPerFrame ? '1 pas/img' : 'PAS≠', `charge ${loadBefore[0].toFixed(1)}`);
            await save();
          }
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    }
  } finally {
    process.off('SIGINT', stop); process.off('SIGTERM', stop);
    try { await browser?.close(); } catch {}
    release();
    report.endedAt = new Date().toISOString();
    await save();
  }
}

const median = (values) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

/** Page side: frame hook, held quality and the replaying window (bench only, never in production). */
async function installPageHarness(bloomScale) {
  const core = window.__FLAME_CORE__;
  const { installTslDiagnostics } = await import('/src/core-app/traceTsl.ts');
  const diag = installTslDiagnostics(core);
  const renderer = core.renderer;
  // Labels in call order; each compute()/render() call opens its own pass in r185.
  const calls = [];
  let frameIndex = -1;
  const oldCompute = renderer.compute, oldRender = renderer.render;
  renderer.compute = function (node, ...rest) {
    if (frameIndex >= 0) calls.push({ f: frameIndex, kind: 'compute', label: Array.isArray(node) ? `array[${node.length}]` : (node.name || node.computeNode?.name || 'compute') });
    return oldCompute.call(renderer, node, ...rest);
  };
  renderer.render = function (object, ...rest) {
    if (frameIndex >= 0) calls.push({ f: frameIndex, kind: 'render', label: object.name || object.material?.name || object.type });
    return oldRender.call(renderer, object, ...rest);
  };
  const held = { raySteps: core.quality.raySteps, renderScale: core.quality.renderScale, pressureCycles: core.quality.pressureCycles,
    maxSubsteps: 1, detailOctaves: core.volume.params.detailOctaves };
  let state = { ...core.quality, ...held, ceiling: { ...held } };
  Object.defineProperty(core, 'qualityState', { configurable: true, enumerable: true, get: () => state,
    set: (next) => { state = { ...next, ...held, ceiling: { ...held } }; } });
  const oldFrame = core.frame;
  // mode: 'idle' (free running), 'warm' (one step per frame, unrecorded), 'record'.
  let mode = 'idle', count = 0, target = 0, done = null, raf = [], substeps = [];
  core.frame = function (t) {
    if (mode === 'idle') return oldFrame.call(core, t);
    // Exactly one simulated step per frame (maxSubsteps held at 1), whatever the frame interval.
    // A stalled frame (> 250 ms) returns early without a step: steps are counted from the
    // simulated time, so the warm-up always ends after exactly `target` steps.
    core.accumulator = 1 / 60;
    const before = core.solverForTools.simulationTime;
    if (mode === 'warm') {
      oldFrame.call(core, t);
      count = Math.round(core.solverForTools.simulationTime * 60);
      if (count >= target) { mode = 'idle'; done?.(); }
      return;
    }
    frameIndex = count; diag.beginFrame(count);
    try { oldFrame.call(core, t); } finally { diag.endFrame(); frameIndex = -1; }
    raf.push(t); substeps.push(Math.round((core.solverForTools.simulationTime - before) * 60));
    if (++count >= target) { mode = 'idle'; done?.(); }
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Bounded wait: rejects when the engine stops (device loss) or frames cease.
  const frames = (kind, n) => new Promise((resolve, reject) => {
    count = 0; target = n; done = resolve; mode = kind;
    let last = -1, still = 0;
    const watch = setInterval(() => {
      if (mode === 'idle') { clearInterval(watch); return; }
      if (core.deviceLost || !core.isRunning) { clearInterval(watch); mode = 'idle'; reject(new Error('Moteur arrêté pendant la fenêtre (perte de device ?) : mesure rejetée.')); return; }
      still = count === last ? still + 250 : 0; last = count;
      if (still >= 10000) { clearInterval(watch); mode = 'idle'; reject(new Error('Plus aucune image depuis 10 s : mesure rejetée.')); }
    }, 250);
  });
  const hex = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const original = { render: { ...core.volume.params }, maccormack: core.solver.maccormack, pressureCycles: core.solver.pressureCycles };
  const apply = (v, withSolver) => {
    core.volume.setParams({ ...original.render, ...(v.render ?? {}) });
    core.volume.setBloomScale(v.bloomScale ?? bloomScale);
    core.solver.maccormack = withSolver ? v.solver?.maccormack ?? original.maccormack : original.maccormack;
    core.solver.pressureCycles = withSolver ? v.solver?.pressureCycles ?? original.pressureCycles : original.pressureCycles;
    Object.assign(held, { raySteps: core.volume.params.raySteps, renderScale: core.volume.params.renderScale,
      pressureCycles: core.solver.pressureCycles, detailOctaves: core.volume.params.detailOctaves });
    state = { ...state, ...held, ceiling: { ...held } };
  };
  window.__C83__ = {
    async run({ v, frames: n, warm, compileOnly }) {
      // Same field for every variant: reset, then `warm` single-step frames with the base solver.
      apply(v, false);
      core.resetSimulation();
      await frames('warm', warm);
      const startTime = core.solverForTools.simulationTime;
      if (Math.round(startTime * 60) !== warm) throw new Error(`Chauffe à ${startTime * 60} pas au lieu de ${warm}.`);
      const field = await diag.readField();
      const fieldInfo = { hash: await hex(field.scalars), simulationTime: startTime, bytes: field.scalars.length };
      apply(v, true);
      diag.reset(); calls.length = 0; raf = []; substeps = [];
      await frames(compileOnly ? 'warm' : 'record', compileOnly ? warm + n : n);
      const ranges = compileOnly ? [] : await diag.read();
      await sleep(0);
      const params = { ...core.volume.params };
      apply({}, true);
      return { ranges, calls: calls.slice(), raf, substeps, field: fieldInfo, startTime, visibility: document.visibilityState,
        params: { raySteps: params.raySteps, renderScale: params.renderScale, lightSteps: params.lightSteps, fireGlow: params.fireGlow,
          multiScatter: params.multiScatter, detailOctaves: params.detailOctaves, floorShadow: params.floorShadow, sharpen: params.sharpen,
          emptySpaceSkip: params.emptySpaceSkip, lightUpdateStride: params.lightUpdateStride },
        solver: { maccormack: core.solver.maccormack, pressureCycles: core.solver.pressureCycles },
        canvas: [core.canvas.width, core.canvas.height], simulationTime: core.solverForTools.simulationTime };
    },
  };
  return { profile: core.renderProfile, preset: core.presetId, tier: core.gridTier, dims: core.solverForTools.grid.dims,
    canvas: [core.canvas.width, core.canvas.height], supported: diag.supported, quality: { ...held }, visibility: document.visibilityState };
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
