import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { createHash } from 'node:crypto';
import { Object3D, Vector3 } from 'three';

// Exercise the real applyControls -> applyDomainControls call chain up to
// its first material uniform. No renderer, GPU device or volume readback.
const vite = await createServer({ root: new URL('..', import.meta.url).pathname,
  appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { VolumeFireEngine } = await vite.ssrLoadModule('/src/volume/VolumeFireEngine.ts');
  const { DEFAULT_VOLUME_CONTROLS } = await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
  const { createFloorStainModel, syncFloorStainRgba } = await vite.ssrLoadModule('/src/interactions/floorStainModel.ts');
  const proto = VolumeFireEngine.prototype, stop = Symbol('stop-after-domain');
  const host = {
    volumeWorldSize: new Vector3(), volumeCenter: new Vector3(),
    studioRoom: new Object3D(), floor: new Object3D(),
    collisionGridX: 16, collisionGridY: 16, collisionGridZ: 32,
    floorStain: createFloorStainModel(32), floorStainTexture: { needsUpdate: false },
    authoredFlowForceSlots: [], uFlowForceActiveCount: { value: 0 },
    updateDomainBounds() {}, clampAllEmittersToDomain() {}, collisionInvalidations: [],
    markCollisionDirty(reason) { this.collisionInvalidations.push(reason); },
    applyDomainControls(controls, force) { return proto.applyDomainControls.call(this, controls, force); },
    uSurfaceJitter: { set value(_) { throw stop; } },
  };
  let controls = { ...DEFAULT_VOLUME_CONTROLS, paused: true };
  const refresh = (force = true) => assert.throws(() => proto.applyControls.call(host, { ...controls }, force), e => e === stop);
  const seed = () => {
    host.floorStain.water[17] = .25;
    host.floorStain.fuel[18] = .5;
    host.floorStain.heat[19] = .125;
    host.floorStain.heatScratch[20] = .0625;
    host.floorStain.frontActive = true;
    host.floorStain.dirty = true;
    syncFloorStainRgba(host.floorStain);
    host.floorStainTexture.needsUpdate = false;
    host.curlNoiseDirty = false; host.domainPressureDirty = false;
    host.collisionInvalidations.length = 0;
  };
  const hash = a => createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
  const state = () => ({ water: hash(host.floorStain.water), fuel: hash(host.floorStain.fuel),
    heat: hash(host.floorStain.heat), heatScratch: hash(host.floorStain.heatScratch),
    rgba: hash(host.floorStain.rgba), frontActive: host.floorStain.frontActive,
    floorTextureDirty: host.floorStainTexture.needsUpdate,
    pressureDirty: host.domainPressureDirty, curlDirty: host.curlNoiseDirty,
    collisionInvalidations: [...host.collisionInvalidations] });
  refresh(); seed(); const before = state();
  const metricKey = host.domainMetricKey;
  refresh(false); assert.deepEqual(state(), before, 'Ordinary unchanged controls preserve state');
  assert.equal(host.domainMetricKey, metricKey);
  const originalRoom = host.studioRoom.scale.clone(), originalFloor = host.floor.scale.clone();
  controls = { ...controls, studioScale: 2 };
  refresh();
  assert.deepEqual(state(), before, 'Changing only backdrop scale preserves fields and collision validity');
  assert(host.studioRoom.scale.equals(originalRoom.clone().multiplyScalar(2)));
  assert.equal(host.floor.scale.x, originalFloor.x * 2); assert.equal(host.floor.scale.y, originalFloor.y * 2);
  refresh();
  assert(host.studioRoom.scale.equals(originalRoom.clone().multiplyScalar(2)), 'A forced restore keeps the requested backdrop scale');
  for (const phase of ['look-a', 'look-b', 'look-restore', 'still', 'postprocessing-refresh']) {
    host.lookComparisonCaptureInProgress = phase.startsWith('look-');
    host.snapshotCaptureInProgress = phase === 'still';
    refresh();
    if (JSON.stringify(state()) !== JSON.stringify(before)) console.log(JSON.stringify({
      status: 'reproduced-domain-state-mutation', phase,
      pressureDirty: host.domainPressureDirty, curlDirty: host.curlNoiseDirty,
      water17: host.floorStain.water[17], collisions: host.collisionInvalidations.length,
      sameMetricKey: host.domainMetricKey === metricKey }));
    assert.deepEqual(state(), before, phase + ' must preserve state when the physical domain is unchanged');
  }
  host.lookComparisonCaptureInProgress = false; host.snapshotCaptureInProgress = false;
  host.curlNoiseDirty = true; host.domainPressureDirty = true;
  refresh();
  assert.equal(host.curlNoiseDirty, true, 'A refresh must not erase pending real invalidations');
  assert.equal(host.domainPressureDirty, true);
  seed(); controls = { ...controls, domainWidth: controls.domainWidth + 1 };
  refresh();
  assert.equal(host.curlNoiseDirty, true); assert.equal(host.domainPressureDirty, true);
  assert.equal(host.collisionInvalidations.length, 1);
  assert(host.floorStain.water.every(v => v === 0));
  assert(host.floorStain.fuel.every(v => v === 0));
  assert(host.floorStain.heat.every(v => v === 0));
  assert.equal(host.floorStainTexture.needsUpdate, true);
  assert.equal(host.volumeWorldSize.x, controls.domainWidth);
  console.log(JSON.stringify({ status: 'pass', method: 'actual-control-domain-state-refresh-v1',
    heldRefreshes: 5, realMetricChangeInvalidates: true, pendingInvalidationsPreserved: true,
    scope: 'real control/domain methods; CPU state and invalidation flags, GPU texture parity separate' }));
} finally { await vite.close(); }
