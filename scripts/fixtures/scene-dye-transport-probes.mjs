import {FrozenRendererFrames} from '/src/volume/frozenRendererFrames.ts';
import {advanceSourceLook} from './source-look-calibration-probes.mjs';
import {temperatureFieldHashes} from './jet-temperature-reconstruction-probes.mjs';
const check=(v,m)=>{if(!v)throw new Error(m);};
export async function prepareSceneDye(c,document,camera,{scheme,f1}){
 check(['semi-lagrangian','maccormack'].includes(scheme)&&typeof f1==='boolean','Invalid scene path');
 const e=c.engine;await e.prepareInteractiveMaterials();const d=structuredClone(document);d.simulationTime=0;Object.assign(d.controls,{paused:true,emissionEnabled:true,advectionScheme:scheme});
 await e.restoreSceneSessionSnapshot({document:d},{restoreFields:false,announce:false});Object.assign(c.controls,d.controls);e.applyControls(c.controls,false);e.applyCameraPose(camera);
 e.setFlameOptions({enabled:f1,lifespanSeconds:1,smokePerSecond:0,heatTarget:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0,activeBox:false});
 e.setFlameRenderOptions({enabled:false,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'});
 if(e.curlNoiseDirty){await c.compute(e.computeCurlNoisePass);e.curlNoiseDirty=false;}
 return {document:d,controls:{...c.controls},model:{...e.flameOptions},optics:e.getFlameRenderState(),camera:e.getCameraPose(),clock:e.simulationTime};
}
async function measures(c){const dye=await c.read(c.engine.dyeA),life=await c.read(c.engine.flameA);let density=0,temperature=0,fuel=0,lifeSum=0,temperatureMax=0,lifeMax=0;
 for(let i=0;i<life.length;i++){density+=dye[i*4];temperature+=dye[i*4+1];fuel+=dye[i*4+3];lifeSum+=life[i];temperatureMax=Math.max(temperatureMax,dye[i*4+1]);lifeMax=Math.max(lifeMax,life[i]);}
 check(dye.every(Number.isFinite)&&life.every(Number.isFinite),'Nonfinite scene state');return {density,temperature,fuel,lifeSum,temperatureMax,lifeMax,cellCount:life.length};}
export async function captureSceneDye(c,target,{f1}){
 const e=c.engine;await advanceSourceLook(c,Math.round(target*120-e.simulationTime*120));const clock=e.simulationTime,controls={...c.controls},camera=e.getCameraPose(),before=await temperatureFieldHashes(c),stats=await measures(c),seed=e.uRenderFrameIndex.value;
 const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost);await driver.freeze();const records=[];
 try{
  for(const optics of [false,...(f1?[true,false]:[])]){
   e.setFlameRenderOptions({enabled:optics,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'});
   const shots=[];for(let n=0;n<2;n++){let png,frame,calls;await driver.render(()=>{e.uRenderFrameIndex.value=202;frame=e.renderer.info.frame;const start=e.renderer.info.render.calls;e.renderPipeline.render();calls=e.renderer.info.render.calls-start;png=e.canvas.toDataURL('image/png').split(',')[1];});await c.runtime.device.queue.onSubmittedWorkDone();check(calls>=3,'Stale render');shots.push({png,frame,calls});}
   records.push({optics,shots,state:e.getFlameRenderState(),canvas:[e.canvas.width,e.canvas.height],budget:{requested:e.controlsSnapshot.raySteps,effective:e.lastEffectiveRaySteps,material:e.volumeMaterial.steps,scale:e.controlsSnapshot.renderScale}});
  }
 }finally{e.setFlameRenderOptions({enabled:false});e.uRenderFrameIndex.value=seed;await driver.release();}
 const after=await temperatureFieldHashes(c);check(JSON.stringify(before)===JSON.stringify(after),'Capture changed canonical fields');check(e.simulationTime===clock,'Capture advanced clock');check(JSON.stringify(camera)===JSON.stringify(e.getCameraPose()),'Camera changed');check(c.errors.length===0,c.errors.join(';'));
 return {target,clock,controls,camera,fieldHashesBefore:before,fieldHashesAfter:after,stats,records,loopRestored:e.renderer.getAnimationLoop()===null,errors:[...c.errors]};
}
