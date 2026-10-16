import { createVolumeOperationCoordinator } from '/src/operations/volumeOperationCoordinator.ts';
import { createLookSnapshot, createLookFingerprint } from '/src/diagnostics/lookSnapshot.ts';
import { syncFloorStainRgba } from '/src/interactions/floorStainModel.ts';
import { float32ToFloat16Bits } from '/src/volume/fieldMigration.ts';
import { prepareFlameShape } from './flame-shape-campaign.mjs';

const hash = async data => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(v => v.toString(16).padStart(2, '0')).join('');
const bytesOf = data => new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
async function payload(data, metadata = {}) {
  const raw = data instanceof ArrayBuffer ? new Uint8Array(data) : bytesOf(data);
  const gzip = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let s = ''; for (let i = 0; i < gzip.length; i += 32768) s += String.fromCharCode(...gzip.subarray(i, i + 32768));
  return { ...metadata, bytes: raw.byteLength, sha256: await hash(raw), gzip: btoa(s) };
}
const formatBytes = format => { const n = { rgba16float: 8, r32float: 4, rgba8unorm: 4 }[format]; if (!n) throw new Error('Unsupported probe format: ' + format); return n; };
async function readNative(c, texture) {
  const counts = c.lookProbeReadbacks ??= { created: 0, destroyed: 0, live: 0, maxLive: 0 };
  const t = c.engine.getNativeTexture(texture), bpp = formatBytes(t.format);
  const grid = [t.width, t.height, t.depthOrArrayLayers], row = Math.ceil(t.width * bpp / 256) * 256;
  const scratch = c.runtime.device.createBuffer({ size: row * grid[1] * grid[2], usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  counts.created++; counts.live++; counts.maxLive = Math.max(counts.maxLive, counts.live);
  try {
    const encoder = c.runtime.device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: t, mipLevel: 0 }, { buffer: scratch, bytesPerRow: row, rowsPerImage: grid[1] }, grid);
    c.runtime.device.queue.submit([encoder.finish()]); await scratch.mapAsync(GPUMapMode.READ);
    const padded = new Uint8Array(scratch.getMappedRange()), raw = new Uint8Array(grid.reduce((a, b) => a * b, 1) * bpp);
    for (let r = 0; r < grid[1] * grid[2]; r++) raw.set(padded.subarray(r * row, r * row + grid[0] * bpp), r * grid[0] * bpp);
    return await payload(raw, { format: t.format, grid, mipLevel: 0, rowPaddingRemoved: true });
  } finally { scratch.destroy(); counts.destroyed++; counts.live--; }
}
function seedNative(c, key, values) {
  const t = c.engine.getNativeTexture(c.engine[key]), bpp = formatBytes(t.format);
  const row = Math.ceil(t.width * bpp / 256) * 256, data = new ArrayBuffer(row * t.height * t.depthOrArrayLayers), view = new DataView(data);
  for (let z = 0; z < t.depthOrArrayLayers; z++) for (let y = 0; y < t.height; y++) for (let x = 0; x < t.width; x++) {
    const at = (z * t.height + y) * row + x * bpp;
    if (t.format === 'r32float') view.setFloat32(at, values[0], true);
    else if (t.format === 'rgba16float') for (let k = 0; k < 4; k++) view.setUint16(at + k * 2, float32ToFloat16Bits(values[k]), true);
    else throw new Error('Unsupported seeded format');
  }
  c.runtime.device.queue.writeTexture({ texture: t }, data, { bytesPerRow: row, rowsPerImage: t.height }, [t.width, t.height, t.depthOrArrayLayers]);
}
const frames = n => new Promise(resolve => { const tick = () => --n ? requestAnimationFrame(tick) : resolve(); requestAnimationFrame(tick); });
async function observe(c) {
  const e = c.engine, gpu = {}, floor = {};
  for (const key of ['velocityA', 'velocityB', 'dyeA', 'dyeB', 'divergence', 'pressureA', 'pressureB', 'curlNoise', 'flameA', 'flameB', 'flameSource', 'solidField', 'solidGeometryField', 'solidApertureField']) gpu[key] = await readNative(c, e[key]);
  for (const key of ['water', 'fuel', 'heat', 'heatScratch', 'rgba']) floor[key] = await payload(e.floorStain[key], { kind: e.floorStain[key].constructor.name });
  return { gpu, floor, time: e.simulationTime, camera: e.getCameraPose(), controls: { ...e.controlsSnapshot },
    domainMetricKey: e.domainMetricKey, domainStateKey: e.domainStateKey,
    pressureDirty: e.domainPressureDirty, curlDirty: e.curlNoiseDirty, floorFrontActive: e.floorStain.frontActive,
    collisionStatus: e.collisionStatus, collisionRevision: e.collisionRevision, collisionActive: e.uCollisionsEnabled.value, collisionCacheKey: e.collisionCacheKey,
    capturesReleased: !e.lookComparisonCaptureInProgress && !e.lookComparisonEngineLock && !e.snapshotCaptureInProgress };
}
export async function runLookDomainStateProbe(c, stages = ['aa']) {
  const e = c.engine;
  await prepareFlameShape(c, 'torch');
  Object.assign(c.controls, { paused: true, temporalDenoise: false, turbulence: .25, autoRotate: false,
    cameraFollowEmitter: false, emissionReconstruction: false, collisionsEnabled: true,
    collisionSourceMode: 'selected-emitter', collisionMotionMode: 'static', collisionFillMode: 'closed' });
  e.addPrimitiveEmitter('box', { announce: false });
  e.setFlameOptions({ enabled: true, lifespanSeconds: 1, smokePerSecond: 0, heatTarget: 0,
    heatStrengthPerSecond: 0, expansionPerSecond: 0, shreddingPerSecond: 0, activeBox: false });
  e.applyControls(c.controls, true);
  await e.rebuildCollisionField();
  if (e.collisionStatus !== 'ready') throw new Error('Static box field did not become ready');
  await c.step(60);
  e.start(() => c.controls, () => {}); await frames(8);
  // Controlled nonzero sentinels prove accidental clearing/recomputation even
  // if this particular hot fixture happens to have nearly zero pressure.
  seedNative(c, 'pressureA', [.625, .25, .125, 0]);
  seedNative(c, 'pressureB', [.3125, .125, .0625, 0]);
  seedNative(c, 'divergence', [.125]);
  seedNative(c, 'curlNoise', [.125, .25, .375, 1]);
  e.floorStain.water[17] = .25; e.floorStain.fuel[18] = .5;
  e.floorStain.heat[19] = .125; e.floorStain.heatScratch[20] = .0625;
  e.floorStain.frontActive = false; e.floorStain.dirty = true; syncFloorStainRgba(e.floorStain); e.floorStainTexture.needsUpdate = true;
  await c.runtime.device.queue.onSubmittedWorkDone(); await frames(4);
  const result = { quality: c.quality, grid: c.grid, before: await observe(c), phases: [],
    seededFields: ['pressureA', 'pressureB', 'divergence', 'curlNoise'], floorCells: [17, 18, 19, 20],
    deviceShared: e.device === c.runtime.device, collisionInteriorVoxels: e.collisionMetrics.interiorVoxelCount,
    scope: 'development GPU, 14 level-zero texture payloads and five floor arrays at explicit phases; seeded sentinels and selected static box, no physical or full-engine-state qualification' };
  const snapshot = await e.exportSceneSessionSnapshot({ includeFields: false });
  const coordinator = createVolumeOperationCoordinator();
  const capture = mode => {
    const view = e.getLookComparisonView(), controls = { ...e.controlsSnapshot };
    return e.captureLookComparisonBlobPair({ coordinator, pairId: 'domain-state-' + mode,
      request: { backend: 'volume-3d', runtimeReady: true, debugView: 'beauty', pointerActive: false,
        collisionStatus: view.collisionStatus, live: createLookFingerprint(controls),
        slotA: createLookSnapshot({ controls, label: 'A' }),
        slotB: createLookSnapshot({ controls: mode === 'ab' ? { ...controls, fireIntensity: Math.min(64, controls.fireIntensity + 8) } : controls, label: 'B' }),
        qualityProfileRequested: c.quality, qualityProfileEffective: c.quality, seed: 0x464c,
        canvas: view.canvas, camera: view.camera }, build: null,
      environment: { os: null, gpu: null, driver: null, browser: navigator.userAgent } });
  };
  for (const stage of stages) {
    let captureResult, failure;
    if (stage === 'still') {
      const still = await e.captureHighQualityFrameBlob(c.controls, { raySteps: 40, renderScale: .42, denoise: false,
        seed: 0x464c, still: { width: 480, height: 320, framing: 'contain', background: 'viewport' } });
      captureResult = { image: await payload(await still.blob.arrayBuffer()), options: still.options ?? null };
    } else if (stage === 'encode-error') {
      const original = HTMLCanvasElement.prototype.toBlob;
      try {
        HTMLCanvasElement.prototype.toBlob = function(callback) { callback(null); };
        await capture('aa');
      } catch (error) { failure = error.message; }
      finally { HTMLCanvasElement.prototype.toBlob = original; }
      if (!failure) throw new Error('Injected encoding failure was not rejected');
    } else {
      const pair = await capture(stage);
      captureResult = { a: await payload(await pair.blobA.arrayBuffer()), b: await payload(await pair.blobB.arrayBuffer()), sidecar: pair.sidecar };
    }
    const immediate = { pressureDirty: e.domainPressureDirty, curlDirty: e.curlNoiseDirty, collisionStatus: e.collisionStatus };
    await frames(8); await c.runtime.device.queue.onSubmittedWorkDone();
    result.phases.push({ stage, capture: captureResult ?? null, failure: failure ?? null, immediate, after: await observe(c) });
  }
  const originalWidth = c.controls.domainWidth;
  c.controls.domainWidth = originalWidth + 1; e.applyControls(c.controls, true);
  const metricChangeImmediate = { collisionStatus: e.collisionStatus, collisionActive: e.uCollisionsEnabled.value };
  await e.rebuildCollisionField();
  await frames(8); await c.runtime.device.queue.onSubmittedWorkDone();
  result.metricChange = { immediate: metricChangeImmediate, requestedWidth: c.controls.domainWidth, worldWidth: e.volumeWorldSize.x, after: await observe(c) };
  Object.assign(c.controls, snapshot.document.controls);
  await e.restoreSceneSessionSnapshot(snapshot, { restoreFields: false, announce: false });
  await frames(8); await c.runtime.device.queue.onSubmittedWorkDone();
  result.logicalRestore = { originalWidth, after: await observe(c) };
  result.readbacks = { ...c.lookProbeReadbacks };
  await e.renderer.setAnimationLoop(null);
  result.errors = [...c.errors];
  return result;
}
