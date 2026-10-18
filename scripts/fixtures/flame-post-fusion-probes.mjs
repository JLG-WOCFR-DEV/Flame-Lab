import {prepareCalibration,advanceCalibration} from './flame-calibration-probes.mjs';
import {prepareRecipeCalibration,advanceGuided} from './flame-recipe-calibration-probes.mjs';
import {benchmarkRenderModes} from './flame-reconstruction-probes.mjs';
const hash=async values=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',values))].map(v=>v.toString(16).padStart(2,'0')).join('');
async function fields(c,names=['dyeA','flameA','velocityA']){
 const result={};for(const name of names){const data=await c.read(c.engine[name]);result[name]={sha256:await hash(data),...c.summary(data)};}return result;
}
function equal(a,b){return Object.keys(a).every(k=>a[k].sha256===b[k].sha256);}
export async function syntheticFusion(c){
 const e=c.engine,result=[];
 const inputs=[
 {name:'combined',life:1,smoke:.8,heat:5,target:12,dt:1/120},
 {name:'smoke-only',life:.6,smoke:.2,heat:0,target:0,dt:1/120},
 {name:'heat-only',life:.35,smoke:0,heat:.03,target:8,dt:1/120},
 {name:'zero-lifespan',life:0,smoke:.8,heat:5,target:12,dt:1/120},
 {name:'depletion',life:.01,smoke:.8,heat:5,target:12,dt:1/30},
 {name:'saturation',life:3600,smoke:10000,heat:10000,target:12,dt:1/30},
 ];
 for(const input of inputs){
  const runs=[];
  for(const fused of [false,true]){
   e.setFlameOptions({enabled:true,lifespanSeconds:input.life,smokePerSecond:input.smoke,heatStrengthPerSecond:input.heat,heatTarget:input.target});e.uDt.value=input.dt;
   const ordinal=(x,y,z)=>(x+7*y+13*z)%8;
   c.seed(e.flameB,(x,y,z)=>[0,.001,.2,.5,1,-.2,1.2,.8][ordinal(x,y,z)]);
   c.seed(e.flameSource,(x,y,z)=>[1,0,.8,.1,0,.4,0,1.2][ordinal(x,y,z)]);
   c.seed(e.flameA,0);c.seed(e.dyeA,(x,y,z)=>{
    const i=ordinal(x,y,z);return [[0,0,0,0],[.1,.5,.25,.75],[1,8,.5,1],[65504,12,1,2],[-1,-1,3,4],[10,13,.3,.8],[65500,11.9,.2,.6],[.7,2,.9,.1]][i];});
   c.seed(e.dyeB,[0,0,0,0]);
   await c.compute(...(fused?[e.flameOutputsFinalizePass,e.commitAdvectedDyePass]:[e.flameOutputsPass,e.commitAdvectedDyePass,e.finalizeFlamePass]));
   runs.push(await fields(c,['dyeA','dyeB','flameA']));
  }
  result.push({input,reference:runs[0],fused:runs[1],bitExact:equal(...runs)});
 }
 e.setFlamePostEmissionFusion(false);return {grid:c.grid,cases:result,errors:[...c.errors]};
}
export async function simulationFusion(c,kind){
 const e=c.engine,guided=['nappe','bois','piece'].includes(kind),checkpoints=guided?[0,120,360,720,960,1440]:[0,120,360,480],runs=[];
 for(const fused of [false,true]){
  if(guided)await prepareRecipeCalibration(c,kind,'gentle');else await prepareCalibration(c,kind,'combined');
  e.setFlamePostEmissionFusion(fused);const records=[];
  for(const step of checkpoints){await (guided?advanceGuided:advanceCalibration)(c,step);
   records.push({step,simulationTime:e.simulationTime,dispatches:c.calibration.dispatches,fields:await fields(c),collisionStatus:e.collisionStatus});}
  runs.push(records);
 }
 const comparisons=runs[0].map((reference,i)=>({step:reference.step,bitExact:equal(reference.fields,runs[1][i].fields),dispatchesRemoved:reference.dispatches-runs[1][i].dispatches,expectedRemoved:reference.step}));
 e.setFlamePostEmissionFusion(false);
 return {kind,quality:c.quality,grid:c.grid,runs,comparisons,errors:[...c.errors],rollback:e.flamePostEmissionFusionEnabled===false};
}
export async function benchmarkFusion(c,kind){
 const e=c.engine;
 return await benchmarkRenderModes(c,{method:'flame-post-emission-fusion-full-frame-v1',modes:['reference','fused'],configure:()=>{},framesPerWindow:121,warmupFrames:12,rounds:5,
 async prepare(mode){await prepareRecipeCalibration(c,kind,'gentle');e.setFlamePostEmissionFusion(mode==='fused');await advanceGuided(c,360);e.uRenderFrameIndex.value=20261010%65536;c.render();await c.runtime.device.queue.onSubmittedWorkDone();},
 beforeFrame(){for(let i=0;i<2;i++){const next=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,next);e.simulationTime=next;e.updateTemporalUniforms(next);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);}e.updateEmitterLighting(c.controls,1/60);e.updateInteractionParticles(1/60);e.uRenderFrameIndex.value=(e.uRenderFrameIndex.value+1)%65536;},
 async afterWindow(mode,round){return {mode,round,simulationTime:e.simulationTime,fields:await fields(c),collisionStatus:e.collisionStatus,errors:[...c.errors]};},
 lastFrameCapture:()=>e.canvas.toDataURL('image/png').split(',')[1]});
}
