#!/usr/bin/env node
/** Explicit, bounded production-WGSL / CPU-f64 agreement probe.
 * Serves no backend and starts no server. One device on an empty routed page;
 * one final staging read per fixture, no rAF, forces neutralized by real air init.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nx, ny, dx, dy, counts, grid, index, position, solid, blocked, fields, transport }
  from './reference/velocity-advection-operator.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const config = { url: arg('url', null), output: resolve(arg('out', join(root, 'artifacts/liquids/velocity-parity'))),
  timeoutMs: 120000, headless: !process.argv.includes('--headed') };
const limits = Object.freeze({ absolute: 1e-5, relative: 2e-5, maxCases: 8, maxCells: 64 * 48,
  maxSeedSpeed: 1, maxCfl: .42, expectedGrid: [64, 48],
  // Operational roundoff budget: 16 f32 unit roundoffs times the existing
  // 19.62 m/s² combined force bound and dt. Not a formal WGSL error theorem.
  zeroForceRoundoffUnits: 16, unitRoundoff: 2 ** -24, combinedAcceleration: 19.62 });
const report = { schema: 'flame-lab-liquid-velocity-parity-v1', startedAt: new Date().toISOString(), config, limits,
  scope: 'One advection step, production WGSL versus f64 mirror from identical f32 seeds. No projection, combustion, visual or physical validation.',
  arithmetic: 'CPU operations f64 after input quantization; GPU f32. Tolerance is bounded agreement, not bitwise parity or a WGSL error theorem.',
  sourceBefore: {}, sourceAfter: {}, cases: [], checks: [], console: [], pageErrors: [], ok: false, error: null };
const sourceFiles = ['src/liquids/shaders/LiquidKernels.ts', 'src/liquids/shaders/LiquidThermalKernels.ts',
  'src/liquids/shaders/LiquidThermalForces.ts', 'src/liquids/shaders/LiquidVelocityAdvection.ts',
  'scripts/liquids/reference/velocity-advection-operator.mjs', 'scripts/liquids/run-liquid-velocity-parity.mjs'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
async function hashes(save = false) {
  const result = {};
  for (const path of sourceFiles) {
    const bytes = await readFile(join(root, path)); result[path] = sha(bytes);
    if (save) { const destination = join(config.output, 'source-before', path); await mkdir(dirname(destination), { recursive: true }); await writeFile(destination, bytes); }
  }
  return result;
}
const check = (ok, label, detail = {}) => report.checks.push({ ok: Boolean(ok), label, ...detail });
const ensure = (ok, label) => { check(ok, label); if (!ok) throw new Error(label); };
function makeFixture(name, fn, mask = solid, dt = 1 / 256) {
  return { name, dt: Math.fround(dt), solid: Array.from(mask),
    q: fields(fn, mask).map(a => Array.from(Float32Array.from(a))) };
}
const mask = new Uint8Array(solid);
for (let y = 12; y < 32; y++) for (let x = 30; x < 33; x++) mask[y * nx + x] = 1;
const smooth = (axis, x, y) => axis === 0 ? .22 * Math.sin(3 * x) * Math.cos(4 * y) : .17 * Math.cos(2 * x) * Math.sin(3 * y);
const fixtures = [
  makeFixture('zero', () => 0),
  makeFixture('constant-interior', axis => axis === 0 ? .25 : .125),
  makeFixture('shear', (axis, x, y) => axis === 0 ? .15 + .08 * Math.exp(-((y - .6) ** 2) / .04) : .12),
  makeFixture('smooth-2d', smooth),
  // The affine field has a small O(omega³ dt²) correction. Increase omega/dt
  // inside the existing seed/CFL limits rather than reducing coverage thresholds.
  makeFixture('rotation', (axis, x, y) => axis === 0 ? -.8 * (y - .75) : .8 * (x - 1), solid, 1 / 128),
  makeFixture('solid-open-top', (axis, x, y) => axis === 0 ? .2 * Math.sin(9 * x) * Math.cos(7 * y) : .18 * Math.cos(8 * x + y), mask),
  makeFixture('sharp-signed', (axis, x, y) => (axis === 0 ? .8 : -.6) * Number(x > .5 && x < 1.2 && y > .4 && y < 1)),
  makeFixture('zero-dt', smooth, solid, 0),
];
function difference(actual, expected) {
  let maxAbsolute = 0, squares = 0, exceeded = 0;
  const errors = [], examples = [];
  for (let i = 0; i < expected.length; i++) {
    const a = actual[i], b = expected[i], error = Math.abs(a - b);
    const tolerance = limits.absolute + limits.relative * Math.max(Math.abs(a), Math.abs(b));
    const ok = Number.isFinite(a) && Number.isFinite(b) && error <= tolerance;
    if (!ok) { exceeded++; if (examples.length < 16) examples.push({ index: i, gpu: a, cpu: b, error, tolerance }); }
    maxAbsolute = Math.max(maxAbsolute, error); squares += error * error; errors.push(error);
  }
  errors.sort((a, b) => a - b);
  return { faces: expected.length, maxAbsolute, rms: Math.sqrt(squares / expected.length),
    p95Absolute: errors[Math.floor((errors.length - 1) * .95)], p99Absolute: errors[Math.floor((errors.length - 1) * .99)], exceeded, examples };
}
let browser;
try {
  ensure(config.url, '--url required; harness never starts a server');
  const supplied = new URL(config.url);
  ensure(['http:', 'https:'].includes(supplied.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(supplied.hostname), 'explicit localhost HTTP(S) URL');
  ensure(nx === 64 && ny === 48 && nx * ny <= limits.maxCells && fixtures.length === limits.maxCases, 'bounded grid and eight fixtures');
  for (const f of fixtures) {
    ensure(f.q.every(a => a.every(v => Number.isFinite(v) && Math.abs(v) <= limits.maxSeedSpeed)), `${f.name}: finite bounded f32 seeds`);
    let rate = 0;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const u = Math.max(Math.abs(f.q[0][index(0, x, y)]), Math.abs(f.q[0][index(0, x + 1, y)]));
      const v = Math.max(Math.abs(f.q[1][index(1, x, y)]), Math.abs(f.q[1][index(1, x, y + 1)]));
      rate = Math.max(rate, u / dx + v / dy);
    }
    ensure(rate * f.dt <= limits.maxCfl, `${f.name}: fixed dt respects measured input CFL budget`);
  }
  await mkdir(config.output, { recursive: true });
  report.sourceBefore = await hashes(true);
  await writeFile(join(config.output, 'fixtures.json'), JSON.stringify(fixtures));
  const { chromium } = await import('playwright');
  browser = await chromium.launch({ channel: 'chrome', headless: config.headless,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'] });
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(config.timeoutMs);
  page.on('console', m => { if (report.console.length < 200) report.console.push(`[${m.type()}] ${m.text()}`.slice(0, 2000)); });
  page.on('pageerror', e => report.pageErrors.push(String(e)));
  page.on('crash', () => report.pageErrors.push('Renderer crashed'));
  const pageUrl = new URL('/__liquid_velocity_parity__.html', supplied.origin).href;
  await page.route(pageUrl, route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><meta charset="utf-8"><title>Explicit liquid velocity parity</title><p>Explicit GPU validation only</p>' }));
  await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  report.browser = { version: browser.version(), ...await page.evaluate(() => ({ secureContext: isSecureContext,
    webgpu: Boolean(navigator.gpu), userAgent: navigator.userAgent })) };
  ensure(report.browser.secureContext && report.browser.webgpu, 'secure standalone WebGPU page available');
  const gpu = await page.evaluate(async ({ fixtures, timeoutMs }) => {
    const task = async () => {
      const k = await import('/src/liquids/shaders/LiquidKernels.ts');
      const t = await import('/src/liquids/shaders/LiquidThermalKernels.ts');
      const f = await import('/src/liquids/shaders/LiquidThermalForces.ts');
      const m = await import('/src/liquids/shaders/LiquidVelocityAdvection.ts');
      const nx = 64, ny = 48, dx = 1 / 32, dy = 1 / 32, depth = .1;
      const stride = 3136, cells = nx * ny, counts = [(nx + 1) * ny, nx * (ny + 1)];
      if (fixtures.length > 8 || fixtures.some(c => c.solid.length !== cells || c.q.some((a, axis) => a.length !== counts[axis]))) throw new Error('unbounded fixture payload');
      const scratchFieldOffset = k.LIQUID_FIELDS.length + t.THERMAL_FIELDS.length;
      const slabBytes = (scratchFieldOffset + 4) * stride * 4;
      const metaCount = Object.keys(k.LIQUID_META).length;
      const metaBytes = Math.ceil((metaCount + t.THERMAL_META_COUNT) * 4 / 16) * 16;
      const field = name => k.LIQUID_FIELDS.indexOf(name) * stride;
      const thermalField = name => (k.LIQUID_FIELDS.length + t.THERMAL_FIELDS.indexOf(name)) * stride;
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) throw new Error('WebGPU adapter unavailable');
      const device = await adapter.requestDevice(); // Exactly one successful device creation.
      const diagnostics = { uncaptured: [], lost: [], scopes: [], compilation: [] };
      const onError = event => diagnostics.uncaptured.push(event.error.message);
      device.addEventListener('uncapturederror', onError);
      void device.lost.then(info => { if (info.reason !== 'destroyed') diagnostics.lost.push({ reason: info.reason, message: info.message }); });
      const outputs = [];
      let wgsl = '';
      try {
        if (device.limits.maxStorageBufferBindingSize < slabBytes || device.limits.maxBufferSize < slabBytes
          || device.limits.maxComputeInvocationsPerWorkgroup < 64 || device.limits.maxComputeWorkgroupSizeX < 8
          || device.limits.maxComputeWorkgroupSizeY < 8) throw new Error('insufficient device limits');
        const pressureLanes = device.limits.maxComputeInvocationsPerWorkgroup >= 256
          && device.limits.maxComputeWorkgroupSizeX >= 16 && device.limits.maxComputeWorkgroupSizeY >= 16
          && device.limits.maxComputeWorkgroupStorageSize >= 4096 ? 256 : 64;
        wgsl = k.liquidComputeWgsl(nx, ny, dx, dy, depth, stride, pressureLanes, true)
          + t.liquidThermalWgsl({ stride, fieldOffset: k.LIQUID_FIELDS.length, metaOffset: metaCount, ambientK: 293.15 })
          + f.liquidThermalForcesWgsl({ ambientK: 293.15 }) + k.liquidThermalForceSamplingWgsl()
          + m.liquidVelocityAdvectionWgsl(stride, scratchFieldOffset);
        device.pushErrorScope('validation');
        const module = device.createShaderModule({ label: 'Production liquid velocity parity', code: wgsl });
        const compilation = await module.getCompilationInfo();
        diagnostics.compilation = compilation.messages.map(x => ({ type: x.type, message: x.message, line: x.lineNum, column: x.linePos }));
        if (diagnostics.compilation.some(x => x.type === 'error')) throw new Error('production WGSL compilation failed');
        const layout = device.createBindGroupLayout({ entries: [
          { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
          { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
          { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        ] });
        const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
        const entries = ['th_initialize', 'inject', 'th_prepare', 'advectU', 'advectV', ...m.VELOCITY_ADVECTION_ENTRIES];
        const pipelines = Object.fromEntries(await Promise.all(entries.map(async entry => [entry,
          await device.createComputePipelineAsync({ layout: pipelineLayout, compute: { module, entryPoint: entry }, label: entry })])));
        const pipelineError = await device.popErrorScope();
        if (pipelineError) { diagnostics.scopes.push(pipelineError.message); throw new Error('pipeline validation error'); }
        for (const fixture of fixtures) {
          const buffers = [];
          let staging;
          device.pushErrorScope('validation');
          try {
            const make = (label, size, usage) => { const b = device.createBuffer({ label, size, usage }); buffers.push(b); return b; };
            const slab = make('parity slab', slabBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
            const meta = make('parity meta', metaBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
            const commands = make('parity empty commands', 32 * 8 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
            const slotBytes = stride * 4;
            const names = ['baselineU', 'baselineV', 'forwardU', 'forwardV', 'reverseU', 'reverseV', 'correctedU', 'correctedV', 'originalU', 'originalV'];
            staging = make('parity final explicit readback', names.length * slotBytes + metaBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
            const seed = new Float32Array(slabBytes / 4);
            seed.set(fixture.q[0], field('U0')); seed.set(fixture.q[1], field('V0')); seed.set(fixture.solid, field('SOLID'));
            seed.fill(Math.fround(293.15), thermalField('INITIAL_W_K'), thermalField('INITIAL_W_K') + cells);
            seed.fill(Math.fround(293.15), thermalField('INITIAL_F_K'), thermalField('INITIAL_F_K') + cells);
            const metaSeed = new Uint32Array(metaBytes / 4);
            new Float32Array(metaSeed.buffer)[k.LIQUID_META.dt] = fixture.dt > 0 ? fixture.dt : 1 / 256;
            device.queue.writeBuffer(slab, 0, seed); device.queue.writeBuffer(meta, 0, metaSeed);
            device.queue.writeBuffer(commands, 0, new Uint32Array(32 * 8));
            const bind = device.createBindGroup({ layout, entries: [
              { binding: 0, resource: { buffer: slab } }, { binding: 1, resource: { buffer: meta } }, { binding: 2, resource: { buffer: commands } },
            ] });
            const runPass = (encoder, list) => {
              const pass = encoder.beginComputePass(); pass.setBindGroup(0, bind);
              for (const [name, count] of list) { pass.setPipeline(pipelines[name]); pass.dispatchWorkgroups(Math.ceil(count / 64)); }
              pass.end();
            };
            const initialization = device.createCommandEncoder();
            runPass(initialization, [['th_initialize', cells], ['inject', cells], ['th_prepare', cells]]);
            device.queue.submit([initialization.finish()]);
            // Ordered after real preparation, including when measured dt is zero.
            device.queue.writeBuffer(meta, k.LIQUID_META.dt * 4, Float32Array.of(fixture.dt));
            const encoder = device.createCommandEncoder();
            runPass(encoder, [['advectU', counts[0]], ['advectV', counts[1]]]);
            encoder.copyBufferToBuffer(slab, field('U1') * 4, staging, 0, slotBytes);
            encoder.copyBufferToBuffer(slab, field('V1') * 4, staging, slotBytes, slotBytes);
            runPass(encoder, m.VELOCITY_ADVECTION_ENTRIES.map((entry, i) => [entry, counts[i % 2]]));
            const offsets = [0, 1, 2, 3].map(i => (scratchFieldOffset + i) * stride);
            offsets.push(field('U1'), field('V1'), field('U0'), field('V0'));
            offsets.forEach((offset, i) => encoder.copyBufferToBuffer(slab, offset * 4, staging, (i + 2) * slotBytes, slotBytes));
            encoder.copyBufferToBuffer(meta, 0, staging, names.length * slotBytes, metaBytes);
            device.queue.submit([encoder.finish()]);
            await staging.mapAsync(GPUMapMode.READ);
            const bytes = staging.getMappedRange();
            const arrays = Object.fromEntries(names.map((name, i) => [name, Array.from(new Float32Array(bytes, i * slotBytes, counts[i % 2]))]));
            const words = new Uint32Array(bytes, names.length * slotBytes, metaBytes / 4);
            const metaFloats = new Float32Array(bytes, names.length * slotBytes, metaBytes / 4);
            const metaSnapshot = { flag: words[k.LIQUID_META.flag], halt: words[k.LIQUID_META.halt], pressureFailure: words[k.LIQUID_META.pressureFailure],
              dt: metaFloats[k.LIQUID_META.dt], thermalFailureStage: words[metaCount + t.THERMAL_META.failureStage],
              thermalFailureReason: words[metaCount + t.THERMAL_META.failureReason] };
            staging.unmap();
            outputs.push({ name: fixture.name, arrays, meta: metaSnapshot });
          } finally {
            await device.queue.onSubmittedWorkDone().catch(() => undefined);
            if (staging?.mapState === 'mapped') staging.unmap();
            for (const b of buffers) b.destroy();
            const e = await device.popErrorScope(); if (e) diagnostics.scopes.push(`${fixture.name}: ${e.message}`);
          }
        }
        const info = adapter.info;
        return { outputs, diagnostics, wgsl, adapter: info ? { vendor: info.vendor, architecture: info.architecture,
          device: info.device, description: info.description, isFallbackAdapter: info.isFallbackAdapter } : null,
          layout: { stride, slabBytes, metaBytes, pressureLanes, scratchFieldOffset }, deviceCreations: 1, explicitReadbacks: outputs.length };
      } finally {
        await device.queue.onSubmittedWorkDone().catch(() => undefined);
        device.removeEventListener('uncapturederror', onError);
        device.destroy();
      }
    };
    let timer;
    try { return await Promise.race([task(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('bounded parity timeout')), timeoutMs); })]); }
    finally { clearTimeout(timer); }
  }, { fixtures, timeoutMs: config.timeoutMs });
  report.gpu = { adapter: gpu.adapter, layout: gpu.layout, diagnostics: gpu.diagnostics, deviceCreations: gpu.deviceCreations,
    explicitReadbacks: gpu.explicitReadbacks, wgslSha256: sha(gpu.wgsl) };
  await writeFile(join(config.output, 'production.wgsl'), gpu.wgsl);
  ensure(gpu.deviceCreations === 1 && gpu.explicitReadbacks === fixtures.length, 'one device and one explicit final readback per fixture');
  check(!gpu.diagnostics.uncaptured.length && !gpu.diagnostics.lost.length && !gpu.diagnostics.scopes.length
    && !gpu.diagnostics.compilation.some(x => x.type === 'error'), 'no compilation, scope, uncaptured or device loss errors');
  for (const fixture of fixtures) {
    const out = gpu.outputs.find(c => c.name === fixture.name);
    ensure(Boolean(out), `${fixture.name}: GPU output exists`);
    const seed = fixture.q.map(a => Float32Array.from(a)), mask = Uint8Array.from(fixture.solid);
    const cpu = transport(seed, fixture.dt, 'maccormack-bounded-v1', mask);
    const baseline = transport(seed, fixture.dt, 'semi-lagrangian-v1', mask);
    const expected = { baselineU: baseline.q[0], baselineV: baseline.q[1], forwardU: cpu.forward[0], forwardV: cpu.forward[1],
      reverseU: cpu.reverse[0], reverseV: cpu.reverse[1], correctedU: cpu.q[0], correctedV: cpu.q[1] };
    const result = { name: fixture.name, dt: fixture.dt, metadata: out.meta, cpuCounters: cpu.counters, fields: {}, invariants: {} };
    for (const [name, value] of Object.entries(expected)) {
      const metric = difference(out.arrays[name], value); result.fields[name] = metric;
      check(metric.exceeded === 0, `${fixture.name}/${name}: predefined f32 agreement bound`, metric);
    }
    const originalBits = seed.every((a, axis) => {
      const actual = Float32Array.from(out.arrays[axis === 0 ? 'originalU' : 'originalV']);
      const before = new Uint32Array(a.buffer), after = new Uint32Array(actual.buffer);
      return before.every((v, i) => v === after[i]);
    });
    let blockedMaximum = 0, fallbackMaximum = 0, correctionMaximum = 0, identityMaximum = 0;
    for (let axis = 0; axis < 2; axis++) for (let i = 0; i < counts[axis]; i++) {
      const x = i % grid(axis)[0], y = Math.floor(i / grid(axis)[0]);
      const a = out.arrays[axis === 0 ? 'correctedU' : 'correctedV'][i];
      const b = out.arrays[axis === 0 ? 'baselineU' : 'baselineV'][i];
      if (blocked(axis, x, y, mask)) blockedMaximum = Math.max(blockedMaximum, Math.abs(a));
      if (cpu.fallback[axis][i]) fallbackMaximum = Math.max(fallbackMaximum, Math.abs(a - b));
      correctionMaximum = Math.max(correctionMaximum, Math.abs(a - b));
      identityMaximum = Math.max(identityMaximum, Math.abs(a - seed[axis][i]));
    }
    result.invariants = { originalBits, blockedMaximum, fallbackMaximum, correctionMaximum, identityMaximum };
    check(originalBits && blockedMaximum === 0, `${fixture.name}: original seed bits unchanged and blocked candidates zero`);
    check(fallbackMaximum <= limits.absolute + 2 * limits.relative, `${fixture.name}: CPU-designated fallback agrees with production baseline`, { fallbackMaximum });
    check(out.meta.flag === 0 && out.meta.halt === 0 && out.meta.pressureFailure === 0 && out.meta.thermalFailureStage === 0
      && out.meta.thermalFailureReason === 0 && out.meta.dt === fixture.dt, `${fixture.name}: clean metadata and unchanged imposed dt`);
    if (fixture.name === 'zero') {
      const transportZero = ['forwardU', 'forwardV', 'reverseU', 'reverseV', 'correctedU'].every(name => out.arrays[name].every(v => v === 0));
      const commonForce = out.arrays.correctedV.every((v, i) => Object.is(v, out.arrays.baselineV[i]));
      const forceRoundoffBound = limits.zeroForceRoundoffUnits * limits.unitRoundoff * limits.combinedAcceleration * fixture.dt;
      result.invariants.zeroForce = { transportZero, commonForce, forceRoundoffBound, measuredVelocity: identityMaximum,
        explanation: 'A tiny nonzero V is allowed only if transport scratch/U remain exactly zero, and corrected V exactly equals the production baseline force result.' };
      check(transportZero && commonForce && identityMaximum <= forceRoundoffBound,
        'zero: transport exactly zero and common force residual within explicit f32 budget', result.invariants.zeroForce);
    }
    if (fixture.name === 'zero-dt') check(identityMaximum === 0, `${fixture.name}: exact identity expected`);
    if (fixture.name === 'smooth-2d' || fixture.name === 'rotation') check(correctionMaximum > 1e-6 && cpu.counters.corrected > 0,
      `${fixture.name}: nontrivial correction exercised`, { correctionMaximum });
    if (fixture.name === 'sharp-signed') check(cpu.counters.clamped > 0, 'sharp-signed: limiter is exercised', { clamped: cpu.counters.clamped });
    if (fixture.name === 'solid-open-top') check(cpu.counters.fallback > 0 && cpu.counters.corrected > 0, 'solid-open-top: fallback and correction exercised');
    const rawName = `${fixture.name}.json`;
    await writeFile(join(config.output, rawName), JSON.stringify({ fixture, gpu: out, cpu: Object.fromEntries(Object.entries(expected).map(([k, v]) => [k, Array.from(v)])) }));
    result.raw = rawName; report.cases.push(result);
  }
  check(report.pageErrors.length === 0, 'no page errors');
  report.sourceAfter = await hashes();
  check(sourceFiles.every(file => report.sourceBefore[file] === report.sourceAfter[file]), 'source hashes unchanged across probe');
  report.ok = report.cases.length === fixtures.length && report.checks.every(c => c.ok);
} catch (error) {
  report.error = error.stack ?? String(error); report.ok = false;
} finally {
  await browser?.close().catch(() => undefined);
  report.finishedAt = new Date().toISOString();
  report.summary = { passed: report.checks.filter(c => c.ok).length, total: report.checks.length, cases: report.cases.length };
  await mkdir(config.output, { recursive: true });
  await writeFile(join(config.output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ report: join(config.output, 'report.json'), ok: report.ok, ...report.summary, error: report.error }, null, 2));
  if (!report.ok) process.exitCode = 1;
}
