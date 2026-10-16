/** Experimental transient field. No scene key, fuel dependency or per-frame readback. */
import { Fn, If, cross, dot, float, floor, instanceIndex, ivec3, max, mix, texture3D, textureStore, uniform, vec3, vec4 } from 'three/tsl';
import type { TslNode } from './volumeEngineHost';
import type { FlameOutputGains } from '../flameField';
import { createFlameDomainResources, createFlameDomainPasses, flameBoxContains } from './volumeFlameDomainOps';
import type { FlameDomainHost } from './volumeFlameDomainOps';
import { createFlameOpticalUniforms } from './volumeFlameOpticalOps';

export interface FlameRuntimeOptions extends FlameOutputGains {
  enabled: boolean;
  lifespanSeconds: number;
  shreddingPerSecond: number;
  activeBox: boolean;
}
export const FLAME_RUNTIME_DEFAULTS: Readonly<FlameRuntimeOptions> = Object.freeze({
  enabled: false, lifespanSeconds: 1, shreddingPerSecond: 0, activeBox: false,
  smokePerSecond: 0, heatTarget: 0, heatStrengthPerSecond: 0, expansionPerSecond: 0,
});

export interface FlameGpuHost {
  cellCount: number; gridX: number; gridY: number; gridZ: number;
  flameA: TslNode; flameB: TslNode; flameSource: TslNode;
  velocityA: TslNode; velocityB: TslNode; dyeA: TslNode; dyeB: TslNode;
  uDt: TslNode; uVolumeWorldSize: TslNode; uCollisionsEnabled: TslNode;
  getVoxelCoord(index: TslNode): TslNode;
  coordToUVW(coord: TslNode): TslNode;
  flameOptions: FlameRuntimeOptions;
  uFlameEnabled: TslNode; uFlameLifespan: TslNode;
  uFlameSmoke: TslNode; uFlameHeatTarget: TslNode; uFlameHeatStrength: TslNode;
  uFlameExpansion: TslNode;
  uFlameShredding: TslNode;
  uFlameViewRange: TslNode; uVorticityViewRange: TslNode;
  flameShredPass: TslNode; flameShredCommitPass: TslNode;
  pressureB: TslNode; divergence: TslNode;
  flameExpansionPass: TslNode; flameExpansionCommitPass: TslNode;
  clearFlamePass: TslNode; advectFlamePass: TslNode;
  finalizeFlamePass: TslNode; flameOutputsPass: TslNode; flameOutputsFinalizePass: TslNode;
  flamePostEmissionFusionEnabled: boolean;
  flameBoundsFusionEnabled: boolean;
}

/** A positive target requires div(u*) - target on the existing Poisson RHS. */
export function createFlameExpansionPasses(host: FlameGpuHost, fluidAt: (coord: TslNode) => TslNode): void {
  host.flameExpansionPass = Fn(() => {
    const coord = host.getVoxelCoord(instanceIndex);
    // These are the preceding step's pre-depletion outputs. B/source are not
    // overwritten until transport after projection, so causality is explicit.
    const present = max(loadFlameTexel(host.flameB, coord).r, loadFlameTexel(host.flameSource, coord).r).clamp(0, 1);
    const rhs = loadFlameTexel(host.divergence, coord).r.toVar();
    If(fluidAt(coord).greaterThan(0.001), () => rhs.subAssign(host.uFlameExpansion.mul(present)));
    // Raw-RHS scratch is dead after finalize; Jacobi overwrites it next.
    textureStore(host.pressureB, coord, vec4(rhs, 0, 0, 0)).toWriteOnly();
  })().compute(host.cellCount).setName('volume/flame-expansion-rhs');
  host.flameExpansionCommitPass = Fn(() => {
    const coord = host.getVoxelCoord(instanceIndex);
    textureStore(host.divergence, coord, loadFlameTexel(host.pressureB, coord)).toWriteOnly();
  })().compute(host.cellCount).setName('volume/flame-expansion-commit');
}

export function loadFlameTexel(field: TslNode, coord: TslNode): TslNode {
  return texture3D(field).load(coord).level(float(0));
}

/** r32float is not filterable in core WebGPU: eight explicit texel loads. */
export function sampleFlameTrilinear(host: Pick<FlameGpuHost, 'gridX' | 'gridY' | 'gridZ'>, field: TslNode, uvw: TslNode): TslNode {
  const grid = vec3(host.gridX, host.gridY, host.gridZ);
  const p = uvw.mul(grid).sub(0.5).clamp(vec3(0), grid.sub(1));
  const base = floor(p);
  const weight = p.sub(base);
  const load = (x: number, y: number, z: number) => loadFlameTexel(field, ivec3(base.add(vec3(x, y, z)).min(grid.sub(1)))).r;
  return mix(
    mix(mix(load(0, 0, 0), load(1, 0, 0), weight.x), mix(load(0, 1, 0), load(1, 1, 0), weight.x), weight.y),
    mix(mix(load(0, 0, 1), load(1, 0, 1), weight.x), mix(load(0, 1, 1), load(1, 1, 1), weight.x), weight.y),
    weight.z,
  ).clamp(0, 1);
}

export function createFlameUniforms(host: FlameGpuHost): void {
  createFlameOpticalUniforms(host);
  createFlameDomainResources(host as FlameDomainHost);
  host.flameOptions = { ...FLAME_RUNTIME_DEFAULTS };
  host.flamePostEmissionFusionEnabled = false;
  host.flameBoundsFusionEnabled = false;
  host.uFlameEnabled = uniform(0);
  host.uFlameLifespan = uniform(1);
  host.uFlameSmoke = uniform(0);
  host.uFlameHeatTarget = uniform(0);
  host.uFlameHeatStrength = uniform(0);
  host.uFlameExpansion = uniform(0);
  host.uFlameShredding = uniform(0);
  host.uFlameViewRange = uniform(1);
  host.uVorticityViewRange = uniform(20);
}

export function setTransientFlameOptions(host: FlameGpuHost, options: Partial<FlameRuntimeOptions>): FlameRuntimeOptions {
  const next = { ...host.flameOptions, ...options };
  // GPU operating envelope, distinct from the unbounded double-precision CPU oracle.
  const bounded = (value: number, ceiling = 10000) => Number.isFinite(value) ? Math.min(ceiling, Math.max(0, value)) : 0;
  next.enabled = next.enabled === true;
  next.activeBox = next.activeBox === true;
  next.lifespanSeconds = bounded(next.lifespanSeconds, 3600);
  next.smokePerSecond = bounded(next.smokePerSecond);
  next.heatTarget = bounded(next.heatTarget, 12);
  next.heatStrengthPerSecond = bounded(next.heatStrengthPerSecond);
  next.expansionPerSecond = bounded(next.expansionPerSecond);
  next.shreddingPerSecond = bounded(next.shreddingPerSecond);
  host.flameOptions = next;
  host.uFlameEnabled.value = next.enabled ? 1 : 0;
  (host as FlameDomainHost).uFlameActiveBox.value = next.activeBox ? 1 : 0;
  host.uFlameLifespan.value = next.lifespanSeconds;
  host.uFlameSmoke.value = next.smokePerSecond;
  host.uFlameHeatTarget.value = next.heatTarget;
  host.uFlameHeatStrength.value = next.heatStrengthPerSecond;
  host.uFlameExpansion.value = next.expansionPerSecond;
  host.uFlameShredding.value = next.shreddingPerSecond;
  return { ...next };
}

export function createFlamePasses(host: FlameGpuHost, sampleSolid: (uvw: TslNode) => TslNode): void {
  createFlameDomainPasses(host as FlameDomainHost);
  host.flameShredPass = Fn(() => {
    const coord = host.getVoxelCoord(instanceIndex);
    const signed: TslNode = ivec3(coord);
    const grid: TslNode = ivec3(host.gridX, host.gridY, host.gridZ);
    const sample = (offset: TslNode) => loadFlameTexel(host.flameA, signed.add(offset).clamp(ivec3(0), grid.sub(1))).r;
    const cell = host.uVolumeWorldSize.div(vec3(host.gridX, host.gridY, host.gridZ));
    const gradient = vec3(
      sample(ivec3(1, 0, 0)).sub(sample(ivec3(-1, 0, 0))),
      sample(ivec3(0, 1, 0)).sub(sample(ivec3(0, -1, 0))),
      sample(ivec3(0, 0, 1)).sub(sample(ivec3(0, 0, -1))),
    ).div(cell.mul(2));
    const speed = loadFlameTexel(host.velocityB, coord);
    const rotated = speed.xyz.toVar();
    If(gradient.length().greaterThan(1e-8), () => {
      const axis = gradient.div(max(gradient.length(), 1e-8));
      const angle = host.uFlameShredding.mul(loadFlameTexel(host.flameA, coord).r.clamp(0, 1)).mul(host.uDt);
      const cosine = angle.cos(), sine = angle.sin();
      rotated.assign(speed.xyz.mul(cosine).add(cross(axis, speed.xyz).mul(sine))
        .add(axis.mul(dot(axis, speed.xyz)).mul(float(1).sub(cosine))));
    });
    textureStore(host.velocityA, coord, vec4(rotated, speed.w)).toWriteOnly();
  })().compute(host.cellCount).setName('volume/shred-flame');
  host.flameShredCommitPass = Fn(() => {
    const coord = host.getVoxelCoord(instanceIndex);
    textureStore(host.velocityB, coord, loadFlameTexel(host.velocityA, coord)).toWriteOnly();
  })().compute(host.cellCount).setName('volume/shred-flame-commit');
  host.clearFlamePass = Fn(() => {
    const coord = host.getVoxelCoord(instanceIndex);
    textureStore(host.flameA, coord, vec4(0)).toWriteOnly();
    textureStore(host.flameB, coord, vec4(0)).toWriteOnly();
    textureStore(host.flameSource, coord, vec4(0)).toWriteOnly();
    If(instanceIndex.equal(0), () => {
      const bounds = (host as FlameDomainHost).flameBoundsActive.element(0);
      for (const [axis, dimension] of [['X',host.gridX],['Y',host.gridY],['Z',host.gridZ]]) {
        bounds.get('min'+axis).assign(0); bounds.get('max'+axis).assign(dimension);
      }
      bounds.get('hold').assign(0);
    });
  })().compute(host.cellCount).setName('volume/clear-flame');

  host.advectFlamePass = Fn(() => {
    const coord = host.getVoxelCoord(instanceIndex);
    const uvw = host.coordToUVW(coord);
    const transported = float(0).toVar();
    If(flameBoxContains(host as FlameDomainHost, coord), () => {
      const velocity = texture3D(host.velocityA, uvw, 0).xyz;
      const previous = uvw.sub(velocity.div(host.uVolumeWorldSize).mul(host.uDt)).clamp(0, 1);
      const fluid = float(1).sub(sampleSolid(uvw).a.mul(host.uCollisionsEnabled));
      const previousFluid = float(1).sub(sampleSolid(previous).a.mul(host.uCollisionsEnabled));
      transported.assign(sampleFlameTrilinear(host, host.flameA, previous).mul(fluid).mul(previousFluid));
    });
    textureStore(host.flameB, coord, vec4(transported, 0, 0, 0)).toWriteOnly();
    // No resolve this step means no source; no stale injection can survive.
    textureStore(host.flameSource, coord, vec4(0)).toWriteOnly();
  })().compute(host.cellCount).setName('volume/advect-flame');

  host.finalizeFlamePass = Fn(() => {
    const coord = host.getVoxelCoord(instanceIndex);
    const present = max(loadFlameTexel(host.flameB, coord).r, loadFlameTexel(host.flameSource, coord).r).clamp(0, 1);
    const aged = present.toVar();
    If(host.uFlameLifespan.greaterThan(0), () => {
      aged.assign(present.sub(host.uDt.div(max(host.uFlameLifespan, 1e-8))).max(0));
    });
    textureStore(host.flameA, coord, vec4(aged, 0, 0, 0)).toWriteOnly();
  })().compute(host.cellCount).setName('volume/finalize-flame');

  const outputsPass = (finalize: boolean) => Fn(() => {
    const coord = host.getVoxelCoord(instanceIndex);
    const present = max(loadFlameTexel(host.flameB, coord).r, loadFlameTexel(host.flameSource, coord).r).clamp(0, 1);
    const dye = loadFlameTexel(host.dyeA, coord);
    // Half float saturation protects storage; age and fuel are copied unchanged.
    const density = dye.r.add(present.mul(float(1).sub(present)).mul(4).mul(host.uFlameSmoke).mul(host.uDt)).clamp(0, 65504);
    const target = host.uFlameHeatTarget.mul(present).min(12);
    const alpha = float(1).sub(host.uFlameHeatStrength.mul(host.uDt).negate().exp());
    const temperature = dye.g.add(max(target.sub(dye.g), 0).mul(alpha)).clamp(0, 12);
    textureStore(host.dyeB, coord, vec4(density, temperature, dye.b, dye.a)).toWriteOnly();
    // Separate writable textures: dyeA remains sampled, dyeB/flameA are stores.
    // Keep the dye commit separate, preserving the same RGBA16F quantization.
    if (finalize) {
      const aged = present.toVar();
      If(host.uFlameLifespan.greaterThan(0), () => {
        aged.assign(present.sub(host.uDt.div(max(host.uFlameLifespan, 1e-8))).max(0));
      });
      textureStore(host.flameA, coord, vec4(aged, 0, 0, 0)).toWriteOnly();
    }
  })().compute(host.cellCount).setName(finalize ? 'volume/flame-outputs-finalize' : 'volume/flame-outputs');
  host.flameOutputsPass = outputsPass(false);
  host.flameOutputsFinalizePass = outputsPass(true);
}
