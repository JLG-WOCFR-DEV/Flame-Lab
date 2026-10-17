import {flowForceTimeGain,type AuthoredFlowForce} from './authoredFlowForces.ts';

/** Runtime companion only. The authored force parser/scene format is unchanged. */
export const DIRECTED_FLOW_PULSE='directed-flow-pulse-v1' as const;
export interface TransientFlowForce extends AuthoredFlowForce {response?:typeof DIRECTED_FLOW_PULSE}
export function transientFlowForceTimeGain(force:TransientFlowForce,end:number,dt:number):number {
 if(force.response!==DIRECTED_FLOW_PULSE)return flowForceTimeGain(force,end,dt);
 if(!force.enabled||!Number.isFinite(end)||!Number.isFinite(dt)||dt<=0||end<0)return 0;
 const overlap=Math.max(0,Math.min(end,force.start+force.duration)-Math.max(Math.max(0,end-dt),force.start));
 return overlap/force.duration;
}
