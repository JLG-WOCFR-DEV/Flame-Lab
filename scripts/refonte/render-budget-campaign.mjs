// C83: GPU budget per pass of the studio render profiles, headless Chrome on the real GPU, held quality.
// Bench only: timestamps on the existing device (src/core-app/traceTsl.ts), read after
// each window, never inside it. One-variable A/Bs on top of each profile's ceiling.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';

// render: FlameRenderParams patch; solver: maccormack / pressureCycles; bloomScale.
export const VARIANTS = {
  base: {},
  glow0: { render: { fireGlow: 0 } },
  ms0: { render: { multiScatter: 0 } },
  oct1: { render: { detailOctaves: 1 } },
  floor0: { render: { floorShadow: 0 } },
  sharp0: { render: { sharpen: 0 } },
  skip0: { render: { emptySpaceSkip: 0 } },
  mac0: { solver: { maccormack: false } },
  p1: { solver: { pressureCycles: 1 } },
  steps96: { render: { raySteps: 96 } },
  steps128: { render: { raySteps: 128 } },
  oct2: { render: { detailOctaves: 2 } },
  light16: { render: { lightSteps: 16 } },
  scale50: { render: { renderScale: 0.5 } },
  scale70: { render: { renderScale: 0.7 } },
  bloom50: { bloomScale: 0.5 },
  stride2: { render: { lightUpdateStride: 2 } },
};

const { values } = parseArgs({ options: {
  port: { type: 'string' }, out: { type: 'string' },
  presets: { type: 'string', default: 'bois,brasier' }, profiles: { type: 'string', default: 'balanced,detailed,ultra' },
  variants: { type: 'string', default: Object.keys(VARIANTS).join(',') }, rounds: { type: 'string', default: '2' },
  frames: { type: 'string', default: '150' }, warm: { type: 'string', default: '2500' },
  page: { type: 'string', default: 'studio' },
} });
const port = Number(values.port), out = values.out;
assert.ok(Number.isInteger(port) && port >= 5200 && out, 'Usage: render-budget-campaign.mjs --port <Portly> --out <dossier>');
const presets = values.presets.split(','), profiles = values.profiles.split(','), variants = values.variants.split(',');
const rounds = Number(values.rounds), frames = Number(values.frames), warmMs = Number(values.warm);
assert.ok(variants.every((v) => v in VARIANTS) && variants[0] === 'base');
assert.ok(frames >= 30 && frames <= 590);
await mkdir(out, { recursive: true });
const report = { method: 'flame-core-c83-render-budget-v1', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
  host: os.cpus()[0].model, cores: os.cpus().length, memoryGiB: os.totalmem() / 2 ** 30, startedAt: new Date().toISOString(),
  protocol: { frames, warmMs, rounds, variants, held: 'profile ceiling, maxSubsteps 1, governor frozen', viewport: '1280x900 DPR 1', headless: true }, runs: [] };
// One GPU campaign at a time on this machine: wait for the lock instead of measuring under contention.
let release;
while (!release) {
  try { release = await acquireCampaignLock('C83 budget de rendu'); }
  catch (error) { if (!error.message.startsWith('Campagne GPU déjà active')) throw error; console.log(error.message); await new Promise((r) => setTimeout(r, 10000)); }
}
let browser;
const save = () => writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: [
    '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-webgpu-developer-features', '--window-position=0,0', '--window-size=1280,900',
  ] });
  report.browser = browser.version();
  for (const preset of presets) for (const profile of profiles) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
    try {
      const page = await context.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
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
      const meta = await page.evaluate(async () => {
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
        const held = { raySteps: core.quality.raySteps, renderScale: core.quality.renderScale, pressureCycles: core.quality.pressureCycles, maxSubsteps: 1 };
        let state = { ...core.quality, ...held, ceiling: { ...held } };
        Object.defineProperty(core, 'qualityState', { configurable: true, enumerable: true, get: () => state,
          set: (next) => { state = { ...next, ...held, ceiling: { ...held } }; } });
        const oldFrame = core.frame;
        let recording = false, count = 0, target = 0, done = null, raf = [], cpu = [], substeps = [];
        core.frame = function (t) {
          if (!recording) return oldFrame.call(core, t);
          frameIndex = count; diag.beginFrame(count);
          const started = performance.now();
          try { oldFrame.call(core, t); } finally { diag.endFrame(); frameIndex = -1; }
          cpu.push(performance.now() - started); raf.push(t); substeps.push(core.metrics?.substeps ?? null);
          if (++count >= target) { recording = false; done?.(); }
        };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const original = { render: { ...core.volume.params }, maccormack: core.solver.maccormack, pressureCycles: core.solver.pressureCycles };
        window.__C83__ = {
          async run(variant, frames, warmMs) {
            const v = variant;
            core.volume.setParams({ ...original.render, ...(v.render ?? {}) });
            core.solver.maccormack = v.solver?.maccormack ?? original.maccormack;
            core.solver.pressureCycles = v.solver?.pressureCycles ?? original.pressureCycles;
            core.volume.setBloomScale(v.bloomScale ?? window.__C83_BLOOM__);
            held.raySteps = core.volume.params.raySteps; held.renderScale = core.volume.params.renderScale;
            held.pressureCycles = core.solver.pressureCycles;
            await sleep(warmMs);
            diag.reset(); calls.length = 0; raf = []; cpu = []; substeps = []; count = 0; target = frames;
            const finished = new Promise((r) => { done = r; });
            recording = true;
            await finished;
            const ranges = await diag.read();
            const params = { ...core.volume.params };
            return { ranges, calls: calls.slice(), raf, cpu, substeps, visibility: document.visibilityState,
              params: { raySteps: params.raySteps, renderScale: params.renderScale, lightSteps: params.lightSteps, fireGlow: params.fireGlow,
                multiScatter: params.multiScatter, detailOctaves: params.detailOctaves, floorShadow: params.floorShadow, sharpen: params.sharpen,
                emptySpaceSkip: params.emptySpaceSkip, lightUpdateStride: params.lightUpdateStride },
              solver: { maccormack: core.solver.maccormack, pressureCycles: core.solver.pressureCycles },
              canvas: [core.canvas.width, core.canvas.height], simulationTime: core.solverForTools.simulationTime };
          },
        };
        return { profile: core.renderProfile, preset: core.presetId, tier: core.gridTier, dims: core.solverForTools.grid.dims,
          canvas: [core.canvas.width, core.canvas.height], supported: diag.supported, quality: held, visibility: document.visibilityState };
      });
      // Bloom scale of the profile, to restore between variants.
      const { RENDER_PROFILES } = await import('../../src/core/renderProfiles.ts');
      await page.evaluate((s) => { window.__C83_BLOOM__ = s; }, RENDER_PROFILES[profile].bloomScale);
      assert.equal(meta.supported, true, 'timestamp-query absent');
      assert.deepEqual([meta.preset, meta.profile, meta.tier, meta.visibility], [preset, profile, 'M', 'visible']);
      for (let round = 0; round < rounds; round += 1) {
        const order = round % 2 ? [variants[0], ...variants.slice(1).reverse()] : variants;
        for (const name of order) {
          const loadBefore = os.loadavg();
          const raw = await page.evaluate(({ v, f, w }) => window.__C83__.run(v, f, w), { v: VARIANTS[name], f: frames, w: name.startsWith('light') ? warmMs + 3000 : warmMs });
          const row = { preset, profile, round, variant: name, loadBefore, loadAfter: os.loadavg(), meta, ...summarize(raw), errors: errors.slice() };
          report.runs.push(row);
          console.log(preset, profile, round, name, row.gpu.totalMs.toFixed(2), row.gpu.medianTotalMs.toFixed(2), JSON.stringify(row.gpu.medianByLabel), row.fps.toFixed(1));
          await save();
        }
      }
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
} finally {
  await browser?.close();
  release();
  report.endedAt = new Date().toISOString();
  await save();
}

function summarize(raw) {
  const perFrame = new Map();
  for (const r of raw.ranges) {
    if (!perFrame.has(r.frameIndex)) perFrame.set(r.frameIndex, { compute: [], render: [] });
    perFrame.get(r.frameIndex)[r.kind].push(r);
  }
  // Apple GPUs overlap the begin/end stamps of consecutive render passes: a pass
  // waiting on the raymarch reports the raymarch's time too, and the output pass
  // begins first (nested passes run inside it). Passes are taken by increasing end
  // and each is charged for what it adds past the previous end
  // (end_i − max(start_i, end_<i)); the per-frame sum is then the union.
  const labels = {}, mismatches = { compute: 0, render: 0 }, perLabel = {}, totals = [];
  let total = 0, n = 0;
  const order = (r) => Number(r.uid.split(':')[1]);
  for (const [f, group] of perFrame) {
    const named = [];
    for (const kind of ['compute', 'render']) {
      const names = raw.calls.filter((c) => c.f === f && c.kind === kind).map((c) => c.label);
      if (names.length !== group[kind].length) mismatches[kind] += 1;
      group[kind].sort((a, b) => order(a) - order(b)).forEach((r, i) => {
        named.push({ r, label: names.length === group[kind].length ? names[i] : `${kind}:${r.section}` });
      });
    }
    named.sort((a, b) => Number(BigInt(a.r.endNs) - BigInt(b.r.endNs)));
    let latest = -Infinity, frameTotal = 0;
    const frameLabels = {};
    for (const { r, label } of named) {
      const start = Number(BigInt(r.startNs)) / 1e6, end = Number(BigInt(r.endNs)) / 1e6;
      const ms = Math.max(0, end - Math.max(start, latest));
      latest = Math.max(latest, end);
      const key = `${r.section}/${label}`;
      labels[key] = (labels[key] ?? 0) + ms;
      frameLabels[key] = (frameLabels[key] ?? 0) + ms;
      total += ms; frameTotal += ms;
    }
    for (const [key, ms] of Object.entries(frameLabels)) (perLabel[key] ??= []).push(ms);
    totals.push(frameTotal);
    n += 1;
  }
  // Shared machine: other processes time-slice the GPU and inflate every pass of
  // some frames. Medians per frame are reported beside the means.
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const medianByLabel = Object.fromEntries(Object.entries(perLabel).map(([k, v]) => [k, Math.round(median(v) * 1000) / 1000]).sort((a, b) => b[1] - a[1]));
  const byLabel = Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, Math.round(v / n * 1000) / 1000]).sort((a, b) => b[1] - a[1]));
  const bySection = {};
  for (const [k, v] of Object.entries(byLabel)) { const s = k.split('/')[0]; bySection[s] = Math.round(((bySection[s] ?? 0) + v) * 1000) / 1000; }
  const iv = raw.raf.slice(1).map((t, i) => t - raw.raf[i]).sort((a, b) => a - b);
  const fps = iv.length * 1000 / (raw.raf.at(-1) - raw.raf[0]);
  const cpu = [...raw.cpu].sort((a, b) => a - b);
  const steps = raw.substeps.filter((s) => s !== null);
  return { frames: n, gpu: { totalMs: total / n, medianTotalMs: median(totals), bySection, byLabel, medianByLabel }, mismatches, fps, p95IntervalMs: iv[Math.ceil(iv.length * 0.95) - 1],
    medianIntervalMs: iv[Math.floor(iv.length / 2)], cpuMedianMs: cpu[Math.floor(cpu.length / 2)],
    meanSubsteps: steps.length ? steps.reduce((a, b) => a + b, 0) / steps.length : null,
    params: raw.params, solver: raw.solver, canvas: raw.canvas, visibility: raw.visibility };
}
