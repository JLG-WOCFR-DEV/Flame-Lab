import {Fn,uniform,vec3} from 'three/tsl';
import {sceneLightResponse,sceneLightHistoryBlend} from '/src/volume/flameSceneLightModel.ts';
import {prepareCalibration,advanceCalibration} from './flame-calibration-probes.mjs';
import {prepareGuided,advanceGuided} from './flame-guided-probes.mjs';
import {benchmarkRenderModes} from './flame-reconstruction-probes.mjs';
const N=32768,BLOCKS=512;
const check=(condition,message)=>{if(!condition)throw new Error(message)};
async function read(c){const s=c.engine.sceneLightCache;await c.runtime.device.queue.onSubmittedWorkDone();
 return {partials:Array.from(new Float32Array(await c.engine.renderer.getArrayBufferAsync(s.partials.value))),
   result:Array.from(new Float32Array(await c.engine.renderer.getArrayBufferAsync(s.result.value))),
   anchors:Array.from(s.anchors.value.array),status:c.engine.getFlameSceneLightStatus()};}
function sums(data){return Array.from({length:8},(_,slot)=>{const sum=[0,0,0,0];for(let b=0;b<BLOCKS;b++)for(let k=0;k<4;k++)sum[k]+=data.partials[(slot*BLOCKS+b)*4+k];return sum});}
function verify(c,data,previous,blend=1){const e=c.engine,volume=e.volumeWorldSize.x*e.volumeWorldSize.y*e.volumeWorldSize.z;
 const totals=sums(data);let maxRelativeError=0;
 const reference=totals.flatMap((s,slot)=>sceneLightResponse(s.slice(0,3),volume,N,c.controls.pointLightIntensity*.35,e.sceneLightCache.options.gain,previous?.slice(slot*4,slot*4+3),blend));
 reference.forEach((v,i)=>{const error=Math.abs(data.result[i]-v)/Math.max(1,Math.abs(v));maxRelativeError=Math.max(maxRelativeError,error);check(Number.isFinite(data.result[i])&&data.result[i]>=0,'Non-finite/negative lamp');check(error<2e-5,'GPU response differs from double oracle '+i+' '+error)});
 return {totals,reference,maxRelativeError,responseInputs:{worldVolume:volume,sampleCount:N,strength:c.controls.pointLightIntensity*.35,gain:e.sceneLightCache.options.gain,previous:previous??Array(32).fill(0),blend}};}
function setAnchor(c,record,position){const v=record.pointLight.getWorldPosition(new record.root.position.constructor());record.root.position.add(new v.constructor(...position).sub(v));record.root.updateMatrixWorld(true);}
async function hashes(c){const hash=async v=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',v))].map(v=>v.toString(16).padStart(2,'0')).join('');return {dye:await hash(await c.read(c.engine.dyeA)),velocity:await hash(await c.read(c.engine.velocityA)),flame:await hash(await c.read(c.engine.flameA))};}
export async function sceneLightSynthetic(c){const e=c.engine;
 check(!e.sceneLightCache,'Default allocated a cache');await e.setFlameSceneLightOptions({enabled:false,gain:.07});check(!e.sceneLightCache,'Disabled option allocated GPU resources');e.clearEmitterScene();e.reset();e.addGroundFlameEmitter();
 Object.assign(c.controls,{pointLightIntensity:4});e.applyControls({...c.controls},false);
 const rgb=uniform(vec3(2,1,.5)); // Uniform RGB also lets this phase test NaN/Infinity safely.
 e.volumeMaterial.scatteringEmissiveNode=Fn(()=>rgb);
 const one=e.emitters.values().next().value;
 setAnchor(c,one,e.volumeCenter.toArray());
 const records=[];
 check((await e.setFlameSceneLightOptions({enabled:true})).gain===.07,'Disabled options were lost');await e.setFlameSceneLightOptions({gain:.05});let d=await read(c),v=verify(c,d);
 check(v.totals[one.slot][3]===N,'Single-anchor partition count');check(v.totals[one.slot][0]===N*2,'Single-anchor RGB reduction');records.push({phase:'one',...d,...v});
 const savedSize=e.volumeWorldSize.clone(),savedCenter=e.uVolumeCenter.value.clone(),updatesBeforeDomain=e.getFlameSceneLightStatus().updates;
 e.volumeWorldSize.x*=1.125;e.uVolumeWorldSize.value.copy(e.volumeWorldSize);e.uVolumeCenter.value.x+=.375;e.updateEmitterLighting(c.controls,0);
 const domain=await read(c),domainResponse=verify(c,domain);check(domain.status.updates===updatesBeforeDomain+1,'Domain metrics did not invalidate cache');
 e.volumeWorldSize.copy(savedSize);e.uVolumeWorldSize.value.copy(savedSize);e.uVolumeCenter.value.copy(savedCenter);e.updateEmitterLighting(c.controls,0);
 for(let i=1;i<8;i++)await e.duplicateEmitter(one.id);
 const live=[...e.emitters.values()];
 live.forEach((r,i)=>setAnchor(c,r,e.volumeCenter.toArray().map((v,k)=>v+e.volumeWorldSize.getComponent(k)*(((i>>k)&1)? .25:-.25))));
 e.updateEmitterLighting(c.controls,0);d=await read(c);v=verify(c,d);
 check(v.totals.every(s=>s[3]===4096),'Eight octants must each own 4096 samples');records.push({phase:'octants',...d,...v});
 live.forEach(r=>setAnchor(c,r,e.volumeCenter.toArray()));e.updateEmitterLighting(c.controls,0);d=await read(c);v=verify(c,d);
 check(v.totals[live[0].slot][3]===N&&v.totals.filter((s,i)=>i!==live[0].slot).every(s=>s[3]===0),'Tie must choose lower slot');records.push({phase:'tie',...d,...v});
 const updates=d.status.updates;
 const pose=e.getCameraPose();e.applyCameraPose({...pose,position:[pose.position[0]+1,...pose.position.slice(1)]});e.updateEmitterLighting(c.controls,0);
 check(e.getFlameSceneLightStatus().updates===updates,'Camera/paused frame changed cache');
 rgb.value.set(0,0,0);e.simulationTime=1/120;e.updateEmitterLighting(c.controls,1/120);check(e.getFlameSceneLightStatus().updates===updates,'Cadence updated at first step');
 e.simulationTime=2/120;e.updateEmitterLighting(c.controls,1/120);const history=await read(c);v=verify(c,history,d.result,sceneLightHistoryBlend(2/120,.08,false));records.push({phase:'history',...history,...v});
 // Changing controls refreshes the current gas; stopping emission never forces
 // the lamps to zero while the synthetic hot field is still present.
 rgb.value.set(2,1,.5);c.controls.emissionEnabled=false;e.applyControls({...c.controls},false);e.updateEmitterLighting(c.controls,0);d=await read(c);v=verify(c,d);records.push({phase:'source-cut-hot-field',...d,...v});
 rgb.value.set(Infinity,1,1);await e.setFlameSceneLightOptions({enabled:true});d=await read(c);check(d.result.every(v=>v===0),'Infinity not rejected');records.push({phase:'infinity',...d,...verify(c,d)});
 rgb.value.set(NaN,1,1);await e.setFlameSceneLightOptions({enabled:true});d=await read(c);check(d.result.every(v=>v===0),'NaN not rejected');records.push({phase:'nan',...d,...verify(c,d)});
 rgb.value.set(2,1,.5);await e.setFlameSceneLightOptions({gain:0});d=await read(c);check(d.result.every((v,i)=>i%4===3||v===0),'Zero gain emits light');records.push({phase:'zero-gain',...d,...verify(c,d)});
 const field=await e.captureFieldSnapshot();await e.restoreFieldSnapshot(field,'stretch');check(!e.getFlameSceneLightStatus().ready,'Direct field restore left stale lamps');
 e.reset();check(!e.getFlameSceneLightStatus().ready,'Reset left stale lamps');
 e.updateEmitterLighting(c.controls,0);e.removeEmitter(live[1].id);e.updateEmitterLighting(c.controls,0);d=await read(c);check(sums(d)[live[1].slot][3]===0,'Removed slot still active');
 await e.setFlameSceneLightOptions({enabled:false});check([...e.emitters.values()].every(r=>!r.pointLight.colorNode),'Rollback retained GPU light nodes');
 // The GPU dispatches really execute, then the continuation is delayed. A
 // newer disable must win when this older explicit operation resumes.
 const compute=e.renderer.computeAsync.bind(e.renderer);let release;const gate=new Promise(r=>release=r);
 e.renderer.computeAsync=async nodes=>{await compute(nodes);await gate};
 const pending=e.setFlameSceneLightOptions({enabled:true});await e.setFlameSceneLightOptions({enabled:false});release();const late=await pending;e.renderer.computeAsync=compute;
 check(!late.enabled&&!e.getFlameSceneLightStatus().ready,'Late enable overwrote disable');
 return {method:'scene-light-synthetic-partition-response-v1',records,cameraHold:true,cadence:true,domainInvalidated:true,domainProbe:{...domain,...domainResponse},restoreInvalidated:true,resetInvalidated:true,removedSlotZero:true,rollback:true,lateDisableWins:true,defaultUnallocated:true};}
export async function prepareSceneLightShape(c,kind){
 if(kind==='torch'||kind==='jet'){await prepareCalibration(c,kind,'combined');c.render=()=>{c.engine.applyControls({...c.controls},false);c.engine.updateEmitterLighting(c.controls,0);c.engine.renderPipeline.render()};await advanceCalibration(c,120);}
 else {await prepareGuided(c,kind,'combined');await advanceGuided(c,360);c.render=()=>{c.engine.applyControls({...c.controls},false);c.engine.updateEmitterLighting(c.controls,0);c.engine.renderPipeline.render()};}
 return {kind,quality:c.quality,time:c.engine.simulationTime,fields:await hashes(c),camera:c.engine.getCameraPose()};}
export async function captureSceneLight(c){
 const png=await new Promise((resolve,reject)=>requestAnimationFrame(()=>{try{c.render();resolve(c.engine.canvas.toDataURL('image/png').split(',')[1])}catch(e){reject(e)}}));
 const data=c.engine.sceneLightCache?await read(c):null;
 return {png,status:c.engine.getFlameSceneLightStatus(),fields:await hashes(c),...(data?{cache:data,...verify(c,data)}:{})};}
export async function sceneLightCost(c){const e=c.engine;
 const clockStart=e.simulationTime;let frame=0,dispatches=0,windowDispatches=0;
 const result=await benchmarkRenderModes(c,{method:'scene-light-fixed-step-renderer-queue-bracket-v4',modes:['off','on'],configure:()=>{},
   prepare:async mode=>{await e.renderer.resolveTimestampsAsync('compute');e.simulationTime=clockStart;e.updateTemporalUniforms(clockStart);await e.setFlameSceneLightOptions({enabled:mode==='on'});frame=0;windowDispatches=0;},
   beforeFrame:()=>{frame++;e.simulationTime+=2/120;e.updateTemporalUniforms(e.simulationTime);const d=e.updateEmitterLighting(c.controls,2/120);dispatches+=d;windowDispatches+=d;},
   framesPerWindow:121,maxFramesPerSegment:60,warmupFrames:12,rounds:5,
   afterWindow:async(mode,round)=>{const pool=e.renderer.backend.timestampQueryPool.compute;const queryCount=pool?.currentQueryIndex??0;await e.renderer.resolveTimestampsAsync('compute');return {mode,round,frames:frame,simulationTime:e.simulationTime,cacheDispatches:windowDispatches,status:e.getFlameSceneLightStatus(),computeQueries:{beforeResolve:queryCount,max:pool?.maxQueries??0,afterResolve:pool?.currentQueryIndex??0},cache:await read(c)}}});
 await e.setFlameSceneLightOptions({enabled:false});return {...result,dispatches,clockStart,fixedClockStep:2/120,computeQueriesResolvedAtWindowEnd:true,heldSimulationFields:true,cacheUpdatesInsideQueueSpan:true};}
export async function sceneLightLateDispose(c){const e=c.engine,compute=e.renderer.computeAsync.bind(e.renderer);let release;const gate=new Promise(r=>release=r);
 e.renderer.computeAsync=async nodes=>{await compute(nodes);await gate};const pending=e.setFlameSceneLightOptions({enabled:true});
 const cache=e.sceneLightCache;e.dispose();release();let rejected=false;try{await pending}catch{rejected=true}
 const released=[cache.anchors,cache.partials,cache.result].every(n=>!e.renderer.backend.has(n.value));
 check(rejected&&released&&cache.disposed,'Late enable disposal leaked owned buffers');return {rejected,released,disposed:cache.disposed};}

export async function sceneLightDynamic(c){const e=c.engine,fieldsBefore=await hashes(c);
 await e.setFlameSceneLightOptions({enabled:true});const hot=await read(c),camera=e.getCameraPose();
 e.applyCameraPose({...camera,position:[camera.position[0]+1,...camera.position.slice(1)]});e.updateEmitterLighting(c.controls,0);const cameraHold=e.getFlameSceneLightStatus().updates===hot.status.updates;
 const hue=c.controls.fireHue;c.controls.fireHue=hue+90;e.applyControls({...c.controls},false);e.updateEmitterLighting(c.controls,0);const palette=await read(c);
 check(palette.result.some((v,i)=>i%4<3&&Math.abs(v-hot.result[i])>1e-5),'Palette did not update lamp colour');
 c.controls.fireHue=hue;c.controls.emissionEnabled=false;e.applyControls({...c.controls},false);e.updateEmitterLighting(c.controls,0);const cut=await read(c);
 check(cut.result.some((v,i)=>i%4<3&&v>0),'Stopping source erased hot-field light');
 const first=e.emitters.values().next().value;first.root.position.x+=1;first.root.updateMatrixWorld(true);const previous=cut.status.updates;e.updateEmitterLighting(c.controls,0);const moved=await read(c);check(moved.status.updates===previous+1,'Moved source did not invalidate');
 const fieldsAfter=await hashes(c);check(JSON.stringify(fieldsBefore)===JSON.stringify(fieldsAfter),'Light probes changed simulated fields');
 e.reset();check(!e.getFlameSceneLightStatus().ready,'Reset retained old field colour');e.updateEmitterLighting(c.controls,0);const cold=await read(c);check(cold.result.every(v=>v===0),'Cleared gas retained stale light');
 await e.setFlameSceneLightOptions({enabled:false});return {cameraHold,fieldsBefore,fieldsAfter,hot:{...hot,...verify(c,hot)},palette,cut,moved,cold,sourceCutKeptHotField:true,resetCleared:true};}
