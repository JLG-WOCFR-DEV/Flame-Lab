/** Authored VFX flow forces, evaluated over explicit simulated-time intervals. */
export const AUTHORED_FLOW_FORCE_METHOD = 'authored-flow-force-v1' as const;
export const MAX_AUTHORED_FLOW_FORCES = 8;
export type FlowForceKind = 'wind' | 'vortex' | 'impulse';
export interface AuthoredFlowForce {
  method: typeof AUTHORED_FLOW_FORCE_METHOD;
  id: string; name: string; kind: FlowForceKind; enabled: boolean;
  center: [number, number, number]; axis: [number, number, number];
  radius: number; strength: number; start: number; duration: number;
}
const keys = ['method','id','name','kind','enabled','center','axis','radius','strength','start','duration'];
const fail = (): never => { throw new Error('Force de scène invalide.'); };
function scalar(value: unknown, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fail();
}
function vector(value: unknown): [number,number,number] {
  if (!Array.isArray(value) || value.length !== 3) return fail();
  return value.map(v => scalar(v,-10000,10000)) as [number,number,number];
}
export function parseAuthoredFlowForces(value: unknown = []): AuthoredFlowForce[] {
  if (!Array.isArray(value) || value.length > MAX_AUTHORED_FLOW_FORCES) return fail();
  const ids=new Set<string>();
  return value.map(input => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return fail();
    const f=input as Record<string,unknown>;
    if (Object.keys(f).length!==keys.length || keys.some(key=>!Object.hasOwn(f,key))
      || f.method!==AUTHORED_FLOW_FORCE_METHOD || typeof f.id!=='string' || !/^[a-zA-Z0-9._-]{1,80}$/.test(f.id)
      || ids.has(f.id) || typeof f.name!=='string' || !f.name.trim() || f.name.length>80
      || typeof f.kind!=='string' || !['wind','vortex','impulse'].includes(f.kind) || typeof f.enabled!=='boolean') return fail();
    ids.add(f.id);
    const axis=vector(f.axis),norm=Math.hypot(...axis);
    // Require a authored unit axis; do not accumulate renormalization drift on imports.
    if(Math.abs(norm-1)>1e-6) return fail();
    return {method:AUTHORED_FLOW_FORCE_METHOD,id:f.id,name:f.name,kind:f.kind as FlowForceKind,enabled:f.enabled,
      center:vector(f.center),axis,radius:scalar(f.radius,.1,100),strength:scalar(f.strength,-20,20),start:scalar(f.start,0,86400),duration:scalar(f.duration,.01,3600)};
  });
}
export function createAuthoredFlowForce(kind: FlowForceKind, id: string): AuthoredFlowForce {
  return {method:AUTHORED_FLOW_FORCE_METHOD,id,name:{wind:'Vent',vortex:'Vortex',impulse:'Impulsion'}[kind],kind,enabled:true,
    center:[0,2,0],axis:kind==='wind'?[1,0,0]:[0,1,0],radius:3,strength:kind==='impulse'?5:kind==='vortex'?1:2,start:0,duration:5};
}
/** Interval (end-dt,end], with the first tick including t=0. Impulses never accumulate during pause or replayed rendering. */
export function flowForceTimeGain(force: AuthoredFlowForce, end: number, dt: number): number {
  if (!force.enabled || !Number.isFinite(end) || !Number.isFinite(dt) || dt<=0 || end<0) return 0;
  const begin=Math.max(0,end-dt);
  if(force.kind==='impulse') return ((force.start===0 && begin===0 && end>0)
    || force.start>begin+1e-9 && force.start<=end+1e-9) ? 1 : 0;
  return Math.max(0,Math.min(end,force.start+force.duration)-Math.max(begin,force.start));
}
export const FLOW_FORCE_MAX_DELTA_SPEED = 50;
/** CPU oracle; GPU storage precision and actual compilation require a separate campaign. */
export function flowForceDelta(forces: readonly AuthoredFlowForce[], position: readonly number[], end: number, dt: number): [number,number,number] {
  const delta: [number,number,number]=[0,0,0];
  for(const f of forces){
    const offset=f.center.map((v,k)=>position[k]-v),distance=Math.hypot(...offset),gain=flowForceTimeGain(f,end,dt);
    if(!gain || distance>=f.radius) continue;
    const t=Math.max(0,1-distance/f.radius),weight=t*t*(3-2*t),vector=f.axis.slice();
    if(f.kind==='vortex') {
      vector[0]=f.axis[1]*offset[2]-f.axis[2]*offset[1];
      vector[1]=f.axis[2]*offset[0]-f.axis[0]*offset[2];
      vector[2]=f.axis[0]*offset[1]-f.axis[1]*offset[0];
    } else if(f.kind==='impulse') {
      for(let k=0;k<3;k++)vector[k]=distance>1e-8?offset[k]/distance:0;
    }
    for(let k=0;k<3;k++)delta[k]+=vector[k]*f.strength*gain*weight;
  }
  const norm=Math.hypot(...delta),factor=norm>FLOW_FORCE_MAX_DELTA_SPEED?FLOW_FORCE_MAX_DELTA_SPEED/norm:1;
  return delta.map(v=>v*factor) as [number,number,number];
}
