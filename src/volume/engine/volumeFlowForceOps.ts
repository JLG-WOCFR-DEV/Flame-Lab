import { Vector4 } from 'three/webgpu';
import { If, cross, float, max, smoothstep, uniform, vec3 } from 'three/tsl';
import { FLOW_FORCE_MAX_DELTA_SPEED, MAX_AUTHORED_FLOW_FORCES, parseAuthoredFlowForces } from '../authoredFlowForces.ts';
import type { AuthoredFlowForce } from '../authoredFlowForces.ts';
import type { TslNode } from './volumeEngineHost';
import {DIRECTED_FLOW_PULSE,transientFlowForceTimeGain,type TransientFlowForce} from '../transientFlowForce.ts';
interface FlowForceSlot { centerRadius:TslNode; axisStrength:TslNode; kind:TslNode; gain:TslNode }
export interface FlowForceHost {
  authoredFlowForces: AuthoredFlowForce[];
  transientFlowForces?: TransientFlowForce[];
  authoredFlowForceSlots: FlowForceSlot[];
  uFlowForceActiveCount: TslNode;
}
export function createFlowForceUniforms(host: FlowForceHost): void {
  host.authoredFlowForces=[];host.transientFlowForces=[];host.uFlowForceActiveCount=uniform(0);
  host.authoredFlowForceSlots=Array.from({length:MAX_AUTHORED_FLOW_FORCES},()=>({
    centerRadius:uniform(new Vector4(0,0,0,1)),axisStrength:uniform(new Vector4(0,1,0,0)),kind:uniform(0),gain:uniform(0),
  }));
}
export function setAuthoredFlowForces(host: FlowForceHost, value: unknown): void {
  const forces=parseAuthoredFlowForces(value ?? []);host.authoredFlowForces=forces;
  const spare=MAX_AUTHORED_FLOW_FORCES-forces.length;
  if(host.transientFlowForces&&host.transientFlowForces.length>spare)host.transientFlowForces.splice(0,host.transientFlowForces.length-spare);
  host.authoredFlowForceSlots.forEach((slot,index)=>{
    const f=forces[index];slot.gain.value=0;slot.kind.value=f?{wind:1,vortex:2,impulse:3}[f.kind]:0;
    if(f){slot.centerRadius.value.set(...f.center,f.radius);slot.axisStrength.value.set(...f.axis,f.strength);}
  });
  host.uFlowForceActiveCount.value=0;
}
/** Eight slots in total. Only the oldest transient force may be recycled. */
export function queueTransientFlowForce(host:FlowForceHost,force:AuthoredFlowForce,response?:typeof DIRECTED_FLOW_PULSE):boolean {
  if(response!==undefined&&(response!==DIRECTED_FLOW_PULSE||force.kind!=='impulse'))throw new Error('Réponse de force temporaire invalide.');
  const [valid]=parseAuthoredFlowForces([force]),spare=MAX_AUTHORED_FLOW_FORCES-host.authoredFlowForces.length;
  if(spare<=0)return false;
  const pending=host.transientFlowForces??(host.transientFlowForces=[]);
  if(pending.length>=spare)pending.shift();pending.push(response?{...valid,response}:valid);return true;
}
/** Called only for encoded fixed substeps. Paused rendering never emits an impulse. */
export function syncAuthoredFlowForces(host: FlowForceHost, end: number, dt: number): void {
  const pending=host.transientFlowForces;
  if(pending)for(let i=pending.length-1;i>=0;i--){
    const f=pending[i],expired=f.response===DIRECTED_FLOW_PULSE
      ?end-dt>=f.start+f.duration-1e-9:end>f.start+f.duration+1e-9;
    if(expired)pending.splice(i,1);
  }
  if(!host.authoredFlowForces.length&&!pending?.length){host.uFlowForceActiveCount.value=0;return;}
  let active=0;
  host.authoredFlowForceSlots.forEach((slot,index)=>{
    const f:TransientFlowForce|undefined=host.authoredFlowForces[index]??pending?.[index-host.authoredFlowForces.length];
    const gain=f && f.strength!==0?transientFlowForceTimeGain(f,end,dt):0;
    if(index>=host.authoredFlowForces.length){
      slot.kind.value=f?(f.response===DIRECTED_FLOW_PULSE?4:{wind:1,vortex:2,impulse:3}[f.kind]):0;
      if(f){slot.centerRadius.value.set(...f.center,f.radius);slot.axisStrength.value.set(...f.axis,f.strength);}
    }
    slot.gain.value=gain;if(gain!==0)active++;
  });
  host.uFlowForceActiveCount.value=active;
}
/** Existing velocity advection only, before the historical boundary/solid masking. */
export function applyAuthoredFlowForceNode(host: FlowForceHost, position:TslNode, velocity:TslNode): void {
  If(host.uFlowForceActiveCount.greaterThan(0),()=>{
    const delta:TslNode=vec3(0).toVar();
    for(const slot of host.authoredFlowForceSlots) {
      If(slot.gain.greaterThan(0),()=>{
        const offset=position.sub(slot.centerRadius.xyz),distance=offset.length();
        const direction:TslNode=slot.axisStrength.xyz.toVar();
        If(slot.kind.equal(2),()=>direction.assign(cross(slot.axisStrength.xyz,offset)))
          .ElseIf(slot.kind.equal(3),()=>direction.assign(offset.div(max(distance,1e-8))));
        const weight=smoothstep(0,1,float(1).sub(distance.div(slot.centerRadius.w)).clamp(0,1));
        delta.addAssign(direction.mul(slot.axisStrength.w).mul(slot.gain).mul(weight));
      });
    }
    delta.mulAssign(float(FLOW_FORCE_MAX_DELTA_SPEED).div(max(delta.length(),FLOW_FORCE_MAX_DELTA_SPEED)));
    velocity.addAssign(delta);
  });
}
