import {DEFAULT_VOLUME_INTERACTION_SETTINGS,sanitizeVolumeInteractionSettings,quantizeWorldPoint,type VolumeInteractionSettings} from './interactionStroke.ts';
import {createAuthoredFlowForce,type AuthoredFlowForce} from '../volume/authoredFlowForces.ts';

export const BREATH_GESTURE_METHOD='screen-drag-breath-v1' as const;
export const BREATH_DURATION=.4;
export const BREATH_MIN_DRAG_PIXELS=6;
export const DEFAULT_BREATH_SETTINGS:VolumeInteractionSettings={...DEFAULT_VOLUME_INTERACTION_SETTINGS,radius:1.4};
export interface BreathImpulseRequest {
 method:typeof BREATH_GESTURE_METHOD;point:[number,number,number];direction:[number,number,number];radius:number;strength:number;
}
export type BreathOutcome='queued'|'forces-full'|'outside'|'invalid'|'unavailable';
function tuple(value:unknown):value is [number,number,number] {
 return Array.isArray(value)&&value.length===3&&value.every(n=>typeof n==='number'&&Number.isFinite(n));
}
export function parseBreathRequest(value:unknown):BreathImpulseRequest|null {
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const r=value as Record<string,unknown>,keys=['method','point','direction','radius','strength'];
 if(Object.keys(r).length!==keys.length||keys.some(key=>!Object.hasOwn(r,key))||r.method!==BREATH_GESTURE_METHOD
  ||!tuple(r.point)||r.point.some(n=>Math.abs(n)>10000)||!tuple(r.direction)||Math.abs(Math.hypot(...r.direction)-1)>1e-6
  ||typeof r.radius!=='number'||!Number.isFinite(r.radius)||r.radius<.1||r.radius>3
  ||typeof r.strength!=='number'||!Number.isFinite(r.strength)||r.strength<.05||r.strength>20)return null;
 return{method:BREATH_GESTURE_METHOD,point:[...r.point],direction:[...r.direction],radius:r.radius,strength:r.strength};
}
export function breathRequestForDrag(point:readonly number[],end:readonly number[],pixels:number,settings:VolumeInteractionSettings):BreathImpulseRequest|null {
 if(!tuple(point)||!tuple(end)||!Number.isFinite(pixels)||pixels<BREATH_MIN_DRAG_PIXELS)return null;
 const offset=end.map((v,i)=>v-point[i]),length=Math.hypot(...offset);if(length<1e-8)return null;
 const p=quantizeWorldPoint(point);if(!p)return null;
 const safe=sanitizeVolumeInteractionSettings(settings);
 return parseBreathRequest({method:BREATH_GESTURE_METHOD,point:[p.x,p.y,p.z],direction:offset.map(v=>v/length),
  radius:Math.max(.1,safe.radius),strength:Math.max(.05,Math.min(20,safe.amountPerSecond*12*Math.min(1,pixels/120)))});
}
export function createBreathForce(id:string,request:BreathImpulseRequest,start:number):AuthoredFlowForce {
 return{...createAuthoredFlowForce('impulse',id),name:'Souffle visuel',center:[...request.point],axis:[...request.direction],
  radius:request.radius,strength:request.strength,start,duration:BREATH_DURATION};
}
