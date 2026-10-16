import {benchmarkRenderModes} from './flame-reconstruction-probes.mjs';
import {prepareRecipeCalibration,advanceGuided} from './flame-recipe-calibration-probes.mjs';
export async function benchmarkRecipeFrames(c,kind){
 const e=c.engine;
 const result=await benchmarkRenderModes(c,{method:'guided-fixed-substeps-whole-volume-frame-cost-v3',
  modes:['off','smoke-tail','gentle'],configure:()=>{},
  lastFrameCapture:()=>e.canvas.toDataURL('image/png').split(',')[1],
  async afterWindow(mode,round){const dye=await c.read(e.dyeA),life=await c.read(e.flameA);
   return {mode,round,simulationTime:e.simulationTime,dye:c.summary(dye),life:c.summary(life),scene:e.getEmitterSceneInfo(),collisionStatus:e.collisionStatus,errors:[...c.errors]};},framesPerWindow:121,warmupFrames:12,rounds:5,
  async prepare(variant){await prepareRecipeCalibration(c,kind,variant);await advanceGuided(c,360);e.uRenderFrameIndex.value=20261010%65536;c.render();await c.runtime.device.queue.onSubmittedWorkDone();},
  beforeFrame(){
   for(let i=0;i<2;i++){
    const next=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,next);e.simulationTime=next;
    e.updateTemporalUniforms(next);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);
   }
   e.updateEmitterLighting(c.controls,1/60);e.updateInteractionParticles(1/60);
   e.uRenderFrameIndex.value=(e.uRenderFrameIndex.value+1)%65536;
  }});
 const dye=await c.read(e.dyeA),life=await c.read(e.flameA);
 return {...result,kind,quality:c.quality,grid:c.grid,simulation:{fixedDt:1/120,substepsPerFrame:2,startTime:3,endTime:3+121/60},
  fieldsAfter:{dye:c.summary(dye),life:c.summary(life)},
  scope:'Chrome development fixture, full fixed-step volume frame; excludes React/UI/adaptive catch-up; not native app SLA'};
}
