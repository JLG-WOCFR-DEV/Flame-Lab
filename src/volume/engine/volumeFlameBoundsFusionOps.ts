/** R4a: collect the same whole-field bounds while dye advection is already running. */
import { Fn, If, atomicMax, atomicMin, floatBitsToUint, instanceIndex, invocationLocalIndex, uint, vec3, workgroupArray, workgroupBarrier } from 'three/tsl';
import type { TslNode } from './volumeEngineHost';
import type { FlameDomainHost } from './volumeFlameDomainOps';
import { loadFlameTexel } from './volumeFlameOps';

export const FLAME_BOUNDS_FUSION_METHOD = 'dye-advection-current-field-bounds-workgroup-v1' as const;

/**
 * Reads the current A fields, exactly as the separate reduction does. Never
 * follows visible flame alone and never truncates pressure or velocity work.
 * The three explicit center loads preserve storage quantization, even when
 * the advection body uses filtered samples at normalized coordinates.
 */
export function createFlameBoundsDyePass(host: FlameDomainHost, advectDye: (coord: TslNode) => void): TslNode {
  const grid = vec3(host.gridX, host.gridY, host.gridZ);
  const groupLow: TslNode = workgroupArray('vec3', 64);
  const groupHigh: TslNode = workgroupArray('vec3', 64);
  const groupPadding: TslNode = workgroupArray('vec3', 64);
  const nonFinite = (value: TslNode): TslNode => {
    const bits: TslNode = floatBitsToUint(value);
    return bits.bitAnd(uint(0x7f800000)).equal(uint(0x7f800000));
  };
  return Fn(() => {
    const lane: TslNode = invocationLocalIndex;
    const low: TslNode = grid.toVar();
    const high: TslNode = vec3(-1).toVar();
    const padding: TslNode = vec3(0).toVar();
    // Pad the dispatch, not the textures: every lane reaches every barrier.
    If(instanceIndex.lessThan(uint(host.cellCount)), () => {
      const coord = host.getVoxelCoord(instanceIndex);
      advectDye(coord);
      const flame = loadFlameTexel(host.flameA, coord).r;
      const density = loadFlameTexel(host.dyeA, coord).r;
      const velocity = loadFlameTexel(host.velocityA, coord).xyz;
      If(flame.greaterThan(0).or(density.greaterThan(0)), () => {
        low.assign(vec3(coord)); high.assign(vec3(coord));
      });
      padding.assign(velocity.abs().mul(host.uDt).div(host.uVolumeWorldSize.div(grid)).ceil().min(grid));
      If(nonFinite(flame).or(nonFinite(density)).or(nonFinite(velocity.x))
        .or(nonFinite(velocity.y)).or(nonFinite(velocity.z)), () => {
        low.assign(vec3(0)); high.assign(grid.sub(1)); padding.assign(grid);
      });
    });
    groupLow.element(lane).assign(low);
    groupHigh.element(lane).assign(high);
    groupPadding.element(lane).assign(padding);
    workgroupBarrier();
    for (const stride of [32, 16, 8, 4, 2, 1]) {
      If(lane.lessThan(uint(stride)), () => {
        const other = lane.add(uint(stride));
        groupLow.element(lane).assign(groupLow.element(lane).min(groupLow.element(other)));
        groupHigh.element(lane).assign(groupHigh.element(lane).max(groupHigh.element(other)));
        groupPadding.element(lane).assign(groupPadding.element(lane).max(groupPadding.element(other)));
      });
      workgroupBarrier();
    }
    If(lane.equal(uint(0)), () => {
      const raw = host.flameBoundsRaw.element(0);
      const found = groupHigh.element(uint(0)).x.greaterThanEqual(0);
      for (const [axis, component] of [['X', 'x'], ['Y', 'y'], ['Z', 'z']]) {
        const pad = groupPadding.element(uint(0))[component];
        If(pad.greaterThan(0), () => atomicMax(raw.get('pad' + axis), uint(pad)));
        If(found, () => {
          atomicMin(raw.get('min' + axis), uint(groupLow.element(uint(0))[component]));
          atomicMax(raw.get('max' + axis), uint(groupHigh.element(uint(0))[component]));
        });
      }
      If(found, () => atomicMax(raw.get('found'), uint(1)));
    });
  })().compute(Math.ceil(host.cellCount / 64) * 64, [64]).setName('volume/advect-dye-flame-bounds');
}
