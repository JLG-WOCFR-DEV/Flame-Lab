import { Vector3, Vector4 } from 'three/webgpu';
import {burstEmissionGain} from '../../interactions/burstTimeline.ts';
import { If, float, max, mix, smoothstep, uniform, vec3 } from 'three/tsl';
import { DIRECTIONAL_LAUNCH_RELAXATION, directionalSourceDirection } from '../directionalSource.ts';
import type { DirectionalEmitterSource } from '../directionalSource';
import type { EngineAny, TslNode } from './volumeEngineHost';
interface Slot { originRadius:TslNode; directionSpeed:TslNode; amounts:TslNode }
export interface DirectionalSourceHost {
  directionalSourceSlots:Slot[]; uDirectionalSourceActiveCount:TslNode;
  directionalOriginScratch:Vector3; directionalDirectionScratch:Vector3;
  emitters:Map<string,EngineAny>; controlsSnapshot:EngineAny; simulationTime:number; uDt:TslNode;
}
export function createDirectionalSourceUniforms(host:DirectionalSourceHost):void {
  host.uDirectionalSourceActiveCount=uniform(0);host.directionalOriginScratch=new Vector3();host.directionalDirectionScratch=new Vector3();
  host.directionalSourceSlots=Array.from({length:8},()=>({originRadius:uniform(new Vector4(0,0,0,1)),directionSpeed:uniform(new Vector4(0,1,0,0)),amounts:uniform(new Vector4(0,0,0,1))}));
}
/** No geometry mutation or readback; the sweep changes only the source direction. */
export function syncDirectionalSources(host:DirectionalSourceHost,time=host.simulationTime):void {
  for(const slot of host.directionalSourceSlots)slot.amounts.value.z=0;
  let active=0;
  for(const record of host.emitters.values()){
    const source:DirectionalEmitterSource|undefined=record.settings.directionalSource;if(!source)continue;
    const slot=host.directionalSourceSlots[record.slot];if(!slot)continue;
    const enabled=host.controlsSnapshot.emissionEnabled&&record.envelope>0.0001&&record.allocatedSampleCount>0&&record.settings.surfaceEmissionRate>0&&(record.settings.smokeDensity>0||record.settings.temperature>0);
    const rate=enabled?record.settings.surfaceEmissionRate*record.envelope
      *((host.controlsSnapshot.flowForces?.length??0)<8?burstEmissionGain(record.settings.burstEvents,time):1):0;
    host.directionalOriginScratch.set(...source.originLocal).applyMatrix4(record.root.matrixWorld);
    host.directionalDirectionScratch.set(...directionalSourceDirection(source,time)).transformDirection(record.root.matrixWorld);
    const p=host.directionalOriginScratch,d=host.directionalDirectionScratch;
    slot.originRadius.value.set(p.x,p.y,p.z,source.radius);slot.directionSpeed.value.set(d.x,d.y,d.z,source.speed);
    slot.amounts.value.set(record.settings.smokeDensity,record.settings.temperature,rate,source.length);if(rate>0)active++;
  }
  host.uDirectionalSourceActiveCount.value=active;
}
function weight(slot:Slot,position:TslNode):TslNode {
  const offset=position.sub(slot.originRadius.xyz),along=offset.dot(slot.directionSpeed.xyz).clamp(0,slot.amounts.w),distance=offset.sub(slot.directionSpeed.xyz.mul(along)).length();
  return float(1).sub(smoothstep(slot.originRadius.w.mul(.15),slot.originRadius.w,distance)).mul(slot.amounts.z);
}
/** Prescribed, bounded relaxation toward the weighted nozzle launch velocity. */
export function applyDirectionalSourceVelocity(host:DirectionalSourceHost,position:TslNode,velocity:TslNode):void {
  If(host.uDirectionalSourceActiveCount.greaterThan(0),()=>{
    const total:TslNode=float(0).toVar(),target:TslNode=vec3(0).toVar();
    for(const slot of host.directionalSourceSlots)If(slot.amounts.z.greaterThan(0),()=>{
      const w=weight(slot,position);total.addAssign(w);target.addAssign(slot.directionSpeed.xyz.mul(slot.directionSpeed.w).mul(w));
    });
    If(total.greaterThan(0),()=>{
      const alpha=float(1).sub(total.mul(host.uDt).mul(-DIRECTIONAL_LAUNCH_RELAXATION).exp());
      velocity.assign(mix(velocity,target.div(max(total,.0001)),alpha));
    });
  });
}
/** Same atomic resolve as surfaces; directional sources reserve their existing sample allocation. */
export function applyDirectionalSourceEmission(host:DirectionalSourceHost,position:TslNode,density:TslNode,temperature:TslNode):void {
  If(host.uDirectionalSourceActiveCount.greaterThan(0),()=>{
    for(const slot of host.directionalSourceSlots)If(slot.amounts.z.greaterThan(0),()=>{
      const dose=weight(slot,position).mul(host.uDt);
      density.addAssign(dose.mul(slot.amounts.x).mul(.32));temperature.addAssign(dose.mul(slot.amounts.y).mul(1.55));
    });
  });
}
