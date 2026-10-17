import type { VolumeWoodVfxSource } from '../types.ts';
import { sanitizeSurfaceMaterialAuthorState, surfaceMaterialAllowsCombustibleSolid,
  type SurfaceMaterialAuthorState } from './materialPresets.ts';

/** Prescribed artistic sequence, not the surface thermal/pyrolysis oracle. */
export const WOOD_VFX_SOURCE_METHOD = 'finite-wood-vfx-source-v1' as const;
export const MATERIAL_VFX_SOURCE_METHOD = 'finite-material-vfx-source-v1' as const;
export const MAX_WOOD_VFX_PRIMITIVES = 4;
/** Same supported catalog bound as SurfaceEmitterSampler; one stock per object. */
export const MAX_MATERIAL_VFX_PRIMITIVES = 2048;
export const MATERIAL_VFX_SURFACE_DOSE_GAIN = 1024;
// Artistic gas dose for a sparse mesh surface. Wood trades the historical
// movement boost for dose; the combined fixed-point ceiling stays unchanged.
export const WOOD_VFX_SURFACE_DOSE_GAIN = 1024;
export interface WoodVfxLogState { initialStock:number; stock:number; char:number; heat:number }
export interface WoodVfxSnapshot {
  method:typeof WOOD_VFX_SOURCE_METHOD | typeof MATERIAL_VFX_SOURCE_METHOD; sourceKey:string; primitiveIds:string[];
  clock:number; started:boolean; stopped:boolean; logs:WoodVfxLogState[];
}
export interface WoodVfxState extends WoodVfxSnapshot { gains:Float32Array }
const bounded = (v:unknown, fallback:number, min:number, max:number) =>
  Math.min(max,Math.max(min,typeof v==='number' && Number.isFinite(v) ? v : fallback));
export function sanitizeWoodVfxSource(value:unknown):VolumeWoodVfxSource | undefined {
  if(value===undefined || value===null) return;
  if(typeof value!=='object' || Array.isArray(value)) throw new Error('Source de bois VFX invalide.');
  const input=value as Record<string,unknown>;
  if(input.method!==WOOD_VFX_SOURCE_METHOD && input.method!==MATERIAL_VFX_SOURCE_METHOD) throw new Error('Version de source VFX non prise en charge.');
  const number=(name:string,min:number,max:number):number=>{
    const value=input[name];
    if(typeof value!=='number' || !Number.isFinite(value) || value<min || value>max)
      throw new Error(`Source de bois VFX : ${name} invalide.`);
    return value;
  };
  const staggerSeconds=number('staggerSeconds',0,8);
  if(input.method===MATERIAL_VFX_SOURCE_METHOD && staggerSeconds!==0)throw new Error('La réserve de l’objet ne peut pas être échelonnée.');
  return {method:input.method,burnSeconds:number('burnSeconds',1,30),
    staggerSeconds,coolingSeconds:number('coolingSeconds',.5,20)};
}
/** Artistic duration indexed by preset and world bounding-box size, not burn physics. */
export function materialVfxProfile(materialInput:SurfaceMaterialAuthorState,
  worldSize:readonly number[]):VolumeWoodVfxSource | null {
  const material=sanitizeSurfaceMaterialAuthorState(materialInput);
  const profile=material.presetId==='wood-v1' ? [12,4]
    : material.presetId==='fabric-v1' ? [6,2] : material.presetId==='simplified-plastic-v1' ? [9,3] : null;
  if(!profile || worldSize.length!==3 || worldSize.some(n=>!Number.isFinite(n)||n<0))return null;
  const size=Math.cbrt(worldSize.reduce((volume,n)=>volume*Math.max(.05,n),1));
  return {method:MATERIAL_VFX_SOURCE_METHOD,burnSeconds:Math.min(30,Math.max(1,profile[0]*size)),
    staggerSeconds:0,coolingSeconds:profile[1]};
}
function key(source:VolumeWoodVfxSource, ids:readonly string[], material:SurfaceMaterialAuthorState) {
  return JSON.stringify([source,ids,sanitizeSurfaceMaterialAuthorState(material)]);
}
export function createWoodVfxState(source:VolumeWoodVfxSource, ids:readonly string[],
  materialInput:SurfaceMaterialAuthorState):WoodVfxState | null {
  const material=sanitizeSurfaceMaterialAuthorState(materialInput);
  const object=source.method===MATERIAL_VFX_SOURCE_METHOD;
  if(source.method!==WOOD_VFX_SOURCE_METHOD && !object)return null;
  if(!ids.length || ids.length>(object?MAX_MATERIAL_VFX_PRIMITIVES:MAX_WOOD_VFX_PRIMITIVES) || new Set(ids).size!==ids.length
    || ids.some(id=>typeof id!=='string'||!id.length||id.length>512)
    || object&&!materialVfxProfile(material,[1,1,1])
    || !surfaceMaterialAllowsCombustibleSolid(material.presetId)) return null;
  return {method:source.method,sourceKey:key(source,ids,material),primitiveIds:[...ids],
    clock:0,started:false,stopped:false,gains:new Float32Array(MAX_WOOD_VFX_PRIMITIVES),
    logs:(object?[ids[0]]:ids).map(()=>({initialStock:material.initialFuelLoad,stock:material.initialFuelLoad,char:0,heat:0}))};
}
export function woodVfxMatches(state:WoodVfxState, source:VolumeWoodVfxSource,
  ids:readonly string[], material:SurfaceMaterialAuthorState):boolean {
  return state.sourceKey===key(source,ids,material);
}
/** Mutates at most four stocks on the fixed simulated step; no frame-time clock. */
export function stepWoodVfx(state:WoodVfxState, source:VolumeWoodVfxSource, active:boolean,
  deltaInput:number):void {
  const dt=bounded(deltaInput,0,0,1/30);
  if(dt===0) return;
  if(active && !state.started) state.started=true;
  if(!state.started) return;
  state.stopped=!active;
  if(active) state.clock=Math.min(180,state.clock+dt);
  for(let i=0;i<state.logs.length;i++) {
    const log=state.logs[i];
    const delay=i*source.staggerSeconds;
    const localDt=active ? Math.min(dt,Math.max(0,state.clock-delay)) : 0;
    // A finite prescribed dose. No gas temperature, oxygen or physical mass coupling.
    const consumed=Math.min(log.stock,log.initialStock*localDt/source.burnSeconds);
    log.stock=Math.max(0,log.stock-consumed);
    if(state.method===MATERIAL_VFX_SOURCE_METHOD && log.stock<=1e-8)log.stock=0;
    log.char=log.initialStock>0 ? Math.max(log.char,1-log.stock/log.initialStock) : 0;
    const hot=active && state.clock>delay && log.stock>1e-8;
    if(hot) log.heat=Math.min(1,log.heat+localDt*4);
    else log.heat*=Math.exp(-dt/source.coolingSeconds);
    state.gains[i]=hot && log.initialStock>0 ? Math.sqrt(log.stock/log.initialStock)*log.heat : 0;
  }
  if(state.method===MATERIAL_VFX_SOURCE_METHOD)state.gains.fill(state.gains[0]);
  // Unused lanes always remain zero; primitive indices are validated before activation.
}
export function woodVfxPhase(state:WoodVfxState | null | undefined):'cold'|'burning'|'embers'|'stopped'|'spent'|'unavailable' {
  if(!state) return 'unavailable';
  if(!state.started) return 'cold';
  if(!state.stopped && state.logs.some(log=>log.stock>1e-8)) return 'burning';
  if(state.logs.some(log=>log.heat>.03)) return 'embers';
  return state.logs.some(log=>log.stock>1e-8) ? 'stopped' : 'spent';
}
export function snapshotWoodVfx(state:WoodVfxState):WoodVfxSnapshot {
  return {method:state.method,sourceKey:state.sourceKey,primitiveIds:[...state.primitiveIds],clock:state.clock,
    started:state.started,stopped:state.stopped,logs:state.logs.map(log=>({...log}))};
}
export function restoreWoodVfx(value:unknown, source:VolumeWoodVfxSource, ids:readonly string[],
  material:SurfaceMaterialAuthorState):WoodVfxState | null {
  const cold=createWoodVfxState(source,ids,material);
  if(!cold || !value || typeof value!=='object' || Array.isArray(value)) return null;
  const input=value as WoodVfxSnapshot;
  if(input.method!==source.method || input.sourceKey!==cold.sourceKey || !Array.isArray(input.primitiveIds)
    || input.primitiveIds.some(id=>typeof id!=='string')
    || input.primitiveIds.join('\0')!==ids.join('\0') || !Array.isArray(input.logs) || input.logs.length!==cold.logs.length
    || !Number.isFinite(input.clock) || input.clock<0 || input.clock>180
    || typeof input.started!=='boolean' || typeof input.stopped!=='boolean') return null;
  for(let i=0;i<input.logs.length;i++) {
    const log=input.logs[i];
    if(!log || [log.initialStock,log.stock,log.char,log.heat].some(v=>typeof v!=='number' || !Number.isFinite(v))
      || log.initialStock!==cold.logs[i].initialStock || log.stock<0 || log.stock>log.initialStock
      || log.char<0 || log.char>1 || log.heat<0 || log.heat>1
      || Math.abs(log.char-(log.initialStock>0 ? 1-log.stock/log.initialStock : 0))>1e-7) return null;
  }
  if(source.method===MATERIAL_VFX_SOURCE_METHOD && !input.started
    && (input.clock!==0 || input.logs.some(log=>log.stock!==log.initialStock||log.char!==0||log.heat!==0)))return null;
  cold.clock=input.clock; cold.started=input.started; cold.stopped=input.stopped;
  cold.logs=input.logs.map(log=>({...log}));
  for(let i=0;i<cold.logs.length;i++) {
    const log=cold.logs[i];
    cold.gains[i]=cold.started && !cold.stopped && cold.clock>i*source.staggerSeconds && log.initialStock>0 && log.stock>1e-8
      ? Math.sqrt(log.stock/log.initialStock)*log.heat : 0;
  }
  if(cold.method===MATERIAL_VFX_SOURCE_METHOD)cold.gains.fill(cold.gains[0]);
  return cold;
}
