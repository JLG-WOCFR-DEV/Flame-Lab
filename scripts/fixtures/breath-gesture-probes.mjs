import {createBreathForce} from '/src/interactions/breathGesture.ts';
import {flowForceDelta} from '/src/volume/authoredFlowForces.ts';
import {DIRECTED_FLOW_PULSE} from '/src/volume/transientFlowForce.ts';
import {setAuthoredFlowForces,queueTransientFlowForce,syncAuthoredFlowForces} from '/src/volume/engine/volumeFlowForceOps.ts';
import {prepareGuided} from './flame-guided-probes.mjs';
import {runBakeCheckpointCase} from './flame-bake-checkpoint-probes.mjs';
import {runCancellableBakeTick} from '/src/volume/bakeCancellation.ts';
const check=(ok,text)=>{if(!ok)throw Error(text);},DT=1/120,smooth=v=>{const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t);};
export async function probeDirectedBreath(c){
 const e=c.engine;e.clearEmitterScene();e.reset();Object.assign(c.controls,{flowForces:[],emissionEnabled:false,collisionsEnabled:false,buoyancy:0,smokeWeight:0,turbulence:0,velocityDamping:0,paused:true});e.applyControls(c.controls,false);
 for(const k of['uBuoyancy','uWeight','uTurbulence','uVelDamping','uFloorFilmLift'])e[k].value=0;e.emitterWindSlots.forEach(s=>s.activity.value=0);
 const center=e.volumeCenter.toArray(),size=e.volumeWorldSize.toArray(),records=[];
 for(const test of[{name:'right',axis:[1,0,0],end:DT},{name:'left',axis:[-1,0,0],end:DT},{name:'up',axis:[0,1,0],end:DT},{name:'oblique',axis:[.6,0,.8],end:DT},{name:'partial-first',axis:[1,0,0],start:DT/2,end:DT},{name:'partial-last',axis:[1,0,0],start:0,end:.4+DT/2},{name:'expired',axis:[1,0,0],end:1}]){
  const f=createBreathForce('probe',{point:center,direction:test.axis,radius:Math.min(...size)*.35,strength:12},test.start??0);
  c.seed(e.velocityA,[0,0,0,0]);c.seed(e.dyeA,[0,0,0,0]);setAuthoredFlowForces(e,[]);e.transientFlowForces=[];queueTransientFlowForce(e,f,DIRECTED_FLOW_PULSE);syncAuthoredFlowForces(e,test.end,DT);e.uDt.value=DT;
  await c.compute(e.advectVelocityForcePass);const values=await c.read(e.velocityB);let violations=0,maxError=0,maxRatio=0,maxSpeed=0;
  // Independent continuous-wind oracle: the whole impulse is integrated across .4 s.
  const oracle={...f,kind:'wind',strength:f.strength/f.duration};
  for(let z=0;z<c.grid[2];z++)for(let y=0;y<c.grid[1];y++)for(let x=0;x<c.grid[0];x++){
   const uv=[(x+.5)/c.grid[0],(y+.5)/c.grid[1],(z+.5)/c.grid[2]],p=uv.map((v,k)=>(v-.5)*size[k]+center[k]),d=flowForceDelta([oracle],p,test.end,DT),fade=smooth(Math.min(...uv,...uv.map(v=>1-v))/.08),i=((z*c.grid[1]+y)*c.grid[0]+x)*4;
   maxSpeed=Math.max(maxSpeed,Math.hypot(values[i],values[i+1],values[i+2]));
   for(let k=0;k<4;k++){const expected=k===3?0:d[k]*fade,error=Math.abs(values[i+k]-expected),tolerance=.0001+Math.abs(expected)/1024;maxError=Math.max(maxError,error);maxRatio=Math.max(maxRatio,error/tolerance);if(!Number.isFinite(values[i+k])||error>tolerance)violations++;}
  }
  check(violations===0,test.name+' real shader/oracle mismatch '+violations+' ratio '+maxRatio);check(test.name==='expired'?maxSpeed===0:maxSpeed>0,test.name+' vacuous');records.push({...test,maxSpeed,maxError,maxRatio,violations,values:values.length});
 }
 setAuthoredFlowForces(e,[]);e.transientFlowForces=[];return{method:'real-force-advection-directed-pulse-v1',records};
}
const advance=async(c,count)=>{const e=c.engine;for(let i=0;i<count;i++)await runCancellableBakeTick(e.renderer,undefined,()=>{const t=e.simulationTime+DT;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(DT);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,DT);e.updateInteractionParticles(DT);});};
export async function probeBreathBake(c){
 const e=c.engine,result=await runBakeCheckpointCase(c,'breath',{
  failures:false,sequenceOptions:{frameCount:2,startTime:.2,fps:4,seed:20261017},prepareCase:async()=>{
   e.clearInteractionParticlePool();await prepareGuided(c,'bois','off');Object.assign(c.controls,{paused:true,temporalDenoise:false,embers:0,timelineEnabled:false});e.applyControls(c.controls,true);
   const r=[...e.emitters.values()][0];e.updateEmitterSettings(r.id,{timelineEnabled:false});e.igniteEmitter(r.id);await advance(c,240);await e.prepareBreathInteraction();
   const b=r.emissionWorldBounds,point=[(b.min.x+b.max.x)/2,b.max.y+.3,(b.min.z+b.max.z)/2];check(e.queueBreathImpulse({method:'screen-drag-breath-v1',point,direction:[1,0,0],radius:1.4,strength:12})==='queued','Breath queue rejected');await advance(c,6);
   check(e.breathSerial===1&&e.transientFlowForces.length===1&&e.transientFlowForces[0].response===DIRECTED_FLOW_PULSE,'Missing mid-pulse CPU state');e.uRenderFrameIndex.value=20261010%65536;e.renderPipeline.render();
  },
 });return{...result,imagesIdentical:result.beforeImage===result.afterImage,claim:'Transient directed impulse and serial restored; twelve-step native fields/CPU continuation. Session gesture is not an authored timeline event.'};
}
