/** Dense allocation, GPU active box for expensive flame interpolation only. */
import { Fn, If, atomicLoad, atomicMax, atomicMin, atomicStore, float, floatBitsToUint, instanceIndex, instancedArray, int, invocationLocalIndex, ivec3, struct, texture3D, uint, uniform, vec3, workgroupArray, workgroupBarrier } from 'three/tsl';
import type { FlameGpuHost } from './volumeFlameOps';
import { loadFlameTexel } from './volumeFlameOps';
import type { TslNode } from './volumeEngineHost';

import { FLAME_BOX_HOLD_STEPS, FLAME_BOX_PADDING_CELLS } from '../flameActiveBox';
export interface FlameDomainHost extends FlameGpuHost {
  uFlameActiveBox: TslNode;
  flameBoundsRaw: TslNode; flameBoundsActive: TslNode;
  clearFlameBoundsPass: TslNode; resetFlameBoundsPass: TslNode;
  reduceFlameBoundsPass: TslNode; finalizeFlameBoundsPass: TslNode;
}

export function createFlameDomainResources(host: FlameDomainHost): void {
  const raw = struct(Object.fromEntries(['minX','minY','minZ','maxX','maxY','maxZ','padX','padY','padZ','found']
    .map(key=>[key,{type:'uint',atomic:true}])));
  const active = struct({minX:'uint',minY:'uint',minZ:'uint',maxX:'uint',maxY:'uint',maxZ:'uint',hold:'uint'});
  // r185 emits a single struct for count=1; count=2 keeps array element access.
  host.flameBoundsRaw = instancedArray(2,raw as TslNode);
  host.flameBoundsActive = instancedArray(2,active as TslNode);
  host.uFlameActiveBox = uniform(0);
}

export function flameBoxContains(host: FlameDomainHost, coord: TslNode): TslNode {
  const b = host.flameBoundsActive.element(0);
  return host.uFlameActiveBox.lessThan(0.5).or(
    coord.x.greaterThanEqual(b.get('minX')).and(coord.x.lessThan(b.get('maxX')))
      .and(coord.y.greaterThanEqual(b.get('minY'))).and(coord.y.lessThan(b.get('maxY')))
      .and(coord.z.greaterThanEqual(b.get('minZ'))).and(coord.z.lessThan(b.get('maxZ'))),
  );
}

export function createFlameDomainPasses(host: FlameDomainHost): void {
  const readAtomic = (node: TslNode): TslNode => atomicLoad(node);
  // Bit-level test survives the Metal fast-math simplification of x != x.
  const nonFinite = (node: TslNode): TslNode => {
    const bits: TslNode = floatBitsToUint(node);
    return bits.bitAnd(uint(0x7f800000)).equal(uint(0x7f800000));
  };
  const dims=[host.gridX,host.gridY,host.gridZ], axes=['X','Y','Z'];
  const grid = vec3(dims[0],dims[1],dims[2]);
  host.clearFlameBoundsPass=Fn(()=>{
    const b=host.flameBoundsRaw.element(0);
    for(let k=0;k<3;k++) {
      atomicStore(b.get('min'+axes[k]),uint(dims[k]));
      atomicStore(b.get('max'+axes[k]),uint(0));
      atomicStore(b.get('pad'+axes[k]),uint(0));
    }
    atomicStore(b.get('found'),uint(0));
  })().compute(1).setName('volume/flame-box-clear');
  host.resetFlameBoundsPass=Fn(()=>{
    const b=host.flameBoundsActive.element(0);
    for(let k=0;k<3;k++) {b.get('min'+axes[k]).assign(uint(0));b.get('max'+axes[k]).assign(uint(dims[k]));}
    b.get('hold').assign(uint(0));
  })().compute(1).setName('volume/flame-box-reset');

  const tileGrid=dims.map(d=>Math.ceil(d/8)), tileCount=tileGrid.reduce((a,b)=>a*b,1);
  const groupLow: TslNode=workgroupArray('vec3',64);
  const groupHigh: TslNode=workgroupArray('vec3',64);
  const groupPadding: TslNode=workgroupArray('vec3',64);
  host.reduceFlameBoundsPass=Fn(()=>{
    const index=int(instanceIndex.div(uint(64)));
    const lane: TslNode=invocationLocalIndex;
    const origin=ivec3(index.mod(tileGrid[0]),index.div(tileGrid[0]).mod(tileGrid[1]),index.div(tileGrid[0]*tileGrid[1])).mul(8);
    const low: TslNode=grid.toVar(),high: TslNode=vec3(-1).toVar(),padding: TslNode=vec3(0).toVar();
    const cellSize=host.uVolumeWorldSize.div(grid);
    // One workgroup per 8³ block: each lane loads eight texels, then six
    // reduction rounds merge 64 lanes. Edge lanes reach every barrier.
    for(let slice=0;slice<8;slice++) {
      const i: TslNode=int(lane).add(slice*64);
      const coord: TslNode=origin.add(ivec3(i.mod(8),i.div(8).mod(8),i.div(64)));
      If(coord.x.lessThan(dims[0]).and(coord.y.lessThan(dims[1])).and(coord.z.lessThan(dims[2])),()=>{
        const f=loadFlameTexel(host.flameA,coord).r,d=loadFlameTexel(host.dyeA,coord).r;
        If(f.greaterThan(0).or(d.greaterThan(0)),()=>{low.assign(low.min(vec3(coord)));high.assign(high.max(vec3(coord)));});
        const v: TslNode=texture3D(host.velocityA).load(coord).level(float(0)).xyz;
        // Bound destination displacement by the global projected velocity,
        // rounded outward. Clamping to grid extent is already a full-domain margin.
        padding.assign(padding.max(v.abs().mul(host.uDt).div(cellSize).ceil().min(grid)));
        If(nonFinite(f).or(nonFinite(d)).or(nonFinite(v.x)).or(nonFinite(v.y)).or(nonFinite(v.z)),()=>{
          low.assign(vec3(0));high.assign(grid.sub(1));padding.assign(grid);
        });
      });
    }
    groupLow.element(lane).assign(low);
    groupHigh.element(lane).assign(high);
    groupPadding.element(lane).assign(padding);
    workgroupBarrier();
    for(const stride of [32,16,8,4,2,1]) {
      If(lane.lessThan(uint(stride)),()=>{
        const other=lane.add(uint(stride));
        groupLow.element(lane).assign(groupLow.element(lane).min(groupLow.element(other)));
        groupHigh.element(lane).assign(groupHigh.element(lane).max(groupHigh.element(other)));
        groupPadding.element(lane).assign(groupPadding.element(lane).max(groupPadding.element(other)));
      });
      workgroupBarrier();
    }
    If(lane.equal(uint(0)),()=>{
      const b=host.flameBoundsRaw.element(0);
      const reducedLow=groupLow.element(uint(0)),reducedHigh=groupHigh.element(uint(0)),reducedPadding=groupPadding.element(uint(0));
      const found=reducedHigh.x.greaterThanEqual(0);
      for(let k=0;k<3;k++) {
        const component=['x','y','z'][k];
        If(reducedPadding[component].greaterThan(0),()=>atomicMax(b.get('pad'+axes[k]),uint(reducedPadding[component])));
        If(found,()=>{
          atomicMin(b.get('min'+axes[k]),uint(reducedLow[component]));atomicMax(b.get('max'+axes[k]),uint(reducedHigh[component]));
        });
      }
      If(found,()=>atomicMax(b.get('found'),uint(1)));
    });
  })().compute(tileCount*64,[64]).setName('volume/flame-box-reduce');

  host.finalizeFlameBoundsPass=Fn(()=>{
    const raw=host.flameBoundsRaw.element(0), active=host.flameBoundsActive.element(0);
    const found=readAtomic(raw.get('found'));
    const hold=active.get('hold').toVar();
    for(let k=0;k<3;k++) {
      const pad=float(readAtomic(raw.get('pad'+axes[k]))).add(FLAME_BOX_PADDING_CELLS);
      const low=float(0).toVar(),high=float(0).toVar();
      If(found.greaterThan(0),()=>{
        low.assign(float(readAtomic(raw.get('min'+axes[k]))).sub(pad).max(0));
        high.assign(float(readAtomic(raw.get('max'+axes[k]))).add(pad).add(1).min(dims[k]));
      });
      // Expand immediately; retain old support for one simulated second before shrinking.
      If(hold.greaterThan(0),()=>{
        low.assign(low.min(float(active.get('min'+axes[k]))));
        high.assign(high.max(float(active.get('max'+axes[k]))));
      });
      active.get('min'+axes[k]).assign(uint(low));active.get('max'+axes[k]).assign(uint(high));
    }
    If(hold.greaterThan(0),()=>active.get('hold').assign(hold.sub(uint(1))))
      .Else(()=>active.get('hold').assign(uint(FLAME_BOX_HOLD_STEPS)));
  })().compute(1).setName('volume/flame-box-finalize');
}
