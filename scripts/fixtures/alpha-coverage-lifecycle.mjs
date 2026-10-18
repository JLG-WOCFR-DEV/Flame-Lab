import * as THREE from 'three/webgpu';
import {AlphaCoverageCapture} from '/src/volume/AlphaCoverageCapture.ts';
const check=(v,m)=>{if(!v)throw new Error(m);};
export function trackAlphaAllocations(device){
 const records=[],originals={};let onMap=null;
 for(const [method,kind,label]of [['createTexture','texture','Flame Lab export alpha coverage'],['createBuffer','buffer','Flame Lab export alpha readback']]){
  originals[method]=device[method];device[method]=function(descriptor){const resource=originals[method].call(this,descriptor);if(descriptor.label===label){const record={kind,label,size:descriptor.size,destroyed:0};records.push(record);const destroy=resource.destroy.bind(resource);resource.destroy=()=>{record.destroyed++;destroy();};if(kind==='buffer'){const map=resource.mapAsync.bind(resource);resource.mapAsync=async(...args)=>{await map(...args);onMap?.();};}}return resource;};
 }
 return {records,onMap(callback){onMap=callback;},state(){return {textures:records.filter(v=>v.kind==='texture').length,buffers:records.filter(v=>v.kind==='buffer').length,live:records.filter(v=>v.destroyed===0).length,doubleDestroy:records.filter(v=>v.destroyed>1).length};},release(){for(const [k,v]of Object.entries(originals))device[k]=v;}};
}
function state(e){const r=e.renderer;return {background:e.scene.background?.getHex?.()??null,color:r.getClearColor(new THREE.Color()).getHex(),alpha:r.getClearAlpha(),target:r.getRenderTarget(),mrt:r.getMRT(),toneMapping:r.toneMapping,colorSpace:r.outputColorSpace,xr:r.xr.enabled,autoClear:r.autoClear,transparent:r.transparent,opaque:r.opaque,layers:e.camera.layers.mask,override:e.scene.overrideMaterial,context:r.contextNode};}
export async function alphaLifecycle(c){
 const e=c.engine,tracker=trackAlphaAllocations(c.runtime.device),cases=[];
 const savedReservation=e.snapshotCaptureInProgress;
 let outsideError;try{new AlphaCoverageCapture(e);}catch(error){outsideError=error.message;}
 check(outsideError?.includes('export explicite réservé')&&tracker.records.length===0,'Capture accepted outside an explicit export');
 e.snapshotCaptureInProgress=true;
 const same=(a,b)=>Object.keys(a).every(k=>a[k]===b[k]);
 try{
  const baseline=state(e),capture=new AlphaCoverageCapture(e);
  try{for(let i=0;i<3;i++){await capture.capture();check(same(state(e),baseline),'Renderer state changed after readback');}}finally{capture.dispose();}
  cases.push({name:'reuse-three-readbacks',restored:true,lifetime:tracker.state()});check(tracker.state().textures===1&&tracker.state().buffers===3&&tracker.state().live===0,'Coverage target/staging not reused or freed');
  const abort=new AbortController(),cancel=new AlphaCoverageCapture(e);tracker.onMap(()=>abort.abort());let error;
  try{await cancel.capture(abort.signal);}catch(v){error={name:v.name,message:v.message};}finally{tracker.onMap(null);cancel.dispose();}
  check(error?.name==='AbortError'&&same(state(e),baseline)&&tracker.state().live===0,'Abort during actual map did not restore/free');cases.push({name:'abort-after-map',error,restored:true,lifetime:tracker.state()});
  const fault=new AlphaCoverageCapture(e),render=e.renderer.render;error=null;
  try{e.renderer.render=()=>{throw new Error('Injected alpha render fault');};await fault.capture();}catch(v){error={name:v.name,message:v.message};}finally{e.renderer.render=render;fault.dispose();}
  check(error?.message==='Injected alpha render fault'&&same(state(e),baseline)&&tracker.state().live===0,'Render fault did not restore/free');cases.push({name:'render-fault',error,restored:true,lifetime:tracker.state()});
  const late=new AlphaCoverageCapture(e);tracker.onMap(()=>e.dispose());error=null;
  try{await late.capture();}catch(v){error={name:v.name,message:v.message};}finally{tracker.onMap(null);late.dispose();}
  window.alphaLifecycleLate={error,disposed:e.disposed,lifetime:tracker.state(),allocations:structuredClone(tracker.records)};
  check(error&&e.disposed&&tracker.state().live===0&&tracker.state().doubleDestroy===0,'Late engine disposal leaked alpha resources');cases.push({name:'dispose-after-map',error,disposed:e.disposed,lifetime:tracker.state()});
  return {method:'alpha-coverage-explicit-readback-lifecycle-v1',cases,allocations:tracker.records,lifetime:tracker.state(),driverMemoryMeasured:false};
 }finally{e.snapshotCaptureInProgress=savedReservation;tracker.release();}
}
