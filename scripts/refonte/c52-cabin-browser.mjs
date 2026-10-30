/**
 * C52 browser campaign: the log cabin burns in Chrome (visible tab, WebGPU).
 *
 * Deterministic bench clock (scripts/recipes/capture.mjs installClock), screenshots
 * at fixed simulated times, and explicit wood/scalar readbacks taken with the
 * animation stopped — test-only, never from the product or its frame loop.
 * One GPU pyrolysis step is compared with the CPU mirror (solidFuel.ts).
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
import { getPreset } from '../../src/core/presets.ts';

const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 ? process.argv[index + 1] : fallback;
};
const PORT = Number(arg('port', '5360'));
const TIERS = arg('tiers', 'M,S').split(',');
const TIMES = arg('times', '10,30,60,120,240').split(',').map(Number);
const OUT = arg('out', 'artifacts/refonte/C52/browser');
const QUALITY_2 = { ...QUALITY, maxSubsteps: 2 };
const preset = getPreset('cabane');
const params = { ...DEFAULT_SOLID_FUEL, ...preset.solidFuel };

await mkdir(OUT, { recursive: true });
let release;
while (!release) {
  try { release = await acquireCampaignLock('C52 cabane'); }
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
    console.log(`[C52] ${tier} prêt, horloge…`);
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
    let initialWood;
    const stats = (wood) => {
      const [bx, by, bz] = run.wood.dims, [ox, oy, oz] = run.wood.offset;
      const groups = { pile: [], walls: [], roof: [] };
      for (let z = 0; z < bz; z++) for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) {
        const i = x + bx * (y + by * z);
        if (!(initialWood[i * 4] > 0)) continue;
        const px = (x + ox + 0.5) * grid.h - grid.worldSize[0] / 2, py = (y + oy + 0.5) * grid.h, pz = (z + oz + 0.5) * grid.h - grid.worldSize[2] / 2;
        const group = pz > 0.47 && Math.abs(px + 0.32) < 0.16 && py < 0.15 ? 'pile' : py > 0.68 && Math.abs(px) < 0.6 && Math.abs(pz) > 0.0 && !(Math.abs(Math.abs(px) - 0.5) < 0.06) ? 'roof' : 'walls';
        groups[group].push(i);
      }
      const summary = {};
      for (const [name, cells] of Object.entries(groups)) {
        let lit = 0, charred = 0, emitting = 0, w = 0, w0 = 0;
        for (const i of cells) {
          for (let c = 0; c < 4; c++) assert.ok(Number.isFinite(wood[i * 4 + c]), 'valeur de bois non finie');
          if (wood[i * 4 + 1] >= params.pyrolysisOnset) lit++;
          if (wood[i * 4 + 3] >= 0.5) charred++;
          if (wood[i * 4 + 2] > 0) emitting++;
          w += wood[i * 4]; w0 += initialWood[i * 4];
        }
        summary[name] = { cells: cells.length, lit: lit / cells.length, charred: charred / cells.length, emitting: emitting / cells.length, remaining: w / w0 };
      }
      return summary;
    };

    // t = 1 step: initial wood, then GPU step vs CPU mirror.
    await page.evaluate(() => window.__RECIPES__.advance(1 / 60));
    console.log(`[C52] ${tier} premier pas, lecture du bois…`);
    initialWood = await readWood();
    console.log(`[C52] ${tier} bois lu (${initialWood.length / 4} cellules)`);
    await page.screenshot({ path: join(OUT, `cabane-${tier}-000.png`) });
    let t = 1 / 60;
    for (const target of TIMES) {
      await page.evaluate((s) => window.__RECIPES__.advance(s), target);
      t = target;
      const wood = await readWood();
      const top = await readScalars(grid.dims[1] - 4, 4);
      const ceilingHeat = Math.max(...top.heat.filter(Number.isFinite));
      const sample = { time: t, groups: stats(wood), ceilingHeat };
      await page.screenshot({ path: join(OUT, `cabane-${tier}-${String(target).padStart(3, '0')}.png`) });
      if (target === TIMES[1] || (TIMES.length < 2 && target === TIMES[0])) {
        // One more GPU step, compared with the CPU mirror on the same inputs.
        const scalars = await readScalars(0);
        const solid = await page.evaluate(() => {
          const mask = window.__FLAME_CORE__.solverForTools.solidMask.image.data;
          return Array.from(mask, (v) => (v / 255 > 0.5 ? 1 : 0));
        });
        await page.evaluate((s) => window.__RECIPES__.advance(s), t + 1 / 60);
        t += 1 / 60;
        const gpu = await readWood();
        const domain = { dims: grid.dims, h: grid.h, solid: Uint8Array.from(solid),
          heat: Float32Array.from(scalars.heat), fuel: Float32Array.from(scalars.fuel),
          box: { offset: run.wood.offset, dims: run.wood.dims, occupancy: Uint8Array.from(initialWood.filter((_, i) => i % 4 === 0).map((w) => (w > 0 ? 255 : 0))) },
          wood: Float32Array.from(wood) };
        // Initial occupancy: exact bytes are only needed above/below the 0.5 threshold.
        stepWoodCpu(domain, params, 1 / 60);
        let maxW = 0, maxTheta = 0, maxE = 0, maxC = 0, scaleE = 0;
        for (let i = 0; i < gpu.length; i += 4) {
          maxW = Math.max(maxW, Math.abs(gpu[i] - domain.wood[i]));
          maxTheta = Math.max(maxTheta, Math.abs(gpu[i + 1] - domain.wood[i + 1]));
          maxE = Math.max(maxE, Math.abs(gpu[i + 2] - domain.wood[i + 2]));
          maxC = Math.max(maxC, Math.abs(gpu[i + 3] - domain.wood[i + 3]));
          scaleE = Math.max(scaleE, Math.abs(domain.wood[i + 2]));
        }
        sample.gpuVsCpu = { maxW, maxTheta, maxE, maxC, scaleE };
      }
      console.log(`[C52] ${tier} t=${t.toFixed(2)} s`, JSON.stringify(sample));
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
        await step(); await woodOnly();
        const rounds = [];
        for (let r = 0; r < 10; r++) {
          if (r % 2 === 0) { const s = await step(); rounds.push({ step: s, wood: await woodOnly() }); }
          else { const w = await woodOnly(); rounds.push({ step: await step(), wood: w }); }
        }
        return { rounds, hidden: document.hidden };
      });
      const ratios = run.cost.rounds.map((r) => r.wood / r.step).sort((a, b) => a - b);
      run.cost.medianWoodShare = (ratios[4] + ratios[5]) / 2;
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
