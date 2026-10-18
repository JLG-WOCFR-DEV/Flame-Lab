import {Vector4,type Data3DTexture} from 'three/webgpu';
import {If,float,smoothstep,texture3D,uniform,vec3} from 'three/tsl';
import {STEAM_APPEARANCE_DURATION,type WaterSteamState} from '../../interactions/waterSteam.ts';
import type {TslNode} from './volumeEngineHost';
export interface SteamAppearanceHost {
 uSteamActiveCount:TslNode;steamAppearanceSlots:{positionRadius:TslNode;strength:TslNode}[];
 waterSteam?:WaterSteamState|null;interactiveMaterialsEnabled?:boolean;
 flameDetailNoiseTexture?:Data3DTexture|null;uTime?:TslNode;
}
export function createSteamAppearanceUniforms(host:SteamAppearanceHost):void {
 host.uSteamActiveCount=uniform(0);host.steamAppearanceSlots=Array.from({length:8},()=>({positionRadius:uniform(new Vector4()),strength:uniform(0)}));
}
/** Analytic lighting of the actual cold density near a prescribed puff, not a second volume. */
export function syncSteamAppearance(host:SteamAppearanceHost,time:number):void {
 if(!host.uSteamActiveCount||!host.steamAppearanceSlots)return;
 const puffs=host.interactiveMaterialsEnabled?host.waterSteam?.puffs:undefined;
 if(!puffs?.length&&host.uSteamActiveCount.value===0)return;
 let active=0;
 for(let i=0;i<host.steamAppearanceSlots.length;i++){
  const slot=host.steamAppearanceSlots[i],puff=puffs?.[i],age=puff?time-puff.start:-1;
  if(!puff||age<0||age>=STEAM_APPEARANCE_DURATION){slot.strength.value=0;slot.positionRadius.value.set(0,0,0,1);continue;}
  slot.positionRadius.value.set(puff.point[0],puff.point[1]+age*.4,puff.point[2],puff.radius*(1+age*.65));
  slot.strength.value=(1-age/STEAM_APPEARANCE_DURATION)**1.2;active++;
 }
 host.uSteamActiveCount.value=active;
}
export function addSteamAppearanceNode(host:SteamAppearanceHost,position:TslNode,density:TslNode,temperature:TslNode,radiance:TslNode):void {
 If(host.uSteamActiveCount.greaterThan(0).and(density.greaterThan(.001)).and(temperature.lessThan(.3)),()=>{
  // Reuse the owned R8 detail tile to break up the prescribed puff boundary.
  // The extra tap only runs in cold occupied samples while water vapor is visible.
  const detail=host.flameDetailNoiseTexture?texture3D(host.flameDetailNoiseTexture,
   position.mul(2.8).sub(vec3(0,(host.uTime??float(0)).mul(.35),0)),0).r:float(.5);
  const mist=float(0).toVar();
  for(const slot of host.steamAppearanceSlots)If(slot.strength.greaterThan(0),()=>{
   const distance=position.sub(slot.positionRadius.xyz).length().div(slot.positionRadius.w.max(.001));
   mist.addAssign(float(1).sub(smoothstep(.15,1,distance.mul(detail.mul(.55).add(.75)))).mul(slot.strength));
  });
  const cold=float(1).sub(smoothstep(.08,.3,temperature));
  // The shared volume integrator scales radiance by .01. This is a local
  // artistic fill for cold vapor, independent of each recipe's fire gain.
  radiance.addAssign(vec3(.94,.97,1).mul(density.min(1.8)).mul(mist.min(1)).mul(detail.mul(.65).add(.35)).mul(cold).mul(72));
 });
}
