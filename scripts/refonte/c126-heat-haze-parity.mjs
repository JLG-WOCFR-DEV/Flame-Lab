// C126: the GPU deviation pass of the heat haze against its CPU mirror (heatHaze.ts, hazeMarch), on
// real simulated fields. Headless Chrome on the real GPU, normal studio entry, grid M. Bench only.
//
// The frame loop is stopped, the simulation is advanced by fixed steps, one image is rendered with the
// haze, then, ONCE and outside any frame (an explicit bench readback):
//   - the deviation target is copied back (RG deviation, B depth moment, A weight);
//   - the same pass is drawn again in its bench mode, which writes what it marched with (scene distance,
//     box entry and exit, cosine), and copied back;
//   - the heat of the solver (scalars, G) is copied back.
// Every pixel of the target is then recomputed on CPU: same ray (camera matrices), same box, the scene
// distance the pass itself read, the heat grid filtered as the sampler does (hazeGridSampler).
// Not covered here: the displaced lookup of the composition (mirror hazeLookup, CPU tests only).
//
// Storage is half-float (11 bits): the scene distance the mirror receives is rounded to about 5e-4 of
// its value, which moves the contact fade, and the sampler filters with fixed-point weights. Pixels are
// compared on the deviation vector, against the largest deviation of the image.
//
//   node scripts/refonte/c126-heat-haze-parity.mjs --port <Portly> --out <dossier> [--scenes bois,piece,brasier,bougie]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import * as THREE from 'three';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { tolerateLockProbes } from '../recipes/lock.mjs';
import { hazeBoxSpan, hazeGridSampler, hazeMarch } from '../../src/core/render/heatHaze.ts';

export const SCENES = {
  bois: { url: '/?tier=M&preset=bois', steps: 480 },
  piece: { url: '/?scene=piece&preset=bois&tier=M', steps: 480, decor: true },
  brasier: { url: '/?tier=M&preset=brasier', steps: 480 },
  bougie: { url: '/?scene=bougie&preset=bougie&tier=M', steps: 300, decor: true },
};
/** A pixel agrees when its deviation is within this share of the image's largest deviation… */
export const ABSOLUTE_SHARE = 0.01;
/** …or within this share of its own. */
export const RELATIVE = 0.03;
/** Largest share of pixels allowed to disagree (silhouette of the box, contact band at half-float depth). */
export const DISAGREEING_SHARE = 2e-3;

/** Page side (serialized): advance, render with the haze, copy the target, its bench mode and the heat back. */
async function readHaze(steps) {
  const core = window.__FLAME_CORE__;
  core.stop();
  core.setFramingOffset(0);
  core.setHeatHazeMode('on');
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  for (let i = 0; i < steps; i += 1) { core.stepSimulation(); if (i % 4 === 0) { core.renderFrame(); await frame(); } }
  // A pass is drawn once per display frame: every render below gets a frame of its own, or the
  // target read back would be the one of the previous render (seen on the decor scenes on 1 December).
  await frame(); core.renderFrame(); await frame();
  const backend = core.renderer.backend, device = backend.device;
  const haze = core.volume.heatHazeField;
  const half = (h) => { const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
    return e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024); };
  const read = async (texture, channels) => {
    await device.queue.onSubmittedWorkDone();
    const gpu = backend.get(texture).texture, [w, h, d] = [gpu.width, gpu.height, gpu.depthOrArrayLayers];
    const bytesPerRow = Math.ceil(w * 8 / 256) * 256;
    const buffer = device.createBuffer({ size: bytesPerRow * h * d, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: gpu }, { buffer, bytesPerRow, rowsPerImage: h }, [w, h, d]);
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const data = new Uint16Array(buffer.getMappedRange().slice(0)); buffer.unmap(); buffer.destroy();
    const values = new Array(w * h * d * channels.length);
    let n = 0;
    for (let z = 0; z < d; z += 1) for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const o = ((z * h + y) * bytesPerRow) / 2 + x * 4;
      for (const c of channels) values[n++] = half(data[o + c]);
    }
    return { size: [w, h, d], values };
  };
  const target = haze.pass.renderTarget.texture;
  const field = await read(target, [0, 1, 2, 3]);
  haze.debug.value = 1; core.renderFrame(); await frame();
  const march = await read(target, [0, 1, 2, 3]);
  haze.debug.value = 0; core.renderFrame(); await frame();
  const heat = await read(core.solver.scalars, [1]);
  const camera = core.camera, bounds = core.solver.bounds;
  return { field, march, heat, gain: core.heatHazeGain, preset: core.presetId, profile: core.renderProfile, simulationTime: core.solver.simulationTime,
    cellSize: core.solver.grid.cellSize, dims: core.solver.grid.dims, boxMin: bounds.min.toArray(), boxSize: bounds.size.toArray(),
    camera: { world: camera.matrixWorld.toArray(), projection: camera.projectionMatrix.toArray(), position: camera.position.toArray() },
    canvas: [core.canvas.width, core.canvas.height] };
}

/** Recompute every pixel of the deviation target and count the disagreements. */
export function compareHaze(out) {
  const [w, h] = out.field.size, [nx, ny, nz] = out.dims;
  assert.deepEqual(out.heat.size, [nx, ny, nz]);
  const heat = hazeGridSampler((x, y, z) => out.heat.values[(z * ny + y) * nx + x], out.dims);
  const world = new THREE.Matrix4().fromArray(out.camera.world), inverseProjection = new THREE.Matrix4().fromArray(out.camera.projection).invert();
  const axis = (column) => new THREE.Vector3().setFromMatrixColumn(world, column).normalize().toArray();
  const right = axis(0), up = axis(1), forward = axis(2).map((v) => -v);
  const origin = new THREE.Vector3().setFromMatrixPosition(world);
  const point = new THREE.Vector3();
  const result = { size: [w, h], pixels: w * h, inBox: 0, withHaze: 0, deviationMax: 0, disagreeing: 0, worst: 0, worstRelative: 0, spanDisagreeing: 0, examples: [],
    depth: { compared: 0, worst: 0 }, weight: { worstRelative: 0 } };
  const cpu = new Array(w * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const i = y * w + x;
    // The ray through the pixel centre, as the rasterised box gives it to the pass.
    point.set(((x + 0.5) / w) * 2 - 1, 1 - ((y + 0.5) / h) * 2, 0.5).applyMatrix4(inverseProjection).applyMatrix4(world).sub(origin).normalize();
    const direction = point.toArray();
    const ray = { origin: origin.toArray(), direction, right, up, forward, boxMin: out.boxMin, boxSize: out.boxSize, cellSize: out.cellSize, sceneT: out.march.values[i * 4] };
    const span = hazeBoxSpan(ray), drawn = out.march.values[i * 4 + 3] !== 0;
    if (drawn) {
      result.inBox += 1;
      // The pass's own box entry and exit, at half-float precision.
      const near = out.march.values[i * 4 + 1], far = out.march.values[i * 4 + 2];
      if (Math.abs(near - span.near) > 2e-3 * Math.max(1, span.near) || Math.abs(far - span.far) > 2e-3 * Math.max(1, span.far)) result.spanDisagreeing += 1;
    }
    cpu[i] = drawn ? hazeMarch(heat, ray) : { deviation: [0, 0], weight: 0, depthMoment: 0 };
    result.deviationMax = Math.max(result.deviationMax, Math.hypot(...cpu[i].deviation));
  }
  const finite = out.field.values.every(Number.isFinite) && out.march.values.every(Number.isFinite);
  // The bench mode must have been drawn: where the box is drawn, the fourth channel is the cosine of the
  // ray to the view axis (never under 0.5 at these fields of view) and the exit lies beyond the entry.
  let bench = result.inBox > 0;
  for (let i = 0; i < w * h && bench; i += 1) {
    const [, near, far, cosine] = out.march.values.slice(i * 4, i * 4 + 4);
    if (cosine !== 0 && !(cosine > 0.5 && cosine <= 1.001 && far >= near)) bench = false;
  }
  result.benchModeDrawn = bench;
  for (let i = 0; i < w * h; i += 1) {
    const gpu = out.field.values.slice(i * 4, i * 4 + 4), mirror = cpu[i];
    const difference = Math.hypot(gpu[0] - mirror.deviation[0], gpu[1] - mirror.deviation[1]);
    const size = Math.max(Math.hypot(gpu[0], gpu[1]), Math.hypot(...mirror.deviation));
    if (size > ABSOLUTE_SHARE * result.deviationMax) result.withHaze += 1;
    result.worst = Math.max(result.worst, difference);
    if (difference > ABSOLUTE_SHARE * result.deviationMax && difference > RELATIVE * size) {
      result.disagreeing += 1;
      if (result.examples.length < 6) result.examples.push({ pixel: [i % w, Math.floor(i / w)], gpu: gpu.slice(0, 2).map((v) => +v.toFixed(4)), cpu: mirror.deviation.map((v) => +v.toFixed(4)), sceneT: out.march.values[i * 4] });
    } else if (size > 0.1 * result.deviationMax) result.worstRelative = Math.max(result.worstRelative, difference / size);
    // Mean depth of the haze and its weight, where there is haze to speak of.
    if (mirror.weight > 0.05 * result.deviationMax) {
      result.depth.compared += 1;
      result.depth.worst = Math.max(result.depth.worst, Math.abs(gpu[2] / gpu[3] - mirror.depthMoment / mirror.weight));
      result.weight.worstRelative = Math.max(result.weight.worstRelative, Math.abs(gpu[3] - mirror.weight) / mirror.weight);
    }
  }
  result.finite = finite;
  result.pass = finite && bench && result.deviationMax > 0 && result.disagreeing <= Math.ceil(result.pixels * DISAGREEING_SHARE)
    && result.spanDisagreeing <= Math.ceil(result.pixels * DISAGREEING_SHARE) && result.depth.worst < 0.05;
  return result;
}

async function main() {
  const { values } = parseArgs({ options: { port: { type: 'string' }, out: { type: 'string' }, scenes: { type: 'string', default: Object.keys(SCENES).join(',') } } });
  const port = Number(values.port), out = values.out, ids = values.scenes.split(',');
  assert.ok(Number.isInteger(port) && port >= 5200 && port !== 5199 && out && ids.every((id) => id in SCENES), 'Usage : c126-heat-haze-parity.mjs --port <Portly> --out <dossier>');
  await mkdir(out, { recursive: true });
  tolerateLockProbes();
  const report = { method: 'flame-core-c126-heat-haze-parity-v1', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
    host: os.cpus()[0].model, startedAt: new Date().toISOString(), tolerances: { ABSOLUTE_SHARE, RELATIVE, DISAGREEING_SHARE }, scenes: [] };
  let release, browser;
  while (!release) {
    try { release = await acquireCampaignLock('C126 parité de la distorsion de chaleur'); }
    catch (error) { if (!error.message.startsWith('Campagne GPU déjà active')) throw error; await new Promise((resolve) => setTimeout(resolve, 500)); }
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
        const field = await page.evaluate(readHaze, scene.steps);
        const result = { id, preset: field.preset, profile: field.profile, gain: field.gain, simulationTime: field.simulationTime, dims: field.dims, ...compareHaze(field), errors };
        report.scenes.push(result);
        console.log(`[parité] ${id} t=${field.simulationTime.toFixed(1)} s : ${result.size.join(' × ')}, ${result.withHaze} pixels avec distorsion, déviation max ${result.deviationMax.toFixed(3)}, `
          + `${result.disagreeing} en désaccord (pire écart ${result.worst.toExponential(2)}, pire relatif ailleurs ${(result.worstRelative * 100).toFixed(2)} %), `
          + `profondeur moyenne à ${result.depth.worst.toExponential(2)} m près, ${result.pass && !errors.length ? 'PASS' : 'ÉCHEC'}`);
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
