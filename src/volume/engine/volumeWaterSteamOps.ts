import {scheduleInteractionCapsulePoints} from '../../interactions/interactionCapsuleBuffer.ts';
import {sanitizeVolumeInteractionSettings} from '../../interactions/interactionStroke.ts';
import {createWaterSteamState,createSteamPuff,pruneSteamPuffs,steamImpulse,STEAM_INTERVAL,WATER_STEAM_METHOD} from '../../interactions/waterSteam.ts';
import {queueTransientFlowForce} from './volumeFlowForceOps.ts';
import {syncSteamAppearance} from './volumeSteamAppearance.ts';
import {noteChallengeWater} from '../../challenges/challengeModel.ts';
import type {VolumeEngineCoreHost,VolumeEmitterRecord} from './volumeEngineHost';

function touches(record:VolumeEmitterRecord,point:readonly number[],radius:number):boolean {
 const b=record.emissionWorldBounds;if(!b||b.isEmpty())return false;
 let distance=0;for(let i=0;i<3;i++){const axis=i===0?'x':i===1?'y':'z';distance+=Math.max(b.min[axis]-point[i],0,point[i]-b.max[axis])**2;}
 return distance<=radius*radius;
}
function hotFloor(host:VolumeEngineCoreHost,point:readonly number[],radius:number):boolean {
 const film=host.floorStain;if(!film||!film.frontActive||point[1]>host.domainBottomY+radius*1.5)return false;
 const x=(point[0]-host.domainMinimum.x)/(host.domainMaximum.x-host.domainMinimum.x),z=(point[2]-host.domainMinimum.z)/(host.domainMaximum.z-host.domainMinimum.z);
 if(x<0||x>=1||z<0||z>=1)return false;
 return film.heat[Math.floor(z*film.resolution)*film.resolution+Math.floor(x*film.resolution)]>.05;
}
/** Prescribed VFX at encoded fixed steps. CPU source/film activity only, never gas readback. */
export function advanceWaterSteam(host:VolumeEngineCoreHost,dt:number):boolean {
 const state=host.waterSteam;
 if(!state||!host.interactiveMaterialsEnabled||!Number.isFinite(dt)||dt<=0)return false;
 const time=host.simulationTime;pruneSteamPuffs(state,time);
 const strokes=host.interactionSustainStroke?[host.interactionSustainStroke,...host.interactionStrokeQueue]:host.interactionStrokeQueue;
 const points=scheduleInteractionCapsulePoints(strokes,8);
 const activeIds=new Set(points.filter(({stroke})=>stroke.kind==='water'&&stroke.waterResponse===WATER_STEAM_METHOD).map(({stroke})=>stroke.id));
 state.cadence=state.cadence.filter(entry=>activeIds.has(entry.id));
 for(const{stroke,point}of points){
  if(stroke.kind!=='water'||stroke.waterResponse!==WATER_STEAM_METHOD)continue;
  const position=[point.x,point.y,point.z],settings=sanitizeVolumeInteractionSettings(stroke),radius=settings.radius,amount=settings.amountPerSecond;
  let hot=hotFloor(host,position,radius);
  for(const record of host.emitters.values()){
   if(stroke.targetEmitterId&&record.id!==stroke.targetEmitterId||!touches(record,position,radius))continue;
   const active=host.controlsSnapshot.emissionEnabled&&record.envelope>0&&record.lifecycle!=='off';
   hot ||= active&&record.settings.temperature>.2 || Boolean(record.woodVfxState?.logs.some(log=>log.heat>.1));
   if(!active)continue;
   if(!host.bakeCaptureInProgress)noteChallengeWater(host.challengeRun??null,record.id);
   const envelope=Math.max(0,record.envelope-amount*Math.min(dt,1/30)*2.5);
   host.applyEmitterLifecycleRuntime(record,{state:envelope>0?'extinguishing':'off',envelope});
   host.updateEmitterUniforms(record);
  }
  let cadence=state.cadence.find(entry=>entry.id===stroke.id);
  if(!cadence){cadence={id:stroke.id,nextAt:time};state.cadence.push(cadence);}
  if(!hot||time+1e-9<cadence.nextAt)continue;
  cadence.nextAt=time+STEAM_INTERVAL;
  const puff=createSteamPuff(state,position,radius,amount,time);
  if(puff)queueTransientFlowForce(host,steamImpulse(puff));
 }
 syncSteamAppearance(host,time);
 return true;
}
export function prepareWaterSteam(host:VolumeEngineCoreHost):void {host.waterSteam??=createWaterSteamState();}
