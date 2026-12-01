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
// C126 second review: the emission kernel is checked too, against its mirror, from the solver's heat,
// soot and solid mask read back with the field. What is read back is saved (raw-<scène>.json).
//
// This check found two defects of the visibility walk on 1 December 2026 that the CPU tests could not
// see, both in the generated shader (see DecorLightField.buildVisibilityPass).
//
//   node scripts/refonte/c125-decor-light-parity.mjs --port <Portly> --out <dossier> [--scenes bois,piece,cabane,brasier]
//   node scripts/refonte/c125-decor-light-parity.mjs --from <dossier>      (no GPU: judges the saved readbacks again)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { tolerateLockProbes } from '../recipes/lock.mjs';
// The verdict is a pure function, tested on CPU with corrupted fields (scripts/test-core-render.mjs).
import { DIRECTION_TOLERANCE, DISTANCE_RELATIVE, TIE_SHARE, compareField } from './c125-decor-light-verdict.mjs';

export const SCENES = {
  bois: { url: '/?tier=M&preset=bois', steps: 480 },
  piece: { url: '/?scene=piece&preset=bois&tier=M', steps: 480, decor: true },
  cabane: { url: '/?tier=M&preset=cabane', steps: 1200 },
  brasier: { url: '/?tier=M&preset=brasier', steps: 480 },
};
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
    // The solid mask of a recipe without burning solids is one byte per cell.
    if (gpu.format === 'r8unorm') {
      const row = Math.ceil(w / 256) * 256;
      const bytes = device.createBuffer({ size: row * h * d, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const copy = device.createCommandEncoder();
      copy.copyTextureToBuffer({ texture: gpu }, { buffer: bytes, bytesPerRow: row, rowsPerImage: h }, [w, h, d]);
      device.queue.submit([copy.finish()]);
      await bytes.mapAsync(GPUMapMode.READ);
      const raw = new Uint8Array(bytes.getMappedRange().slice(0)); bytes.unmap(); bytes.destroy();
      const out = [];
      for (let z = 0; z < d; z += 1) for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) out.push(raw[(z * h + y) * row + x] / 255);
      return out;
    }
    if (gpu.format !== 'rgba16float') throw new Error(`Format de texture non relu : ${gpu.format}`);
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
  // What the emission kernel reads: the solver's heat and soot, the solid mask, and the look it is computed with.
  const scalars = await read(core.solver.scalars, [1, 2]), heat = [], soot = [];
  for (let i = 0; i < scalars.length; i += 2) { heat.push(scalars[i]); soot.push(scalars[i + 1]); }
  const p = core.volume.params;
  return { block: field.block, cellDims: field.cellDims, clusterDims: field.clusterDims, cellSize: core.solver.grid.cellSize,
    simulationTime: core.solver.simulationTime, preset: core.presetId, profile: core.renderProfile,
    fine: { dims: [...core.solver.grid.dims], heat, soot, solid: await read(core.solver.solidMask, [0]) },
    params: { exposure: p.exposure, heatFloor: p.heatFloor, emissionGamma: p.emissionGamma, gasGlow: p.gasGlow, sootExtinction: p.sootExtinction,
      smokeAlbedo: p.smokeAlbedo, kelvinBase: p.kelvinBase, kelvinPerHeat: p.kelvinPerHeat },
    emission: await read(field.emission, [0, 1, 2]), cover: await read(field.emission, [3]), power: await read(field.clusterPower, [0, 1, 2, 3]),
    centre: await read(field.clusterCentre, [0, 1, 2]), list: await read(field.lightList, [0]), visibility: await read(field.visibility, [0]),
    irradiance: await read(field.irradiance, [0, 1, 2, 3]), direction: await read(field.direction, [0, 1, 2]) };
}

const line = (id, time, result, errors) => `[parité] ${id} t=${time.toFixed(1)} s : émission ${result.emission.emitting - result.emission.differing}/${result.emission.emitting} cellules qui émettent, `
  + `amas ${result.clusters.count - result.clusters.differing}/${result.clusters.count}, ${result.list.listed} lumières, visibilité ${result.visibility.pairs - result.visibility.differing}/${result.visibility.pairs}, `
  + `fluence en désaccord sur ${result.gather.fluenceDiffering}/${result.gather.receivers} récepteurs, direction hors tolérance sur ${result.gather.directionOver} (pire ailleurs ${result.gather.directionWorst.toExponential(1)}), `
  + `distance sur ${result.gather.distanceOver} (pire ailleurs ${result.gather.distanceWorstRelative.toExponential(1)}), ${result.pass && !errors.length ? 'PASS' : `ÉCHEC : ${[...result.failures, ...errors].join(' ; ')}`}`;

/** Judges the readbacks saved by a campaign again, without a GPU. */
async function replay(directory) {
  const report = JSON.parse(await readFile(join(directory, 'report.json'), 'utf8'));
  let pass = true;
  for (const scene of report.scenes) {
    const result = compareField(JSON.parse(await readFile(join(directory, `raw-${scene.id}.json`), 'utf8')));
    if (!result.emission) { console.log(`[parité] ${scene.id} : ÉCHEC : ${result.failures.join(' ; ')}`); pass = false; continue; }
    console.log(line(scene.id, scene.simulationTime, result, scene.errors ?? []));
    pass &&= result.pass && !(scene.errors ?? []).length;
  }
  if (!pass) process.exitCode = 1;
}

async function main() {
  const { values } = parseArgs({ options: { port: { type: 'string' }, out: { type: 'string' }, scenes: { type: 'string', default: Object.keys(SCENES).join(',') }, from: { type: 'string' } } });
  if (values.from) { await replay(values.from); return; }
  const { chromium } = await import('playwright');
  const port = Number(values.port), out = values.out, ids = values.scenes.split(',');
  assert.ok(Number.isInteger(port) && port >= 5200 && port !== 5199 && out && ids.every((id) => id in SCENES), 'Usage : c125-decor-light-parity.mjs --port <Portly> --out <dossier>');
  await mkdir(out, { recursive: true });
  tolerateLockProbes();
  const report = { method: 'flame-core-c125-decor-light-parity-v3', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
    host: os.cpus()[0].model, startedAt: new Date().toISOString(), tieShare: TIE_SHARE, directionTolerance: DIRECTION_TOLERANCE, distanceRelative: DISTANCE_RELATIVE, scenes: [] };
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
        // What was read back, kept as read: the verdict can be replayed without a GPU (--from).
        await writeFile(join(out, `raw-${id}.json`), JSON.stringify(field));
        const result = { id, preset: field.preset, profile: field.profile, simulationTime: field.simulationTime, block: field.block, cellDims: field.cellDims, ...compareField(field), errors };
        report.scenes.push(result);
        console.log(result.emission ? line(id, field.simulationTime, result, errors) : `[parité] ${id} : ÉCHEC : ${result.failures.join(' ; ')}`);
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
