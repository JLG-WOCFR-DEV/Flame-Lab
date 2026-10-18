import {breathRequestForDrag,createBreathForce,parseBreathRequest,type BreathImpulseRequest,type BreathOutcome} from '../../interactions/breathGesture.ts';
import {INTERACTION_POINT_QUANTUM,type VolumeInteractionHit,type VolumeInteractionSettings} from '../../interactions/interactionStroke.ts';
import {DIRECTED_FLOW_PULSE} from '../transientFlowForce.ts';
import {queueTransientFlowForce} from './volumeFlowForceOps.ts';
import type {VolumeEngineCoreHost} from './volumeEngineHost';

export const volumeBreathOps={
 prepareBreathInteraction(this:VolumeEngineCoreHost):Promise<boolean>{
  if(this.disposed||this.gpuDeviceLost)return Promise.resolve(false);
  if(this.breathPreparation)return this.breathPreparation;
  this.breathPreparation=Promise.resolve().then(async()=>{
   try{
    if(this.disposed||this.gpuDeviceLost)return false;
    const passes=[this.advectVelocityForcePass,this.advectVelocityForceDirectionalPass].filter(Boolean);
    if(!passes.length)return false;
    // Existing force variants only. No voxel executes during this explicit warmup.
    this.renderer.compute(passes,0);await this.device.queue.onSubmittedWorkDone();
    return !this.disposed&&!this.gpuDeviceLost;
   }catch{return false;}finally{this.breathPreparation=null;}
  });
  return this.breathPreparation;
 },
 /** CPU plane through the selected source. An anchored endpoint may leave the domain. */
 pickBreathTarget(this:VolumeEngineCoreHost,x:number,y:number,anchor?:readonly [number,number,number]):VolumeInteractionHit|null{
  if(this.disposed||![x,y].every(Number.isFinite)||anchor&&(!Array.isArray(anchor)||anchor.length!==3||!anchor.every(Number.isFinite)))return null;
  const rect=this.canvas.getBoundingClientRect();if(rect.width<=0||rect.height<=0)return null;
  const record=this.emitters.get(this.selectedEmitterId??'');if(record)this.updateEmitterSpatialMetadata(record);
  const normal=this.camera.getWorldDirection(this.interactionPickNormal);
  if(Math.hypot(normal.x,normal.z)>1e-6){normal.y=0;normal.normalize();}
  const origin=anchor?this.interactionPickBoxPoint.fromArray(anchor)
   :record?(record.selectedPrimitiveIds.length?record.emissionWorldCenter:record.worldCenter):this.volumeCenter;
  this.interactionPickPlane.setFromNormalAndCoplanarPoint(normal,origin);
  this.interactionPointerNdc.set((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2);
  this.interactionRaycaster.setFromCamera(this.interactionPointerNdc,this.camera);
  const ray=this.interactionRaycaster.ray,p=ray.intersectPlane(this.interactionPickPlane,this.interactionPickPoint);
  if(!p||!p.toArray().every(Number.isFinite))return null;
  if(!anchor&&(p.x<this.domainMinimum.x||p.x>this.domainMaximum.x||p.y<this.domainMinimum.y||p.y>this.domainMaximum.y||p.z<this.domainMinimum.z||p.z>this.domainMaximum.z))return null;
  return{point:p.toArray() as [number,number,number],normal:normal.toArray() as [number,number,number],projectionNormal:normal.toArray() as [number,number,number],
   direction:ray.direction.toArray() as [number,number,number],origin:ray.origin.toArray() as [number,number,number],surface:'volume',simulationTime:this.simulationTime,
   targetLabel:record?.catalog.name??'Volume'};
 },
 queueBreathImpulse(this:VolumeEngineCoreHost,input:BreathImpulseRequest):BreathOutcome{
  if(this.disposed||this.gpuDeviceLost||!this.advectVelocityForcePass||!Number.isFinite(this.simulationTime)||this.simulationTime<0||this.simulationTime>86400)return'unavailable';
  const request=parseBreathRequest(input);if(!request)return'invalid';
  for(let i=0;i<3;i++){
   const axis=i===0?'x':i===1?'y':'z',v=request.point[i],low=this.domainMinimum[axis],high=this.domainMaximum[axis];
   if(v<low-INTERACTION_POINT_QUANTUM||v>high+INTERACTION_POINT_QUANTUM)return'outside';
   request.point[i]=Math.max(low,Math.min(high,v));
  }
  const serial=((this.breathSerial??0)+1)>>>0,force=createBreathForce('breath-'+serial,request,this.simulationTime);
  if(!queueTransientFlowForce(this,force,DIRECTED_FLOW_PULSE))return'forces-full';
  this.breathSerial=serial;return'queued';
 },
 queueSelectionBreath(this:VolumeEngineCoreHost,settings:VolumeInteractionSettings):BreathOutcome{
  const record=this.emitters.get(this.selectedEmitterId??'');if(!record)return'outside';
  this.updateEmitterSpatialMetadata(record);
  const point=this.getInteractionSelectionPoint(record.id,settings.radius)??[record.worldCenter.x,record.worldBounds.max.y+.05,record.worldCenter.z];
  const right=this.interactionPickDirection.set(1,0,0).applyQuaternion(this.camera.quaternion);
  const request=breathRequestForDrag(point,point.map((v,i)=>v+right.getComponent(i)),120,settings);
  return request?this.queueBreathImpulse(request):'invalid';
 },
};
export function attachVolumeBreathOps(target:{prototype:Record<string,unknown>}):void {Object.assign(target.prototype,volumeBreathOps);}
