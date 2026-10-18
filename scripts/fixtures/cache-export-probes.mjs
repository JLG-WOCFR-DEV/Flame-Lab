// Explicit export campaign. No observation is installed in the runtime loop.
import {decodeSceneConfiguration} from '/src/scene/sceneConfiguration.ts';
import {runCancellableBakeTick} from '/src/volume/bakeCancellation.ts';
import {runBakeCheckpointCase} from './flame-bake-checkpoint-probes.mjs';
const check=(v,m)=>{if(!v)throw new Error(m);};
const hash=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(v=>v.toString(16).padStart(2,'0')).join('');
const base64=a=>{const parts=[];for(let i=0;i<a.length;i+=32768)parts.push(String.fromCharCode(...a.subarray(i,i+32768)));return btoa(parts.join(''));};
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function cacheState(c,raw=false){
 const e=c.engine,s=e.sceneLightCache;check(s?.options.enabled&&s.ready.value===1,'Cache not active/ready');
 await c.runtime.device.queue.onSubmittedWorkDone();const buffers={};
 for(const key of ['anchors','partials','result']){
  const data=await e.renderer.getArrayBufferAsync(s[key].value),floats=new Float32Array(data);
  check([...floats].every(Number.isFinite),'Nonfinite cache '+key);
  buffers[key]={sha256:await hash(data),bytes:data.byteLength};
  if(raw){const gzip=await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();buffers[key].gzip=base64(new Uint8Array(gzip));}
 }
 return {status:e.getFlameSceneLightStatus(),options:{...s.options},cpu:Object.fromEntries(['signature','lastStep','lastTime','dirty','updates','skips'].map(k=>[k,s[k]])),ready:s.ready.value,buffers};
}
const compact=s=>JSON.stringify({...s,buffers:Object.fromEntries(Object.entries(s.buffers).map(([k,v])=>[k,{sha256:v.sha256,bytes:v.bytes}]))});
export async function cacheExportCase(c,input){
 const e=c.engine,original=e.bakeDeterministicFlipbook,observations=[],prepared=[];let baseline;
 const prepare=async()=>{
  await e.setFlameSceneLightOptions({enabled:false});e.clearInteractionParticlePool();
  const decoded=await decodeSceneConfiguration(new Blob([input.json]),new Blob([bytes(input.bundle)]),c.controls);
  check(decoded.snapshot.document.quality===c.quality,'Native quality mismatch');check(decoded.configuration.look.sceneLights===false,'Original native source unexpectedly enabled');
  Object.assign(c.controls,decoded.snapshot.document.controls);await e.restoreSceneSessionSnapshot(decoded.snapshot,{restoreFields:false,announce:false});
  e.applyCameraPose(decoded.configuration.camera);e.setFlameOptions(decoded.configuration.look.flame);e.setFlameRenderOptions(decoded.configuration.look.optics);e.setFlamePostEmissionFusion(decoded.configuration.look.postEmissionFusion);e.setFlameBoundsFusion(false);
  Object.assign(c.controls,{paused:true});e.applyControls({...c.controls},false);
  if(c.controls.collisionsEnabled){await e.rebuildCollisionField({force:false});check(e.collisionStatus==='ready','Collision not ready');}
  if(e.curlNoiseDirty){await runCancellableBakeTick(e.renderer,undefined,()=>e.renderer.compute(e.computeCurlNoisePass));e.curlNoiseDirty=false;}
  await e.setFlameSceneLightOptions({enabled:true});
  for(let i=0;i<360;i++)await runCancellableBakeTick(e.renderer,undefined,()=>{const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(1/120);});
  await c.runtime.device.queue.onSubmittedWorkDone();await e.renderer.resolveTimestampsAsync('compute');e.uRenderFrameIndex.value=20261012%65536;
  baseline=await cacheState(c,prepared.length===0);prepared.push(baseline);
 };
 // Invoke the original synchronously: preserve its immediate reservation and
 // real concurrent-export rejection. Read only after an operation is terminal.
 e.bakeDeterministicFlipbook=function(options){const pending=original.call(this,options);return pending.then(async artifact=>{const after=await cacheState(c);check(compact(after)===compact(baseline),'Cache changed after successful export');observations.push({outcome:'success',after});return artifact;},async error=>{if(!e.bakeCaptureInProgress&&!e.activeBakeCheckpoint){const after=await cacheState(c);check(compact(after)===compact(baseline),'Cache changed after rejected export: '+error.message);observations.push({outcome:'rejected',error:{name:error.name,message:error.message},after});}throw error;});};
 let result;try{result=await runBakeCheckpointCase(c,input.kind,{cache:true,failures:true,prepareCase:prepare,sequenceOptions:{frameCount:2,startTime:1,fps:4,seed:20261012}});}finally{e.bakeDeterministicFlipbook=original;}
 const configuration=await e.exportSceneConfiguration();check(configuration.configuration.look.sceneLights===true,'Export omitted cache enable flag');
 const checked=await decodeSceneConfiguration(configuration.json,configuration.bundle,c.controls);check(!checked.snapshot.fields,'Configuration contains GPU state');
 result.cacheProof={before:prepared[0],restorations:observations,repeatInitial:prepared[1],afterContinuation:await cacheState(c,true)};
 result.configuration={json:await configuration.json.text(),bundle:base64(new Uint8Array(await configuration.bundle.arrayBuffer())),document:checked.snapshot.document};
 result.sourceDocument=JSON.parse(input.json);result.collision={enabled:c.controls.collisionsEnabled,status:e.collisionStatus};
 result.scope='Explicit development GPU campaign from received native recipes; cache enabled only; no native application export, portable cache checkpoint, performance or visual-quality qualification';return result;
}
