import {prepareGuided,advanceGuided,captureGuided} from './flame-guided-probes.mjs';
async function hash(value){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',value))].map(v=>v.toString(16).padStart(2,'0')).join('');}
async function observe(c){
 const e=c.engine,s=await e.exportSceneSessionSnapshot({includeFields:true,fieldMigrationMode:'stretch'});
 const floor=s.visualFloorStain;
 return {time:e.simulationTime,controls:JSON.stringify(e.controlsSnapshot),camera:e.getCameraPose(),
  emitters:s.document.emitters.map(({id,settings,lifecycle,envelope,transform})=>({id,settings,lifecycle,envelope,transform})),
  dye:await hash(s.fields.dye.data),velocity:await hash(s.fields.velocity.data),
  floor:floor?{fuel:await hash(floor.fuel),heat:await hash(floor.heat),water:await hash(floor.water)}:null,
  flags:{snapshot:e.snapshotCaptureInProgress,running:e.running},stock:e.getEmitterSceneInfo().emitters[0].floorFilmStockFraction};
}
export async function runBakeCancellation(c){
 await prepareGuided(c,'nappe','off');await advanceGuided(c,360);await captureGuided(c);
 const before=await observe(c),cases=[];
 const verify=async(name,action)=>{
  let error=null;try{await action();}catch(e){error={name:e.name,message:e.message};}
  const after=await observe(c),restored=JSON.stringify(after)===JSON.stringify(before);
  cases.push({name,error,restored,after});if(!error||!restored)throw new Error(name+' did not reject and restore');
 };
 const pre=new AbortController();pre.abort();await verify('pre-aborted',()=>c.engine.bakeDeterministicFlipbook({signal:pre.signal}));
 const mid=new AbortController();let interruptedTime=null;
 const watch=setInterval(()=>{if(c.engine.simulationTime<before.time&&c.engine.simulationTime>=.1){interruptedTime=c.engine.simulationTime;mid.abort();}},4);
 try{await verify('mid-simulation',()=>c.engine.bakeDeterministicFlipbook({frameCount:4,startTime:20,signal:mid.signal}));}
 finally{clearInterval(watch);}
 if(interruptedTime===null)throw new Error('No real simulation interruption');
 const original=HTMLCanvasElement.prototype.toBlob;
 try{
  HTMLCanvasElement.prototype.toBlob=function(cb){cb(null);};
  await verify('encoding-error',()=>c.engine.bakeDeterministicFlipbook({frameCount:2,fps:24,startTime:1}));
 }finally{HTMLCanvasElement.prototype.toBlob=original;}
 const artifact=await c.engine.bakeDeterministicFlipbook({frameCount:2,fps:24,startTime:1,seed:20261010});
 const afterSuccess=await observe(c);if(JSON.stringify(afterSuccess)!==JSON.stringify(before))throw new Error('Successful bake lost fields or stock');
 const bytes=new Uint8Array(await artifact.blob.arrayBuffer());let binary='';for(const value of bytes)binary+=String.fromCharCode(value);
 return {method:'guided-film-bake-cancellation-and-restore-v1',result:'PASS',before,cases,interruptedTime,afterSuccess,
  sidecar:artifact.sidecar,png:btoa(binary),transientLifePolicy:'off in fixture; portable snapshots clear life, not a full transient checkpoint'};
}
