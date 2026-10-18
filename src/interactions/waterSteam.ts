import {createAuthoredFlowForce,type AuthoredFlowForce} from '../volume/authoredFlowForces.ts';
import {INTERACTION_CAPSULE_FLOATS,MAX_INTERACTION_CAPSULES,type PackedInteractionCapsulesV1} from './interactionCapsuleBuffer.ts';

export const WATER_STEAM_METHOD='visual-water-steam-v1' as const;
export const STEAM_CAPSULE_KIND=5;
export const STEAM_DURATION=.4;
export const STEAM_APPEARANCE_DURATION=1.2;
export const STEAM_INTERVAL=.18;
export interface VisualSteamPuff {
 id:string;point:[number,number,number];radius:number;amount:number;start:number;
}
export interface WaterSteamState {
 serial:number;puffs:VisualSteamPuff[];cadence:{id:string;nextAt:number}[];
}
export function createWaterSteamState():WaterSteamState {return{serial:0,puffs:[],cadence:[]};}
export function steamStrength(puff:VisualSteamPuff,time:number):number {
 const age=time-puff.start;
 return age>=0&&age<STEAM_DURATION ? (1-age/STEAM_DURATION)**2 : 0;
}
export function pruneSteamPuffs(state:WaterSteamState,time:number):void {
 for(let i=state.puffs.length-1;i>=0;i--)if(time-state.puffs[i].start>=STEAM_APPEARANCE_DURATION)state.puffs.splice(i,1);
}
export function createSteamPuff(state:WaterSteamState,point:readonly number[],radius:number,amount:number,time:number):VisualSteamPuff|null {
 if(point.length!==3||![...point,radius,amount,time].every(Number.isFinite)||radius<=0||amount<=0||time<0)return null;
 state.serial=(state.serial+1)>>>0;
 const puff:VisualSteamPuff={id:`water-steam-${state.serial}`,point:[point[0],point[1]+radius*.3,point[2]],
  radius:Math.min(3,Math.max(.1,radius*1.4)),amount:Math.min(4,amount),start:time};
 if(state.puffs.length>=MAX_INTERACTION_CAPSULES)state.puffs.shift();state.puffs.push(puff);return puff;
}
export function steamImpulse(puff:VisualSteamPuff):AuthoredFlowForce {
 return{...createAuthoredFlowForce('impulse',puff.id),name:'Vapeur visuelle',center:[...puff.point],
  radius:puff.radius*1.8,strength:.8*puff.amount,start:puff.start,duration:STEAM_DURATION};
}
/** Append only into spare slots. User gestures retain priority in the same eight-slot buffer. */
export function appendSteamCapsules(packed:PackedInteractionCapsulesV1,state:WaterSteamState|null|undefined,time:number):void {
 if(!state)return;
 for(let i=state.puffs.length-1;i>=0&&packed.count<packed.capacity;i--){
  const puff=state.puffs[i],gain=steamStrength(puff,time);if(gain<=0)continue;
  const at=packed.count++*INTERACTION_CAPSULE_FLOATS;
  packed.data.set([...puff.point,puff.radius,puff.amount*gain,STEAM_CAPSULE_KIND,0,puff.start,0,0,0,0],at);
 }
}
