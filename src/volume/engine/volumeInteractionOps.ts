/**
 * Explicit pointer interaction operations for Volume3D.
 *
 * This module owns CPU surface picking and the opt-in V0/V1 capsule lifecycle.
 * It never reads GPU fields; the simulation step consumes a fixed pack only
 * after the optional resolve has been encoded.
 */
import * as THREE from 'three/webgpu';
import { storage, uniform } from 'three/tsl';
import {
  enqueueInteractionStroke,
  type InteractionStrokeV1,
} from '../../interactions/interactionStroke.ts';
import {
  INTERACTION_PARTICLE_KIND_CODE,
  MAX_INTERACTION_PARTICLES,
  createInteractionParticlePoolModel,
  resetInteractionParticlePool,
  spawnInteractionStrokeParticles,
  stepInteractionParticlePool,
} from '../../interactions/interactionParticlePool.ts';
import {
  INTERACTION_CAPSULE_VEC4S,
  MAX_INTERACTION_CAPSULES,
  consumeInteractionCapsulePoints,
  packInteractionCapsules,
  packedCapsulesHaveVelocity,
} from '../../interactions/interactionCapsuleBuffer.ts';
import type { VolumeInteractionHit } from '../../interactions/interactionStroke';
import {
  depositFloorFuel,
  depositFloorWater,
  fadeFloorStain,
  igniteFloorFuel,
  resetFloorStain,
  syncFloorStainRgba,
} from '../../interactions/floorStainModel.ts';
import type { VolumeEngineCoreHost } from './volumeEngineHost';

export interface VolumeInteractionCapsuleState {
  method: 'volume-interaction-capsule-runtime-v2';
  enabled: boolean;
  allocated: boolean;
  capacity: number;
  activeCapsules: number;
  queuedStrokes: number;
  deferredPoints: number;
  uploadRevision: number;
  allocationCount: number;
  releaseCount: number;
  dispatchCount: number;
  appliedPointCount: number;
  particleAllocated: boolean;
  particleCapacity: number;
  activeParticles: number;
  particleDrawEnabled: boolean;
  particleSpawnedCount: number;
  particleRecycledCount: number;
  particleAllocationCount: number;
  particleReleaseCount: number;
  warmupStatus: 'idle' | 'warming' | 'ready' | 'error';
  warmupCount: number;
}

export type QueueInteractionStrokeOutcome =
  | 'disabled'
  | 'enqueued'
  | 'coalesced'
  | 'rejected-capacity'
  | 'rejected-invalid'
  | 'rejected-target'
  | 'rejected-runtime';

function allowsInteractionParticles(host: VolumeEngineCoreHost): boolean {
  return host.profile?.interactionParticles !== false;
}

function syncFloorStainTexture(host: VolumeEngineCoreHost): void {
  const stain = host.floorStain;
  const texture = host.floorStainTexture;
  if (!stain || !texture) return;
  if (!syncFloorStainRgba(stain)) return;
  texture.needsUpdate = true;
}

function depositQueuedFloorStain(
  host: VolumeEngineCoreHost,
  stroke: InteractionStrokeV1,
): void {
  const stain = host.floorStain;
  if (!stain || !host.domainMinimum || !host.domainMaximum) return;
  const water = stroke.kind === 'water';
  const fuel = stroke.kind === 'liquid-fuel' || stroke.kind === 'flamethrower';
  const ignite = stroke.kind === 'ignition' || stroke.kind === 'flamethrower';
  if (!water && !fuel && !ignite) return;
  if ((fuel || ignite) && stain.packing !== 'albedo') return;
  const domain = {
    minX: host.domainMinimum.x,
    maxX: host.domainMaximum.x,
    minZ: host.domainMinimum.z,
    maxZ: host.domainMaximum.z,
  };
  const dose = stroke.amountPerSecond * (stroke.sustain ? 0.05 : 0.28);
  const fuelDose = stroke.kind === 'flamethrower' ? dose * 0.42 : dose;
  const igniteDose = stroke.kind === 'flamethrower' ? dose * 0.85 : dose;
  for (const point of stroke.points) {
    if (water) {
      depositFloorWater(stain, point.x, point.z, stroke.radius, dose, domain);
    }
    if (fuel) {
      depositFloorFuel(stain, point.x, point.z, stroke.radius, fuelDose, domain);
    }
    if (ignite) {
      igniteFloorFuel(stain, point.x, point.z, stroke.radius, igniteDose, domain);
    }
  }
  syncFloorStainTexture(host);
}

function capsuleState(host: VolumeEngineCoreHost): VolumeInteractionCapsuleState {
  return {
    method: 'volume-interaction-capsule-runtime-v2',
    enabled: host.interactiveMaterialsEnabled,
    allocated: host.interactionCapsuleAttribute !== null,
    capacity: MAX_INTERACTION_CAPSULES,
    activeCapsules: host.interactionCapsuleCount,
    queuedStrokes: host.interactionStrokeQueue.length,
    deferredPoints: host.interactionCapsuleDeferredPointCount,
    uploadRevision: host.interactionCapsuleUploadRevision,
    allocationCount: host.interactionCapsuleAllocationCount,
    releaseCount: host.interactionCapsuleReleaseCount,
    dispatchCount: host.interactionCapsuleDispatchCount,
    appliedPointCount: host.interactionCapsuleAppliedPointCount,
    particleAllocated: host.interactionParticlePool !== null,
    particleCapacity: host.interactionParticlePool?.capacity ?? MAX_INTERACTION_PARTICLES,
    activeParticles: host.interactionParticlePool?.count ?? 0,
    particleDrawEnabled: Boolean(
      host.interactionParticleMesh?.visible && host.interactionParticleMesh.count > 0,
    ),
    particleSpawnedCount: host.interactionParticleSpawnedCount
      + (host.interactionParticlePool?.spawnedCount ?? 0),
    particleRecycledCount: host.interactionParticleRecycledCount
      + (host.interactionParticlePool?.recycledCount ?? 0),
    particleAllocationCount: host.interactionParticleAllocationCount,
    particleReleaseCount: host.interactionParticleReleaseCount,
    warmupStatus: host.interactionWarmupStatus,
    warmupCount: host.interactionWarmupCount,
  };
}

function ensureCapsuleBuffer(host: VolumeEngineCoreHost): void {
  if (host.interactionCapsuleAttribute) return;
  host.interactionCapsuleAttribute = new THREE.StorageBufferAttribute(
    new Float32Array(MAX_INTERACTION_CAPSULES * INTERACTION_CAPSULE_VEC4S * 4),
    4,
  );
  host.interactionCapsuleAllocationCount += 1;
  host.interactionCapsuleStorage = storage(
    host.interactionCapsuleAttribute,
    'vec4',
    MAX_INTERACTION_CAPSULES * INTERACTION_CAPSULE_VEC4S,
  ).toReadOnly();
  host.uInteractionCapsuleCount = uniform(0);
  if (!host.createInteractionResolvePass) {
    throw new Error('Le constructeur du resolve d’interaction V1 est indisponible.');
  }
  host.interactionResolvePass = host.createInteractionResolvePass(
    host.interactionCapsuleStorage,
    host.uInteractionCapsuleCount,
  );
  if (host.createInteractionVelocityPasses) {
    const velocityPasses = host.createInteractionVelocityPasses(
      host.interactionCapsuleStorage,
      host.uInteractionCapsuleCount,
    );
    host.interactionVelocityInjectPass = velocityPasses.inject;
    host.interactionVelocityCommitPass = velocityPasses.commit;
  }
}

function activeInteractionStrokes(host: VolumeEngineCoreHost): InteractionStrokeV1[] {
  return host.interactionSustainStroke
    ? [host.interactionSustainStroke, ...host.interactionStrokeQueue]
    : host.interactionStrokeQueue;
}

function uploadPackedCapsules(host: VolumeEngineCoreHost): boolean {
  const packed = packInteractionCapsules(activeInteractionStrokes(host));
  const attribute = host.interactionCapsuleAttribute;
  if (!attribute || !host.uInteractionCapsuleCount || packed.count === 0) return false;
  const target = attribute.array;
  target.fill(0);
  target.set(packed.data);
  attribute.needsUpdate = true;
  host.uInteractionCapsuleCount.value = packed.count;
  host.interactionCapsuleCount = packed.count;
  host.interactionCapsuleDeferredPointCount = packed.deferredPointCount;
  host.interactionVelocityPending = packedCapsulesHaveVelocity(packed.data, packed.count);
  host.interactionCapsuleUploadRevision += 1;
  return true;
}

function createSoftParticleTexture(): THREE.DataTexture {
  const size = 16;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4;
      const nx = (x + 0.5) / size * 2 - 1;
      const ny = (y + 0.5) / size * 2 - 1;
      const radius = Math.sqrt(nx * nx + ny * ny);
      const alpha = Math.max(0, Math.min(1, (1 - radius) * 2.5));
      data[offset] = 255;
      data[offset + 1] = 255;
      data[offset + 2] = 255;
      data[offset + 3] = Math.round(alpha * alpha * 255);
    }
  }
  const texture = new THREE.DataTexture(
    data,
    size,
    size,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  texture.name = 'Flame Lab interaction particle sprite';
  texture.needsUpdate = true;
  return texture;
}

function syncInteractionParticleGeometry(host: VolumeEngineCoreHost): void {
  const pool = host.interactionParticlePool;
  const mesh = host.interactionParticleMesh;
  const matrix = host.interactionParticleMatrix;
  const position = host.interactionParticlePosition;
  const scale = host.interactionParticleScale;
  if (!pool || !mesh || !matrix || !position || !scale) return;
  mesh.count = pool.count;
  mesh.visible = pool.count > 0;
  if (pool.count > 0) {
    for (let index = 0; index < pool.count; index += 1) {
      const offset = index * 3;
      const kind = pool.kinds[index];
      position.set(
        pool.positions[offset],
        pool.positions[offset + 1],
        pool.positions[offset + 2],
      );
      if (kind === INTERACTION_PARTICLE_KIND_CODE.water) {
        scale.set(0.026, 0.082, 1);
      } else if (kind === INTERACTION_PARTICLE_KIND_CODE.fuel) {
        scale.set(0.035, 0.058, 1);
      } else if (kind === INTERACTION_PARTICLE_KIND_CODE.ember) {
        scale.set(0.038, 0.038, 1);
      } else {
        scale.set(0.026, 0.052, 1);
      }
      matrix.compose(position, host.camera.quaternion, scale);
      mesh.setMatrixAt(index, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}

function ensureInteractionParticlePool(host: VolumeEngineCoreHost): void {
  if (host.interactionParticlePool) return;
  const pool = createInteractionParticlePoolModel();
  const geometry = new THREE.PlaneGeometry(1, 1);
  const texture = createSoftParticleTexture();
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    alphaTest: 0.015,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  material.name = 'Flame Lab bounded interaction particles';
  const mesh = new THREE.InstancedMesh(geometry, material, pool.capacity);
  mesh.name = 'Flame Lab interaction sparks, droplets and embers';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(pool.colors, 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 200;
  host.scene.add(mesh);
  host.interactionParticlePool = pool;
  host.interactionParticleGeometry = geometry;
  host.interactionParticleMaterial = material;
  host.interactionParticleTexture = texture;
  host.interactionParticleMesh = mesh;
  host.interactionParticleMatrix = new THREE.Matrix4();
  host.interactionParticlePosition = new THREE.Vector3();
  host.interactionParticleScale = new THREE.Vector3();
  host.interactionParticleAllocationCount += 1;
  if (host.renderPipeline) host.renderPipeline.needsUpdate = true;
}

export const volumeInteractionOps = {
  getInteractionCapsuleState(this: VolumeEngineCoreHost): VolumeInteractionCapsuleState {
    return capsuleState(this);
  },

  clearInteractionCapsuleBuffer(this: VolumeEngineCoreHost): VolumeInteractionCapsuleState {
    this.interactionWarmupGeneration += 1;
    this.interactionWarmupPromise = null;
    this.interactionWarmupStatus = 'idle';
    volumeInteractionOps.clearInteractionParticlePool.call(this);
    for (const pass of [
      this.interactionResolvePass,
      this.interactionVelocityInjectPass,
      this.interactionVelocityCommitPass,
    ]) {
      try {
        pass?.dispose?.();
      } catch {
        // One already-released node must not skip the remaining resources.
      }
    }
    const attribute = this.interactionCapsuleAttribute;
    if (attribute) {
      try {
        attribute.dispose();
      } catch {
        // Continue teardown if Three.js already released the backend buffer.
      }
      this.interactionCapsuleReleaseCount += 1;
    }
    this.interactionCapsuleAttribute = null;
    this.interactionCapsuleStorage = null;
    this.interactionResolvePass = null;
    this.interactionVelocityInjectPass = null;
    this.interactionVelocityCommitPass = null;
    this.uInteractionCapsuleCount = null;
    this.interactionVelocityPending = false;
    this.interactionStrokeQueue.length = 0;
    this.interactionSustainStroke = null;
    this.interactionSustainParticleAt = 0;
    this.interactionCapsuleCount = 0;
    this.interactionCapsuleDeferredPointCount = 0;
    return capsuleState(this);
  },

  prepareInteractiveMaterials(
    this: VolumeEngineCoreHost,
  ): Promise<VolumeInteractionCapsuleState> {
    if (this.interactionWarmupStatus === 'ready') {
      return Promise.resolve(capsuleState(this));
    }
    if (this.interactionWarmupPromise) return this.interactionWarmupPromise;
    this.interactiveMaterialsEnabled = true;
    this.interactionWarmupStatus = 'warming';
    const generation = ++this.interactionWarmupGeneration;
    const warmup = (async () => {
      try {
        ensureCapsuleBuffer(this);
        if (allowsInteractionParticles(this)) {
          ensureInteractionParticlePool(this);
          const mesh = this.interactionParticleMesh;
          if (mesh) {
            const previousVisible = mesh.visible;
            const previousCount = mesh.count;
            try {
              mesh.visible = true;
              mesh.count = Math.max(1, previousCount);
              await this.renderer.compileAsync(mesh, this.camera, this.scene);
            } finally {
              mesh.visible = previousVisible;
              mesh.count = previousCount;
            }
          }
        }
        if (!this.interactionResolvePass) {
          throw new Error('Les ressources VFX optionnelles sont incomplètes.');
        }
        if (this.disposed || generation !== this.interactionWarmupGeneration) {
          return capsuleState(this);
        }
        // Three r185 creates the compute pipeline before encoding this legal
        // zero-workgroup call. No voxel executes and no dye value is mutated.
        this.renderer.compute(this.interactionResolvePass, 0);
        const extraPasses = [
          this.interactionVelocityInjectPass,
          this.interactionVelocityCommitPass,
          this.combustFuelPass,
        ].filter(Boolean);
        if (extraPasses.length > 0) this.renderer.compute(extraPasses, 0);
        await this.device.queue.onSubmittedWorkDone();
        if (this.disposed || generation !== this.interactionWarmupGeneration) {
          return capsuleState(this);
        }
        this.interactionWarmupStatus = 'ready';
        this.interactionWarmupCount += 1;
      } catch (error) {
        if (generation === this.interactionWarmupGeneration) {
          this.interactionWarmupStatus = 'error';
          this.onStatus?.(
            `Préchauffage des interactions locales indisponible · fallback objet entier : ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      } finally {
        if (generation === this.interactionWarmupGeneration) {
          this.interactionWarmupPromise = null;
        }
      }
      return capsuleState(this);
    })();
    this.interactionWarmupPromise = warmup;
    return warmup;
  },

  clearInteractionParticlePool(this: VolumeEngineCoreHost): VolumeInteractionCapsuleState {
    const pool = this.interactionParticlePool;
    this.interactionParticleMesh?.removeFromParent();
    try {
      this.interactionParticleGeometry?.dispose?.();
      this.interactionParticleMaterial?.dispose?.();
      this.interactionParticleTexture?.dispose?.();
    } catch {
      // Continue teardown if the renderer already released the visual pool.
    }
    if (pool) {
      this.interactionParticleSpawnedCount += pool.spawnedCount;
      this.interactionParticleRecycledCount += pool.recycledCount;
      this.interactionParticleReleaseCount += 1;
    }
    this.interactionParticlePool = null;
    this.interactionParticleGeometry = null;
    this.interactionParticleMaterial = null;
    this.interactionParticleTexture = null;
    this.interactionParticleMesh = null;
    this.interactionParticleMatrix = null;
    this.interactionParticlePosition = null;
    this.interactionParticleScale = null;
    return capsuleState(this);
  },

  resetInteractionParticles(this: VolumeEngineCoreHost): VolumeInteractionCapsuleState {
    if (this.interactionParticlePool) {
      resetInteractionParticlePool(this.interactionParticlePool);
      syncInteractionParticleGeometry(this);
    }
    if (this.floorStain) {
      resetFloorStain(this.floorStain);
      syncFloorStainTexture(this);
    }
    return capsuleState(this);
  },

  updateInteractionParticles(
    this: VolumeEngineCoreHost,
    deltaSeconds: number,
  ): VolumeInteractionCapsuleState {
    if (this.interactionParticlePool?.count) {
      stepInteractionParticlePool(this.interactionParticlePool, deltaSeconds, this.domainBottomY);
      syncInteractionParticleGeometry(this);
    }
    if (this.floorStain && fadeFloorStain(this.floorStain, deltaSeconds)) {
      syncFloorStainTexture(this);
    }
    return capsuleState(this);
  },

  emitInteractionParticles(
    this: VolumeEngineCoreHost,
    stroke: InteractionStrokeV1,
  ): VolumeInteractionCapsuleState {
    try {
      if (!allowsInteractionParticles(this)) {
        return capsuleState(this);
      }
      ensureInteractionParticlePool(this);
      const pool = this.interactionParticlePool;
      if (pool) {
        spawnInteractionStrokeParticles(pool, stroke, {
          qualityRole: this.profile.role,
        });
      }
      syncInteractionParticleGeometry(this);
    } catch (error) {
      this.onStatus?.(
        `Particules d’interaction indisponibles ; le resolve local reste actif : ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      volumeInteractionOps.clearInteractionParticlePool.call(this);
    }
    return capsuleState(this);
  },

  discardInteractionCapsules(this: VolumeEngineCoreHost): VolumeInteractionCapsuleState {
    this.interactionStrokeQueue.length = 0;
    this.interactionSustainStroke = null;
    this.interactionSustainParticleAt = 0;
    this.interactionCapsuleCount = 0;
    this.interactionCapsuleDeferredPointCount = 0;
    this.interactionVelocityPending = false;
    if (this.uInteractionCapsuleCount) this.uInteractionCapsuleCount.value = 0;
    return capsuleState(this);
  },

  consumeInteractionCapsules(this: VolumeEngineCoreHost): VolumeInteractionCapsuleState {
    const hasSustain = Boolean(this.interactionSustainStroke);
    if (this.interactionCapsuleCount <= 0 && !hasSustain) {
      return volumeInteractionOps.discardInteractionCapsules.call(this);
    }
    this.interactionCapsuleDispatchCount += 1;
    if (this.interactionStrokeQueue.length > 0) {
      const consumed = consumeInteractionCapsulePoints(this.interactionStrokeQueue);
      this.interactionCapsuleAppliedPointCount += consumed.consumedPointCount;
      this.interactionStrokeQueue = consumed.queue;
    } else if (hasSustain) {
      this.interactionCapsuleAppliedPointCount += 1;
    }
    if (!hasSustain && this.interactionStrokeQueue.length === 0) {
      return volumeInteractionOps.discardInteractionCapsules.call(this);
    }
    if (!uploadPackedCapsules(this)) {
      return volumeInteractionOps.discardInteractionCapsules.call(this);
    }
    return capsuleState(this);
  },

  releaseInteractionSustain(this: VolumeEngineCoreHost): VolumeInteractionCapsuleState {
    const leftover = this.interactionSustainStroke;
    this.interactionSustainStroke = null;
    this.interactionSustainParticleAt = 0;
    if (leftover && this.interactionStrokeQueue.length === 0) {
      this.interactionStrokeQueue = [{ ...leftover, sustain: false }];
    }
    if (this.interactionStrokeQueue.length === 0) {
      return volumeInteractionOps.discardInteractionCapsules.call(this);
    }
    if (!uploadPackedCapsules(this)) {
      return volumeInteractionOps.discardInteractionCapsules.call(this);
    }
    return capsuleState(this);
  },

  setInteractiveMaterialsEnabled(
    this: VolumeEngineCoreHost,
    enabled: boolean,
  ): VolumeInteractionCapsuleState {
    const next = Boolean(enabled);
    if (this.interactiveMaterialsEnabled === next) return capsuleState(this);
    this.interactiveMaterialsEnabled = next;
    if (!next) return volumeInteractionOps.clearInteractionCapsuleBuffer.call(this);
    return capsuleState(this);
  },

  queueInteractionStroke(
    this: VolumeEngineCoreHost,
    stroke: InteractionStrokeV1,
  ): VolumeInteractionCapsuleState & { outcome: QueueInteractionStrokeOutcome } {
    if (!this.interactiveMaterialsEnabled) {
      return { ...capsuleState(this), outcome: 'disabled' };
    }
    if (
      !stroke
      || stroke.schemaVersion !== 1
      || !Array.isArray(stroke.points)
      || stroke.points.length === 0
    ) {
      return { ...capsuleState(this), outcome: 'rejected-invalid' };
    }
    if (stroke.targetEmitterId && !this.emitters.has(stroke.targetEmitterId)) {
      return { ...capsuleState(this), outcome: 'rejected-target' };
    }
    const lastPoint = stroke.points[stroke.points.length - 1];
    if (!lastPoint) {
      return { ...capsuleState(this), outcome: 'rejected-invalid' };
    }
    const sustain = stroke.sustain === true;
    const replacingSustain = sustain && Boolean(this.interactionSustainStroke);
    let outcome: QueueInteractionStrokeOutcome = 'enqueued';
    if (sustain) {
      this.interactionSustainStroke = {
        ...stroke,
        points: [lastPoint],
        sustain: true,
      };
      outcome = replacingSustain ? 'coalesced' : 'enqueued';
    } else {
      const queued = enqueueInteractionStroke(this.interactionStrokeQueue, stroke);
      if (queued.outcome === 'rejected-capacity') {
        return { ...capsuleState(this), outcome: queued.outcome };
      }
      this.interactionStrokeQueue = queued.queue;
      outcome = queued.outcome;
    }
    const packed = packInteractionCapsules(activeInteractionStrokes(this));
    if (packed.count === 0) {
      return { ...capsuleState(this), outcome: 'rejected-invalid' };
    }
    try {
      ensureCapsuleBuffer(this);
    } catch (error) {
      this.onStatus?.(
        `Interactions locales indisponibles · fallback objet entier : ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      this.interactiveMaterialsEnabled = false;
      volumeInteractionOps.clearInteractionCapsuleBuffer.call(this);
      return { ...capsuleState(this), outcome: 'rejected-runtime' };
    }
    if (!uploadPackedCapsules(this)) {
      return { ...capsuleState(this), outcome: 'rejected-invalid' };
    }
    if (
      stroke.kind === 'liquid-fuel'
      || stroke.kind === 'flamethrower'
      || stroke.kind === 'ignition'
    ) {
      this.fuelReactionActive = true;
    }
    depositQueuedFloorStain(this, stroke);
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    const spawnInterval = stroke.kind === 'flamethrower' ? 55 : 90;
    if (!replacingSustain || now - (this.interactionSustainParticleAt || 0) >= spawnInterval) {
      volumeInteractionOps.emitInteractionParticles.call(this, stroke);
      if (sustain) this.interactionSustainParticleAt = now;
    }
    return { ...capsuleState(this), outcome };
  },

  pickInteractionTarget(
    this: VolumeEngineCoreHost,
    clientX: number,
    clientY: number,
  ): VolumeInteractionHit | null {
    if (this.disposed || !this.canvas || !this.camera) return null;
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    const bounds = this.canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return null;

    this.interactionPointerNdc.set(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      -((clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    this.interactionRaycaster.setFromCamera(this.interactionPointerNdc, this.camera);
    const ray = this.interactionRaycaster.ray;
    const direction = this.interactionPickDirection.copy(ray.direction).normalize();
    const origin: readonly [number, number, number] = [
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
    ];
    const simulationTime = Math.max(0, Number(this.simulationTime) || 0);

    const targets = this.interactionPickTargets;
    const seen = this.interactionPickSeen;
    const owners = this.interactionPickOwnerByObject;
    targets.length = 0;
    seen.clear();
    owners.clear();
    for (const emitterId of this.emitterOrder) {
      const record = this.emitters.get(emitterId);
      if (!record?.root?.visible) continue;
      for (const primitive of record.catalog?.primitives ?? []) {
        const mesh = primitive.mesh;
        if (!mesh?.isMesh || !mesh.visible || seen.has(mesh)) continue;
        seen.add(mesh);
        owners.set(mesh, emitterId);
        targets.push(mesh);
      }
    }

    let meshHit: VolumeInteractionHit | null = null;
    if (targets.length > 0) {
      const intersections = this.interactionPickIntersections;
      intersections.length = 0;
      this.interactionRaycaster.intersectObjects(targets, false, intersections);
      for (const intersection of intersections) {
        const emitterId = owners.get(intersection.object);
        if (!emitterId || !this.emitters.has(emitterId)) continue;
        const normal = this.interactionPickNormal.set(0, 1, 0);
        if (intersection.face?.normal) {
          normal.copy(intersection.face.normal).transformDirection(intersection.object.matrixWorld);
        }
        meshHit = {
          emitterId,
          point: [intersection.point.x, intersection.point.y, intersection.point.z],
          normal: [normal.x, normal.y, normal.z],
          direction: [direction.x, direction.y, direction.z],
          origin,
          simulationTime,
          surface: 'emitter',
        };
        break;
      }
    }

    if (
      !this.domainMinimum
      || !this.domainMaximum
      || !this.interactionPickBox
      || !this.interactionPickPlane
      || !this.interactionPickPoint
      || !this.interactionPickBoxPoint
      || !this.interactionPickUp
    ) {
      return meshHit;
    }

    this.interactionPickBox.set(this.domainMinimum, this.domainMaximum);
    this.interactionPickPlane.set(this.interactionPickUp, -this.domainBottomY);
    const floorPoint = ray.intersectPlane(this.interactionPickPlane, this.interactionPickPoint);
    const floorInside = Boolean(
      floorPoint
      && floorPoint.x >= this.domainMinimum.x
      && floorPoint.x <= this.domainMaximum.x
      && floorPoint.z >= this.domainMinimum.z
      && floorPoint.z <= this.domainMaximum.z
      && floorPoint.distanceTo(ray.origin) > 0,
    );
    const boxPoint = ray.intersectBox(this.interactionPickBox, this.interactionPickBoxPoint);

    if (meshHit) {
      const meshDistance = Math.hypot(
        meshHit.point[0] - origin[0],
        meshHit.point[1] - origin[1],
        meshHit.point[2] - origin[2],
      );
      const floorDistance = floorInside && floorPoint
        ? floorPoint.distanceTo(ray.origin)
        : Infinity;
      if (meshDistance <= floorDistance + 0.02) return meshHit;
    }

    if (floorInside && floorPoint) {
      return {
        point: [floorPoint.x, floorPoint.y, floorPoint.z],
        normal: [0, 1, 0],
        direction: [direction.x, direction.y, direction.z],
        origin,
        simulationTime,
        surface: 'floor',
      };
    }

    if (boxPoint) {
      return {
        point: [boxPoint.x, boxPoint.y, boxPoint.z],
        normal: [0, 1, 0],
        direction: [direction.x, direction.y, direction.z],
        origin,
        simulationTime,
        surface: 'volume',
      };
    }

    return meshHit;
  },
};

export function attachVolumeInteractionOps(
  target: { prototype: Record<string, unknown> },
): void {
  Object.assign(target.prototype, volumeInteractionOps);
}
