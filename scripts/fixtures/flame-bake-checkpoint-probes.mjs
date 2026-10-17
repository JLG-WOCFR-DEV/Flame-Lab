import {prepareCalibration} from './flame-calibration-probes.mjs';
import {prepareGuided} from './flame-guided-probes.mjs';
import {runCancellableBakeTick} from '/src/volume/bakeCancellation.ts';
const hash=async v=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',v))].map(v=>v.toString(16).padStart(2,'0')).join('');
const textureKeys=['velocityA','velocityB','dyeA','dyeB','dyeMacCormack','divergence','pressureA','pressureB','flameA','flameB','flameSource','curlNoise','coarseDensity'];
const check=(ok,text)=>{if(!ok)throw new Error(text)};
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
const same=(a,b)=>canonical(a)===canonical(b);
function differences(a,b,path=''){const out=[];if(JSON.stringify(a)===JSON.stringify(b))return out;if(!a||!b||typeof a!=='object'||typeof b!=='object')return [{path,before:a,after:b}];for(const k of new Set([...Object.keys(a),...Object.keys(b)]))out.push(...differences(a[k],b[k],path+'.'+k));return out;}
const base64=a=>{const pieces=[];for(let i=0;i<a.length;i+=32768)pieces.push(String.fromCharCode(...a.subarray(i,i+32768)));return btoa(pieces.join(''));};
function trackCopies(device){const texture=device.createTexture,buffer=device.createBuffer,rows=[];let faultAfter=null;
 function watch(resource,descriptor,kind){if(!descriptor.label?.startsWith('Flame Lab bake checkpoint'))return resource;const row={kind,destroyed:0};rows.push(row);const destroy=resource.destroy;resource.destroy=function(){row.destroyed++;return destroy.call(this);};if(faultAfter!==null&&rows.filter(r=>!r.destroyed).length>faultAfter){resource.destroy();throw new Error('Injected checkpoint allocation failure');}return resource;}
 device.createTexture=function(d){return watch(texture.call(this,d),d,'texture');};device.createBuffer=function(d){return watch(buffer.call(this,d),d,'buffer');};
 return {rows,fault(n){faultAfter=n;},snapshot(){return {texturesCreated:rows.filter(r=>r.kind==='texture').length,buffersCreated:rows.filter(r=>r.kind==='buffer').length,destroyed:rows.filter(r=>r.destroyed===1).length,live:rows.filter(r=>!r.destroyed).length,doubleDestroy:rows.filter(r=>r.destroyed>1).length};},release(){device.createTexture=texture;device.createBuffer=buffer;}};
}
async function readTexture(c,texture){const t=c.engine.getNativeTexture(texture),bpp=t.format==='r32float'?4:8,levels=[],parts=[];
 for(let level=0;level<t.mipLevelCount;level++){const grid=[t.width,t.height,t.depthOrArrayLayers].map(n=>Math.max(1,Math.floor(n/2**level))),row=Math.ceil(grid[0]*bpp/256)*256;
  const staging=c.runtime.device.createBuffer({size:row*grid[1]*grid[2],usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  try{const encoder=c.runtime.device.createCommandEncoder();encoder.copyTextureToBuffer({texture:t,mipLevel:level},{buffer:staging,bytesPerRow:row,rowsPerImage:grid[1]},grid);c.runtime.device.queue.submit([encoder.finish()]);await staging.mapAsync(GPUMapMode.READ);const data=staging.getMappedRange().slice(0);levels.push({level,grid,bytesPerRow:row,bytes:data.byteLength});parts.push(new Uint8Array(data));}finally{staging.destroy();}
 }
 const data=new Uint8Array(parts.reduce((n,p)=>n+p.byteLength,0));let offset=0;for(const p of parts){data.set(p,offset);offset+=p.byteLength;}return {data:data.buffer,format:t.format,grid:[t.width,t.height,t.depthOrArrayLayers],levels};}

async function readBuffer(c,buffer){const staging=c.runtime.device.createBuffer({size:buffer.size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});try{const encoder=c.runtime.device.createCommandEncoder();encoder.copyBufferToBuffer(buffer,0,staging,0,buffer.size);c.runtime.device.queue.submit([encoder.finish()]);await staging.mapAsync(GPUMapMode.READ);return staging.getMappedRange().slice(0);}finally{staging.destroy();}}
async function observe(c,saveFields=false){const e=c.engine,fields={},payloads=[];
 for(const key of textureKeys){const backend=e.renderer.backend,native=backend.get(e[key]).texture;if(!native)continue;const data=await readTexture(c,e[key]);fields[key]=await hash(data.data);
  if(saveFields&&['flameA','pressureA'].includes(key)){const gzip=await new Response(new Blob([data.data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();payloads.push({key,...data,data:undefined,sha256:fields[key],gzip:base64(new Uint8Array(gzip))});}
 }
 const attributes={emissionAccumulator:e.emissionAccumulator.value,flameBoundsRaw:e.flameBoundsRaw.value,flameBoundsActive:e.flameBoundsActive.value,interactionCapsules:e.interactionCapsuleAttribute,sceneLightAnchors:e.sceneLightCache?.anchors.value,sceneLightPartials:e.sceneLightCache?.partials.value,sceneLightResult:e.sceneLightCache?.result.value};
 for(const [key,a]of Object.entries(attributes))if(a&&e.renderer.backend.has(a)){const buffer=e.renderer.backend.get(a).buffer;if(buffer)fields[key]=await hash(await readBuffer(c,buffer));}
 const session=await e.exportSceneSessionSnapshot({includeFields:false}),floor=session.visualFloorStain;
 const {savedAt:wallSavedAt,...logicalDocument}=session.document;
 const cpu={time:e.simulationTime,controls:e.controlsSnapshot,camera:e.getCameraPose(),document:logicalDocument,wood:session.woodVfx??null,
  waterSteam:e.waterSteam??null,transientForces:e.transientFlowForces??[],breathSerial:e.breathSerial??0,burstProcessedTick:e.burstProcessedTick??-1,challengeRun:e.challengeRun??null,challengeSerial:e.challengeSerial??0,steamAppearance:e.steamAppearanceSlots?.map(s=>({position:s.positionRadius.value.toArray(),strength:s.strength.value}))??[],steamActive:e.uSteamActiveCount?.value??0,
  floor:floor?{fuel:await hash(floor.fuel),heat:await hash(floor.heat),water:await hash(floor.water),stock:e.getEmitterSceneInfo().emitters.map(r=>r.floorFilmStockFraction??null)}:null,
  floorPresentation:e.floorFilmPresentation?{rgba:await hash(e.floorFilmPresentation.rgba),initial:await hash(e.floorFilmPresentation.initial),position:e.floorFilmPresentation.overlay.position.toArray(),quaternion:e.floorFilmPresentation.overlay.quaternion.toArray(),scale:e.floorFilmPresentation.overlay.scale.toArray()}:null,
  fuelReaction:e.fuelReactionActive,flameReady:e.flameFieldReady,optical:e.uFlameOpticalActive.value,hybrid:e.hybridBudget,
  lights:[...e.emitters.values()].map(r=>({id:r.id,slot:r.slot,intensity:r.pointLight.intensity,
    distance:r.pointLight.distance,colour:r.pointLight.color.toArray(),position:r.pointLight.position.toArray(),shadow:r.pointLight.castShadow})),
  interaction:{queue:e.interactionStrokeQueue,sustain:e.interactionSustainStroke,count:e.interactionCapsuleCount,velocity:e.interactionVelocityPending,particleAt:e.interactionSustainParticleAt,pool:e.interactionParticlePool?{count:e.interactionParticlePool.count,serial:e.interactionParticlePool.writeSerial,ages:await hash(e.interactionParticlePool.ages),colors:await hash(e.interactionParticlePool.colors),presentedColors:await hash(e.interactionParticleMesh.instanceColor.array),positions:await hash(e.interactionParticlePool.positions)}:null}};
 return {fields,cpu:JSON.parse(JSON.stringify(cpu)),payloads};}
async function advance(c,steps){const e=c.engine;for(let i=0;i<steps;i++)await runCancellableBakeTick(e.renderer,undefined,()=>{const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(1/120);});await c.runtime.device.queue.onSubmittedWorkDone();await e.renderer.resolveTimestampsAsync('compute');}
async function prepare(c,kind,cache){const e=c.engine;
 // A fresh independent reference needs the same particle model, including
 // its write serial; normal reset deliberately keeps cumulative telemetry.
 e.clearInteractionParticlePool();
 if(['nappe','bois','piece'].includes(kind))await prepareGuided(c,kind,'combined');else await prepareCalibration(c,kind,'combined');
 Object.assign(c.controls,{paused:true,qualityPolicy:'fixed',adaptiveSimulationQuality:false,pressureIterations:c.profile.defaultPressureIterations,raySteps:c.profile.defaultRaySteps,renderScale:c.profile.defaultRenderScale,advectionScheme:'maccormack',vorticityConfinement:.25});
 e.applyControls({...c.controls},false);e.setFlameOptions({activeBox:true});e.setFlameRenderOptions({enabled:true,opacity:.4,brightness:1});await e.setFlameSceneLightOptions({enabled:cache});
 if(e.curlNoiseDirty){await runCancellableBakeTick(e.renderer,undefined,()=>e.renderer.compute(e.computeCurlNoisePass));e.curlNoiseDirty=false;}
 await advance(c,30);e.uRenderFrameIndex.value=20261010%65536;
}
async function image(c){return new Promise((resolve,reject)=>requestAnimationFrame(()=>{try{c.engine.renderPipeline.render();resolve(c.engine.canvas.toDataURL('image/png').split(',')[1]);}catch(e){reject(e);}}));}
export async function runBakeCheckpointCase(c,kind,{cache=false,failures=true,prepareCase=null,sequenceOptions={frameCount:2,startTime:1,fps:4,seed:20261010}}={}){
 const prepareFixture=()=>prepareCase?prepareCase(c,kind,cache):prepare(c,kind,cache);
 const e=c.engine;await prepareFixture();const copies=trackCopies(c.runtime.device);const before=await observe(c,true),beforeImage=await image(c),cases=[];let readCalls=0;
 const nativeRead=e.readNativeTexture3D;e.readNativeTexture3D=function(...args){readCalls++;return nativeRead.apply(this,args);};
 const verify=async(name,action,reject=true)=>{let artifact,error;try{artifact=await action();}catch(failure){error={name:failure.name,message:failure.message};}const after=await observe(c),restored=same(before.fields,after.fields)&&same(before.cpu,after.cpu),receipt=e.lastBakeCheckpointReceipt;
  check(restored,name+' did not restore: '+JSON.stringify({error,receipt,fields:differences(before.fields,after.fields),cpu:differences(before.cpu,after.cpu)}));check(reject?!!error:!error,name+' had unexpected outcome: '+JSON.stringify(error));if(!['pre-aborted','allocation-failure'].includes(name))check(receipt?.captured&&receipt.restored&&receipt.released,name+' leaked or did not restore GPU checkpoint');
  check(e.activeBakeCheckpoint===null&&!e.snapshotCaptureInProgress&&!e.bakeCaptureInProgress&&!e.running,'Bake lock/loop not released');const lifetime=copies.snapshot();check(lifetime.live===0&&lifetime.doubleDestroy===0,'Native checkpoint copies leaked');cases.push({name,error,restored,after,receipt,lifetime});return artifact;};
 let artifact;const actualCaptureTimes=[],toBlobOriginal=HTMLCanvasElement.prototype.toBlob;
 try{
  HTMLCanvasElement.prototype.toBlob=function(...args){actualCaptureTimes.push(e.simulationTime);return toBlobOriginal.apply(this,args);};
  artifact=await verify('successful-sequence',()=>e.bakeDeterministicFlipbook({output:'sequence',...sequenceOptions}),false);
  HTMLCanvasElement.prototype.toBlob=toBlobOriginal;check(actualCaptureTimes.length===artifact.sequenceManifest.frames.length&&actualCaptureTimes.every((t,i)=>Math.abs(t-artifact.sequenceManifest.frames[i].simulationTime)<1e-9),'Actual capture schedule differs');
  if(failures){await verify('concurrent-bake',async()=>{const first=e.bakeDeterministicFlipbook({output:'sequence',frameCount:1,startTime:.1});let secondError;try{await e.bakeDeterministicFlipbook({output:'sequence',frameCount:1,startTime:.1});}catch(failure){secondError=failure;}await first;check(secondError?.message.includes('déjà en cours'),'Concurrent export was accepted');throw secondError;});try{copies.fault(2);await verify('allocation-failure',()=>e.bakeDeterministicFlipbook({output:'sequence',frameCount:1,startTime:.1}));}finally{copies.fault(null);}check(cases.at(-1).error.message==='Injected checkpoint allocation failure','Allocation fault was not hit');const pre=new AbortController();pre.abort();await verify('pre-aborted',()=>e.bakeDeterministicFlipbook({output:'sequence',signal:pre.signal}));
   const mid=new AbortController();let interruptedTime=null;const watch=setInterval(()=>{if(e.simulationTime<before.cpu.time&&e.simulationTime>=.025){interruptedTime=e.simulationTime;mid.abort();}},2);try{await verify('mid-simulation',()=>e.bakeDeterministicFlipbook({output:'sequence',frameCount:3,startTime:5,signal:mid.signal}));}finally{clearInterval(watch);}check(interruptedTime!==null,'No real interruption');cases.at(-1).interruptedTime=interruptedTime;
   const toBlob=HTMLCanvasElement.prototype.toBlob;let n=0;try{HTMLCanvasElement.prototype.toBlob=function(cb,...args){if(++n===2){cb(null);return;}return toBlob.call(this,cb,...args);};await verify('second-png-error',()=>e.bakeDeterministicFlipbook({output:'sequence',frameCount:3,startTime:.1}));}finally{HTMLCanvasElement.prototype.toBlob=toBlob;}
   const late=new AbortController(),restore=e.restoreSceneSessionSnapshot,click=HTMLAnchorElement.prototype.click;let downloads=0;try{e.restoreSceneSessionSnapshot=async function(...args){const result=await restore.apply(this,args);late.abort();return result;};HTMLAnchorElement.prototype.click=function(){downloads++;};await verify('abort-final-restore',()=>e.downloadDeterministicFlipbook({output:'sequence',frameCount:1,startTime:.1,signal:late.signal}));}finally{e.restoreSceneSessionSnapshot=restore;HTMLAnchorElement.prototype.click=click;}check(downloads===0,'Late abort downloaded');
  }
 }finally{HTMLCanvasElement.prototype.toBlob=toBlobOriginal;e.readNativeTexture3D=nativeRead;copies.release();}
 check(readCalls===0,'Bake read simulation fields back to CPU');const afterImage=await image(c);
 await advance(c,12);const futureAfterBake=await observe(c);
 await prepareFixture();const repeatBefore=await observe(c);check(same(before.fields,repeatBefore.fields),'Initial fixture is not repeatable: '+JSON.stringify(differences(before.fields,repeatBefore.fields)));const initialCpu=structuredClone(before.cpu),repeatCpu=structuredClone(repeatBefore.cpu);initialCpu.interaction.particleAt=0;repeatCpu.interaction.particleAt=0;check(same(initialCpu,repeatCpu),'Initial CPU fixture differs: '+JSON.stringify(differences(initialCpu,repeatCpu)));await advance(c,12);const futureDirect=await observe(c);
 check(same(futureAfterBake.fields,futureDirect.fields),'Future GPU trajectory differs after bake');
 const afterCpu=structuredClone(futureAfterBake.cpu),directCpu=structuredClone(futureDirect.cpu);
 // The two independent initial user strokes have distinct performance.now()
 // origins. Immediate restoration still checks that absolute marker exactly.
 afterCpu.interaction.particleAt-=before.cpu.interaction.particleAt;directCpu.interaction.particleAt-=repeatBefore.cpu.interaction.particleAt;
 check(same(afterCpu,directCpu),'Future CPU trajectory differs after bake: '+JSON.stringify(differences(afterCpu,directCpu)));
 return {method:'actual-native-bake-checkpoint-and-continuation-v1',kind,quality:c.quality,cache,before,cases,afterImage,beforeImage,futureAfterBake,futureDirect,repeatBefore,actualCaptureTimes,futureCpuWallClockPolicy:'relative-to-own-initial-stroke; absolute-restoration-checked',simulationReadCallsDuringBake:readCalls,nativeCopyLifetime:copies.snapshot(),archive:base64(new Uint8Array(await artifact.blob.arrayBuffer())),manifest:artifact.sequenceManifest};
}

export async function runBakeCheckpointDispose(c){await prepare(c,'torch',false);const e=c.engine,copies=trackCopies(c.runtime.device),toBlob=HTMLCanvasElement.prototype.toBlob;let error;
 try{HTMLCanvasElement.prototype.toBlob=function(cb){e.dispose();cb(null);};try{await e.bakeDeterministicFlipbook({output:'sequence',frameCount:1,startTime:.1});}catch(failure){error={name:failure.name,message:failure.message};}}
 finally{HTMLCanvasElement.prototype.toBlob=toBlob;copies.release();}
 const lifetime=copies.snapshot();check(error&&e.disposed&&!e.running&&!e.snapshotCaptureInProgress&&e.activeBakeCheckpoint===null&&lifetime.live===0&&lifetime.doubleDestroy===0,'Late dispose leaked or resumed the engine');
 return {method:'native-bake-checkpoint-late-dispose-v1',error,disposed:e.disposed,running:e.running,receipt:e.lastBakeCheckpointReceipt,lifetime};}

export async function runBakeCheckpointEarlyDispose(c){const e=c.engine,copies=trackCopies(c.runtime.device);let error;const pending=e.bakeDeterministicFlipbook({output:'sequence',frameCount:1,startTime:1});e.dispose();try{await pending;}catch(failure){error={name:failure.name,message:failure.message};}finally{copies.release();}const lifetime=copies.snapshot();check(error&&e.disposed&&!e.bakeCaptureInProgress&&!e.snapshotCaptureInProgress&&e.activeBakeCheckpoint===null&&lifetime.texturesCreated===0&&lifetime.buffersCreated===0,'Early dispose allocated or kept the reservation');return {method:'native-bake-checkpoint-early-dispose-v1',error,disposed:e.disposed,reserved:e.bakeCaptureInProgress,lifetime};}
