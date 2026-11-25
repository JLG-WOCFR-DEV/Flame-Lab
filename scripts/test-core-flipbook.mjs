// C79: sheet assembly, PNG encoding, export clock and shared HDR seam. CPU doubles, no GPU claim.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateSync, crc32 } from 'node:zlib';
import * as THREE from 'three/webgpu';
import { acesFilmic, createSheetAssembler, encodePixel, loopOverlap, loopWeight, planSheet, sheetLayout, srgbDecode, srgbEncode, visualAlpha }
  from '../src/core/persistence/flipbook.ts';
import { encodePng } from '../src/core/persistence/png.ts';
import { captureSheet, sheetImageSize } from '../src/core/persistence/captureSheet.ts';
import { FlameCore } from '../src/core/FlameCore.ts';
import { FlameVolumeRenderer } from '../src/core/render/FlameVolumeRenderer.ts';

const solid = (size, pixel) => Float32Array.from({ length: size * size * 4 }, (_, i) => pixel[i % 4]);
const pixelAt = (plan, pixels, image, x = 0, y = 0) => {
  const { size, columns, width } = plan.layout;
  const at = ((Math.floor(image / columns) * size + y) * width + (image % columns) * size + x) * 4;
  return [...pixels.subarray(at, at + 4)];
};
const encoded = (pixel) => { const out = new Uint8Array(4); encodePixel(...pixel, 1, out, 0); return [...out]; };

test('grid: near-square, row by row, bounded', () => {
  assert.deepEqual(sheetLayout(16, 512), { count: 16, size: 512, columns: 4, rows: 4, width: 2048, height: 2048 });
  assert.deepEqual(sheetLayout(36, 256), { count: 36, size: 256, columns: 6, rows: 6, width: 1536, height: 1536 });
  assert.deepEqual(sheetLayout(64, 256), { count: 64, size: 256, columns: 8, rows: 8, width: 2048, height: 2048 });
  assert.deepEqual(sheetLayout(5, 8), { count: 5, size: 8, columns: 3, rows: 2, width: 24, height: 16 });
  assert.deepEqual(sheetLayout(1, 1), { count: 1, size: 1, columns: 1, rows: 1, width: 1, height: 1 });
  for (const args of [[0, 8], [65, 8], [2.5, 8], [NaN, 8], [4, 0], [4, 513], [4, Infinity]]) assert.throws(() => sheetLayout(...args), RangeError);
});

test('plan: whole steps, real playback rate, loop captures', () => {
  const plan = planSheet(16, 512, 2, true);
  assert.equal(plan.stepsPerImage, 8); // 7.5 rounded to whole steps
  assert.equal(plan.imagesPerSecond, 7.5);
  assert.equal(plan.overlap, 4);
  assert.equal(plan.captures, 20);
  assert.ok(Math.abs(plan.seconds - 16 * 8 / 60) < 1e-12);
  assert.ok(Math.abs(plan.advancedSeconds - 20 * 8 / 60) < 1e-12);
  assert.equal(planSheet(64, 256, 0.2, false).stepsPerImage, 1);
  assert.equal(planSheet(1, 256, 100, false).stepsPerImage, 60);
  assert.equal(planSheet(16, 512, 2, false).captures, 16);
  assert.deepEqual([loopOverlap(1, true), loopOverlap(2, true), loopOverlap(16, false), loopOverlap(64, true)], [0, 1, 0, 16]);
  for (const seconds of [0, -1, NaN, Infinity]) assert.throws(() => planSheet(16, 8, seconds, true), RangeError);
});

test('order: image k lands in its cell, row by row, without a loop', () => {
  const plan = planSheet(5, 2, 1, false);
  const assembler = createSheetAssembler(plan);
  const level = (k) => [0.05 * (k + 1), 0, 0, 1];
  for (let k = 0; k < 5; k += 1) assembler.add(k, solid(2, level(k)));
  const pixels = assembler.finish();
  assert.equal(pixels.length, plan.layout.width * plan.layout.height * 4);
  for (let k = 0; k < 5; k += 1) for (const [x, y] of [[0, 0], [1, 1]]) assert.deepEqual(pixelAt(plan, pixels, k, x, y), encoded(level(k)));
  // The unused sixth cell stays empty.
  assert.deepEqual(pixelAt(plan, pixels, 5), [0, 0, 0, 0]);
});

test('orientation: rows and columns inside an image are kept', () => {
  const plan = planSheet(1, 2, 1, false), assembler = createSheetAssembler(plan);
  const corners = [[1, 0, 0, 1], [0, 1, 0, 1], [0, 0, 1, 1], [0.2, 0.2, 0.2, 1]];
  assembler.add(0, Float32Array.from(corners.flat()));
  const pixels = assembler.finish();
  corners.forEach((corner, i) => assert.deepEqual(pixelAt(plan, pixels, 0, i % 2, i >> 1), encoded(corner)));
});

test('loop: the join blends end and beginning in linear premultiplied HDR; the last image meets its continuation', () => {
  const plan = planSheet(8, 1, 1, true), assembler = createSheetAssembler(plan);
  assert.equal(plan.overlap, 2);
  // A ramp in HDR: capture k has radiance k, well above 1, and its own coverage.
  const capture = (k) => [k, k / 2, 0, k / 20];
  for (let k = 0; k < plan.captures; k += 1) assembler.add(k, solid(1, capture(k)));
  const pixels = assembler.finish();
  for (let i = 0; i < 2; i += 1) {
    const w = loopWeight(i, 2);
    assert.ok(w > 0 && w < 1);
    const mixed = capture(8 + i).map((v, c) => v + (capture(i)[c] - v) * w);
    assert.deepEqual(pixelAt(plan, pixels, i), encoded(mixed), `image ${i}`);
  }
  for (let i = 2; i < 8; i += 1) assert.deepEqual(pixelAt(plan, pixels, i), encoded(capture(i)));
  assert.deepEqual([loopWeight(0, 2), loopWeight(1, 2)], [1 / 3, 2 / 3]);
  // A perfectly periodic signal is unchanged by the blend.
  const periodic = createSheetAssembler(plan);
  for (let k = 0; k < plan.captures; k += 1) periodic.add(k, solid(1, capture(k % 8)));
  const same = periodic.finish();
  for (let i = 0; i < 8; i += 1) assert.deepEqual(pixelAt(plan, same, i), encoded(capture(i)));
});

test('refusals: order, size, count and non-finite values', () => {
  const plan = planSheet(4, 2, 1, false);
  assert.throws(() => createSheetAssembler(plan).add(1, solid(2, [0, 0, 0, 0])), /attendue/);
  assert.throws(() => createSheetAssembler(plan).add(0, new Float32Array(15)), /valeurs/);
  for (const bad of [NaN, Infinity, -Infinity]) for (let c = 0; c < 4; c += 1) {
    const frame = solid(2, [0.5, 0.5, 0.5, 0.5]);
    frame[12 + c] = bad;
    assert.throws(() => createSheetAssembler(plan).add(0, frame), /non finie/);
  }
  const assembler = createSheetAssembler(plan);
  for (let k = 0; k < 3; k += 1) assembler.add(k, solid(2, [0, 0, 0, 0]));
  assert.throws(() => assembler.finish(), /3 images sur 4/);
  assembler.add(3, solid(2, [0, 0, 0, 0]));
  assert.throws(() => assembler.add(4, solid(2, [0, 0, 0, 0])), RangeError);
  for (const exposure of [NaN, -1]) assert.throws(() => createSheetAssembler(plan, exposure), RangeError);
});

test('the frame is borrowed: reusing one buffer does not change the beginning kept for the join', () => {
  const plan = planSheet(4, 1, 1, true), assembler = createSheetAssembler(plan);
  const frame = new Float32Array(4);
  for (let k = 0; k < plan.captures; k += 1) { frame.fill(k === 0 ? 0.3 : 0.9); assembler.add(k, frame); }
  const mixed = [0.9, 0.9, 0.9, 0.9].map((v) => v + (Math.fround(0.3) - v) * 0.5);
  assert.deepEqual(pixelAt(plan, assembler.finish(), 0), encoded(mixed));
});

test('output transform: ACES mirror of Three r185, sRGB round trip, applied once', () => {
  const out = new Float64Array(3);
  // Reference values from the published fit (exposure / 0.6), independent arithmetic.
  const reference = (rgb) => {
    const inM = [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]];
    const outM = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]];
    const mul = (m, v) => m.map((row) => row.reduce((sum, k, i) => sum + k * v[i], 0));
    const fit = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
    return mul(outM, mul(inM, rgb.map((v) => v / 0.6)).map(fit)).map((v) => Math.min(1, Math.max(0, v)));
  };
  for (const rgb of [[0, 0, 0], [0.18, 0.18, 0.18], [1, 0.4, 0.05], [12, 5, 0.5], [0, 0.02, 0.4]]) {
    acesFilmic(...rgb, 1, out);
    reference(rgb).forEach((v, i) => assert.ok(Math.abs(out[i] - v) < 1e-12));
  }
  for (const v of [0, 0.001, 0.0031308, 0.2, 1]) assert.ok(Math.abs(srgbDecode(srgbEncode(v)) - v) < 1e-9);
  // Opaque pixel over black: exactly the encoded tone-mapped colour.
  acesFilmic(0.8, 0.3, 0.05, 1, out);
  assert.deepEqual(encoded([0.8, 0.3, 0.05, 1]), [...[...out].map((v) => Math.round(srgbEncode(v) * 255)), 255]);
});

test('visual alpha: soot, emission and halo each give opacity; a soot-free flame is not transparent', () => {
  assert.equal(visualAlpha(0, 0, 0, 0), 0);
  assert.equal(visualAlpha(0.4, 0, 0, 0), 0.4);
  assert.equal(visualAlpha(0, 0.6, 0.3, 0.1), 0.6);
  assert.equal(visualAlpha(0.2, 0.1, 0.1, 0.1), 0.2);
  assert.equal(visualAlpha(1.7, 0, 0, 0), 1);
  const flame = encoded([1.2, 0.5, 0.05, 0]);
  assert.ok(flame[3] > 150, `alpha ${flame[3]}`);
  const halo = encoded([0.02, 0.008, 0.001, 0]);
  assert.ok(halo[3] > 0 && halo[0] > 0, `halo ${halo}`);
  // Pure smoke: its own opacity, dark colour.
  const smoke = encoded([0, 0, 0, 0.5]);
  assert.deepEqual(smoke, [0, 0, 0, 128]);
  assert.deepEqual(encoded([0, 0, 0, 0]), [0, 0, 0, 0]);
});

test('straight alpha over black, in linear light, restores the tone-mapped image, faint halo included', () => {
  const out = new Float64Array(3);
  for (const pixel of [[3, 1.2, 0.1, 0.3], [0.5, 0.2, 0.02, 0], [0.05, 0.02, 0.002, 0], [0.01, 0.004, 0.0005, 0], [0.2, 0.2, 0.2, 0.9]]) {
    const [r, g, b, a] = encoded(pixel);
    acesFilmic(pixel[0], pixel[1], pixel[2], 1, out);
    [r, g, b].forEach((value, i) => {
      const seen = srgbEncode(srgbDecode(value / 255) * a / 255) * 255, expected = srgbEncode(out[i]) * 255;
      assert.ok(Math.abs(seen - expected) < 1, `${pixel} canal ${i} : ${seen} ≠ ${expected}`);
    });
  }
});

test('PNG: valid chunks, lossless RGBA, straight alpha kept at low opacity', async () => {
  const width = 5, height = 3;
  const rgba = Uint8Array.from({ length: width * height * 4 }, (_, i) => (i * 73 + 11) % 256);
  rgba.set([200, 90, 10, 1], 0); // a canvas would lose this hue
  const png = Buffer.from(await encodePng(width, height, rgba));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = {};
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at), type = png.toString('latin1', at + 4, at + 8);
    chunks[type] = png.subarray(at + 8, at + 8 + length);
    assert.equal(png.readUInt32BE(at + 8 + length), crc32(png.subarray(at + 4, at + 8 + length)), type);
    at += 12 + length;
  }
  assert.deepEqual([...chunks.IHDR], [0, 0, 0, 5, 0, 0, 0, 3, 8, 6, 0, 0, 0]);
  const raw = inflateSync(chunks.IDAT), back = new Uint8Array(rgba.length);
  for (let y = 0; y < height; y += 1) {
    assert.equal(raw[y * 21], 1);
    for (let x = 0; x < 20; x += 1) back[y * 20 + x] = raw[y * 21 + 1 + x] + (x >= 4 ? back[y * 20 + x - 4] : 0);
  }
  assert.deepEqual(back, rgba);
  await assert.rejects(encodePng(2, 2, new Uint8Array(15)), RangeError);
  await assert.rejects(encodePng(0, 2, new Uint8Array(0)), RangeError);
});

// --- Export clock (CPU doubles) -----------------------------------------------
function harness({ running = true, paused = false, readExport } = {}) {
  const log = [];
  const rafs = new Map();
  let rafId = 0;
  globalThis.requestAnimationFrame = (callback) => { rafs.set(++rafId, callback); setImmediate(() => { const c = rafs.get(rafId); if (c) { rafs.delete(rafId); c(0); } }); return rafId; };
  globalThis.cancelAnimationFrame = (id) => rafs.delete(id);
  const volume = {
    active: 0,
    beginExport(size) { this.active += 1; log.push(`begin:${size}`); },
    renderExport(time) { log.push(`render:${time}`); },
    readExport: readExport ?? (async () => new Float32Array(16)),
    endExport() { if (this.active > 0) { this.active = 0; log.push('end'); } },
    resetSequence() {},
  };
  const solver = { simulationTime: 0, step(dt) { this.simulationTime = Math.round((this.simulationTime + dt) * 60) / 60; log.push('step'); }, reset() { log.push('reset'); }, clearNow() {} };
  const core = Object.assign(Object.create(FlameCore.prototype), {
    renderer: { setAnimationLoop: (callback) => { log.push(callback ? 'loop' : 'no-loop'); } },
    volume, solver, running, paused, disposed: false, warming: false, accumulator: 0.01, qualityState: { tier: 'M' }, spellBook: { reset() {} },
    advanceTools() { log.push('tools'); },
    renderVolume() { log.push('ordinary'); }, updateFireLight() {}, controls: { update() {} }, releaseResources() { log.push('released'); },
  });
  return { core, log, volume, solver };
}
const request = (overrides = {}) => ({ frames: 3, stepsPerFrame: 2, size: 2, onFrame: () => {}, ...overrides });

test('export clock: loop suspended, fixed normal steps with tools per image, loop restored, pause kept', async () => {
  for (const paused of [false, true]) {
    const { core, log, solver } = harness({ paused });
    const seen = [];
    await core.exportFrames(request({ onFrame: (pixels, index) => { seen.push([index, pixels.length, core.isRunning]); } }));
    assert.deepEqual(seen, [[0, 16, false], [1, 16, false], [2, 16, false]]);
    assert.ok(Math.abs(solver.simulationTime - 0.1) < 1e-12);
    const image = (t) => ['tools', 'step', 'tools', 'step', `render:${t}`];
    assert.deepEqual(log, ['no-loop', 'begin:2', ...image(2 / 60), ...image(4 / 60), ...image(6 / 60), 'end', 'loop']);
    assert.equal(core.isRunning, true);
    assert.equal(core.isPaused, paused);
    assert.equal(core.accumulator, 0);
    assert.equal(core.qualityState.tier, 'M');
  }
  const stopped = harness({ running: false });
  await stopped.core.exportFrames(request());
  assert.equal(stopped.core.isRunning, false, 'a stopped core stays stopped');
  assert.ok(!stopped.log.includes('loop'));
});

test('export clock: cancellation, failed readback and refused values restore the loop', async () => {
  const cancelled = harness(), controller = new AbortController();
  await assert.rejects(cancelled.core.exportFrames(request({ signal: controller.signal, onFrame: (_, index) => { if (index === 1) controller.abort(); } })), { name: 'AbortError' });
  assert.equal(cancelled.log.filter((e) => e.startsWith('render')).length, 2);
  // Cancelled while waiting for a display frame (a hidden tab never ticks).
  const waiting = harness(), later = new AbortController();
  globalThis.requestAnimationFrame = () => 1;
  const pending = waiting.core.exportFrames(request({ signal: later.signal }));
  later.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  const failing = harness({ readExport: async () => { throw new Error('perte'); } });
  await assert.rejects(failing.core.exportFrames(request()), /perte/);
  const refusing = harness();
  await assert.rejects(refusing.core.exportFrames(request({ onFrame: () => { throw new RangeError('non finie'); } })), /non finie/);
  for (const { core, log, volume } of [cancelled, waiting, failing, refusing]) {
    assert.equal(core.isRunning, true);
    assert.equal(volume.active, 0);
    assert.equal(core.exportRun, null);
    assert.deepEqual(log.slice(-2), ['end', 'loop']);
  }
  const already = harness(), done = new AbortController();
  done.abort();
  await assert.rejects(already.core.exportFrames(request({ signal: done.signal })), { name: 'AbortError' });
  assert.deepEqual(already.log, [], 'refused before touching the loop');
  for (const bad of [{ frames: 0 }, { frames: 257 }, { stepsPerFrame: 0 }, { stepsPerFrame: 61 }, { size: 513 }, { size: 1.5 }, { frames: NaN }]) {
    const { core, log } = harness();
    await assert.rejects(core.exportFrames(request(bad)), RangeError);
    assert.deepEqual(log, []);
  }
});

test('export clock: one at a time; start, stop, photo, reset and dispose during an export', async () => {
  const { core, log } = harness();
  let nested;
  await core.exportFrames(request({ frames: 1, onFrame: () => {
    nested = core.exportFrames(request()).then(() => 'ok', (error) => error.message);
    assert.throws(() => core.renderFrame(), /planche/);
    core.start();
    assert.equal(core.isRunning, false, 'the loop waits for the end of the export');
  } }));
  assert.match(await nested, /indisponible/);
  assert.equal(core.isRunning, true);
  assert.equal(log.filter((e) => e === 'loop').length, 1);
  const stopped = harness();
  await stopped.core.exportFrames(request({ frames: 1, onFrame: () => stopped.core.stop() }));
  assert.equal(stopped.core.isRunning, false, 'an explicit stop wins over the restoration');
  const reset = harness();
  await assert.rejects(reset.core.exportFrames(request({ onFrame: () => reset.core.resetSimulation() })), /réinitialisée/);
  assert.ok(!reset.log.includes('ordinary'), 'no ordinary image inside the export');
  assert.equal(reset.core.isRunning, true);
  const disposed = harness();
  await assert.rejects(disposed.core.exportFrames(request({ onFrame: () => disposed.core.dispose() })), { name: 'AbortError' });
  assert.equal(disposed.core.isRunning, false);
  assert.equal(disposed.log.filter((e) => e === 'released').length, 1);
  await assert.rejects(disposed.core.exportFrames(request()), /indisponible/);
});

// --- Orchestration ------------------------------------------------------------
test('captureSheet: plan to frames, progress, PNG; clear refusal without an export clock', async () => {
  assert.deepEqual([16, 36, 64].map(sheetImageSize), [512, 256, 256]);
  const asked = [], progress = [];
  const engine = { exportFrames: async (r) => {
    asked.push([r.frames, r.stepsPerFrame, r.size]);
    const frame = solid(r.size, [0.5, 0.2, 0.05, 0.1]);
    for (let i = 0; i < r.frames; i += 1) r.onFrame(frame, i);
  } };
  const { blob, plan } = await captureSheet(engine, { count: 36, seconds: 2, loop: true, onProgress: (done, total) => progress.push([done, total]) });
  assert.deepEqual(asked, [[45, 3, 256]]);
  assert.deepEqual(progress.at(-1), [45, 45]);
  assert.equal(blob.type, 'image/png');
  const head = Buffer.from(await blob.arrayBuffer());
  assert.deepEqual([head.readUInt32BE(16), head.readUInt32BE(20)], [plan.layout.width, plan.layout.height]);
  await assert.rejects(captureSheet({}, { count: 16, seconds: 1, loop: false }), /pas disponible/);
  const abort = new AbortController();
  await assert.rejects(captureSheet({ exportFrames: async () => abort.abort() }, { count: 16, seconds: 1, loop: false, signal: abort.signal }), { name: 'AbortError' });
});

// --- Renderer seam ------------------------------------------------------------
test('renderer: ordinary image and export share one HDR sum; export target allocated only between begin and end', () => {
  const solver = { grid: { dims: [16, 32, 16], cellSize: 0.1 },
    bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
    scalars: new THREE.Storage3DTexture(16, 32, 16), solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture() };
  const shared = FlameVolumeRenderer.prototype.hdrBeforeHalo;
  const calls = [];
  FlameVolumeRenderer.prototype.hdrBeforeHalo = function (node) { calls.push(node); return shared.call(this, node); };
  try {
    const volume = new FlameVolumeRenderer({ renderer: {}, solver, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() });
    assert.deepEqual(calls, [volume.temporalPass], 'the ordinary halo and composition read the shared sum');
    assert.equal(volume.bloomPass.inputNode, volume.temporalPass, 'the neutral seam leaves the ordinary graph unchanged');
    assert.equal(volume.exportTarget, null, 'nothing allocated outside an export');
    volume.frame = 7;
    volume.beginExport(16);
    assert.equal(calls.length, 2, 'the export goes through the same function');
    const target = volume.exportTarget, freed = [];
    for (const name of ['march', 'average', 'output']) target[name].addEventListener('dispose', () => freed.push(name));
    assert.deepEqual([target.output.width, target.output.height, target.output.texture.type], [16, 16, THREE.FloatType]);
    let resets = 0;
    volume.temporalPass.resetHistory = () => { resets += 1; };
    volume.endExport(); volume.endExport();
    assert.deepEqual(freed, ['march', 'average', 'output']);
    assert.equal(resets, 1);
    assert.equal(volume.frame, 7, 'the ordinary jitter sequence does not move');
    volume.beginExport(8);
    volume.dispose(); volume.dispose();
    assert.equal(volume.exportTarget, null);
    assert.throws(() => volume.beginExport(8), /détruit/);
  } finally {
    FlameVolumeRenderer.prototype.hdrBeforeHalo = shared;
    solver.scalars.dispose(); solver.solidMask.dispose(); solver.noise.dispose();
  }
});
