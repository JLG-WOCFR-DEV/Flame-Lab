/** Prescribed VFX nozzle inflow, evaluated in simulated time. */
export const DIRECTIONAL_SOURCE_METHOD = 'directional-emitter-source-v1' as const;
export const DIRECTIONAL_SWEEP_METHOD = 'simulated-source-direction-sweep-v1' as const;
export const DIRECTIONAL_LAUNCH_RELAXATION = 20;
export interface DirectionalSourceSweep {
  method: typeof DIRECTIONAL_SWEEP_METHOD;
  axisLocal: [number,number,number]; amplitudeRadians:number; periodSeconds:number; startsAt:number;
}
export interface DirectionalEmitterSource {
  method: typeof DIRECTIONAL_SOURCE_METHOD;
  originLocal:[number,number,number]; directionLocal:[number,number,number];
  radius:number; length:number; speed:number; sweep:DirectionalSourceSweep|null;
}
const fail=():never=>{throw new Error('Source directionnelle invalide.');};
const scalar=(v:unknown,a:number,b:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b?v:fail();
function vector(v:unknown,unit=false):[number,number,number]{
  if(!Array.isArray(v)||v.length!==3)return fail();
  const r=v.map(n=>scalar(n,-10000,10000)) as [number,number,number];
  if(unit&&Math.abs(Math.hypot(...r)-1)>1e-6)return fail();return r;
}
function object(v:unknown,keys:string[]):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))return fail();
  const r=v as Record<string,unknown>;
  if(Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k)))return fail();return r;
}
export function parseDirectionalSource(v:unknown):DirectionalEmitterSource|undefined {
  if(v===undefined||v===null)return undefined;
  const s=object(v,['method','originLocal','directionLocal','radius','length','speed','sweep']);
  if(s.method!==DIRECTIONAL_SOURCE_METHOD)return fail();let sweep:DirectionalSourceSweep|null=null;
  if(s.sweep!==null){const t=object(s.sweep,['method','axisLocal','amplitudeRadians','periodSeconds','startsAt']);
    if(t.method!==DIRECTIONAL_SWEEP_METHOD)return fail();sweep={method:DIRECTIONAL_SWEEP_METHOD,axisLocal:vector(t.axisLocal,true),amplitudeRadians:scalar(t.amplitudeRadians,0,Math.PI/2),periodSeconds:scalar(t.periodSeconds,.1,120),startsAt:scalar(t.startsAt,0,86400)};}
  return {method:DIRECTIONAL_SOURCE_METHOD,originLocal:vector(s.originLocal),directionLocal:vector(s.directionLocal,true),radius:scalar(s.radius,.1,4),length:scalar(s.length,.05,4),speed:scalar(s.speed,0,20),sweep};
}
export function createDirectionalSource():DirectionalEmitterSource {
  return {method:DIRECTIONAL_SOURCE_METHOD,originLocal:[0,0,0],directionLocal:[0,1,0],radius:.35,length:.5,speed:10,sweep:null};
}
export function directionalSourceDirection(s:DirectionalEmitterSource,time:number):[number,number,number]{
  if(!Number.isFinite(time))throw new Error('Temps de source non fini.');
  const d=s.directionLocal,t=s.sweep;if(!t||time<=t.startsAt)return [...d];
  const angle=t.amplitudeRadians*Math.sin(2*Math.PI*(time-t.startsAt)/t.periodSeconds),c=Math.cos(angle),sn=Math.sin(angle),a=t.axisLocal,dot=a.reduce((r,v,k)=>r+v*d[k],0),cross=[a[1]*d[2]-a[2]*d[1],a[2]*d[0]-a[0]*d[2],a[0]*d[1]-a[1]*d[0]];
  return d.map((v,k)=>v*c+cross[k]*sn+a[k]*dot*(1-c)) as [number,number,number];
}
/** Capsule support; world radius/length are independent of mesh scale. */
export function directionalSourceWeight(s:DirectionalEmitterSource,p:readonly number[],origin:readonly number[],direction:readonly number[]):number{
  const offset=p.map((v,k)=>v-origin[k]),along=Math.max(0,Math.min(s.length,offset.reduce((r,v,k)=>r+v*direction[k],0))),distance=Math.hypot(...offset.map((v,k)=>v-along*direction[k]));
  const t=Math.max(0,Math.min(1,(distance-s.radius*.15)/(s.radius*.85)));return 1-t*t*(3-2*t);
}
