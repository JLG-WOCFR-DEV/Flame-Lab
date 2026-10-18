import { Group, Vector3 } from 'three/webgpu';
import { createDirectionalSource, directionalSourceDirection, directionalSourceWeight, DIRECTIONAL_SWEEP_METHOD, DIRECTIONAL_LAUNCH_RELAXATION } from '/src/volume/directionalSource.ts';
import { syncDirectionalSources } from '/src/volume/engine/volumeDirectionalSourceOps.ts';
import { createSourceRecipeSnapshot, sourceRecipeCamera } from '/src/workbench/sourceRecipes.ts';
import { float16BitsToFloat32 } from '/src/volume/fieldMigration.ts';
import { runCancellableBakeTick } from '/src/volume/bakeCancellation.ts';
const DT=1/120;
const check=(ok,m)=>{if(!ok)throw new Error(m)};
const hash=async a=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',a))].map(v=>v.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>a.length===b.length&&new Uint32Array(a.buffer).every((v,i)=>v===new Uint32Array(b.buffer)[i]);
const smooth=v=>{const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t)};
export async function directionalOperatorProbes(c) {
 const e=c.engine;e.clearEmitterScene();e.reset();
 Object.assign(c.controls,{flowForces:[],emissionEnabled:true,collisionsEnabled:false,buoyancy:0,smokeWeight:0,turbulence:0,velocityDamping:0,paused:true});e.applyControls({...c.controls},false);
 for(const k of ['uBuoyancy','uWeight','uTurbulence','uVelDamping','uFloorFilmLift'])e[k].value=0;
 e.emitterWindSlots.forEach(s=>s.activity.value=0);e.setFlameOptions({enabled:false});
 const center=e.volumeCenter.toArray(),size=e.volumeWorldSize.toArray();
 const source=()=>({...createDirectionalSource(),directionLocal:[1,0,0],radius:.9,length:1.2,speed:10});
 const sweep={method:DIRECTIONAL_SWEEP_METHOD,axisLocal:[0,1,0],amplitudeRadians:Math.PI/4,periodSeconds:4,startsAt:0};
 const tests=[{name:'empty',sources:[]},{name:'straight',sources:[source()]},{name:'sweep-quarter',time:1,sources:[{...source(),sweep}]},
  {name:'sweep-opposite',time:3,sources:[{...source(),sweep}]},{name:'rotated-scaled-root',rotation:Math.PI/2,scale:[2,.5,1],sources:[{...source(),originLocal:[.2,0,0]}]},
  {name:'cold-smoke',temperature:0,sources:[source()]},{name:'source-cut',off:true,sources:[source()]},
  {name:'zero-rate',rate:0,sources:[source()]},{name:'zero-envelope',envelope:0,sources:[source()]},
  {name:'zero-allocation',allocation:0,sources:[source()]},{name:'eight-overlap',sources:Array.from({length:8},()=>({...source(),speed:20}))}];
 const records=[];
 try {
  for(const t of tests){
   e.emitters.clear();c.controls.emissionEnabled=!t.off;e.controlsSnapshot.emissionEnabled=!t.off;
   const expected=[];
   for(const [slot,s] of t.sources.entries()){
    const root=new Group();root.position.fromArray(center);root.rotation.z=t.rotation??0;root.scale.fromArray(t.scale??[1,1,1]);root.updateMatrixWorld(true);
    const record={slot,root,envelope:t.envelope??1,allocatedSampleCount:t.allocation??128,settings:{directionalSource:s,surfaceEmissionRate:t.rate??1,smokeDensity:4,temperature:t.temperature??10}};
    e.emitters.set('probe-'+slot,record);const enabled=!t.off&&record.envelope>.0001&&record.allocatedSampleCount>0&&record.settings.surfaceEmissionRate>0;
    expected.push({source:s,origin:new Vector3(...s.originLocal).applyMatrix4(root.matrixWorld).toArray(),direction:new Vector3(...directionalSourceDirection(s,t.time??DT)).transformDirection(root.matrixWorld).toArray(),rate:enabled?record.envelope*record.settings.surfaceEmissionRate:0,temperature:record.settings.temperature,smokeDensity:record.settings.smokeDensity});
   }
   syncDirectionalSources(e,t.time??DT);e.uDt.value=DT;c.seed(e.velocityA,[0,0,0,0]);c.seed(e.dyeA,[0,0,0,0]);c.seed(e.dyeB,[0,0,0,0]);await c.compute(e.clearEmissionPass);
   await c.compute(e.advectVelocityDirectionalPass,e.resolveDirectionalEmissionPass);const values=await c.read(e.velocityB),dye=await c.read(e.dyeA);let violations=0,active=0,maxError=0,maxRatio=0,maxSpeed=0,smoke=0,heat=0;
   for(let z=0;z<c.grid[2];z++)for(let y=0;y<c.grid[1];y++)for(let x=0;x<c.grid[0];x++){
    const uv=[(x+.5)/c.grid[0],(y+.5)/c.grid[1],(z+.5)/c.grid[2]],p=uv.map((v,k)=>(v-.5)*size[k]+center[k]),i=((z*c.grid[1]+y)*c.grid[0]+x)*4;
    let total=0,density=0,temperature=0,target=[0,0,0];
    for(const item of expected){const w=directionalSourceWeight(item.source,p,item.origin,item.direction)*item.rate;total+=w;density+=DT*w*item.smokeDensity*.32;temperature+=DT*w*item.temperature*1.55;for(let k=0;k<3;k++)target[k]+=item.direction[k]*item.source.speed*w;}
    const alpha=1-Math.exp(-DIRECTIONAL_LAUNCH_RELAXATION*total*DT),fade=smooth(Math.min(...uv,...uv.map(v=>1-v))/.08),v=target.map(n=>total>0?n/Math.max(total,.0001)*alpha*fade:0);
    if(total>0)active++;maxSpeed=Math.max(maxSpeed,Math.hypot(values[i],values[i+1],values[i+2]));smoke+=dye[i];heat+=dye[i+1];
    for(const [actual,wanted] of [[values[i],v[0]],[values[i+1],v[1]],[values[i+2],v[2]],[values[i+3],0],[dye[i],density],[dye[i+1],Math.min(12,temperature)],[dye[i+2],0],[dye[i+3],0]]){
     const error=Math.abs(actual-wanted),tolerance=.0001+Math.abs(wanted)/1024;maxError=Math.max(maxError,error);maxRatio=Math.max(maxRatio,error/tolerance);if(!Number.isFinite(actual)||error>tolerance)violations++;
    }
   }
   check(violations===0,t.name+' CPU/GPU mismatch '+violations+' ratio '+maxRatio);
   if(!['empty','source-cut','zero-rate','zero-envelope','zero-allocation'].includes(t.name))check(active>0&&smoke>0&&maxSpeed>0,t.name+' vacuous');
   else check(maxSpeed===0&&smoke===0&&heat===0,t.name+' should be inert');
   if(t.name==='cold-smoke')check(heat===0,'Cold source injected heat');check(maxSpeed<=20,'Launch velocity exceeded prescribed maximum');
   records.push({name:t.name,time:t.time??DT,activeCount:e.uDirectionalSourceActiveCount.value,activeVoxels:active,maxError,maxRatio,maxSpeed,smoke,heat,violations,velocitySha256:await hash(values),dyeSha256:await hash(dye)});
  }
  e.emitters.clear();syncDirectionalSources(e,DT);c.seed(e.velocityA,(x,y,z)=>[Math.sin(x)*.2,Math.cos(y)*.1,Math.sin(z)*.3,0]);
  await c.compute(e.advectVelocityPass);const classic=await c.read(e.velocityB);await c.compute(e.advectVelocityDirectionalPass);const variant=await c.read(e.velocityB);check(same(classic,variant),'Inactive directional advection changed the historical field');
  c.seed(e.dyeB,(x,y,z)=>[.1+x*.001,.2,0,0]);await c.compute(e.resolveEmissionPass);const dyeClassic=await c.read(e.dyeA);await c.compute(e.resolveDirectionalEmissionPass);const dyeVariant=await c.read(e.dyeA);check(same(dyeClassic,dyeVariant),'Inactive directional resolve changed the historical field');
  return {method:'directional-source-held-input-gpu-v1',dt:DT,grid:c.grid,worldCenter:center,worldSize:size,tolerance:'absolute 0.0001 + abs(expected)/1024, declared before measurement',records,idleParity:{exact:true,velocity:await hash(classic),dye:await hash(dyeClassic)},readbacks:'explicit phases only'};
 }finally{e.emitters.clear();syncDirectionalSources(e,DT);}
}
async function nativeField(c,texture){
 const gpu=c.engine.getNativeTexture(texture),channels=gpu.format==='r32float'?1:4,bpp=channels===1?4:8,row=Math.ceil(c.grid[0]*bpp/256)*256;
 check(['r32float','rgba16float'].includes(gpu.format),'Unexpected field format');const buffer=c.runtime.device.createBuffer({size:row*c.grid[1]*c.grid[2],usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
 try{const encoder=c.runtime.device.createCommandEncoder();encoder.copyTextureToBuffer({texture:gpu},{buffer,bytesPerRow:row,rowsPerImage:c.grid[1]},{width:c.grid[0],height:c.grid[1],depthOrArrayLayers:c.grid[2]});c.runtime.device.queue.submit([encoder.finish()]);await buffer.mapAsync(GPUMapMode.READ);const view=new DataView(buffer.getMappedRange()),a=new Float32Array(c.n*channels);
  for(let z=0;z<c.grid[2];z++)for(let y=0;y<c.grid[1];y++)for(let x=0;x<c.grid[0];x++){const i=(z*c.grid[1]+y)*c.grid[0]+x,o=(z*c.grid[1]+y)*row+x*bpp;for(let k=0;k<channels;k++)a[i*channels+k]=channels===1?view.getFloat32(o,true):float16BitsToFloat32(view.getUint16(o+k*2,true));}return a;
 }finally{buffer.destroy();}
}
async function fields(c){const result={};for(const name of ['velocityA','dyeA','flameA','pressureA']){const a=await nativeField(c,c.engine[name]);check(a.every(Number.isFinite),'Non-finite '+name);result[name]=await hash(a);}return result;}
async function prepare(c,id,animated=true){
 const e=c.engine,snapshot=createSourceRecipeSnapshot(id,c.controls,c.quality,'GPU qualification');
 if(id==='animated-jet'&&!animated)snapshot.document.emitters[0].settings.directionalSource.sweep=null;
 Object.assign(c.controls,snapshot.document.controls,{raySteps:c.profile.defaultRaySteps,renderScale:c.profile.defaultRenderScale,denoise:c.profile.defaultDenoise,bloom:c.profile.defaultBloom,qualityPolicy:'fixed',adaptiveSimulationQuality:false});snapshot.document.controls={...c.controls};
 await e.restoreSceneSessionSnapshot(snapshot,{restoreFields:false,announce:false});e.applyCameraPose({...sourceRecipeCamera(id),freeFly:false});e.setFlameOptions({enabled:false});e.setFlameRenderOptions({enabled:false,reconstruction:'linear',depthMode:'historical'});e.setFlamePostEmissionFusion(false);
 if(e.curlNoiseDirty){await c.compute(e.computeCurlNoisePass);e.curlNoiseDirty=false;}
 c.render=()=>{e.applyControls({...c.controls},false);e.uRenderFrameIndex.value=20261011%65536;e.renderPipeline.render();};return snapshot;
}
async function advance(c,steps){let dispatches=0;for(let i=0;i<steps;i++){const e=c.engine,time=e.simulationTime+DT;await runCancellableBakeTick(e.renderer,undefined,()=>{e.processEmitterTimeline(c.controls,time);e.simulationTime=time;e.updateTemporalUniforms(time);e.updateCollisionMotionUniforms(DT);dispatches+=e.encodeSimulationStep(c.controls);});if(i%24===23)await c.runtime.device.queue.onSubmittedWorkDone();}await c.runtime.device.queue.onSubmittedWorkDone();return dispatches;}
export async function directionalSceneProbes(c,id){
 const e=c.engine,records=[];let sourceSnapshot;
 for(const mode of id==='animated-jet'?['straight','animated','replay']:['on','replay']){
  sourceSnapshot=await prepare(c,id,mode!=='straight');const record=e.emitters.values().next().value,matrix=record.root.matrixWorld.toArray();let dispatches=0;const phases=[];
  for(const target of id==='impulse'?[120,240,300]:[120,240]){dispatches+=await advance(c,target-(phases.at(-1)?.steps??0));const h=await fields(c),d=await c.read(e.dyeA),v=await c.read(e.velocityA);let smoke=0,heat=0,maxSpeed=0;for(let i=0;i<c.n;i++){smoke+=d[i*4];heat+=d[i*4+1];maxSpeed=Math.max(maxSpeed,Math.hypot(v[i*4],v[i*4+1],v[i*4+2]));}check(smoke>0&&maxSpeed>0,'Vacuous '+id);if(id==='blown-smoke')check(heat===0,'Cold recipe generated heat');check(JSON.stringify(record.root.matrixWorld.toArray())===JSON.stringify(matrix),'Direction sweep moved source geometry');c.render();phases.push({steps:target,time:e.simulationTime,dispatches,fields:h,smoke,heat,maxSpeed,direction:e.directionalSourceSlots[record.slot].directionSpeed.value.toArray().slice(0,3),png:e.canvas.toDataURL('image/png').split(',')[1]});}
  records.push({mode,phases,rootTransformUnchanged:true});
 }
 const a=records.at(-2),b=records.at(-1);check(JSON.stringify(a.phases.map(p=>p.fields))===JSON.stringify(b.phases.map(p=>p.fields)),id+' deterministic replay differs');
 if(id==='animated-jet')check(records[0].phases[0].fields.velocityA!==records[1].phases[0].fields.velocityA,'Sweep did not affect flow');
 check(records.every(r=>r.phases.at(-1).dispatches===records[0].phases.at(-1).dispatches),'Sweep changed dispatch count');
 c.controls.emissionEnabled=false;e.applyControls({...c.controls},false);const before=await fields(c);await advance(c,24);const after=await fields(c);check(e.uDirectionalSourceActiveCount.value===0,'Emission cutoff left launch active');check(before.dyeA!==after.dyeA,'Afterglow froze after cutoff');
 // The cold logical import carries the source and its forces but resets fields.
 await e.restoreSceneSessionSnapshot(sourceSnapshot,{restoreFields:false,announce:false});const cold=await c.read(e.dyeA);check(cold.every(v=>v===0),'Logical recipe import retained hot fields');
 return {id,quality:c.quality,grid:c.grid,records,replayExact:true,emissionCutoff:true,coldRestore:true,interpretation:'Prescribed VFX sources; no physics or frame-rate certification'};
}

export async function directionalMixedProbes(c){
 const e=c.engine,records=[];
 for(const film of [false,true])for(const capsules of [false,true]){
  const snapshot=createSourceRecipeSnapshot('animated-jet',c.controls,c.quality,'mixed GPU qualification');
  if(film){const nozzle=snapshot.document.emitters[0],settings={...nozzle.settings};delete settings.directionalSource;settings.floorFilmSource={method:'finite-floor-film-source-v1',centerXZ:[0,0],radiiXZ:[1.35,1.35],fuelAmount:1,ignitionOffset:[0,0],ignitionRadius:.3};snapshot.document.emitters.push({...nozzle,id:'mixed-film',slot:1,name:'Film',settings,transform:{position:[0,0,0],quaternion:[0,0,0,1],scale:[.25,.25,.25]}});}
  Object.assign(c.controls,snapshot.document.controls);await e.restoreSceneSessionSnapshot(snapshot,{restoreFields:false,announce:false});e.setFlameOptions({enabled:false});
  if(film)e.igniteAuthoredFloorFilm(e.emitters.get('mixed-film'));
  if(capsules)e.queueInteractionStroke({schemaVersion:1,id:'mixed-ignition',kind:'ignition',startedAtSimulationTime:0,radius:.5,amountPerSecond:1,seed:20261011,points:[{x:0,y:2,z:0}]});
  await advance(c,1);const passes=e.simulationBatches.emission.map(p=>p.name);check(passes.length===1,'Mixed source added a second emission resolve');check(passes[0].includes('directional'),'Mixed source lost directional resolve');
  if(film)check(passes[0].includes('floor-film'),'Hot film variant missing');else if(capsules)check(passes[0].includes('local-vfx'),'Capsule variant missing');
  const h=await fields(c),d=await c.read(e.dyeA);check(d.some((v,i)=>i%4===0&&v>0),'Mixed resolve was vacuous');
  records.push({film,capsules,passes,fields:h,activeSources:e.uDirectionalSourceActiveCount.value});
 }
 // Clear destroys derived mixed variants and restores the historical graph.
 e.clearEmitterScene();e.resetSceneInteractionFeedback();syncDirectionalSources(e,e.simulationTime);check(e.uDirectionalSourceActiveCount.value===0,'Mixed cleanup left an active source');
 return {method:'directional-shared-resolve-mixed-inflow-v1',records,singleResolve:true,cleanup:true};
}
