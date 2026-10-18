/** Opt-in world-space RGB reconstruction. The historical emission law remains canonical. */
import * as THREE from 'three/webgpu';
import { Fn, If, float, floatBitsToUint, instanceIndex, texture3D, textureStore, uint, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { TslNode } from './volumeEngineHost';

export const EMISSION_RECONSTRUCTION_METHOD = 'world-emission-linear-half-hdr-fallback-v1';
interface Material {
  flameSampleNode: TslNode;
  scatteringEmissiveNode: TslNode;
  flameReconstructedEmissionNode?: TslNode;
  customProgramCacheKey(): string;
  needsUpdate: boolean;
}
interface Host {
  renderer: THREE.WebGPURenderer;
  volumeMaterial: Material | null;
  controlsSnapshot: { emissionReconstruction?: boolean };
  gridX: number; gridY: number; gridZ: number;
  uVolumeWorldSize: TslNode; uVolumeCenter: TslNode;
  uEmptySpaceDensityEmissive: TslNode; uFlameOpticalActive: TslNode;
  getVoxelCoord(index: TslNode): TslNode;
  coordToUVW(coord: TslNode): TslNode;
  emissionReconstructionCache?: Cache;
  disposed?: boolean;
}
interface Cache {
  texture: THREE.Storage3DTexture; pass: TslNode; reconstructed: TslNode;
  material: Material; originalKey: () => string; hadOwnKey: boolean;
  ready: TslNode; enabled: boolean; updates: number; disposed: boolean; bytes: number;
}
function createCache(host: Host): Cache {
  const material = host.volumeMaterial!;
  const original = material.scatteringEmissiveNode;
  const texture = new THREE.Storage3DTexture(host.gridX, host.gridY, host.gridZ);
  texture.name = EMISSION_RECONSTRUCTION_METHOD;
  texture.format = THREE.RGBAFormat; texture.type = THREE.HalfFloatType;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  const ready = uniform(0), sampler = texture3D(texture);
  const nonFinite = (n: TslNode) => { const bits: TslNode = floatBitsToUint(n); return bits.bitAnd(uint(0x7f800000)).equal(uint(0x7f800000)); };
  const pass = Fn(() => {
    const coord = host.getVoxelCoord(instanceIndex), uvw = host.coordToUVW(coord);
    const world = uvw.sub(.5).mul(host.uVolumeWorldSize).add(host.uVolumeCenter);
    const rgb: TslNode = original({ positionRay: world,
      volumeSample: material.flameSampleNode({ positionRay: world }), flameOpticalSample: vec2(1, 0) });
    const invalid = nonFinite(rgb.x).or(nonFinite(rgb.y)).or(nonFinite(rgb.z))
      .or(rgb.abs().x.greaterThan(65504)).or(rgb.abs().y.greaterThan(65504)).or(rgb.abs().z.greaterThan(65504));
    // Alpha is a validity flag, never an opacity. Avoid half-float overflow;
    // any invalid contribution in the filtered stencil invokes the original law.
    const stored = vec4(rgb, 0).toVar();
    If(invalid, () => { stored.assign(vec4(0, 0, 0, 1)); });
    textureStore(texture, coord, stored).toWriteOnly();
  })().compute(host.gridX * host.gridY * host.gridZ).setName('volume/world-emission-reconstruction');
  const reconstructed = Fn(({ positionRay, volumeSample, flameOpticalSample }: {
    positionRay: TslNode; volumeSample: TslNode; flameOpticalSample: TslNode;
  }) => {
    const result = vec3(0).toVar();
    // Rebuild a plain object; forwarding a pinned TSL parameter proxy can be
    // mistaken for positional arguments. Optical lifetime mode keeps its law.
    const historical = () => original({ positionRay, volumeSample, flameOpticalSample });
    If(ready.lessThan(.5).or(host.uFlameOpticalActive.greaterThan(.5)), () => {
      result.assign(historical());
    }).Else(() => {
      If(volumeSample.x.add(volumeSample.y).add(volumeSample.w).greaterThan(host.uEmptySpaceDensityEmissive), () => {
        // Warp/noise already evaluated at world-space centres; do not warp twice.
        const uvw = positionRay.sub(host.uVolumeCenter).div(host.uVolumeWorldSize).add(.5).clamp(0, 1);
        const sample = sampler.sample(uvw).level(float(0)).toVar();
        If(sample.a.greaterThan(0), () => { result.assign(historical()); })
          .Else(() => { result.assign(sample.rgb); });
      });
    });
    return result;
  });
  return { texture, pass, reconstructed, material, ready, originalKey: material.customProgramCacheKey,
    hadOwnKey: Object.hasOwn(material, 'customProgramCacheKey'), enabled: false, updates: 0, disposed: false,
    bytes: host.gridX * host.gridY * host.gridZ * 8 };
}

/** Called once before each explicit pipeline render, including still/bake/SDK. No readback. */
export function prepareEmissionReconstruction(host: Host): void {
  if (host.disposed || !host.volumeMaterial) return;
  const enabled = host.controlsSnapshot.emissionReconstruction === true;
  if (!enabled && !host.emissionReconstructionCache) return;
  const cache = host.emissionReconstructionCache ?? (host.emissionReconstructionCache = createCache(host));
  if (cache.disposed) return;
  if (cache.material !== host.volumeMaterial) throw new Error('Matériau de reconstruction remplacé sans destruction.');
  if (cache.enabled !== enabled) {
    cache.enabled = enabled; cache.ready.value = 0;
    cache.material.flameReconstructedEmissionNode = enabled ? cache.reconstructed : undefined;
    if (enabled) cache.material.customProgramCacheKey = function () {
      return cache.originalKey.call(this) + ':' + EMISSION_RECONSTRUCTION_METHOD;
    };
    else if (cache.hadOwnKey) cache.material.customProgramCacheKey = cache.originalKey;
    else delete (cache.material as Partial<Material>).customProgramCacheKey;
    cache.material.needsUpdate = true;
  }
  if (!enabled || host.uFlameOpticalActive.value > .5) { cache.ready.value = 0; return; }
  // Recompute at every render: covers field restore, reset, time, palette,
  // domain and velocity changes without a brittle partial invalidation key.
  cache.ready.value = 0;
  host.renderer.compute(cache.pass);
  cache.ready.value = 1; cache.updates++;
}
export function invalidateEmissionReconstruction(host: Host): void {
  if (host.emissionReconstructionCache) host.emissionReconstructionCache.ready.value = 0;
}
export function disposeEmissionReconstruction(host: Host): void {
  const cache = host.emissionReconstructionCache;
  if (!cache || cache.disposed) return;
  cache.disposed = true; cache.ready.value = 0;
  cache.material.flameReconstructedEmissionNode = undefined;
  if (cache.hadOwnKey) cache.material.customProgramCacheKey = cache.originalKey;
  else delete (cache.material as Partial<Material>).customProgramCacheKey;
  cache.pass.dispose(); cache.texture.dispose();
}
export function emissionReconstructionStatus(host: Host) {
  const cache = host.emissionReconstructionCache;
  return { method: EMISSION_RECONSTRUCTION_METHOD, requested: host.controlsSnapshot.emissionReconstruction === true,
    active: cache?.ready.value === 1, updates: cache?.updates ?? 0,
    ownedBytes: cache && !cache.disposed ? cache.bytes : 0, disposed: cache?.disposed ?? false,
    opticalFallback: host.uFlameOpticalActive.value > .5, perFrameReadback: false };
}
