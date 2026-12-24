// C79: sheet assembly, PNG encoding, export clock and shared HDR seam. CPU doubles, no GPU claim.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateSync, crc32 } from 'node:zlib';
import * as THREE from 'three/webgpu';
import { SHEET_STEPS_PER_SECOND, acesFilmic, createSheetAssembler, encodePixel, loopOverlap, loopWeight, planSheet, sheetLayout, srgbDecode, srgbEncode, unpadRows, visualAlpha }
  from '../src/core/persistence/flipbook.ts';
import { SHEET_FRAME_MARGIN, fitBoxView, viewAxes } from '../src/core/persistence/sheetFraming.ts';
import { encodePng } from '../src/core/persistence/png.ts';
import { captureSheet, sheetImageSize } from '../src/core/persistence/captureSheet.ts';
import { FlameCore, SIMULATION_DT } from '../src/core/FlameCore.ts';
import { EXPORT_JITTERS, FlameVolumeRenderer } from '../src/core/render/FlameVolumeRenderer.ts';
import { getPreset } from '../src/core/presets.ts';
import { connect } from 'node:net';
import { acquireCampaignLock } from './refonte/flame-server-guard.mjs';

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
  // The rate belongs to the core's fixed clock, not to the caller.
  assert.equal(SHEET_STEPS_PER_SECOND, 1 / SIMULATION_DT);
  assert.equal(planSheet.length, 4);
  const short = planSheet(36, 256, 1, true);
  assert.deepEqual([short.stepsPerImage, short.seconds, short.advancedSeconds], [2, 1.2, 1.5]);
});

test('readback rows: padding to 256 bytes removed row by row (width 17), packed input kept', () => {
  const width = 17, height = 17, row = width * 4, stride = 128; // 272 bytes → 512 bytes per row
  const padded = new Float32Array((height - 1) * stride + row).fill(-1);
  for (let y = 0; y < height; y += 1) for (let i = 0; i < row; i += 1) padded[y * stride + i] = y * 1000 + i;
  assert.equal(padded.length, 2116);
  const packed = unpadRows(padded, width, height);
  assert.equal(packed.length, 1156);
  for (let y = 0; y < height; y += 1) for (let i = 0; i < row; i += 1) assert.equal(packed[y * row + i], y * 1000 + i);
  const full = new Float32Array(height * stride);
  full.set(padded);
  assert.deepEqual(unpadRows(full, width, height), packed, 'a padded last row is accepted too');
  const aligned = new Float32Array(16 * 16 * 4);
  assert.equal(unpadRows(aligned, 16, 16), aligned, 'aligned rows (256 and 512 px) pass unchanged');
  assert.equal(unpadRows(new Float32Array(68), 17, 1).length, 68);
  assert.throws(() => unpadRows(new Float32Array(2000), width, height), /Lecture GPU/);
});

test('framing « Feu entier »: same direction, whole box in the square with its margin, tight, near and far around it', () => {
  const box = [[-0.9, 0, -0.45], [0.9, 1.8, 0.45]];
  for (const [position, target] of [[[1.78, 0.92, 2.25], [0, 0.66, 0]], [[0, 0.5, 6], [0, 0.5, 0]], [[0.2, 9, 0.1], [0, 0, 0]], [[0, 5, 0], [0, 0, 0]]]) {
    const forward = target.map((v, i) => v - position[i]);
    const view = { position, forward, fov: 40, near: 0.009, far: 108 };
    const fit = fitBoxView(view, ...box);
    const axes = viewAxes(forward), f = axes.forward;
    fit.forward.forEach((v, i) => assert.ok(Math.abs(v - f[i]) < 1e-12, 'direction kept'));
    const slope = Math.tan(20 * Math.PI / 180);
    let widest = 0;
    for (let corner = 0; corner < 8; corner += 1) {
      const p = [0, 1, 2].map((a) => box[(corner >> a) & 1][a] - fit.position[a]);
      const along = (v) => p[0] * v[0] + p[1] * v[1] + p[2] * v[2];
      const z = along(f);
      assert.ok(z > fit.near && z < fit.far, 'corner between near and far');
      const extent = Math.max(Math.abs(along(axes.right)), Math.abs(along(axes.up))) / (z * slope);
      assert.ok(extent <= 1 - SHEET_FRAME_MARGIN + 1e-9, `corner outside: ${extent}`);
      widest = Math.max(widest, extent);
    }
    assert.ok(Math.abs(widest - (1 - SHEET_FRAME_MARGIN)) < 1e-9, 'tight: one corner on the margin');
    // Centred on the box: its centre lies on the view axis.
    const centre = [0, 0.9, 0].map((v, i) => v - fit.position[i]);
    const off = Math.hypot(...[axes.right, axes.up].map((v) => centre[0] * v[0] + centre[1] * v[1] + centre[2] * v[2]));
    assert.ok(off < 1e-9);
  }
  for (const bad of [{ fov: 0 }, { fov: 180 }, { fov: NaN }, { forward: [0, 0, 0] }, { position: [Infinity, 0, 0] }]) {
    assert.throws(() => fitBoxView({ position: [0, 0, 5], forward: [0, 0, -1], fov: 40, near: 0.01, far: 100, ...bad }, ...box), RangeError);
  }
  assert.throws(() => fitBoxView({ position: [0, 0, 5], forward: [0, 0, -1], fov: 40, near: 0.01, far: 100 }, [0, 0, 0], [1, 0, 1]), RangeError);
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
    views: [],
    renderExport(time, view) { this.views.push(view); log.push(`render:${time}`); },
    readExport: readExport ?? (async () => new Float32Array(16)),
    endExport() { if (this.active > 0) { this.active = 0; log.push('end'); } },
    resetSequence() {},
  };
  const solver = { simulationTime: 0, pressureCycles: 2, bounds: { min: new THREE.Vector3(-0.9, 0, -0.45), size: new THREE.Vector3(1.8, 1.8, 0.9) },
    step(dt) { this.simulationTime = Math.round((this.simulationTime + dt) * 60) / 60; log.push('step'); }, reset() { log.push('reset'); }, clearNow() {} };
  const core = Object.assign(Object.create(FlameCore.prototype), {
    renderer: { setAnimationLoop: (callback) => { log.push(callback ? 'loop' : 'no-loop'); } },
    camera: (() => { const c = new THREE.PerspectiveCamera(40, 1.4, 0.009, 108); c.position.set(1.78, 0.92, 2.25); c.lookAt(0, 0.66, 0); return c; })(),
    controls: { target: new THREE.Vector3(0, 0.66, 0), update() {} },
    volume, solver, running, paused, disposed: false, warming: false, accumulator: 0.01, qualityState: { tier: 'M' }, spellBook: { reset() {} },
    advanceTools() { log.push('tools'); },
    renderVolume() { log.push('ordinary'); }, updateFireLight() {}, releaseResources() { log.push('released'); },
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

test('export clock: device loss cancels a pending readback (hidden tab, no answer) and refuses later exports', async () => {
  const lost = harness({ readExport: () => new Promise(() => {}) });
  const steps = [];
  const pending = lost.core.exportFrames(request({ onSteps: (n) => steps.push(n) }));
  await new Promise((r) => setTimeout(r, 20));
  const notified = [];
  lost.core.handleDeviceLost('injecté', (message) => notified.push(message));
  await assert.rejects(pending, /GPU a été perdu/);
  assert.deepEqual(notified, ['injecté']);
  assert.deepEqual(steps, [1, 2], 'the steps of the first image were run');
  assert.equal(lost.volume.active, 0, 'export target released');
  assert.equal(lost.core.exportRun, null);
  assert.equal(lost.core.isRunning, false, 'a lost device is not restarted');
  await assert.rejects(lost.core.exportFrames(request()), /GPU a été perdu/);
});

test('export clock: view, quality and pressure cycles frozen; edits during the export kept for afterwards; framing', async () => {
  const { core, volume, solver } = harness();
  const cycles = [];
  solver.step = function (dt) { cycles.push(this.pressureCycles); this.simulationTime += dt; };
  await core.exportFrames(request({ frames: 3, framing: 'view', onFrame: (_, index) => {
    if (index !== 0) return;
    core.camera.position.set(9, 9, 9); core.camera.fov = 70; core.camera.lookAt(0, 0, 0);
    solver.pressureCycles = 1;
  } }));
  assert.equal(volume.views.length, 3);
  for (const view of volume.views) assert.deepEqual(view, volume.views[0], 'same export view for every image');
  assert.deepEqual(volume.views[0].position, [1.78, 0.92, 2.25]);
  assert.equal(volume.views[0].fov, 40);
  assert.deepEqual(cycles, [2, 2, 2, 2, 2, 2], 'pressure cycles of the export');
  assert.equal(solver.pressureCycles, 1, 'the new choice is kept for the interactive loop');
  assert.equal(core.camera.fov, 70, 'the studio camera is never moved back');
  const fit = harness();
  await fit.core.exportFrames(request({ frames: 1, framing: 'fit' }));
  const [view] = fit.volume.views;
  assert.ok(Math.hypot(...view.position.map((v, i) => v - [1.78, 0.92, 2.25][i])) > 0.1, 'fit moves the export camera');
  assert.deepEqual(fit.core.camera.position.toArray(), [1.78, 0.92, 2.25], 'not the studio camera');
  const firstPerson = harness();
  firstPerson.core.view = {};
  await firstPerson.core.exportFrames(request({ frames: 1, framing: 'fit' }));
  assert.deepEqual(firstPerson.volume.views[0].position, [1.78, 0.92, 2.25], 'first person keeps its view');
  await assert.rejects(harness().core.exportFrames(request({ framing: 'tout' })), RangeError);
});

test('export clock: cancelled during the first readback, the executed steps are reported', async () => {
  let release;
  const { core } = harness({ readExport: () => new Promise((resolve) => { release = resolve; }) });
  const controller = new AbortController(), steps = [];
  const pending = core.exportFrames(request({ stepsPerFrame: 8, signal: controller.signal, onSteps: (n) => steps.push(n) }));
  await new Promise((r) => setTimeout(r, 20));
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(steps.at(-1), 8);
  release(new Float32Array(16));
});

test('export clock: cancelled from the first step of eight, exactly one step, no image, no readback', async () => {
  let reads = 0;
  const { core, log, volume } = harness({ readExport: async () => { reads += 1; return new Float32Array(16); } });
  const controller = new AbortController(), steps = [];
  await assert.rejects(core.exportFrames(request({ stepsPerFrame: 8, signal: controller.signal,
    onSteps: (n) => { steps.push(n); controller.abort(); } })), { name: 'AbortError' });
  assert.deepEqual(steps, [1]);
  assert.equal(log.filter((e) => e === 'step').length, 1, 'the remaining steps are skipped');
  assert.equal(volume.views.length, 0, 'no export image');
  assert.equal(reads, 0, 'no readback');
  assert.deepEqual(log.slice(-2), ['end', 'loop']);
});

test('export clock: a readback that fails after the cancellation is handled, never left unhandled', async () => {
  const unhandled = [];
  const listener = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', listener);
  try {
    const controller = new AbortController();
    const { core, volume } = harness({ readExport: () => Promise.reject(new Error('lecture perdue')) });
    // Cancelled between the image and its readback: the read already started fails afterwards.
    const render = volume.renderExport;
    volume.renderExport = function (...args) { render.apply(this, args); controller.abort(); };
    await assert.rejects(core.exportFrames(request({ signal: controller.signal })), { name: 'AbortError' });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(unhandled, []);
  } finally { process.off('unhandledRejection', listener); }
});

test('export clock: start() after a device loss never restarts the loop, also while the export is being cleaned up', async () => {
  const lost = harness({ readExport: () => new Promise(() => {}) });
  const pending = lost.core.exportFrames(request());
  await new Promise((r) => setTimeout(r, 20));
  lost.core.handleDeviceLost('injecté');
  // The export is still ending: start() must not ask for the loop at its end.
  assert.notEqual(lost.core.exportRun, null);
  lost.core.start();
  await assert.rejects(pending, /GPU a été perdu/);
  lost.core.start();
  assert.equal(lost.core.isRunning, false);
  assert.equal(lost.log.filter((e) => e === 'loop').length, 0, 'no loop installed on the lost renderer');
  // Outside any export too.
  const idle = harness({ running: false });
  idle.core.handleDeviceLost('injecté');
  idle.core.start();
  assert.equal(idle.core.isRunning, false);
  assert.ok(!idle.log.includes('loop'));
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
  // Framing defaults to the whole fire; steps are passed through.
  let seen;
  await captureSheet({ exportFrames: async (r) => { seen = r; r.onSteps?.(3); for (let i = 0; i < r.frames; i += 1) r.onFrame(solid(r.size, [0, 0, 0, 0]), i); } },
    { count: 16, seconds: 1, loop: false, onSteps: (n) => { seen.steps = n; } });
  assert.deepEqual([seen.framing, seen.steps], ['fit', 3]);
  // Page left (or cancelled) while the PNG is compressed: no sheet comes out.
  const late = new AbortController();
  await assert.rejects(captureSheet({ exportFrames: async (r) => { for (let i = 0; i < r.frames; i += 1) r.onFrame(solid(r.size, [0, 0, 0, 0]), i); queueMicrotask(() => late.abort()); } },
    { count: 16, seconds: 1, loop: false, signal: late.signal }), { name: 'AbortError' });
  const abort = new AbortController();
  await assert.rejects(captureSheet({ exportFrames: async () => abort.abort() }, { count: 16, seconds: 1, loop: false, signal: abort.signal }), { name: 'AbortError' });
});

test('sheet messages: steps actually run, also when cancelled during the first read', async () => {
  const { sheetOutcome } = await import('../src/app/sheetMessages.ts');
  assert.equal(sheetOutcome('cancelled', 0), 'Planche annulée.');
  assert.equal(sheetOutcome('cancelled', 8), 'Planche annulée. Le feu a avancé de 0,1 s.');
  assert.equal(sheetOutcome('done', 90, 'Planche téléchargée : 6 × 6 images, 1,2 s de lecture.'), 'Planche téléchargée : 6 × 6 images, 1,2 s de lecture. Le feu a avancé de 1,5 s.');
  assert.equal(sheetOutcome('failed', 0, 'Erreur.'), 'Erreur.');
});

// --- Renderer seam ------------------------------------------------------------
/** C210: the film of the fire aside, whether the shared sum is the volume itself. */
function bareSum(volume, sum = volume.hdrBeforeHalo) {
  volume.filmFire = (node) => node;
  try { return sum.call(volume, volume.temporalPass) === volume.temporalPass; } finally { delete volume.filmFire; }
}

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
    assert.ok(bareSum(volume, shared), 'the neutral seam adds nothing to the ordinary graph');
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

test('renderer: look and quality frozen during an export, light pass rebuilt only at its end; padded readback packed', async () => {
  const solver = { grid: { dims: [16, 32, 16], cellSize: 0.1 },
    bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
    scalars: new THREE.Storage3DTexture(16, 32, 16), solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture() };
  const width = 17, stride = 128;
  const padded = new Float32Array(16 * stride + width * 4);
  for (let y = 0; y < 17; y += 1) for (let i = 0; i < width * 4; i += 1) padded[y * stride + i] = y + i / 1000;
  const asked = [];
  const renderer = { readRenderTargetPixelsAsync: async (target, x, y, w, h) => { asked.push([target.width, x, y, w, h]); return padded; } };
  const volume = new FlameVolumeRenderer({ renderer, solver, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() });
  try {
    volume.beginExport(17);
    const frozen = structuredClone(volume.exportSettings);
    const light = volume.lightComputePass;
    volume.setParams({ raySteps: 48, lightSteps: 4, bloomStrength: 0 });
    assert.deepEqual(volume.exportSettings, frozen, 'the export keeps its look and quality');
    assert.equal(volume.params.raySteps, 48, 'the edit is kept for the interactive loop');
    assert.equal(volume.lightComputePass, light, 'light pass of the export kept');
    const pixels = await volume.readExport();
    assert.deepEqual(asked, [[17, 0, 0, 17, 17]]);
    assert.equal(pixels.length, 17 * 17 * 4);
    for (let y = 0; y < 17; y += 1) assert.equal(pixels[y * width * 4], y, `row ${y}`);
    volume.endExport();
    assert.notEqual(volume.lightComputePass, light, 'rebuilt once the export ends');
    assert.equal(volume.exportSettings, null);
  } finally { volume.dispose(); solver.scalars.dispose(); solver.solidMask.dispose(); solver.noise.dispose(); }
});

test('renderer seam: an optional extra radiance joins the shared HDR sum of both the ordinary image and the export', () => {
  const solver = { grid: { dims: [16, 32, 16], cellSize: 0.1 },
    bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
    scalars: new THREE.Storage3DTexture(16, 32, 16), solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture() };
  const node = THREE.TSL.vec3(0.1, 0.2, 0.3);
  const volume = new FlameVolumeRenderer({ renderer: {}, solver, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), extraRadiance: () => node });
  try {
    assert.equal(volume.extraRadiance, node, 'one node, built once by the constructor');
    assert.notEqual(volume.bloomPass.inputNode, volume.temporalPass, 'the halo reads the sum, not the bare volume');
  } finally { volume.dispose(); solver.scalars.dispose(); solver.solidMask.dispose(); solver.noise.dispose(); }
});

/** CPU renderer for renderExport(): records each render, answers the state getters. */
function exportRenderer(onRender) {
  const base = { autoClear: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1, outputColorSpace: THREE.SRGBColorSpace,
    compute() {}, render: onRender, getClearColor: (color) => color, getClearAlpha: () => 0, getPixelRatio: () => 1 };
  return new Proxy(base, { get: (target, key) => key in target ? target[key] : typeof key === 'string' && /^(get|set)/.test(key) ? () => null : undefined });
}

test('renderer seam × export: with an extra radiance the scene depth stays for it alone; without, the export scene pass stays empty', () => {
  const view = { position: [0, 1, 4], forward: [0, 0, -1], fov: 40, near: 0.05, far: 100 };
  for (const extra of [false, true]) {
    const solver = { grid: { dims: [16, 32, 16], cellSize: 0.1 },
      bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
      scalars: new THREE.Storage3DTexture(16, 32, 16), solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture() };
    const seen = [];
    let volume, fail = false;
    const renderer = exportRenderer((scene) => {
      seen.push({ scene, layers: volume.scenePass.getLayers(), ignores: volume.marchIgnoresScene?.value ?? null });
      if (fail) throw new Error('rendu interrompu');
    });
    volume = new FlameVolumeRenderer({ renderer, solver, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
      ...(extra ? { extraRadiance: () => THREE.TSL.vec3(0.1) } : {}) });
    try {
      const label = extra ? 'avec braises' : 'sans braises';
      // Without extra radiance, no uniform at all: the raymarch graph is the one of C79.
      assert.equal(volume.marchIgnoresScene === null, !extra, `${label} : uniforme seulement avec la radiance ajoutée`);
      if (extra) assert.equal(volume.marchIgnoresScene.value, 0, 'the ordinary march clips by the scene depth');
      volume.beginExport(8);
      volume.renderExport(0.5, view);
      assert.equal(seen.filter((entry) => entry.scene === volume.volumeScene).length, EXPORT_JITTERS);
      for (const entry of seen) {
        if (extra) {
          // The scene pass keeps the studio's layers: its depth hides the embers behind the logs.
          assert.equal(entry.layers, null, 'export scene pass keeps the ordinary layers');
          assert.equal(entry.ignores, 1, 'the march ignores the scene depth during the export');
        } else {
          assert.equal(entry.layers?.mask, 0, 'export scene pass draws nothing (no depth pass added)');
          assert.equal(entry.ignores, null);
        }
      }
      // Restored after the image, also when a render throws.
      for (const run of [false, true]) {
        fail = run;
        if (run) assert.throws(() => volume.renderExport(0.6, view), /interrompu/);
        assert.equal(volume.scenePass.getLayers(), null, `${label} : couches rétablies`);
        if (extra) assert.equal(volume.marchIgnoresScene.value, 0, `${label} : la marche ordinaire recoupe la scène`);
      }
      fail = false;
      volume.endExport();
    } finally { volume.dispose(); volume.dispose(); solver.scalars.dispose(); solver.solidMask.dispose(); solver.noise.dispose(); }
  }
});

test('renderer seam × export: the passes read by the extra radiance take the image size during an export, then their ordinary size, on every path', () => {
  const view = { position: [0, 1, 4], forward: [0, 0, -1], fov: 40, near: 0.05, far: 100 };
  const size = (pass) => [pass.renderTarget.width, pass.renderTarget.height];
  for (const extra of [false, true]) {
    const solver = { grid: { dims: [16, 32, 16], cellSize: 0.1 },
      bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
      scalars: new THREE.Storage3DTexture(16, 32, 16), solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture() };
    const camera = new THREE.PerspectiveCamera();
    // The embers' pass, registered by the radiance factory like FlameEmbers.radiance() does.
    const embersPass = THREE.TSL.pass(new THREE.Scene(), camera);
    let volume, fail = false, canvas = [1280, 900];
    const seen = [];
    // PassNode.updateBefore() sizes each pass on the drawing buffer before drawing it.
    const drawPasses = () => { for (const pass of passes()) pass.setSize(...canvas); };
    const passes = () => extra ? [volume.scenePass, embersPass] : [volume.scenePass];
    const renderer = exportRenderer(() => {
      drawPasses();
      seen.push(passes().map(size));
      if (fail) throw new Error('rendu interrompu');
    });
    let factoryCalls = 0;
    volume = new FlameVolumeRenderer({ renderer, solver, scene: new THREE.Scene(), camera,
      ...(extra ? { extraRadiance: (context) => { factoryCalls += 1; context.sizeWithExport(embersPass); return THREE.TSL.vec3(0.1); } } : {}) });
    const label = extra ? 'avec braises' : 'sans braises';
    const ordinary = () => passes().map(() => canvas);
    try {
      if (!extra) assert.equal(Object.hasOwn(volume.scenePass, 'setSize'), false, 'sans braises : passe de scène intacte');
      else assert.equal(factoryCalls, 1, 'fabrique appelée une seule fois');
      drawPasses();
      assert.deepEqual(passes().map(size), ordinary(), `${label} : taille ordinaire`);
      const square = (side) => passes().map(() => extra ? [side, side] : canvas);
      // 1. Normal export of two images.
      volume.beginExport(256);
      volume.renderExport(0.5, view); volume.renderExport(0.6, view);
      assert.ok(seen.length > 0 && seen.every((entry) => JSON.stringify(entry) === JSON.stringify(square(256))), `${label} : taille de l’image pendant l’export`);
      volume.endExport();
      assert.deepEqual(passes().map(size), ordinary(), `${label} : taille rétablie à la fin`);
      drawPasses();
      assert.deepEqual(passes().map(size), ordinary(), `${label} : image ordinaire suivante à la taille de la toile`);
      // 2. A render that throws (lost device, pipeline error): the export ends through the same endExport().
      volume.beginExport(128);
      fail = true;
      assert.throws(() => volume.renderExport(0.7, view), /interrompu/);
      fail = false;
      assert.deepEqual(seen.at(-1), square(128));
      volume.endExport();
      assert.deepEqual(passes().map(size), ordinary(), `${label} : taille rétablie après une erreur`);
      // 3. Cancelled before any image: nothing drawn, nothing to undo.
      seen.length = 0;
      volume.beginExport(64); volume.endExport(); volume.endExport();
      assert.equal(seen.length, 0);
      assert.deepEqual(passes().map(size), ordinary(), `${label} : annulation`);
      // 4. A new export replaces a running one; the window resized meanwhile.
      volume.beginExport(64); volume.renderExport(0.8, view);
      canvas = [1000, 700];
      volume.beginExport(32); volume.renderExport(0.9, view);
      assert.deepEqual(seen.at(-1), square(32));
      volume.endExport();
      drawPasses();
      assert.deepEqual(passes().map(size), ordinary(), `${label} : nouvelle taille de toile reprise`);
      // 5. Disposed during an export: released without being resized again.
      volume.beginExport(16); volume.renderExport(1, view);
      const resized = [];
      for (const pass of passes()) pass.renderTarget.addEventListener('dispose', () => resized.push(pass));
      volume.dispose();
      assert.equal(resized.filter((pass) => pass === embersPass).length, 0, `${label} : passe des braises ni retaillée ni libérée par le rendu`);
    } finally { volume.dispose(); embersPass.dispose(); solver.scalars.dispose(); solver.solidMask.dispose(); solver.noise.dispose(); }
  }
});

// --- Embers on the export clock (C77 × C79) -------------------------------------
/** A core built by build() on a CPU renderer: real solver, volume and embers, no GPU. */
function builtCore() {
  const computed = [];
  return Object.assign(Object.create(FlameCore.prototype), {
    // Names copied at dispatch: the embers reuse one batch array.
    renderer: { compute: (batch) => computed.push((Array.isArray(batch) ? batch : [batch]).map((node) => node.name).join('+')) }, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    controls: { target: new THREE.Vector3(), update() {}, enabled: true }, tier: 'S', disposed: false, warming: false,
    propGroup: new THREE.Group(), extraProps: new THREE.Group(), keyLight: new THREE.DirectionalLight(), hemisphereLight: new THREE.HemisphereLight(),
    fireLight: new THREE.PointLight(), stepBrushes: [], transientBrushes: [], toolBrushes: [], metrics: {}, nozzleProp: new THREE.Group(), view: null, computed,
  });
}

test('embers seam: no rate, no embers object and no extra radiance; ordinary and export graphs unchanged', () => {
  const cabin = getPreset('cabane');
  const core = builtCore();
  // A recipe without the key (the Bois carries embers since C77, after C75/C76) and the Cabane at rate 0.
  for (const preset of [getPreset('torche'), { ...cabin, embers: { ...cabin.embers, rate: 0 } }]) {
    core.build(preset);
    // A boolean assertion: on failure, node:assert would otherwise format the whole Three.js graph of the embers.
    assert.ok(core.embers === null, `${preset.id} : aucun objet braises`);
    assert.ok(core.volume.extraRadiance === null, 'no extra radiance');
    assert.equal(core.volume.marchIgnoresScene, null, 'no export depth switch in the raymarch');
    assert.ok(bareSum(core.volume), 'ordinary halo and export read the volume, nothing added');
  }
  core.volume.dispose(); core.solver.dispose();
});

test('embers seam: the radiance node is built once, by the constructor, and reused by every export', () => {
  const core = builtCore();
  for (let round = 0; round < 2; round += 1) {
    const previous = core.embers;
    core.build(getPreset('cabane'));
    const { embers, volume } = core;
    assert.ok(embers && embers !== previous, 'one embers object per build');
    if (previous) assert.equal(previous.scene.children.length, 0, 'the previous embers were released');
    assert.equal(embers.scene.children.length, 1, 'one ember mesh: radiance() called once');
    const node = volume.extraRadiance;
    assert.ok(node, 'the node is kept by the renderer');
    assert.equal(volume.marchIgnoresScene?.value, 0, 'the export depth switch exists, off outside an export');
    assert.notEqual(volume.bloomPass.inputNode, volume.temporalPass, 'the ordinary halo reads volume + embers');
    assert.deepEqual(volume.exportSized.map((entry) => entry.pass), [volume.scenePass, embers.scenePass], 'scene depth and ember pass take the image size during an export');
    // FlameEmbers.radiance() throws on a second call: two exports in a row must not call it again.
    for (let i = 0; i < 2; i += 1) { volume.beginExport(16); volume.endExport(); }
    assert.equal(volume.extraRadiance, node, 'same node for the exports');
    assert.equal(embers.scene.children.length, 1);
    assert.throws(() => embers.radiance({ camera: core.camera, sceneViewZ: THREE.TSL.float(0) }), /déjà construite/);
  }
  core.embers.dispose(); core.volume.dispose(); core.solver.dispose();
});

test('embers seam: the export clock steps the embers after the solver, with the frozen smoke of the export', async () => {
  const { core, log, volume } = harness();
  const extinction = [];
  core.embers = { step(dt) { assert.equal(dt, SIMULATION_DT); log.push('embers'); }, setExtinction(value) { extinction.push(value); } };
  volume.params = { sootExtinction: 9 };
  volume.exportSettings = { sootExtinction: 5 };
  await core.exportFrames(request({ onFrame: () => { volume.params.sootExtinction = 11; } }));
  const image = (t) => ['tools', 'step', 'embers', 'tools', 'step', 'embers', `render:${t}`];
  assert.deepEqual(log, ['no-loop', 'begin:2', ...image(2 / 60), ...image(4 / 60), ...image(6 / 60), 'end', 'loop']);
  assert.deepEqual(extinction, [5, 5, 5], 'the export smoke, not the live one');
  // Cancelled from the first step: the embers stepped once, like the solver.
  const cancelled = harness(), controller = new AbortController();
  cancelled.core.embers = { step() { cancelled.log.push('embers'); }, setExtinction() { cancelled.log.push('extinction'); } };
  await assert.rejects(cancelled.core.exportFrames(request({ signal: controller.signal, onSteps: () => controller.abort() })), { name: 'AbortError' });
  assert.deepEqual(cancelled.log.filter((e) => ['step', 'embers', 'extinction'].includes(e)), ['step', 'embers']);
});

test('embers seam: real embers advance once per export step, through stepSimulation()', async () => {
  const core = builtCore();
  core.build(getPreset('cabane'));
  const { embers, solver, computed } = core;
  globalThis.requestAnimationFrame = (callback) => { setImmediate(() => callback(0)); return 1; };
  globalThis.cancelAnimationFrame = () => {};
  Object.assign(core, { running: false, paused: false, accumulator: 0, advanceTools() {}, advanceFalls() {} });
  core.renderer.setAnimationLoop = () => {};
  const seen = [];
  core.volume.renderExport = () => { seen.push(embers.steps); };
  core.volume.readExport = async () => new Float32Array(16 * 16 * 4);
  solver.step = function (dt) { this.simulationTime += dt; };
  computed.length = 0;
  await core.exportFrames({ frames: 3, stepsPerFrame: 2, size: 16, framing: 'view', onFrame: () => {} });
  assert.deepEqual(seen, [2, 4, 6], 'two ember steps before each image, none during it');
  assert.deepEqual(computed, ['core/embers-reset+core/embers-step-ab', 'core/embers-step-ba', 'core/embers-step-ab', 'core/embers-step-ba', 'core/embers-step-ab', 'core/embers-step-ba']);
  core.embers.dispose(); core.volume.dispose(); core.solver.dispose();
});

test('campaign lock: abrupt probes (connect, then reset) never crash the holder; the holder still answers', async () => {
  const port = 47000 + Math.floor(Math.random() * 900);
  const release = await acquireCampaignLock('essai C79', port);
  try {
    for (let i = 0; i < 300; i += 1) {
      await new Promise((resolve) => { const socket = connect({ host: '127.0.0.1', port }, () => { socket.on('error', () => {}); socket.destroy(); resolve(); }); socket.on('error', resolve); });
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    await assert.rejects(acquireCampaignLock('second', port), /essai C79/);
  } finally { release(); }
});

// --- C125 × C124: light field and show playback across a rebuild --------------------
test('C125 × C124: a rebuild stops the show on the solver still alive, then the new volume gets its own field light', () => {
  const core = builtCore();
  core.build(getPreset('bois'));
  const lights = () => core.scene.children.filter((object) => object.isFireFieldLight === true);
  const firstLight = core.fireField, firstVolume = core.volume, firstSolver = core.solver;
  assert.ok(firstLight.isFireFieldLight && firstLight.field === firstVolume.decorLight, 'the light reads the field of its volume');
  assert.deepEqual(lights(), [firstLight]);
  assert.deepEqual([core.fireLightModel, firstLight.visible, firstVolume.decorLightEnabled], ['field', true, true]);
  // A show in progress: stopping it removes its brushes and restores the wind, on the solver of the show.
  const order = [];
  const disposeSolver = firstSolver.dispose.bind(firstSolver), disposeVolume = firstVolume.dispose.bind(firstVolume);
  firstSolver.dispose = () => { order.push('solver released'); disposeSolver(); };
  firstVolume.dispose = () => { order.push('volume released'); disposeVolume(); };
  core.playback = { stop() {
    order.push(`show stopped on ${core.solver === firstSolver ? 'the old solver' : 'another solver'}`);
    core.solver.setFlow({ wind: [0, 0, 0] });
    core.solver.setBrushes([]);
    core.playback = null;
  } };
  core.build(getPreset('torche'));
  assert.deepEqual(order, ['show stopped on the old solver', 'volume released', 'solver released']);
  assert.notEqual(core.solver, firstSolver);
  // One light per build: the old one left the scene, the new one reads the new volume's field.
  assert.notEqual(core.fireField, firstLight);
  assert.equal(core.fireField.field, core.volume.decorLight);
  assert.deepEqual(lights(), [core.fireField]);
  assert.deepEqual([core.fireLightModel, core.fireField.visible, core.fireField.intensity, core.volume.decorLightEnabled],
    ['field', true, getPreset('torche').decorLight, true]);
  // A forced model survives the rebuild (`?fireLight=point`).
  core.fireLightOverride = 'point';
  core.build(getPreset('bois'));
  assert.deepEqual([core.fireLightModel, core.fireField.visible, core.fireLight.visible, core.volume.decorLightEnabled], ['point', false, true, false]);
  assert.equal(lights().length, 1);
  core.volume.dispose(); core.solver.dispose();
});
