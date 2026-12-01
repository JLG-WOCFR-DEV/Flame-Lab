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
// its value, which moves the contact fade, and the sampler filters with fixed-point weights.
//
// The verdict is a pure function (c126-heat-haze-verdict.mjs, tested on CPU with corrupted fields): the
// mirror decides alone which rays cross the box, every value read back must be finite, and the budgets
// are shares of the mirror's active pixels. What was read back is saved (raw-<scène>.json) so that the
// verdict can be replayed without a GPU.
//
//   node scripts/refonte/c126-heat-haze-parity.mjs --port <Portly> --out <dossier> [--scenes bois,piece,brasier,bougie]
//   node scripts/refonte/c126-heat-haze-parity.mjs --from <dossier>      (no GPU: judges the saved readbacks again)
//   node scripts/refonte/c126-heat-haze-parity.mjs --from <dossier> --corruptions   (and four corrupted copies of each, which must be refused)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { tolerateLockProbes } from '../recipes/lock.mjs';
import * as verdict from './c126-heat-haze-verdict.mjs';

const { compareHaze } = verdict;
const TOLERANCES = Object.fromEntries(Object.entries(verdict).filter(([, value]) => typeof value === 'number'));

export const SCENES = {
  bois: { url: '/?tier=M&preset=bois', steps: 480 },
  piece: { url: '/?scene=piece&preset=bois&tier=M', steps: 480, decor: true },
  brasier: { url: '/?tier=M&preset=brasier', steps: 480 },
  bougie: { url: '/?scene=bougie&preset=bougie&tier=M', steps: 300, decor: true },
};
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
  // The camera's planes and the studio floor, when this scene draws it (a decor scene may hide it): what
  // the scene distance is bounded with.
  const floor = core.floorMesh, floorShape = floor.geometry.parameters;
  let floorVisible = true, node = floor;
  while (node && node !== core.scene) { floorVisible &&= node.visible; node = node.parent; }
  const scene = { near: camera.near, far: camera.far, floorY: floor.getWorldPosition(camera.position.clone()).y,
    floorRadius: floorShape.radius * Math.cos(Math.PI / floorShape.segments), floorVisible: floorVisible && node === core.scene && core.scene.visible };
  return { field, march, heat, scene, gain: core.heatHazeGain, preset: core.presetId, profile: core.renderProfile, simulationTime: core.solver.simulationTime,
    cellSize: core.solver.grid.cellSize, dims: core.solver.grid.dims, boxMin: bounds.min.toArray(), boxSize: bounds.size.toArray(),
    camera: { world: camera.matrixWorld.toArray(), projection: camera.projectionMatrix.toArray(), position: camera.position.toArray() },
    canvas: [core.canvas.width, core.canvas.height] };
}

const line = (id, time, result, errors) => `[parité] ${id} t=${time.toFixed(1)} s : ${result.size.join(' × ')}, ${result.inBox} rayons dans la boîte (${result.coverageDisagreeing} en désaccord), `
  + `${result.active} pixels actifs, déviation max ${result.deviationMax.toFixed(3)}, ${result.disagreeing} en désaccord (budget ${result.budget}, pire relatif ailleurs ${(result.worstRelative * 100).toFixed(2)} %), `
  + `moments ${result.moments.disagreeing} en désaccord sur ${result.moments.weighted} (budget ${result.moments.budget}, profondeur à ${result.moments.depthWorstCells.toFixed(2)} cellule près), `
  + `distance de scène hors bornes sur ${result.scene.outOfBounds} (${result.scene.floorDrawn ? `${result.scene.raysOverFloor} rayons vers le sol` : 'sol masqué : plans de la caméra seuls'}), `
  + `${result.pass && !errors.length ? 'PASS' : `ÉCHEC : ${[...result.failures, ...errors].join(' ; ')}`}`;

/**
 * Corruptions of a real readback that the verdict must refuse (C126 review). Each returns nothing and
 * edits the copy it is given.
 */
export const CORRUPTIONS = {
  // The whole deviation zeroed, one ray kept in the bench output.
  'déviation annulée, un rayon gardé au banc': (raw) => {
    let kept = false;
    for (let i = 0; i < raw.field.values.length / 4; i += 1) {
      raw.field.values[i * 4] = raw.field.values[i * 4 + 1] = 0;
      if (raw.march.values[i * 4 + 3] !== 0 && !kept) { kept = true; continue; }
      for (let k = 0; k < 4; k += 1) raw.march.values[i * 4 + k] = 0;
    }
  },
  'déviation annulée, banc intact': (raw) => { for (let i = 0; i < raw.field.values.length / 4; i += 1) raw.field.values[i * 4] = raw.field.values[i * 4 + 1] = 0; },
  // The last cell of the grid: a top corner of the box.
  'NaN dans une cellule de chaleur': (raw) => { raw.heat.values[raw.heat.values.length - 1] = NaN; },
  'signe des deux moments inversé': (raw) => { for (let i = 0; i < raw.field.values.length / 4; i += 1) { raw.field.values[i * 4 + 2] *= -1; raw.field.values[i * 4 + 3] *= -1; } },
  // Second review: the depth moment replaced where the weight is positive but under 5 % of its maximum.
  'moment de profondeur à 1024 sous 5 % du poids': (raw) => {
    let max = 0;
    for (let i = 0; i < raw.field.values.length / 4; i += 1) max = Math.max(max, raw.field.values[i * 4 + 3]);
    for (let i = 0; i < raw.field.values.length / 4; i += 1) if (raw.field.values[i * 4 + 3] > 0 && raw.field.values[i * 4 + 3] < 0.05 * max) raw.field.values[i * 4 + 2] = 1024;
  },
  // A pass that would ignore the scene: every scene distance pushed far beyond the floor and the far plane.
  'distance de scène à 10 000 m': (raw) => { for (let i = 0; i < raw.march.values.length / 4; i += 1) if (raw.march.values[i * 4 + 3] !== 0) raw.march.values[i * 4] = 10000; },
};

/** Judges the readbacks saved by a campaign again, without a GPU; with `corruptions`, each corrupted copy too. */
async function replay(directory, corruptions) {
  const report = JSON.parse(await readFile(join(directory, 'report.json'), 'utf8'));
  let pass = true;
  for (const scene of report.scenes) {
    const text = await readFile(join(directory, `raw-${scene.id}.json`), 'utf8');
    const result = compareHaze(JSON.parse(text));
    if (!result.scene) { console.log(`[parité] ${scene.id} : ÉCHEC : ${result.failures.join(' ; ')}`); pass = false; continue; }
    console.log(line(scene.id, scene.simulationTime, result, scene.errors ?? []));
    pass &&= result.pass && !(scene.errors ?? []).length;
    if (!corruptions) continue;
    for (const [name, change] of Object.entries(CORRUPTIONS)) {
      // (JSON has no NaN: a copy is parsed afresh for each corruption.)
      const copy = JSON.parse(text); change(copy);
      const corrupted = compareHaze(copy);
      console.log(`[parité]   ${scene.id}, ${name} : ${corrupted.pass ? 'ACCEPTÉ À TORT' : `refusé (${corrupted.failures.join(' ; ')})`}`);
      pass &&= !corrupted.pass;
    }
  }
  if (!pass) process.exitCode = 1;
}

async function main() {
  const { values } = parseArgs({ options: { port: { type: 'string' }, out: { type: 'string' }, scenes: { type: 'string', default: Object.keys(SCENES).join(',') }, from: { type: 'string' }, corruptions: { type: 'boolean' } } });
  if (values.from) { await replay(values.from, values.corruptions === true); return; }
  const { chromium } = await import('playwright');
  const port = Number(values.port), out = values.out, ids = values.scenes.split(',');
  assert.ok(Number.isInteger(port) && port >= 5200 && port !== 5199 && out && ids.every((id) => id in SCENES), 'Usage : c126-heat-haze-parity.mjs --port <Portly> --out <dossier>');
  await mkdir(out, { recursive: true });
  tolerateLockProbes();
  const report = { method: 'flame-core-c126-heat-haze-parity-v3', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
    host: os.cpus()[0].model, startedAt: new Date().toISOString(), tolerances: TOLERANCES, scenes: [] };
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
        // What was read back, kept as read: the verdict can be replayed (--from) and corrupted copies judged on CPU.
        await writeFile(join(out, `raw-${id}.json`), JSON.stringify(field));
        const result = { id, preset: field.preset, profile: field.profile, gain: field.gain, simulationTime: field.simulationTime, dims: field.dims, ...compareHaze(field), errors };
        report.scenes.push(result);
        console.log(result.scene ? line(id, field.simulationTime, result, errors) : `[parité] ${id} : ÉCHEC : ${result.failures.join(' ; ')}`);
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
