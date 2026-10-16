#!/usr/bin/env node
/** Explicit GPU timing of the two liquid velocity transports.
 * Does not start a server, does not change the default mode, and does not
 * add a timestamp query to the frame loop. One device, one final map per sample.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fields, solid } from './reference/velocity-advection-operator.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const config = {
  url: arg('url', null),
  output: resolve(arg('out', join(root, 'artifacts/liquids/advection-cost-2026-09-28'))),
  repeats: 31,
  warmup: 4,
  timeoutMs: 120000,
  headless: !process.argv.includes('--headed'),
};
const report = {
  schema: 'flame-lab-liquid-velocity-transport-cost-v1',
  startedAt: new Date().toISOString(),
  scope: 'Isolated transport dispatches on a 64×48 production WGSL module. Not a full substep, not a frame, not a reason to change the default.',
  config, cases: [], checks: [], pageErrors: [], ok: false, error: null,
};
const files = ['src/liquids/shaders/LiquidKernels.ts', 'src/liquids/shaders/LiquidThermalKernels.ts',
  'src/liquids/shaders/LiquidThermalForces.ts', 'src/liquids/shaders/LiquidVelocityAdvection.ts',
  'scripts/liquids/run-liquid-velocity-cost.mjs'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const check = (ok, label, detail = {}) => report.checks.push({ ok: Boolean(ok), label, ...detail });
const ensure = (ok, label) => { check(ok, label); if (!ok) throw new Error(label); };
function summarize(samples) {
  const values = samples.filter(value => Number.isFinite(value)).sort((a, b) => a - b);
  const at = p => values[Math.min(values.length - 1, Math.floor((values.length - 1) * p))];
  return { count: values.length, min: values[0], median: at(.5), p95: at(.95), max: values[values.length - 1] };
}
const shear = fields((axis, x, y) => axis === 0 ? .15 + .08 * Math.exp(-((y - .6) ** 2) / .04) : .12);
let browser;
try {
  ensure(config.url, '--url required; this probe never starts a server');
  const supplied = new URL(config.url);
  ensure(['http:', 'https:'].includes(supplied.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(supplied.hostname),
    'explicit localhost URL');
  ensure(config.repeats === 31 && config.warmup === 4, 'fixed sample budget');
  await mkdir(config.output, { recursive: true });
  report.sources = {};
  for (const path of files) report.sources[path] = sha(await readFile(join(root, path)));
  const { chromium } = await import('playwright');
  browser = await chromium.launch({ channel: 'chrome', headless: config.headless,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(config.timeoutMs);
  page.on('pageerror', error => report.pageErrors.push(String(error)));
  const pageUrl = new URL('/__liquid_velocity_cost__.html', supplied.origin).href;
  await page.route(pageUrl, route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><meta charset="utf-8"><title>Explicit liquid velocity cost</title>' }));
  await page.goto(pageUrl, { waitUntil: 'domcontentloaded' });
  const measured = await page.evaluate(async ({ shearU, shearV, solidMask, warmup, repeats }) => {
    const kernels = await import('/src/liquids/shaders/LiquidKernels.ts');
    const thermal = await import('/src/liquids/shaders/LiquidThermalKernels.ts');
    const forces = await import('/src/liquids/shaders/LiquidThermalForces.ts');
    const advection = await import('/src/liquids/shaders/LiquidVelocityAdvection.ts');
    const nx = 64, ny = 48, dx = 1 / 32, dy = 1 / 32, depth = .1, stride = 3136;
    const cells = nx * ny, counts = [(nx + 1) * ny, nx * (ny + 1)];
    const scratchFieldOffset = kernels.LIQUID_FIELDS.length + thermal.THERMAL_FIELDS.length;
    const slabBytes = (scratchFieldOffset + 4) * stride * 4;
    const metaCount = Object.keys(kernels.LIQUID_META).length;
    const metaBytes = Math.ceil((metaCount + thermal.THERMAL_META_COUNT) * 4 / 16) * 16;
    const field = name => kernels.LIQUID_FIELDS.indexOf(name) * stride;
    const thermalField = name => (kernels.LIQUID_FIELDS.length + thermal.THERMAL_FIELDS.indexOf(name)) * stride;
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('WebGPU adapter unavailable');
    const wantsTimestamp = adapter.features.has('timestamp-query');
    let device;
    let timestampQuery = false;
    if (wantsTimestamp) {
      try {
        device = await adapter.requestDevice({ requiredFeatures: ['timestamp-query'] });
        timestampQuery = device.features.has('timestamp-query');
      } catch { device = null; }
    }
    if (!device) device = await adapter.requestDevice();
    const diagnostics = { uncaptured: [], lost: [] };
    const onError = event => diagnostics.uncaptured.push(event.error.message);
    device.addEventListener('uncapturederror', onError);
    void device.lost.then(info => { if (info.reason !== 'destroyed') diagnostics.lost.push(info.message); });
    try {
      const pressureLanes = device.limits.maxComputeInvocationsPerWorkgroup >= 256 ? 256 : 64;
      const code = kernels.liquidComputeWgsl(nx, ny, dx, dy, depth, stride, pressureLanes, true)
        + thermal.liquidThermalWgsl({ stride, fieldOffset: kernels.LIQUID_FIELDS.length, metaOffset: metaCount, ambientK: 293.15 })
        + forces.liquidThermalForcesWgsl({ ambientK: 293.15 }) + kernels.liquidThermalForceSamplingWgsl()
        + advection.liquidVelocityAdvectionWgsl(stride, scratchFieldOffset);
      const module = device.createShaderModule({ code });
      const compiled = await module.getCompilationInfo();
      if (compiled.messages.some(message => message.type === 'error')) throw new Error('WGSL compilation failed');
      const layout = device.createBindGroupLayout({ entries: [0, 1, 2].map(binding => ({
        binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: binding === 2 ? 'read-only-storage' : 'storage' },
      })) });
      const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
      const names = ['th_initialize', 'inject', 'th_prepare', 'advectU', 'advectV', ...advection.VELOCITY_ADVECTION_ENTRIES];
      const pipelines = Object.fromEntries(await Promise.all(names.map(async entry => [entry,
        await device.createComputePipelineAsync({ layout: pipelineLayout, compute: { module, entryPoint: entry } })])));
      const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
      const slab = device.createBuffer({ size: slabBytes, usage });
      const meta = device.createBuffer({ size: metaBytes, usage });
      const commands = device.createBuffer({ size: 1024, usage });
      const querySet = timestampQuery ? device.createQuerySet({ type: 'timestamp', count: 2 }) : null;
      const resolve = timestampQuery ? device.createBuffer({ size: 256, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }) : null;
      const readback = timestampQuery ? device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }) : null;
      const seed = new Float32Array(slabBytes / 4);
      seed.set(shearU, field('U0')); seed.set(shearV, field('V0')); seed.set(solidMask, field('SOLID'));
      seed.fill(293.15, thermalField('INITIAL_W_K'), thermalField('INITIAL_W_K') + cells);
      seed.fill(293.15, thermalField('INITIAL_F_K'), thermalField('INITIAL_F_K') + cells);
      const metaSeed = new Uint32Array(metaBytes / 4);
      new Float32Array(metaSeed.buffer)[kernels.LIQUID_META.dt] = 1 / 256;
      device.queue.writeBuffer(slab, 0, seed);
      device.queue.writeBuffer(meta, 0, metaSeed);
      const bind = device.createBindGroup({ layout, entries: [
        { binding: 0, resource: { buffer: slab } },
        { binding: 1, resource: { buffer: meta } },
        { binding: 2, resource: { buffer: commands } },
      ] });
      const groups = {
        baseline: [['advectU', counts[0]], ['advectV', counts[1]]],
        corrected: advection.VELOCITY_ADVECTION_ENTRIES.map((entry, i) => [entry, counts[i % 2]]),
      };
      const run = list => {
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass(querySet ? { timestampWrites: {
          querySet, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1,
        } } : {});
        pass.setBindGroup(0, bind);
        for (const [entry, count] of list) {
          pass.setPipeline(pipelines[entry]);
          pass.dispatchWorkgroups(Math.max(1, Math.ceil(count / 64)));
        }
        pass.end();
        if (querySet) {
          encoder.resolveQuerySet(querySet, 0, 2, resolve, 0);
          encoder.copyBufferToBuffer(resolve, 0, readback, 0, 16);
        }
        return encoder.finish();
      };
      const init = device.createCommandEncoder();
      const pass = init.beginComputePass();
      pass.setBindGroup(0, bind);
      for (const [entry, count] of [['th_initialize', cells], ['inject', cells], ['th_prepare', cells]]) {
        pass.setPipeline(pipelines[entry]);
        pass.dispatchWorkgroups(Math.max(1, Math.ceil(count / 64)));
      }
      pass.end();
      device.queue.submit([init.finish()]);
      await device.queue.onSubmittedWorkDone();
      const sample = async list => {
        const command = run(list);
        if (!timestampQuery) {
          const start = performance.now();
          device.queue.submit([command]);
          await device.queue.onSubmittedWorkDone();
          return { ms: performance.now() - start, rawDelta: null };
        }
        device.queue.submit([command]);
        await readback.mapAsync(GPUMapMode.READ);
        const view = new BigUint64Array(readback.getMappedRange(0, 16));
        const raw = view[1] - view[0];
        readback.unmap();
        return { ms: Number(raw) / 1e6, rawDelta: raw.toString() };
      };
      const samples = { baseline: [], corrected: [] };
      for (let i = 0; i < warmup; i++) { await sample(groups.baseline); await sample(groups.corrected); }
      for (let i = 0; i < repeats; i++) {
        samples.baseline.push(await sample(groups.baseline));
        samples.corrected.push(await sample(groups.corrected));
      }
      const info = adapter.info;
      return {
        timestampQuery, timingSource: timestampQuery ? 'webgpu-timestamp-query-ns' : 'cpu-wall-around-submit',
        dispatches: { baseline: groups.baseline.length, corrected: groups.corrected.length },
        samples, diagnostics, deviceCreations: 1,
        adapter: info ? { vendor: info.vendor, architecture: info.architecture, device: info.device, description: info.description } : null,
      };
    } finally {
      device.destroy();
    }
  }, {
    shearU: Array.from(shear[0]), shearV: Array.from(shear[1]), solidMask: Array.from(solid),
    warmup: config.warmup, repeats: config.repeats,
  });
  report.gpu = {
    timestampQuery: measured.timestampQuery, timingSource: measured.timingSource,
    dispatches: measured.dispatches, adapter: measured.adapter, diagnostics: measured.diagnostics,
    deviceCreations: measured.deviceCreations,
  };
  for (const mode of ['baseline', 'corrected']) {
    const raw = measured.samples[mode];
    const ms = raw.map(sample => sample.ms);
    const summary = summarize(ms);
    report.cases.push({ mode, ...summary, rawDeltas: raw.map(sample => sample.rawDelta) });
    ensure(summary.count === config.repeats && summary.median > 0, `${mode}: ${config.repeats} positive samples`, summary);
  }
  const baseline = report.cases[0];
  const corrected = report.cases[1];
  report.ratioMedianCorrectedOverBaseline = corrected.median / baseline.median;
  ensure(Number.isFinite(report.ratioMedianCorrectedOverBaseline), 'finite median ratio');
  ensure(report.pageErrors.length === 0 && measured.diagnostics.uncaptured.length === 0 && measured.diagnostics.lost.length === 0,
    'no page, validation or device-loss errors', { pageErrors: report.pageErrors, diagnostics: measured.diagnostics });
  report.ok = report.checks.every(item => item.ok);
} catch (error) {
  report.error = error?.stack ?? String(error);
  report.ok = false;
} finally {
  if (browser) await browser.close();
  report.finishedAt = new Date().toISOString();
  await mkdir(config.output, { recursive: true });
  const path = join(config.output, 'report.json');
  await writeFile(path, JSON.stringify(report, null, 2) + '\n');
  console.log(`[liquid-velocity-cost] ${report.ok ? 'PASS' : 'FAIL'} ${path}`);
  if (report.error) console.error(report.error);
  process.exitCode = report.ok ? 0 : 1;
}
