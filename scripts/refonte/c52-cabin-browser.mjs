/**
 * C52 browser campaign: the log cabin burns in Chrome (visible tab, WebGPU).
 *
 * Deterministic bench clock (scripts/recipes/capture.mjs installClock), screenshots
 * at fixed simulated times, and explicit wood/scalar readbacks taken with the
 * animation stopped — test-only, never from the product or its frame loop.
 * One GPU pyrolysis step is compared with the CPU mirror (solidFuel.ts), and
 * C53: one erosion/collapse tick with collapse.ts (effective solid, fall flags);
 * every sample also checks finite pressure and the peak gas speed.
 *
 * Usage: npm run cabin:browser -- [--tiers M,S] [--times 10,30] [--out dir]
 * Requires the Portly server "Flame C52/recipes" (scripts/recipes/serve.mjs).
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { installClock } from '../recipes/capture.mjs';
import { HIDE_UI, QUALITY, benchUrl } from '../recipes/config.mjs';
import { DEFAULT_SOLID_FUEL, stepWoodCpu } from '../../src/core/sim/solidFuel.ts';
import { buildCollapseLayout, decideCollapse, effectiveSolid, supportSums } from '../../src/core/sim/collapse.ts';
import { getPreset } from '../../src/core/presets.ts';
import { createGridSpec } from '../../src/core/sim/gridSpec.ts';

const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 ? process.argv[index + 1] : fallback;
};
const PORT = Number(arg('port', '5360'));
const TIERS = arg('tiers', 'M,S').split(',');
const TIMES = arg('times', '10,30,60,120,240').split(',').map(Number);
// C53: an integer tick time for the tick check (ticks fall on whole simulated seconds).
const TICK_AT = Number(arg('tick-at', '60'));
const OUT = arg('out', 'artifacts/refonte/C52/browser');
const QUALITY_2 = { ...QUALITY, maxSubsteps: 2 };
const preset = getPreset('cabane');
const params = { ...DEFAULT_SOLID_FUEL, ...preset.solidFuel };

await mkdir(OUT, { recursive: true });
let release;
while (!release) {
  try { release = await acquireCampaignLock('cabane C52/C53'); }
  catch (error) { console.log(error.message); await new Promise((r) => setTimeout(r, 15000)); }
}
const report = { startedAt: new Date().toISOString(), port: PORT, tiers: TIERS, times: TIMES, quality: QUALITY_2, runs: [], errors: [] };
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] });
  report.browser = browser.version();
  for (const tier of TIERS) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await context.addInitScript(() => {
      window.c52Devices = { created: 0, live: 0, peak: 0 };
      const request = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function (...args) {
        const device = await request.apply(this, args), counts = window.c52Devices;
        counts.created++; counts.live++; counts.peak = Math.max(counts.live, counts.peak);
        const destroy = device.destroy.bind(device); let destroyed = false;
        device.destroy = () => { if (!destroyed) { counts.live--; destroyed = true; } destroy(); };
        return device;
      };
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const url = new URL(benchUrl(PORT, 'cabane', undefined, QUALITY_2));
    url.searchParams.set('tier', tier);
    await page.goto(url.href);
    await page.bringToFront();
    await page.addStyleTag({ content: HIDE_UI });
    await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__, null, { timeout: 120000 });
    const run = { tier, engine: await page.evaluate(() => window.__FLAME_CORE__.engineId), samples: [], errors };
    run.dims = await page.evaluate(() => window.__FLAME_CORE__.solverForTools.grid.dims);
    run.dispatchesPerStep = await page.evaluate(() => window.__FLAME_CORE__.solverForTools.dispatchesPerStep);
    run.wood = await page.evaluate(() => { const f = window.__FLAME_CORE__.solverForTools.woodField; return f && { offset: f.offset, dims: f.dims }; });
    assert.ok(run.wood, 'champ de bois absent');
    console.log(`[cabane] ${tier} prêt, horloge…`);
    await page.evaluate(installClock, { camera: preset.camera, overrides: null, stepsPerFrame: 2 });

    // Explicit readbacks (animation stopped). Wood is RGBA32F, scalars RGBA16F.
    const readWood = () => page.evaluate(async () => {
      const core = window.__FLAME_CORE__, solver = core.solverForTools, field = solver.woodField;
      const [bx, by, bz] = field.dims, stride = Math.ceil(bx * 16 / 256) * 256 / 4;
      const out = new Array(bx * by * bz * 4);
      for (let z = 0; z < bz; z++) {
        const raw = await core.renderer.backend.copyTextureToBuffer(field.texture, 0, 0, bx, by, z);
        for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) for (let c = 0; c < 4; c++) out[(x + bx * (y + by * z)) * 4 + c] = raw[y * stride + x * 4 + c];
      }
      return out;
    });
    const readScalars = (y0, height) => page.evaluate(async ({ y0, height }) => {
      const core = window.__FLAME_CORE__, solver = core.solverForTools;
      const [nx, ny, nz] = solver.grid.dims, rows = height ?? ny, stride = Math.ceil(nx * 8 / 256) * 256 / 2;
      const half = (n) => (n & 0x8000 ? -1 : 1) * ((n >> 10 & 31) === 0 ? (n & 1023) * 2 ** -24
        : (n >> 10 & 31) === 31 ? (n & 1023 ? NaN : Infinity) : (1 + (n & 1023) / 1024) * 2 ** ((n >> 10 & 31) - 15));
      const heat = new Array(nx * rows * nz), fuel = new Array(nx * rows * nz);
      for (let z = 0; z < nz; z++) {
        const raw = await core.renderer.backend.copyTextureToBuffer(solver.scalars, 0, y0, nx, rows, z);
        for (let y = 0; y < rows; y++) for (let x = 0; x < nx; x++) {
          fuel[x + nx * (y + rows * z)] = half(raw[y * stride + x * 4]);
          heat[x + nx * (y + rows * z)] = half(raw[y * stride + x * 4 + 1]);
        }
      }
      return { heat, fuel };
    }, { y0, height });
    const grid = await page.evaluate(() => { const g = window.__FLAME_CORE__.solverForTools.grid; return { dims: g.dims, h: g.cellSize, worldSize: g.worldSize }; });
    // Grid-sized readbacks: level-0 solid and pressure (R32F), effective solid and velocity (RGBA16F).
    const readGrid = (which) => page.evaluate(async (which) => {
      const core = window.__FLAME_CORE__, solver = core.solverForTools;
      const [nx, ny, nz] = solver.grid.dims;
      const texture = which === 'level0' ? solver.pressure[0].solid : which === 'pressure' ? solver.pressure[0].a
        : which === 'effective' ? solver.solidMask : solver.velocity;
      const half = (n) => (n & 0x8000 ? -1 : 1) * ((n >> 10 & 31) === 0 ? (n & 1023) * 2 ** -24
        : (n >> 10 & 31) === 31 ? (n & 1023 ? NaN : Infinity) : (1 + (n & 1023) / 1024) * 2 ** ((n >> 10 & 31) - 15));
      const r32 = which === 'level0' || which === 'pressure';
      const stride = r32 ? Math.ceil(nx * 4 / 256) * 256 / 4 : Math.ceil(nx * 8 / 256) * 256 / 2;
      const out = new Array(nx * ny * nz);
      let peak = 0, finite = true;
      for (let z = 0; z < nz; z++) {
        const raw = await core.renderer.backend.copyTextureToBuffer(texture, 0, 0, nx, ny, z);
        for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
          const i = x + nx * (y + ny * z);
          if (r32) out[i] = raw[y * stride + x];
          else if (which === 'effective') out[i] = half(raw[y * stride + x * 4]);
          else {
            const v = [0, 1, 2].map((c) => half(raw[y * stride + x * 4 + c]));
            if (!v.every(Number.isFinite)) finite = false;
            peak = Math.max(peak, Math.hypot(...v));
          }
          if (r32 && !Number.isFinite(out[i])) finite = false;
        }
      }
      return which === 'velocity' ? { peak, finite } : which === 'pressure' ? { finite } : out;
    }, which);
    const readState = () => page.evaluate(async () => {
      const core = window.__FLAME_CORE__, view = core.solverForTools.collapseView;
      if (!view) return null;
      const raw = await core.renderer.backend.copyTextureToBuffer(view.state, 0, 0, 8, 1, 0);
      return Array.from({ length: 8 }, (_, g) => ({ collapsed: raw[g * 4], time: raw[g * 4 + 1], sum: raw[g * 4 + 2] }));
    });
    const layout = preset.collapse ? buildCollapseLayout(createGridSpec(tier, preset.worldHeight, preset.aspect), preset.solids, preset.collapse, params.woodLoad) : null;
    if (layout) assert.deepEqual([...layout.box.offset, ...layout.box.dims], [...run.wood.offset, ...run.wood.dims], 'disposition CPU = boîte GPU');
    const debrisFall = (states) => (bx, by, bz) => {
      if (!layout) return -1;
      const d = layout.groups[(bx + layout.box.dims[0] * (by + layout.box.dims[1] * bz)) * 4 + 2];
      return d > 0 && states[d - 1].collapsed > 0.5 ? states[d - 1].time : -1;
    };
    let initialWood;
    const stats = (wood) => {
      const [bx, by, bz] = run.wood.dims, [ox, oy, oz] = run.wood.offset;
      const groups = { pile: [], walls: [], roof: [] };
      for (let z = 0; z < bz; z++) for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) {
        const i = x + bx * (y + by * z);
        if (!(initialWood[i * 4] > 0) || (layout && layout.box.occupancy[i] > 127 && layout.groups[i * 4 + 2] > 0)) continue;
        const px = (x + ox + 0.5) * grid.h - grid.worldSize[0] / 2, py = (y + oy + 0.5) * grid.h, pz = (z + oz + 0.5) * grid.h - grid.worldSize[2] / 2;
        const group = pz > 0.47 && Math.abs(px + 0.32) < 0.16 && py < 0.15 ? 'pile' : py > 0.68 && Math.abs(px) < 0.6 && Math.abs(pz) > 0.0 && !(Math.abs(Math.abs(px) - 0.5) < 0.06) ? 'roof' : 'walls';
        groups[group].push(i);
      }
      const summary = {};
      for (const [name, cells] of Object.entries(groups)) {
        let lit = 0, charred = 0, emitting = 0, w = 0, w0 = 0, eroded = 0;
        for (const i of cells) {
          for (let c = 0; c < 4; c++) assert.ok(Number.isFinite(wood[i * 4 + c]), 'valeur de bois non finie');
          if (wood[i * 4] <= params.erosionThreshold) eroded++;
          if (wood[i * 4 + 1] >= params.pyrolysisOnset) lit++;
          if (wood[i * 4 + 3] >= 0.5) charred++;
          if (wood[i * 4 + 2] > 0) emitting++;
          w += wood[i * 4]; w0 += initialWood[i * 4];
        }
        summary[name] = { cells: cells.length, lit: lit / cells.length, charred: charred / cells.length, emitting: emitting / cells.length, remaining: w / w0, eroded: eroded / cells.length };
      }
      return summary;
    };

    // t = 1 step: initial wood, then GPU step vs CPU mirror.
    await page.evaluate(() => window.__RECIPES__.advance(1 / 60));
    console.log(`[cabane] ${tier} premier pas, lecture du bois…`);
    initialWood = await readWood();
    console.log(`[cabane] ${tier} bois lu (${initialWood.length / 4} cellules)`);
    await page.screenshot({ path: join(OUT, `cabane-${tier}-000.png`) });
    let t = 1 / 60;
    // GPU step(s) from `at`, compared with the mirrors on the inputs read just before.
    const compareStep = async (at) => {
      const wood = await readWood();
      const scalars = await readScalars(0);
      const level0 = await readGrid('level0');
      const before = await readState();
      await page.evaluate((s) => window.__RECIPES__.advance(s), at + 1 / 60);
      t = at + 1 / 60;
      const gpu = await readWood();
      const solid = Uint8Array.from(level0, (v) => (v > 0.5 ? 1 : 0));
      const result = {};
      if (layout && Math.abs(at - Math.round(at)) < 1e-6) {
        // Tick at `at`: support sums on the solid before the tick, fall flags, effective solid.
        const sums = supportSums(Float32Array.from(wood), 4, layout.box, layout.groups, (b) => {
          const [bx, by] = layout.box.dims, [ox, oy, oz] = layout.box.offset;
          const x = b % bx + ox, y = Math.floor(b / bx) % by + oy, z = Math.floor(b / (bx * by)) + oz;
          return solid[x + grid.dims[0] * (y + grid.dims[1] * z)] === 1;
        });
        const expected = decideCollapse(before.map(({ collapsed, time }) => ({ collapsed, time })), sums, layout, preset.collapse, Math.fround(at));
        const after = await readState();
        const effective = await readGrid('effective');
        const mirror = effectiveSolid(grid.dims, layout, Float32Array.from(wood), expected, params.erosionThreshold);
        let maxDiff = 0, solidMismatch = 0;
        for (let i = 0; i < mirror.length; i++) {
          maxDiff = Math.max(maxDiff, Math.abs(effective[i] - mirror[i]));
          if ((effective[i] > 0.5) !== (mirror[i] > 0.5)) solidMismatch++;
        }
        result.tick = { at, maxDiff, solidMismatch,
          flags: after.map((s, g) => [s.collapsed, expected[g].collapsed]).filter((_, g) => g < layout.groupCount),
          sums: after.map((s, g) => [s.sum, sums[g]]).filter((_, g) => g < layout.groupCount) };
      } else {
        const domain = { dims: grid.dims, h: grid.h, solid,
          heat: Float32Array.from(scalars.heat), fuel: Float32Array.from(scalars.fuel),
          box: { offset: run.wood.offset, dims: run.wood.dims, occupancy: layout ? layout.box.occupancy : Uint8Array.from(initialWood.filter((_, i) => i % 4 === 0).map((w) => (w > 0 ? 255 : 0))) },
          wood: Float32Array.from(wood) };
        stepWoodCpu(domain, params, 1 / 60, () => 1, layout ? { time: Math.fround(at), debrisFall: debrisFall(before) } : undefined);
        let maxW = 0, maxTheta = 0, maxE = 0, maxC = 0, scaleE = 0;
        for (let i = 0; i < gpu.length; i += 4) {
          maxW = Math.max(maxW, Math.abs(gpu[i] - domain.wood[i]));
          maxTheta = Math.max(maxTheta, Math.abs(gpu[i + 1] - domain.wood[i + 1]));
          maxE = Math.max(maxE, Math.abs(gpu[i + 2] - domain.wood[i + 2]));
          maxC = Math.max(maxC, Math.abs(gpu[i + 3] - domain.wood[i + 3]));
          scaleE = Math.max(scaleE, Math.abs(domain.wood[i + 2]));
        }
        result.pyrolysis = { at, maxW, maxTheta, maxE, maxC, scaleE };
      }
      return result;
    };
    for (const target of TIMES) {
      if (TICK_AT > t && TICK_AT < target && layout) {
        await page.evaluate((s) => window.__RECIPES__.advance(s), TICK_AT);
        run.tickCheck = await compareStep(TICK_AT);
        console.log(`[cabane] ${tier} tick`, JSON.stringify(run.tickCheck));
      }
      await page.evaluate((s) => window.__RECIPES__.advance(s), target);
      t = target;
      const wood = await readWood();
      const top = await readScalars(grid.dims[1] - 4, 4);
      const ceilingHeat = Math.max(...top.heat.filter(Number.isFinite));
      const velocity = await readGrid('velocity');
      const pressure = await readGrid('pressure');
      const states = await readState();
      const sample = { time: t, groups: stats(wood), ceilingHeat, peakSpeed: velocity.peak, finite: velocity.finite && pressure.finite,
        falls: states && states.slice(0, layout.groupCount).map((s, g) => ({ id: preset.collapse[g].id, collapsed: s.collapsed, time: s.time })) };
      assert.ok(sample.finite, 'vitesse ou pression non finie');
      await page.screenshot({ path: join(OUT, `cabane-${tier}-${String(target).padStart(3, '0')}.png`) });
      if (target === TIMES[1] || (TIMES.length < 2 && target === TIMES[0])) {
        // Mid-interval: one GPU pyrolysis step against the CPU mirror.
        await page.evaluate((s) => window.__RECIPES__.advance(s), t + 0.5);
        Object.assign(sample, await compareStep(t + 0.5));
      }
      console.log(`[cabane] ${tier} t=${t.toFixed(2)} s`, JSON.stringify(sample));
      run.samples.push(sample);
    }
    if (process.argv.includes('--cost') && tier === 'M') {
      // Isolated cost, after the samples: batches of 60 encodes between two
      // queue fences, full step vs the two wood passes alone, alternating order.
      // Wall time of GPU-bound batches, not timestamp queries (C51: overlapping sections).
      run.cost = await page.evaluate(async () => {
        const core = window.__FLAME_CORE__, solver = core.solverForTools, renderer = core.renderer;
        const device = renderer.backend.device, wood = [solver.woodPasses.pyrolysis, solver.woodPasses.copy];
        const fence = () => device.queue.onSubmittedWorkDone();
        const time = async (work, n) => { await fence(); const t0 = performance.now(); for (let i = 0; i < n; i++) work(); await fence(); return (performance.now() - t0) / n; };
        const step = () => time(() => solver.step(1 / 60), 60), woodOnly = () => time(() => renderer.compute(wood), 60);
        // C53: the tick passes alone (support sums, decision, effective solid, solid hierarchy).
        const tickPasses = solver.collapsePasses?.tick;
        const tickOnly = () => (tickPasses ? time(() => renderer.compute(tickPasses), 60) : Promise.resolve(0));
        await step(); await woodOnly(); await tickOnly();
        const rounds = [];
        for (let r = 0; r < 10; r++) {
          if (r % 2 === 0) { const s = await step(); rounds.push({ step: s, wood: await woodOnly(), tick: await tickOnly() }); }
          else { const k = await tickOnly(); const w = await woodOnly(); rounds.push({ step: await step(), wood: w, tick: k }); }
        }
        return { rounds, hidden: document.hidden, dispatchesPerStep: solver.dispatchesPerStep, dispatchesPerTick: solver.dispatchesPerTick };
      });
      const ratios = run.cost.rounds.map((r) => r.wood / r.step).sort((a, b) => a - b);
      run.cost.medianWoodShare = (ratios[4] + ratios[5]) / 2;
      // A tick runs once per simulated second, i.e. once every 60 steps.
      const tickShares = run.cost.rounds.map((r) => r.tick / (60 * r.step)).sort((a, b) => a - b);
      const ticks = run.cost.rounds.map((r) => r.tick).sort((a, b) => a - b);
      run.cost.medianTickAverageShare = (tickShares[4] + tickShares[5]) / 2;
      run.cost.medianTickMs = (ticks[4] + ticks[5]) / 2;
      console.log('[C52] coût', JSON.stringify(run.cost));
    }
    run.devices = await page.evaluate(() => window.c52Devices);
    await page.evaluate(() => window.__FLAME_CORE__.dispose());
    await page.evaluate(() => window.__FLAME_CORE__.dispose());
    run.devicesAfterDispose = await page.evaluate(() => window.c52Devices);
    report.runs.push(run);
    await context.close();
  }
} catch (error) {
  report.errors.push(String(error.stack ?? error));
  console.error(error);
} finally {
  await browser?.close().catch(() => {});
  await release?.();
  report.finishedAt = new Date().toISOString();
  await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
if (report.errors.length) process.exitCode = 1;
