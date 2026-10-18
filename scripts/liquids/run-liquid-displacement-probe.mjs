#!/usr/bin/env node
/** Explicit, bounded displacement diagnosis on a committed reactive snapshot.
 * One WebGPU device, production inject/thermal prepare/ledger, one readback per
 * case. This tool does not run a simulation step or start a server.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const value = (key) => {
  const positions = process.argv.flatMap((word, index) => word === `--${key}` ? [index] : []);
  if (positions.length !== 1 || !process.argv[positions[0] + 1] || process.argv[positions[0] + 1].startsWith('--'))
    throw new Error(`Exactly one --${key} value is required`);
  return process.argv[positions[0] + 1];
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const finite = n => typeof n === 'number' && Number.isFinite(n);
const sourceFiles = [
  'src/liquids/shaders/LiquidKernels.ts',
  'src/liquids/shaders/LiquidThermalKernels.ts',
  'src/liquids/shaders/LiquidThermalForces.ts',
  'scripts/liquids/run-liquid-displacement-probe.mjs',
];
const stockNames = ['waterEnergyJ', 'fuelEnergyJ', 'fuelVapourKg', 'oxygenKg',
  'productsKg', 'steamKg', 'inertKg', 'gasEnergyJ'];
const stockChannels = ['EW', 'EF', 'GF', 'GO', 'GP', 'GS', 'GN', 'EG'];
const displacedNames = ['displacedF', 'displacedO', 'displacedP', 'displacedS', 'displacedN', 'displacedEnergy'];
const report = { schema: 'flame-lab-liquid-displacement-probe-v1',
  startedAt: new Date().toISOString(), scope: 'One isolated production inject → th_prepare → th_ledger per case from the same committed snapshot. No transport, projection, combustion, or physical validation.',
  checks: [], cases: [], sourceBefore: {}, sourceAfter: {}, console: [], pageErrors: [],
  ok: false, error: null };
const check = (ok, label, detail = {}) => report.checks.push({ ok: Boolean(ok), label, ...detail });
const ensure = (ok, label, detail = {}) => { check(ok, label, detail); if (!ok) throw new Error(`${label}: ${JSON.stringify(detail)}`); };
async function hashes(archive = false) {
  const result = {};
  for (const path of sourceFiles) {
    const bytes = await readFile(join(root, path)); result[path] = sha(bytes);
    if (archive) {
      const destination = join(report.config.out, 'source-before', path);
      await mkdir(dirname(destination), { recursive: true }); await writeFile(destination, bytes);
    }
  }
  return result;
}
function summarize(raw, snapshot, name) {
  const cells = snapshot.width * snapshot.height, cellVolume = snapshot.dx * snapshot.dy * snapshot.depth;
  const arrays = raw.arrays, old = [], next = [], ratio = [];
  const minima = Object.fromEntries(displacedNames.map(key => [key, { value: Infinity, cell: null, x: null, y: null }]));
  const local = { negative: {}, positive: {}, total: {}, firstNegative: {} };
  for (const key of displacedNames) {
    local.negative[key] = 0; local.positive[key] = 0; local.total[key] = 0; local.firstNegative[key] = null;
  }
  let sameFractions = 0, changedFractions = 0, growth = 0, zeroToZero = 0, fullRemoval = 0, partial = 0;
  let admittedWaterM3 = 0, gasVolumeReductionM3 = 0;
  let unchangedStockBits = true, unchangedStockCells = 0, changedStockCells = 0;
  let maxAbsMassResidual = 0, maxAbsEnergyResidual = 0;
  const maxAbsStockResidual = Object.fromEntries(stockChannels.map(key => [key, 0]));
  const minimumStock = Object.fromEntries(stockChannels.map(key => [key, { state0: Infinity, state1: Infinity }]));
  let stockBalanceViolations = 0, maxStockBalanceRatio = 0;
  const firstChangedStock = [];
  const byCell = [];
  for (let i = 0; i < cells; i++) {
    const fractionSame = Object.is(arrays.W0[i], arrays.W1[i]) && Object.is(arrays.F0[i], arrays.F1[i]);
    if (fractionSame) sameFractions++; else changedFractions++;
    const v0 = Math.max(0, 1 - arrays.W0[i] - arrays.F0[i]) * cellVolume;
    const v1 = Math.max(0, 1 - arrays.W1[i] - arrays.F1[i]) * cellVolume;
    admittedWaterM3 += (arrays.W1[i] - arrays.W0[i]) * cellVolume;
    gasVolumeReductionM3 += v0 - v1;
    if (v1 > v0) growth++;
    if (v0 === 0 && v1 === 0) zeroToZero++;
    if (v0 > 0 && v1 === 0) fullRemoval++;
    if (v0 > 0 && v1 > 0 && v1 < v0) partial++;
    old.push(v0); next.push(v1); ratio.push(v0 > 0 ? v1 / v0 : null);
    const entries = {}, residuals = {};
    let cellStocksSame = true;
    for (let k = 0; k < 8; k++) {
      const channel = stockChannels[k];
      minimumStock[channel].state0 = Math.min(minimumStock[channel].state0, arrays[`${channel}0`][i]);
      minimumStock[channel].state1 = Math.min(minimumStock[channel].state1, arrays[`${channel}1`][i]);
      const removed = k >= 2 && k <= 6 ? arrays[`L_${displacedNames[k - 2]}`][i]
        : k === 7 ? arrays.L_displacedEnergy[i] - arrays.L_displacedF[i] * 3.03e7
          - arrays.L_displacedS[i] * 2.26e6 : 0;
      const residual = arrays[`${channel}0`][i] - arrays[`${channel}1`][i] - removed;
      residuals[channel] = residual;
      maxAbsStockResidual[channel] = Math.max(maxAbsStockResidual[channel], Math.abs(residual));
      if (k >= 2) {
        const formation = k === 7 ? Math.abs(arrays.L_displacedF[i] * 3.03e7)
          + Math.abs(arrays.L_displacedS[i] * 2.26e6) : 0;
        const scale = Math.abs(arrays[`${channel}0`][i]) + Math.abs(arrays[`${channel}1`][i])
          + Math.abs(removed) + formation;
        const tolerance = 8 * 2 ** -24 * scale + 1e-30;
        const ratioToBound = Math.abs(residual) / tolerance;
        maxStockBalanceRatio = Math.max(maxStockBalanceRatio, ratioToBound);
        if (!Number.isFinite(ratioToBound) || ratioToBound > 1) stockBalanceViolations++;
      }
      if (!Object.is(arrays[`${channel}0`][i], arrays[`${channel}1`][i])) cellStocksSame = false;
    }
    if (cellStocksSame) unchangedStockCells++; else {
      changedStockCells++; unchangedStockBits = false;
      if (firstChangedStock.length < 16) firstChangedStock.push({ cell: i, x: i % snapshot.width,
        y: Math.floor(i / snapshot.width), fractionSame, v0, v1, ratio: ratio[i], residuals });
    }
    const massResidual = stockChannels.slice(2, 7).reduce((sum, channel) => sum + residuals[channel], 0);
    maxAbsMassResidual = Math.max(maxAbsMassResidual, Math.abs(massResidual));
    maxAbsEnergyResidual = Math.max(maxAbsEnergyResidual,
      Math.abs(residuals.GF * 3.03e7 + residuals.GS * 2.26e6 + residuals.EG));
    for (const key of displacedNames) {
      const v = arrays[`L_${key}`][i];
      if (v < minima[key].value) minima[key] = { value: v, cell: i, x: i % snapshot.width, y: Math.floor(i / snapshot.width) };
      local.total[key] += v;
      if (v < 0) {
        local.negative[key]++;
        if (!local.firstNegative[key]) local.firstNegative[key] = { cell: i, x: i % snapshot.width,
          y: Math.floor(i / snapshot.width), value: v, fractionSame, v0, v1, ratio: ratio[i],
          W0: arrays.W0[i], W1: arrays.W1[i], F0: arrays.F0[i], F1: arrays.F1[i],
          stock0: Object.fromEntries(stockChannels.map(channel => [channel, arrays[`${channel}0`][i]])),
          stock1: Object.fromEntries(stockChannels.map(channel => [channel, arrays[`${channel}1`][i]])), residuals };
      } else if (v > 0) local.positive[key]++;
      entries[key] = v;
    }
    if (byCell.length < 16 && Object.values(entries).some(v => v < 0)) byCell.push({ cell: i, x: i % snapshot.width,
      y: Math.floor(i / snapshot.width), fractionSame, v0, v1, ratio: ratio[i], displaced: entries, residuals });
  }
  const finiteOutput = Object.values(arrays).every(a => a.every(finite)) &&
    Object.values(raw.meta.floats).every(finite);
  const noLiquid = name !== 'positive-water-dose';
  return { name, command: raw.command, metadata: raw.meta, finiteOutput,
    fraction: { sameCells: sameFractions, changedCells: changedFractions, growthCells: growth,
      zeroToZeroCells: zeroToZero, fullRemovalCells: fullRemoval, partialRemovalCells: partial,
      admittedWaterM3, gasVolumeReductionM3,
      minVolume0: Math.min(...old), minVolume1: Math.min(...next),
      minRatio: Math.min(...ratio.filter(finite)), maxRatio: Math.max(...ratio.filter(finite)) },
    stock: { unchangedBitsAll: unchangedStockBits, unchangedCells: unchangedStockCells,
      changedCells: changedStockCells, firstChanged: firstChangedStock,
      minimum: minimumStock, stockBalanceViolations, maxStockBalanceRatio,
      stockBalanceBound: 'Per gas channel and cell: |stock0 − stock1 − removed| ≤ 8·2^-24·(|stock0|+|stock1|+|removed|+formation terms for EG)+1e-30.',
      maxAbsResidualByChannel: maxAbsStockResidual, maxAbsMassResidual, maxAbsEnergyResidual },
    displaced: { minima, ...local, firstNegativeCells: byCell,
      anyNegative: Object.values(local.negative).some(n => n > 0),
      nonnegative: Object.values(local.negative).every(n => n === 0),
      ledgerVsLocal: Object.fromEntries(displacedNames.map(key => [key,
        raw.meta.floats[key] - local.total[key]])) },
    expectations: { noLiquid, fractionBitsUnchanged: noLiquid ? changedFractions === 0 : null,
      stockBitsUnchanged: noLiquid ? unchangedStockBits : null,
      allLocalDisplacementExactlyZero: noLiquid ? displacedNames.every(key =>
        arrays[`L_${key}`].every(v => Object.is(v, 0))) : null,
      allLedgerDisplacementExactlyZero: noLiquid ? displacedNames.every(key =>
        Object.is(raw.meta.floats[key], 0)) : null,
      allStocksNonnegative: Object.values(minimumStock).every(pair => pair.state0 >= 0 && pair.state1 >= 0),
      stockBalanceWithinBound: stockBalanceViolations === 0,
      noGasVolumeGrowth: growth === 0 } };
}

let browser, outputCreated = false;
try {
  const config = { url: value('url'), snapshot: resolve(value('snapshot')), out: resolve(value('out')),
    timeoutMs: 120000, headless: !process.argv.includes('--headed'),
    allowShaderChange: process.argv.includes('--allow-shader-change') };
  report.config = config;
  const supplied = new URL(config.url);
  ensure(['http:', 'https:'].includes(supplied.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(supplied.hostname),
    'explicit localhost HTTP(S) URL');
  ensure(config.out !== config.snapshot && !config.out.startsWith(`${config.snapshot}/`), 'new output is separate from snapshot');
  try { await stat(config.out); throw new Error(`Output already exists: ${config.out}`); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await mkdir(config.out, { recursive: true }); outputCreated = true;
  const snapshotBytes = await readFile(config.snapshot), snapshot = JSON.parse(snapshotBytes);
  report.snapshotSha256 = sha(snapshotBytes);
  const campaignPath = join(dirname(config.snapshot), 'report.json');
  const campaignBytes = await readFile(campaignPath), campaign = JSON.parse(campaignBytes);
  report.campaignReportSha256 = sha(campaignBytes);
  ensure(snapshot.width === 64 && snapshot.height === 48 && snapshot.steps === 2700,
    'bounded 64×48 step-2700 snapshot', { width: snapshot.width, height: snapshot.height, steps: snapshot.steps });
  ensure(snapshot.thermal?.mode === 'reactive-v1' && campaign.igniterCommands?.length === 4,
    'reactive snapshot and four archived igniters');
  ensure(snapshot.diagnostics?.flag === 0 && !snapshot.diagnostics?.halt && snapshot.diagnostics?.pressureFailure === 0,
    'committed snapshot flags are clear');
  const cells = snapshot.width * snapshot.height;
  ensure([snapshot.dx, snapshot.dy, snapshot.depth, snapshot.diagnostics.effectiveDt].every(v => finite(v) && v > 0)
    && snapshot.dx * snapshot.width <= 2 && snapshot.dy * snapshot.height <= 1.5 && snapshot.depth <= .1,
  'finite bounded geometry and positive recorded dt');
  ensure([snapshot.alphaW, snapshot.alphaF, snapshot.solid,
    ...stockNames.map(key => snapshot.thermal.fields[key])].every(a => Array.isArray(a) && a.length === cells && a.every(finite)),
  'all fraction, solid and eight thermal seed arrays are finite and N sized');
  ensure(snapshot.solid.every(v => v === 0 || v === 1) && snapshot.alphaW.every(v => v >= 0 && v <= 1)
    && snapshot.alphaF.every(v => v >= 0 && v <= 1), 'bounded solid and liquid fractions');
  const ambientK = campaign.fixture?.ambientTemperature ?? 293.15;
  ensure(finite(ambientK) && ambientK >= 293.15 && ambientK <= 2000,
    'archived ambient temperature is finite and bounded', { ambientK });
  const igniters = campaign.igniterCommands;
  ensure(igniters.every(c => c.tool === 'ignite' && c.litresPerSecond === 0 &&
    [c.x, c.y, c.radius, c.ignitionWatts].every(finite) && c.x >= 0 && c.x <= snapshot.width * snapshot.dx &&
    c.y >= 0 && c.y <= snapshot.height * snapshot.dy && c.radius >= .005 && c.radius <= .25 &&
    c.ignitionWatts >= 0 && c.ignitionWatts <= 5000), 'archived igniter commands are bounded');
  const water = { pointerId: 301, tool: 'water', x: .16, y: .05, radius: .01,
    litresPerSecond: .1, ignitionWatts: 0 };
  ensure(water.x <= snapshot.width * snapshot.dx && water.y <= snapshot.height * snapshot.dy,
    'known positive water dose lies inside domain');
  const cases = [{ name: 'no-command', commands: [] },
    { name: 'four-ignite', commands: igniters },
    { name: 'positive-water-dose', commands: [water] }];
  ensure(cases.length === 3 && cases.every(c => c.commands.length <= 4), 'three bounded cases');
  report.casesDefined = cases;
  report.sourceBefore = await hashes(true);
  report.archivedShaderHashes = Object.fromEntries(sourceFiles.slice(0, 3).map(path => [path, {
    current: report.sourceBefore[path], archivedBefore: campaign.sourceSha256Before?.[path] ?? null,
    archivedAfter: campaign.sourceSha256After?.[path] ?? null,
    matches: report.sourceBefore[path] === campaign.sourceSha256Before?.[path]
      && report.sourceBefore[path] === campaign.sourceSha256After?.[path],
  }]));
  for (const [path, hashes] of Object.entries(report.archivedShaderHashes)) ensure(
    hashes.matches || config.allowShaderChange,
    'production shader hash matches archived replay, or explicit changed-shader replay is selected',
    { path, ...hashes, allowShaderChange: config.allowShaderChange });
  const { chromium } = await import('playwright');
  browser = await chromium.launch({ channel: 'chrome', headless: config.headless,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'] });
  const context = await browser.newContext(), page = await context.newPage();
  page.setDefaultTimeout(config.timeoutMs);
  page.on('console', m => { if (report.console.length < 200) report.console.push(`[${m.type()}] ${m.text()}`.slice(0, 2000)); });
  page.on('pageerror', e => report.pageErrors.push(String(e)));
  page.on('crash', () => report.pageErrors.push('Renderer crashed'));
  const pageUrl = new URL('/__liquid_displacement_probe__.html', supplied.origin).href;
  await page.route(pageUrl, route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><meta charset="utf-8"><title>Explicit liquid displacement probe</title>' }));
  await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  report.browser = { version: browser.version(), ...await page.evaluate(() => ({ secureContext: isSecureContext,
    webgpu: Boolean(navigator.gpu), userAgent: navigator.userAgent })) };
  ensure(report.browser.secureContext && report.browser.webgpu, 'standalone WebGPU page available');
  const gpu = await page.evaluate(async ({ snapshot, cases, ambientK, timeoutMs }) => {
    const task = async () => {
      const k = await import('/src/liquids/shaders/LiquidKernels.ts');
      const t = await import('/src/liquids/shaders/LiquidThermalKernels.ts');
      const f = await import('/src/liquids/shaders/LiquidThermalForces.ts');
      const nx = snapshot.width, ny = snapshot.height, cells = nx * ny;
      const stride = Math.max(cells, (nx + 1) * ny, nx * (ny + 1));
      const slotBytes = stride * 4, slabBytes = (k.LIQUID_FIELDS.length + t.THERMAL_FIELDS.length) * slotBytes;
      const metaCount = Object.keys(k.LIQUID_META).length;
      const metaBytes = Math.ceil((metaCount + t.THERMAL_META_COUNT) * 4 / 16) * 16;
      const names = ['W0', 'W1', 'F0', 'F1',
        ...[0, 1].flatMap(s => ['EW', 'EF', 'GF', 'GO', 'GP', 'GS', 'GN', 'EG'].map(c => `${c}${s}`)),
        ...['displacedF', 'displacedO', 'displacedP', 'displacedS', 'displacedN', 'displacedEnergy',
          'sourceMass', 'sourceEnergy'].map(c => `L_${c}`)];
      if (nx !== 64 || ny !== 48 || cases.length !== 3 || names.length !== 28) throw new Error('unbounded probe payload');
      const field = name => k.LIQUID_FIELDS.indexOf(name) * stride;
      const thermal = name => (k.LIQUID_FIELDS.length + t.THERMAL_FIELDS.indexOf(name)) * stride;
      if (names.some(name => (name.startsWith('L_') || /^[A-Z]{2}[01]$/.test(name))
        ? t.THERMAL_FIELDS.indexOf(name) < 0 : k.LIQUID_FIELDS.indexOf(name) < 0)) throw new Error('missing production field');
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) throw new Error('WebGPU adapter unavailable');
      const device = await adapter.requestDevice(); // Exactly one device.
      const diagnostics = { uncaptured: [], lost: [], scopes: [], compilation: [] };
      const onError = event => diagnostics.uncaptured.push(event.error.message);
      device.addEventListener('uncapturederror', onError);
      void device.lost.then(info => { if (info.reason !== 'destroyed') diagnostics.lost.push({ reason: info.reason, message: info.message }); });
      const outputs = [], buffers = [];
      let wgsl = '';
      try {
        if (device.limits.maxStorageBufferBindingSize < slabBytes || device.limits.maxBufferSize < slabBytes
          || device.limits.maxComputeInvocationsPerWorkgroup < 64 || device.limits.maxComputeWorkgroupSizeX < 8
          || device.limits.maxComputeWorkgroupSizeY < 8) throw new Error('insufficient device limits');
        const pressureLanes = device.limits.maxComputeInvocationsPerWorkgroup >= 256
          && device.limits.maxComputeWorkgroupSizeX >= 16 && device.limits.maxComputeWorkgroupSizeY >= 16
          && device.limits.maxComputeWorkgroupStorageSize >= 4096 ? 256 : 64;
        wgsl = k.liquidComputeWgsl(nx, ny, snapshot.dx, snapshot.dy, snapshot.depth, stride, pressureLanes, true)
          + t.liquidThermalWgsl({ stride, fieldOffset: k.LIQUID_FIELDS.length, metaOffset: metaCount, ambientK })
          + f.liquidThermalForcesWgsl({ ambientK }) + k.liquidThermalForceSamplingWgsl();
        device.pushErrorScope('validation');
        const module = device.createShaderModule({ label: 'Production liquid displacement probe', code: wgsl });
        const compilation = await module.getCompilationInfo();
        diagnostics.compilation = compilation.messages.map(x => ({ type: x.type, message: x.message, line: x.lineNum, column: x.linePos }));
        if (diagnostics.compilation.some(x => x.type === 'error')) throw new Error('production WGSL compilation failed');
        const layout = device.createBindGroupLayout({ entries: [
          { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
          { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
          { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        ] });
        const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
        const pipelines = Object.fromEntries(await Promise.all(['inject', 'th_prepare', 'th_ledger'].map(async entry => [entry,
          await device.createComputePipelineAsync({ layout: pipelineLayout, compute: { module, entryPoint: entry }, label: entry })])));
        const pipelineError = await device.popErrorScope();
        if (pipelineError) { diagnostics.scopes.push(pipelineError.message); throw new Error('pipeline validation error'); }
        const make = (label, size, usage) => { const buffer = device.createBuffer({ label, size, usage }); buffers.push(buffer); return buffer; };
        for (const fixture of cases) {
          let staging;
          device.pushErrorScope('validation');
          try {
            const slab = make(`${fixture.name} slab`, slabBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
            const meta = make(`${fixture.name} meta`, metaBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
            const commands = make(`${fixture.name} commands`, 32 * 8 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
            staging = make(`${fixture.name} one explicit readback`, names.length * slotBytes + metaBytes,
              GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
            const seed = new Float32Array(slabBytes / 4);
            seed.set(snapshot.alphaW, field('W0')); seed.set(snapshot.alphaF, field('F0'));
            seed.set(snapshot.solid, field('SOLID'));
            const stocks = ['waterEnergyJ', 'fuelEnergyJ', 'fuelVapourKg', 'oxygenKg',
              'productsKg', 'steamKg', 'inertKg', 'gasEnergyJ'];
            const channels = ['EW', 'EF', 'GF', 'GO', 'GP', 'GS', 'GN', 'EG'];
            for (let i = 0; i < 8; i++) seed.set(snapshot.thermal.fields[stocks[i]], thermal(`${channels[i]}0`));
            const metaSeed = new Uint32Array(metaBytes / 4);
            new Float32Array(metaSeed.buffer)[k.LIQUID_META.dt] = Math.fround(snapshot.diagnostics.effectiveDt);
            metaSeed[k.LIQUID_META.commandCount] = fixture.commands.length;
            const commandData = new Float32Array(32 * 8);
            for (let commandIndex = 0; commandIndex < fixture.commands.length; commandIndex++) {
              const command = fixture.commands[commandIndex];
              const material = command.tool === 'water' ? 0 : command.tool === 'fuel' ? 1 : 2;
              const sigma = Math.max(command.radius * .5, Math.max(snapshot.dx, snapshot.dy) * .7);
              const limit = 3 * sigma;
              const xmin = Math.max(0, Math.floor((command.x - limit) / snapshot.dx - .5));
              const xmax = Math.min(nx - 1, Math.ceil((command.x + limit) / snapshot.dx - .5));
              const ymin = Math.max(0, Math.floor((command.y - limit) / snapshot.dy - .5));
              const ymax = Math.min(ny - 1, Math.ceil((command.y + limit) / snapshot.dy - .5));
              let sumWeight = 0;
              for (let y = ymin; y <= ymax; y++) for (let x = xmin; x <= xmax; x++) {
                if (snapshot.solid[y * nx + x]) continue;
                const d = Math.hypot((x + .5) * snapshot.dx - command.x, (y + .5) * snapshot.dy - command.y);
                if (d <= limit) sumWeight += Math.exp(-.5 * (d / sigma) ** 2);
              }
              const base = 8 * commandIndex;
              commandData[base] = material; commandData[base + 1] = command.x;
              commandData[base + 2] = command.y; commandData[base + 3] = command.radius;
              commandData[base + 4] = material === 2 ? 0 : command.litresPerSecond;
              commandData[base + 5] = sumWeight > 0 ? (1 - 2e-6) / sumWeight : 0;
              commandData[base + 6] = material === 2 ? command.ignitionWatts : 0;
              commandData[base + 7] = ambientK;
            }
            device.queue.writeBuffer(slab, 0, seed);
            device.queue.writeBuffer(meta, 0, metaSeed);
            device.queue.writeBuffer(commands, 0, commandData);
            const bind = device.createBindGroup({ layout, entries: [
              { binding: 0, resource: { buffer: slab } }, { binding: 1, resource: { buffer: meta } },
              { binding: 2, resource: { buffer: commands } },
            ] });
            const encoder = device.createCommandEncoder();
            const pass = encoder.beginComputePass(); pass.setBindGroup(0, bind);
            for (const entry of ['inject', 'th_prepare', 'th_ledger']) {
              pass.setPipeline(pipelines[entry]); pass.dispatchWorkgroups(entry === 'th_ledger' ? 1 : Math.ceil(cells / 64));
            }
            pass.end();
            names.forEach((name, i) => encoder.copyBufferToBuffer(slab,
              (name.startsWith('L_') || /^[A-Z]{2}[01]$/.test(name) ? thermal(name) : field(name)) * 4,
              staging, i * slotBytes, slotBytes));
            encoder.copyBufferToBuffer(meta, 0, staging, names.length * slotBytes, metaBytes);
            device.queue.submit([encoder.finish()]);
            await staging.mapAsync(GPUMapMode.READ); // One explicit map/readback for this case.
            const bytes = staging.getMappedRange();
            const arrays = Object.fromEntries(names.map((name, i) => [name,
              Array.from(new Float32Array(bytes, i * slotBytes, cells))]));
            const words = new Uint32Array(bytes, names.length * slotBytes, metaBytes / 4);
            const floats = new Float32Array(bytes, names.length * slotBytes, metaBytes / 4);
            const ledgerNames = ['displacedF', 'displacedO', 'displacedP', 'displacedS', 'displacedN',
              'displacedEnergy', 'sourceMass', 'sourceEnergy'];
            const metaSnapshot = { flag: words[k.LIQUID_META.flag], halt: words[k.LIQUID_META.halt],
              pressureFailure: words[k.LIQUID_META.pressureFailure], commandCount: words[k.LIQUID_META.commandCount],
              dt: floats[k.LIQUID_META.dt], failureStage: words[metaCount + t.THERMAL_META.failureStage],
              failureReason: words[metaCount + t.THERMAL_META.failureReason],
              failureCell: words[metaCount + t.THERMAL_META.failureCell],
              floats: Object.fromEntries(ledgerNames.map(name => [name, floats[metaCount + t.THERMAL_META[name]]])) };
            staging.unmap();
            outputs.push({ name: fixture.name, command: fixture.commands, arrays, meta: metaSnapshot });
          } finally {
            await device.queue.onSubmittedWorkDone().catch(() => undefined);
            if (staging?.mapState === 'mapped') staging.unmap();
            const error = await device.popErrorScope(); if (error) diagnostics.scopes.push(`${fixture.name}: ${error.message}`);
          }
        }
        const info = adapter.info;
        return { outputs, diagnostics, wgsl,
          adapter: info ? { vendor: info.vendor, architecture: info.architecture, device: info.device,
            description: info.description, isFallbackAdapter: info.isFallbackAdapter } : null,
          layout: { stride, slabBytes, metaBytes, pressureLanes }, deviceCreations: 1,
          explicitReadbacks: outputs.length };
      } finally {
        await device.queue.onSubmittedWorkDone().catch(() => undefined);
        for (const buffer of buffers) buffer.destroy();
        device.removeEventListener('uncapturederror', onError); device.destroy();
      }
    };
    let timer;
    try { return await Promise.race([task(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('bounded displacement probe timeout')), timeoutMs);
    })]); } finally { clearTimeout(timer); }
  }, { snapshot, cases, ambientK, timeoutMs: config.timeoutMs });
  report.gpu = { adapter: gpu.adapter, layout: gpu.layout, diagnostics: gpu.diagnostics,
    deviceCreations: gpu.deviceCreations, explicitReadbacks: gpu.explicitReadbacks, wgslSha256: sha(gpu.wgsl) };
  await writeFile(join(config.out, 'production.wgsl'), gpu.wgsl);
  ensure(gpu.deviceCreations === 1 && gpu.explicitReadbacks === 3,
    'one device and one explicit readback per case');
  ensure(!gpu.diagnostics.uncaptured.length && !gpu.diagnostics.lost.length && !gpu.diagnostics.scopes.length
    && !gpu.diagnostics.compilation.some(x => x.type === 'error'), 'no WebGPU errors', gpu.diagnostics);
  for (const raw of gpu.outputs) {
    const summary = summarize(raw, snapshot, raw.name);
    const rawFile = `${raw.name}.json`;
    await writeFile(join(config.out, rawFile), JSON.stringify(raw));
    summary.rawFile = rawFile; report.cases.push(summary);
    check(summary.finiteOutput, `${raw.name}: finite readback`);
    check(raw.meta.flag === 0 && raw.meta.halt === 0 && raw.meta.pressureFailure === 0
      && raw.meta.failureStage === 0 && raw.meta.failureReason === 0,
    `${raw.name}: clean stage flags`, raw.meta);
    check(raw.meta.commandCount === raw.command.length && raw.meta.dt === Math.fround(snapshot.diagnostics.effectiveDt),
      `${raw.name}: imposed command count and dt retained`);
    check(displacedNames.every(key => {
      const residual = summary.displaced.ledgerVsLocal[key];
      return Number.isFinite(residual) && Math.abs(residual) <= Math.max(1e-9,
        1e-4 * Math.abs(summary.displaced.total[key]));
    }), `${raw.name}: local displaced sums match ledger within diagnostic f32 reduction budget`,
    summary.displaced.ledgerVsLocal);
    check(summary.displaced.nonnegative, `${raw.name}: every local displaced value is nonnegative`,
      summary.displaced.minima);
    check(summary.expectations.allStocksNonnegative, `${raw.name}: all seed and prepared stocks are nonnegative`,
      summary.stock.minimum);
    check(summary.expectations.stockBalanceWithinBound,
      `${raw.name}: prepared gas stocks balance displaced amounts within stated f32 bound`,
      { violations: summary.stock.stockBalanceViolations, maxRatio: summary.stock.maxStockBalanceRatio });
    if (summary.expectations.noLiquid) {
      check(summary.expectations.fractionBitsUnchanged,
        `${raw.name}: fraction bits unchanged without liquid command`, summary.fraction);
      check(summary.expectations.stockBitsUnchanged,
        `${raw.name}: all stock bits unchanged without liquid command`,
        { changedCells: summary.stock.changedCells, firstChanged: summary.stock.firstChanged });
      check(summary.expectations.allLocalDisplacementExactlyZero,
        `${raw.name}: every local displacement is exactly zero without liquid command`,
        summary.displaced.total);
      check(summary.expectations.allLedgerDisplacementExactlyZero,
        `${raw.name}: every displacement ledger is exactly zero without liquid command`,
        raw.meta.floats);
    } else {
      check(summary.fraction.admittedWaterM3 > 0 && summary.fraction.gasVolumeReductionM3 > 0
        && summary.fraction.growthCells === 0,
        `${raw.name}: positive water admitted and gas volume reduced without growth`, summary.fraction);
    }
  }
  ensure(report.cases.length === 3, 'all three cases completed');
  check(report.pageErrors.length === 0, 'no page errors', { pageErrors: report.pageErrors });
  report.sourceAfter = await hashes();
  check(sourceFiles.every(path => report.sourceBefore[path] === report.sourceAfter[path]),
    'source hashes unchanged across probe');
  report.ok = report.checks.every(c => c.ok);
} catch (error) {
  report.error = error.stack ?? String(error); report.ok = false;
} finally {
  await browser?.close().catch(() => undefined);
  report.finishedAt = new Date().toISOString();
  report.summary = { passed: report.checks.filter(c => c.ok).length,
    total: report.checks.length, cases: report.cases.length };
  if (outputCreated) await writeFile(join(report.config.out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ report: outputCreated ? join(report.config.out, 'report.json') : null,
    ok: report.ok, ...report.summary, error: report.error }, null, 2));
  if (!report.ok) process.exitCode = 1;
}
