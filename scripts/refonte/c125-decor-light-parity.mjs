// C125: the GPU kernels of the decor light field against their CPU mirrors (decorLight.ts), on real
// simulated fields. Headless Chrome on the real GPU, normal studio entry, grid M. Bench only.
//
// The frame loop is stopped, the simulation is advanced by fixed steps, the field is refreshed once,
// then its seven textures are copied back ONCE (an explicit bench readback, never inside a frame) and
// each kernel is recomputed on CPU from the textures it reads:
//   clusters    from the emission texture          (decorCluster)
//   light list  from the cluster texture           (decorLightList)
//   visibility  from covers, list and centres      (decorVisibility), every (receiver, listed light)
//   gather      from clusters, list and covers     (decorGather), every receiver
// Storage is half-float: values agree to about 1e-3. A walk whose segment meets a cell face exactly
// may be decided differently in single and double precision: such pairs are counted, not hidden.
// (The emission kernel itself reads the solver fields and is not checked here.)
//
// This check found two defects of the visibility walk on 1 December 2026 that the CPU tests could not
// see, both in the generated shader (see DecorLightField.buildVisibilityPass).
//
//   node scripts/refonte/c125-decor-light-parity.mjs --port <Portly> --out <dossier> [--scenes bois,piece,cabane,brasier]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { tolerateLockProbes } from '../recipes/lock.mjs';
import { decorCluster, decorGather, decorLightList, decorVisibility, DECOR_LIGHT_CLUSTER } from '../../src/core/render/decorLight.ts';

export const SCENES = {
  bois: { url: '/?tier=M&preset=bois', steps: 480 },
  piece: { url: '/?scene=piece&preset=bois&tier=M', steps: 480, decor: true },
  cabane: { url: '/?tier=M&preset=cabane', steps: 1200 },
  brasier: { url: '/?tier=M&preset=brasier', steps: 480 },
};
/** Largest share of (receiver, light) pairs and of receivers allowed to differ (exact ties on a cell face). */
export const TIE_SHARE = 1e-4;
/** Step of a subnormal half float (2⁻²⁴). */
export const HALF_FLOAT_STEP = 2 ** -24;

/** Page side (serialized): advance, refresh the field once, copy its textures back. */
async function readField(steps) {
  const core = window.__FLAME_CORE__;
  core.stop();
  core.setFireLightModel('field');
  for (let i = 0; i < steps; i += 1) { core.stepSimulation(); if (i % 4 === 0) { core.renderFrame(); await new Promise((resolve) => requestAnimationFrame(resolve)); } }
  core.volume.invalidateDecorLight();
  core.renderFrame();
  const backend = core.renderer.backend, device = backend.device;
  await device.queue.onSubmittedWorkDone();
  const field = core.volume.decorLight;
  const half = (h) => { const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
    return e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024); };
  const read = async (texture, channels) => {
    const gpu = backend.get(texture).texture, [w, h, d] = [gpu.width, gpu.height, gpu.depthOrArrayLayers];
    const bytesPerRow = Math.ceil(w * 8 / 256) * 256;
    const buffer = device.createBuffer({ size: bytesPerRow * h * d, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: gpu }, { buffer, bytesPerRow, rowsPerImage: h }, [w, h, d]);
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const data = new Uint16Array(buffer.getMappedRange().slice(0)); buffer.unmap(); buffer.destroy();
    const values = [];
    for (let z = 0; z < d; z += 1) for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const o = ((z * h + y) * bytesPerRow) / 2 + x * 4;
      for (const c of channels) values.push(half(data[o + c]));
    }
    return values;
  };
  return { block: field.block, cellDims: field.cellDims, clusterDims: field.clusterDims, cellSize: core.solver.grid.cellSize,
    simulationTime: core.solver.simulationTime, preset: core.presetId, profile: core.renderProfile,
    emission: await read(field.emission, [0, 1, 2]), cover: await read(field.emission, [3]), power: await read(field.clusterPower, [0, 1, 2, 3]),
    centre: await read(field.clusterCentre, [0, 1, 2]), list: await read(field.lightList, [0]), visibility: await read(field.visibility, [0]),
    irradiance: await read(field.irradiance, [0, 1, 2, 3]), direction: await read(field.direction, [0, 1, 2]) };
}

/** Recompute every kernel from the textures it reads and count the disagreements. */
export function compareField(out) {
  const [e0, e1, e2] = out.cellDims, [c0, c1, c2] = out.clusterDims, clusters = c0 * c1 * c2, n = DECOR_LIGHT_CLUSTER;
  const solid = (x, y, z) => out.cover[(z * e1 + y) * e0 + x];
  const relative = (a, b) => Math.abs(a - b) / Math.max(1e-6, Math.abs(a), Math.abs(b));
  const emissionAt = (x, y, z) => (x < e0 && y < e1 && z < e2 ? [0, 1, 2].map((a) => out.emission[((z * e1 + y) * e0 + x) * 3 + a]) : null);
  const origin = (index) => [index % c0, Math.floor(index / c0) % c1, Math.floor(index / (c0 * c1))];
  const gpuClusters = Array.from({ length: clusters }, (_, index) => ({ rgb: [0, 1, 2].map((a) => out.power[index * 4 + a]), luma: out.power[index * 4 + 3],
    centre: [0, 1, 2].map((a) => out.centre[index * 3 + a]) }));
  const result = { clusters: { count: clusters, lumaWorstRelative: 0, centreWorst: 0 } };
  for (let index = 0; index < clusters; index += 1) {
    const o = origin(index), mirror = decorCluster((x, y, z) => emissionAt(o[0] * n + x, o[1] * n + y, o[2] * n + z));
    // Faint clusters are sums of half-float values near their resolution: compared above 1e-3 only.
    if (mirror.luma > 1e-3) {
      result.clusters.lumaWorstRelative = Math.max(result.clusters.lumaWorstRelative, relative(gpuClusters[index].luma, mirror.luma));
      for (let a = 0; a < 3; a += 1) result.clusters.centreWorst = Math.max(result.clusters.centreWorst, Math.abs(gpuClusters[index].centre[a] - mirror.centre[a]));
    }
  }
  const listed = Math.round(out.list[0]), gpuList = out.list.slice(1, 1 + listed).map((v) => Math.round(v));
  result.list = { listed, same: JSON.stringify(gpuList) === JSON.stringify(decorLightList(clusters, (index) => gpuClusters[index])) };
  const visibility = { pairs: 0, hidden: 0, partial: 0, differing: 0, worst: 0, examples: [] };
  for (let slot = 0; slot < listed; slot += 1) {
    const o = origin(gpuList[slot]), to = o.map((v, a) => (v + gpuClusters[gpuList[slot]].centre[a]) * n);
    for (let z = 0; z < e2; z += 1) for (let y = 0; y < e1; y += 1) for (let x = 0; x < e0; x += 1) {
      const gpu = out.visibility[((z + slot * e2) * e1 + y) * e0 + x];
      const cpu = decorVisibility(solid, [x + 0.5, y + 0.5, z + 0.5], to, out.cellDims, out.block);
      const difference = Math.abs(gpu - cpu);
      visibility.pairs += 1; visibility.worst = Math.max(visibility.worst, difference);
      if (cpu === 0) visibility.hidden += 1; else if (cpu < 1) visibility.partial += 1;
      if (difference > 2e-3) { visibility.differing += 1; if (visibility.examples.length < 6) visibility.examples.push({ slot, cell: [x, y, z], to: to.map((v) => +v.toFixed(4)), gpu: +gpu.toFixed(4), cpu: +cpu.toFixed(4) }); }
    }
  }
  result.visibility = visibility;
  // A stored fluence under 6.1e-5 is a subnormal half float, in steps of 6e-8: two of those steps are
  // not a disagreement (a faint fire seen from far away, the Cabane at its start).
  const gather = { receivers: 0, fluenceOver1Percent: 0, fluenceWorstRelative: 0, fluenceBrightest: 0, directionWorst: 0, distanceWorstRelative: 0 };
  for (let z = 0; z < e2; z += 1) for (let y = 0; y < e1; y += 1) for (let x = 0; x < e0; x += 1) {
    const i = (z * e1 + y) * e0 + x;
    const mirror = decorGather([x, y, z], out.cellDims, out.block, out.cellSize, (index) => gpuClusters[index], solid, gpuList);
    const f = Math.max(...[0, 1, 2].map((a) => (Math.abs(out.irradiance[i * 4 + a] - mirror.fluence[a]) <= HALF_FLOAT_STEP * 2 ? 0 : relative(out.irradiance[i * 4 + a], mirror.fluence[a]))));
    gather.receivers += 1; gather.fluenceWorstRelative = Math.max(gather.fluenceWorstRelative, f);
    gather.fluenceBrightest = Math.max(gather.fluenceBrightest, mirror.fluence[0]);
    if (f > 0.01) gather.fluenceOver1Percent += 1;
    gather.distanceWorstRelative = Math.max(gather.distanceWorstRelative, relative(out.irradiance[i * 4 + 3], mirror.distance));
    for (let a = 0; a < 3; a += 1) gather.directionWorst = Math.max(gather.directionWorst, Math.abs(out.direction[i * 3 + a] - mirror.direction[a]));
  }
  result.gather = gather;
  // A non-finite value compares false everywhere above: it must fail, not pass unnoticed.
  const finite = (values) => { for (let i = 0; i < values.length; i += 1) if (!Number.isFinite(values[i])) return false; return true; };
  result.finite = finite(out.visibility) && finite(out.irradiance) && finite(out.direction);
  result.pass = result.finite && result.list.same && result.clusters.lumaWorstRelative < 0.02 && result.clusters.centreWorst < 2e-3
    && visibility.differing <= Math.ceil(visibility.pairs * TIE_SHARE) && gather.fluenceOver1Percent <= Math.ceil(gather.receivers * TIE_SHARE * 10);
  return result;
}

async function main() {
  const { values } = parseArgs({ options: { port: { type: 'string' }, out: { type: 'string' }, scenes: { type: 'string', default: Object.keys(SCENES).join(',') } } });
  const port = Number(values.port), out = values.out, ids = values.scenes.split(',');
  assert.ok(Number.isInteger(port) && port >= 5200 && port !== 5199 && out && ids.every((id) => id in SCENES), 'Usage : c125-decor-light-parity.mjs --port <Portly> --out <dossier>');
  await mkdir(out, { recursive: true });
  tolerateLockProbes();
  const report = { method: 'flame-core-c125-decor-light-parity-v1', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
    host: os.cpus()[0].model, startedAt: new Date().toISOString(), tieShare: TIE_SHARE, scenes: [] };
  let release, browser;
  while (!release) {
    try { release = await acquireCampaignLock('C125 parité du champ de lumière'); }
    catch (error) { if (!error.message.startsWith('Campagne GPU déjà active')) throw error; await new Promise((resolve) => setTimeout(resolve, 10000)); }
  }
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-size=1280,900'] });
    report.browser = browser.version();
    for (const id of ids) {
      const scene = SCENES[id], page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      try {
        await page.goto(`http://127.0.0.1:${port}${scene.url}`);
        await page.waitForFunction((decor) => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready'
          && (!decor || window.__FLAME_CORE__.extraProps?.children.length > 0), scene.decor === true, { timeout: 240000 });
        const field = await page.evaluate(readField, scene.steps);
        const result = { id, preset: field.preset, profile: field.profile, simulationTime: field.simulationTime, block: field.block, cellDims: field.cellDims, ...compareField(field), errors };
        report.scenes.push(result);
        console.log(`[parité] ${id} t=${field.simulationTime.toFixed(1)} s : ${result.list.listed} lumières, visibilité ${result.visibility.pairs - result.visibility.differing}/${result.visibility.pairs}, `
          + `fluence > 1 % sur ${result.gather.fluenceOver1Percent}/${result.gather.receivers} récepteurs, ${result.pass && !errors.length ? 'PASS' : 'ÉCHEC'}`);
      } finally { await page.close().catch(() => {}); }
      await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    }
  } finally {
    await browser?.close().catch(() => {});
    release?.();
    report.endedAt = new Date().toISOString();
    report.pass = report.scenes.length === ids.length && report.scenes.every((scene) => scene.pass && scene.errors.length === 0);
    await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  }
  if (!report.pass) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
