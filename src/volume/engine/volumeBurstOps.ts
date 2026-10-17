import {appendBurstEvent,MAX_BURSTS_PER_EMITTER,BURST_TICK_RATE} from '../../interactions/burstTimeline.ts';
import {spawnBurstParticles,stepBurstParticles} from '../../interactions/burstParticles.ts';
import {createAuthoredFlowForce} from '../authoredFlowForces.ts';
import {ensureInteractionParticlePool} from './volumeInteractionOps';
import {queueTransientFlowForce} from './volumeFlowForceOps.ts';
import type {VolumeEngineCoreHost} from './volumeEngineHost';

export type BurstAvailability='ready'|'forces-full'|'timeline-full'|'unavailable';
export const volumeBurstOps={
 burstAvailability(this:VolumeEngineCoreHost,id:string):BurstAvailability {
  const r=this.emitters.get(id);if(this.disposed||this.gpuDeviceLost||!r||this.selectedEmitterId!==id
    ||this.bakeCaptureInProgress||this.snapshotCaptureInProgress||!Number.isFinite(this.simulationTime)
    ||this.simulationTime<0||Math.round(this.simulationTime*BURST_TICK_RATE)>=86400*BURST_TICK_RATE)return'unavailable';
  if(this.authoredFlowForces.length>=8)return'forces-full';
  return(r.settings.burstEvents?.length??0)>=MAX_BURSTS_PER_EMITTER?'timeline-full':'ready';
 },
 prepareBurstInteraction(this:VolumeEngineCoreHost):Promise<boolean>{
  if(this.disposed||this.gpuDeviceLost)return Promise.resolve(false);
  if(this.interactionParticlePool&&this.burstPreparedPool===this.interactionParticlePool)return Promise.resolve(true);
  if(this.burstPreparation)return this.burstPreparation;
  this.burstPreparation=Promise.resolve().then(async()=>{
   try{
    if(this.disposed||this.gpuDeviceLost||!await this.prepareBreathInteraction())return false;
    ensureInteractionParticlePool(this);const mesh=this.interactionParticleMesh;
    if(!mesh)return false;
    const visible=mesh.visible,count=mesh.count;
    try{mesh.visible=true;mesh.count=Math.max(1,count);await this.renderer.compileAsync(mesh,this.camera,this.scene);}
    finally{mesh.visible=visible;mesh.count=count;}
    if(this.disposed||this.gpuDeviceLost)return false;this.burstPreparedPool=this.interactionParticlePool;return true;
   }catch{return false;}finally{this.burstPreparation=null;}
  });return this.burstPreparation;
 },
 /** The existing logical command/history route calls this after explicit preparation. */
 triggerBurst(this:VolumeEngineCoreHost,id:string){
  const r=this.emitters.get(id);
  if(!r||this.burstAvailability(id)!=='ready'||!this.interactionParticlePool)return this.getEmitterSceneInfo();
  const events=appendBurstEvent(r.settings.burstEvents,this.simulationTime,id);
  return events?this.updateEmitterSettings(id,{burstEvents:events}):this.getEmitterSceneInfo();
 },
 /** Encoded 120Hz steps only. No GPU readback or resource allocation. */
 advanceBurstStep(this:VolumeEngineCoreHost):void {
  const tick=Math.round(this.simulationTime*BURST_TICK_RATE);if(tick===this.burstProcessedTick)return;
  this.burstProcessedTick=tick;
  if(this.interactionParticlePool)stepBurstParticles(this.interactionParticlePool,1/BURST_TICK_RATE,this.domainBottomY);
  if(this.authoredFlowForces.length>=8)return;
  for(const r of this.emitters.values())for(const event of r.settings.burstEvents??[]){
   if(event.tick!==tick)continue;this.updateEmitterSpatialMetadata(r);
   const b=r.emissionWorldBounds,p=r.emissionWorldCenter,point:[number,number,number]=[p.x,b.isEmpty()?p.y:b.max.y+.03,p.z],radius=Math.min(3,Math.max(.4,r.emissionRadius??r.radius));
   const force={...createAuthoredFlowForce('impulse',`burst-${r.slot}-${event.tick}-${event.seed}`),name:'Boum visuel',center:point,radius,strength:6,start:this.simulationTime,duration:.25};
   if(!queueTransientFlowForce(this,force))continue;
   if(this.interactionParticlePool)spawnBurstParticles(this.interactionParticlePool,point,radius,event.seed);
  }
 },
};
export function attachVolumeBurstOps(target:{prototype:Record<string,unknown>}):void{Object.assign(target.prototype,volumeBurstOps);}
