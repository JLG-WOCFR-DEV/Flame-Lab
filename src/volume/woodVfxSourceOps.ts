import { createWoodVfxState, woodVfxMatches, stepWoodVfx, snapshotWoodVfx, restoreWoodVfx,
  woodVfxPhase,MATERIAL_VFX_SOURCE_METHOD } from '../interactions/woodVfxSource.ts';
import type { VolumeSceneSessionSnapshot } from '../types';
import type { VolumeEngineCoreHost, VolumeEmitterRecord } from './engine/volumeEngineHost';
import { WoodVfxPresentation } from './woodVfxPresentation.ts';

function selectedIds(record:VolumeEmitterRecord):string[] {
  return record.catalog.primitives.filter(p=>record.selectedPrimitiveIds.includes(p.info.id)).map(p=>p.info.id);
}
/** Explicit setup only, never rebuild a depleted state during a simulation step. */
export function syncWoodVfxSources(host:VolumeEngineCoreHost):void {
  let active=false;
  for(const record of host.emitters.values()) {
    if(!record.settings.woodVfxSource) {delete record.woodVfxState; continue;}
    active=true;
    const ids=selectedIds(record);
    if(!host.interactiveMaterialsEnabled) record.woodVfxState=null;
    else if(record.woodVfxState===undefined) record.woodVfxState=createWoodVfxState(record.settings.woodVfxSource,ids,record.material);
    else if(record.woodVfxState && !woodVfxMatches(record.woodVfxState,record.settings.woodVfxSource,ids,record.material)) record.woodVfxState=null;
  }
  if(!active || !host.interactiveMaterialsEnabled) {host.woodVfxPresentation?.dispose(); host.woodVfxPresentation=null; return;}
  host.woodVfxPresentation ??=new WoodVfxPresentation();
  host.woodVfxPresentation.sync(host);
}
export function advanceWoodVfxSources(host:VolumeEngineCoreHost, dt:number):void {
  for(const record of host.emitters.values()) {
    const source=record.settings.woodVfxSource, state=record.woodVfxState;
    if(!source || !state || !host.interactiveMaterialsEnabled) continue;
    const active=host.controlsSnapshot.emissionEnabled && (record.lifecycle==='igniting' || record.lifecycle==='burning');
    stepWoodVfx(state,source,active,dt);
    if(source.method===MATERIAL_VFX_SOURCE_METHOD && state.started && state.logs.every(log=>log.stock<=1e-8)
      && record.lifecycle!=='off')host.applyEmitterLifecycleRuntime(record,{state:'off',envelope:0});
    host.updateEmitterUniforms(record);
  }
  host.woodVfxPresentation?.update();
}
export function woodVfxHasEmission(record:VolumeEmitterRecord):boolean {
  return Boolean(record.woodVfxState?.gains.some(gain=>gain>1e-8));
}
export function resetWoodVfxSources(host:VolumeEngineCoreHost):void {
  for(const record of host.emitters.values()) {
    if(record.settings.woodVfxSource) record.woodVfxState=host.interactiveMaterialsEnabled
      ? createWoodVfxState(record.settings.woodVfxSource,selectedIds(record),record.material) : null;
  }
  syncWoodVfxSources(host);
  host.updateAllEmitterUniforms();
}
export function captureWoodVfxSources(host:VolumeEngineCoreHost):NonNullable<VolumeSceneSessionSnapshot['woodVfx']> {
  const snapshots:NonNullable<VolumeSceneSessionSnapshot['woodVfx']>=[];
  for(const record of host.emitters.values()) if(record.settings.woodVfxSource && record.woodVfxState)
    snapshots.push({emitterId:record.id,state:snapshotWoodVfx(record.woodVfxState)});
  return snapshots;
}
export function restoreWoodVfxSources(host:VolumeEngineCoreHost, snapshot:VolumeSceneSessionSnapshot):void {
  const sessionStates=new Map((snapshot.woodVfx??[]).map(item=>[item.emitterId,item.state]));
  const portableStates=new Map((snapshot.document.emitters??[]).map(item=>[item.id,item.materialVfxState]));
  for(const record of host.emitters.values()) {
    const source=record.settings.woodVfxSource;
    if(!source) continue;
    const checkpoint=sessionStates.get(record.id);
    const portable=source.method===MATERIAL_VFX_SOURCE_METHOD
      ? portableStates.get(record.id) : undefined;
    // A resumed portable author document cannot silently replenish fuel.
    record.woodVfxState=host.interactiveMaterialsEnabled
      ? checkpoint || portable ? restoreWoodVfx(checkpoint??portable,source,selectedIds(record),record.material)
        : host.simulationTime===0 ? createWoodVfxState(source,selectedIds(record),record.material) : null
      : null;
  }
  syncWoodVfxSources(host);
  host.updateAllEmitterUniforms();
}
export function woodVfxObservation(record:VolumeEmitterRecord) {
  if(!record.settings.woodVfxSource) return {};
  const state=record.woodVfxState;
  const initial=state?.logs.reduce((sum,log)=>sum+log.initialStock,0) ?? 0;
  return {woodVfxPhase:woodVfxPhase(state),woodVfxStockFraction:initial>0
    ? state!.logs.reduce((sum,log)=>sum+log.stock,0)/initial : 0};
}
