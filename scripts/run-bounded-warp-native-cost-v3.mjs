import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {_electron as electron} from 'playwright';
import {sha256} from './build-provenance/identity.mjs';
import {verifyCurrentDesktopBuild,verifyRendererForCampaign,finishCampaignBuildVerification} from './build-provenance/preflight.mjs';
import {prepareNativeSourceSession} from './lib/native-source-session.mjs';
const base='artifacts/bounded-warp-native-cost-2026-10-14',pilot=process.argv.includes('--pilot'),out=resolve(base+(pilot?'/cost-pilot-r3':'/cost-matrix-r3'));
const root=process.cwd(),build=await verifyCurrentDesktopBuild(root),active=JSON.parse(await readFile(base+'/operations/active-prototype.json'));
assert.equal(build.source.value,active.after.value);assert.equal(build.outputs.value,active.outputsSha256);
const rounds=2,seconds=10,protocol=await Promise.all(['scripts/run-bounded-warp-native-cost-v3.mjs','scripts/lib/native-source-session.mjs','src/volume/engine/volumeRenderWarpProbe.ts'].map(async path=>({path,sha256:sha256(await readFile(path))})));
await mkdir(out);
const exec=promisify(execFile),workload=async()=>{
 const {stdout}=await exec('/Applications/Portly.app/Contents/Resources/portly-cli',['status','--json'],{maxBuffer:8*1024*1024}),s=JSON.parse(stdout);
 return{capturedAt:new Date().toISOString(),portlyOnlyNotAllSystemProcesses:true,running:[...(s.projects??[]).flatMap(p=>p.servers??[]),...(s.temporaryServers??[])].filter(x=>x.state==='running').map(x=>({id:x.id,temporary:x.temporary??false,cpuPercent:x.cpuPercent??null,directory:x.directory}))};
};
const report={method:'native-four-cell-render-warp-matched-three-second-whole-frame-cost-v1',startedAt:new Date().toISOString(),pilot,rounds,seconds,
 buildId:build.identity.buildId,sourceSha256:build.source.value,outputsSha256:build.outputs.value,protocol,cases:[],errors:[],warnings:[],
 phasePreparation:'uniform-speed-0.2-compensated-turbulence-one-substep-approach-v3',scope:{nativeUi:true,recordingVideo:false,recorderDrawerClosed:true,hiddenExistingRecorderButtonCallbacks:true,exactRafNotDisplayPresentation:true,
 sameSevenCanonicalInitialFieldsRequired:true,compensatedTurbulenceDuringPreparation:true,ordinarySpeedWarmUpFieldParityQualified:false,sameWholeGpuInitialStateQualified:false,perFrameVolumeReadback:false,traceCadenceMs:100,
 matchedInitialSimulationTime:3,warmedPrograms:true,pureGpuKernelCost:false,exclusiveMachineWorkload:false,defaultPromotion:false,windowsNvidia:false,physicalQualification:false}};
matrix:for(const quality of ['safe','balanced'])for(const recipe of ['torche','animated-jet'])for(const scheme of ['semi-lagrangian','maccormack'])for(const f1 of [false,true]){
 if(pilot&&!(recipe==='animated-jet'&&scheme==='maccormack'&&f1))continue;
 const id=[quality,recipe,scheme,f1?'life':'off'].join('-'),folder=join(out,id);await mkdir(folder);
 const c={id,quality,recipe,scheme,f1,windows:[],errors:[],warnings:[],workloadBefore:await workload()};report.cases.push(c);
 const userData=await mkdtemp(join(tmpdir(),'flame-native-warp-cost-'));let app,page;
 try{
  app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
  page=await app.firstWindow();c.firstWindowUrl=page.url();await page.waitForURL('flame-lab://app/**',{timeout:45000});c.loadedWindowUrl=page.url();
  page.on('pageerror',e=>c.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')c.errors.push(m.text());if(m.type()==='warning')c.warnings.push(m.text());});
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1280,900);w.show();w.focus();});await page.bringToFront();
  const s=await prepareNativeSourceSession(page,quality,recipe);c.source=s.source;c.rendererIdentity=await verifyRendererForCampaign(page,build);
  c.options=await page.evaluate(enabled=>({model:window.__FLAME_LAB_TEST_API__.setFlameOptions({enabled,lifespanSeconds:1,smokePerSecond:0,heatTarget:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0,activeBox:false}),
   optics:window.__FLAME_LAB_TEST_API__.setFlameRenderOptions({enabled,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'})}),f1);
  await s.patch({advectionScheme:scheme,emissionReconstruction:false,paused:true});
  const set=enabled=>page.evaluate(v=>window.__FLAME_LAB_RENDER_WARP_PROBE__.setEnabled(v),enabled);
  const hash=()=>page.evaluate(()=>window.__FLAME_LAB_RENDER_WARP_PROBE__.captureFieldHashes());
  const shape=()=>page.evaluate(()=>{const v=document.querySelector('canvas.flame-canvas'),d=document.querySelector('.workbench-drawer');return{canvas:[v.width,v.height,v.clientWidth,v.clientHeight],dpr:devicePixelRatio,drawerHidden:d.hidden,drawerOpen:d.dataset.open};});
  c.cameraBefore=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getVolumeCameraPose());c.shape=await shape();
  assert.deepEqual(c.shape.canvas,[879,779,879,779]);assert.equal(c.shape.dpr,1);assert.equal(c.shape.drawerHidden,true);assert.equal(c.shape.drawerOpen,'false');
  c.warmDocument=await s.pauseAt(3);c.warm=[];
  for(const enabled of [false,true,false]){const state=await set(enabled),pair=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));assert.equal(pair.pixels.identical,true);c.warm.push({enabled,state,pair});}
  const profiler=page.locator('.workbench-drawer .perf-session');await profiler.waitFor({state:'attached'});
  const exactPhase=async()=>{
   await s.patch({paused:true,simulationSpeed:1,emissionEnabled:true});await set(false);await s.reset();
   const originalTurbulence=c.source.controls.turbulence,scaledTurbulence=originalTurbulence*Math.sqrt(.2);assert.equal(Math.fround(scaledTurbulence/Math.sqrt(.2)),Math.fround(originalTurbulence));
   const result=await page.evaluate(async ({scaledTurbulence})=>{
    const api=window.__FLAME_LAB_TEST_API__,probe=window.__FLAME_LAB_RENDER_WARP_PROBE__,deadline=performance.now()+120000;
    const next=()=>new Promise(resolve=>requestAnimationFrame(resolve));const guard=()=>{if(performance.now()>deadline)throw Error('Exact phase preparation timeout');};
    const slowStart=probe.getState();api.setVolumeControls({paused:false,simulationSpeed:.2,turbulence:scaledTurbulence});
    while(probe.getState().simulatedSeconds<3-1e-9){guard();await next();}
    api.setVolumeControls({paused:true});for(let i=0;i<4;i++)await next();
    return{slowStart,paused:probe.getState()};
   },{scaledTurbulence});
   assert(Math.abs(result.paused.simulatedSeconds-3)<1e-8);assert.equal(result.paused.paused,true);
   const preparationDocument=await s.save({paused:true,simulationSpeed:.2,turbulence:scaledTurbulence});
   await s.patch({paused:true,simulationSpeed:1,turbulence:originalTurbulence});
   const document=await s.save({paused:true,simulationSpeed:1,emissionEnabled:true,advectionScheme:scheme,emissionReconstruction:false});
   assert(Math.abs(document.simulationTime-3)<1e-8);return{...result,document,preparationDocument,turbulenceCompensation:{originalTurbulence,scaledTurbulence,simulationSpeed:.2,effectiveFloat32:Math.fround(scaledTurbulence/Math.sqrt(.2)),targetFloat32:Math.fround(originalTurbulence)}};
  };
  let initialReference;
  for(let round=0;round<rounds;round++)for(const mode of ['original-open','bounded','original-close']){
   const prepared=await exactPhase(),bounded=mode==='bounded',selected=await set(bounded),initialFields=await hash();
   assert(Math.abs(initialFields.simulatedSeconds-3)<1e-8);
   initialReference??=initialFields;
   const preparationReceipt={round,mode,prepared,selected,initialFields};await writeFile(join(folder,round+'-'+mode+'-preparation.json'),JSON.stringify(preparationReceipt,null,2)+'\n');
   c.preparationAttempts??=[];c.preparationAttempts.push(preparationReceipt);assert.deepEqual(initialFields.fields,initialReference.fields);
   const before={prepared,selected,initialFields,shape:await shape()};
   const previous=await page.evaluate(()=>window.__FLAME_LAB_PERFORMANCE_SESSION__?.startedAt??null);
   const start=await page.evaluate(label=>{
    const api=window.__FLAME_LAB_TEST_API__,probe=window.__FLAME_LAB_RENDER_WARP_PROBE__,canvas=document.querySelector('canvas.flame-canvas'),drawer=document.querySelector('.workbench-drawer');
    const snapshot=()=>({canvas:[canvas.width,canvas.height,canvas.clientWidth,canvas.clientHeight],dpr:devicePixelRatio,drawerHidden:drawer.hidden,drawerOpen:drawer.dataset.open});
    const first=JSON.stringify(snapshot()),changes=[],watch=()=>{const x=snapshot();if(JSON.stringify(x)!==first&&changes.length<100)changes.push(x);};
    const mutation=new MutationObserver(watch),resize=new ResizeObserver(watch);mutation.observe(canvas,{attributes:true,attributeFilter:['width','height']});mutation.observe(drawer,{attributes:true,attributeFilter:['hidden','data-open']});resize.observe(canvas);
    const buttons=[...document.querySelectorAll('.workbench-drawer .perf-session button')].filter(b=>b.textContent.trim()===label);
    if(buttons.length!==1||buttons[0].disabled)throw Error('Recorder start unavailable: '+label);
    const startProbe=probe.getState(),started=performance.now(),trace=[];
    const tick=()=>{if(trace.length>=2000)throw Error('Cost trace capacity exceeded');trace.push({wallSeconds:(performance.now()-started)/1000,probe:probe.getState(),visibility:document.visibilityState,deviceLost:api.getRuntimeHealth().deviceLost,opticsActive:api.getFlameRenderState().active});};
    window.__NATIVE_WARP_COST__={started,startProbe,trace,changes,snapshot,mutation,resize,tick,timer:setInterval(tick,100)};tick();buttons[0].click();api.setVolumeControls({paused:false});
    return{probe:startProbe,shape:snapshot()};
   },c.windows.length?'Nouvelle':'Démarrer');
   await page.waitForFunction(()=>document.querySelector('.workbench-drawer .perf-session [data-state]')?.dataset.state==='recording');
   await page.waitForTimeout(seconds*1000);
   const observation=await page.evaluate(()=>{
    const w=window.__NATIVE_WARP_COST__,probe=window.__FLAME_LAB_RENDER_WARP_PROBE__,api=window.__FLAME_LAB_TEST_API__;
    const endProbe=probe.getState(),durationMs=performance.now()-w.started;w.tick();clearInterval(w.timer);
    const buttons=[...document.querySelectorAll('.workbench-drawer .perf-session button')].filter(b=>b.textContent.trim()==='Arrêter');
    if(buttons.length!==1||buttons[0].disabled)throw Error('Recorder stop unavailable');buttons[0].click();api.setVolumeControls({paused:true});
    w.mutation.disconnect();w.resize.disconnect();const result={endProbe,durationMs,trace:w.trace,dimensionChanges:w.changes,finalShape:w.snapshot()};delete window.__NATIVE_WARP_COST__;return result;
   });
   await s.patch({paused:true});await page.waitForFunction(old=>{const s=window.__FLAME_LAB_PERFORMANCE_SESSION__;return s&&s.startedAt!==old;},previous);
   const session=await page.evaluate(()=>window.__FLAME_LAB_PERFORMANCE_SESSION__),after=await page.evaluate(()=>({probe:window.__FLAME_LAB_RENDER_WARP_PROBE__.getState(),health:window.__FLAME_LAB_TEST_API__.getRuntimeHealth(),optics:window.__FLAME_LAB_TEST_API__.getFlameRenderState()}));
   assert.deepEqual(observation.dimensionChanges,[]);assert.deepEqual(observation.finalShape,c.shape);assert.equal(after.health.deviceLost,false);
   const f=session.frameIntervals,v=f.intervalsMs;assert.equal(f.method,'exact-raf-intervals-v1');assert.equal(f.completeness,'complete');assert.equal(f.exactGateEligible,true);assert.equal(f.overflowCount,0);assert(v.length>=80&&v.every(x=>Number.isFinite(x)&&x>0));
   assert(session.durationMs>=seconds*1000*.95);assert(Math.abs(session.durationMs-observation.durationMs)<150);
   const sorted=[...v].sort((a,b)=>a-b),quantile=p=>{const i=(sorted.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);};
   const mean=v.reduce((a,b)=>a+b,0)/v.length,advance=observation.endProbe.simulatedSeconds-start.probe.simulatedSeconds;
   const independent={intervals:v.length,mean,p50:quantile(.5),p95:quantile(.95),p99:quantile(.99),max:sorted.at(-1),simulationAdvance:advance,simulationPerWallSecond:advance/(observation.durationMs/1000),executedSubsteps:Math.round(advance*120)};
   assert(Math.abs(independent.executedSubsteps-advance*120)<1e-6);
   const row={round,mode,bounded,before,start,observation,session,after,independent};c.windows.push(row);
   await writeFile(join(folder,round+'-'+mode+'.json'),JSON.stringify(row,null,2)+'\n');
   console.log('[native-warp-cost]',id,round,mode,JSON.stringify(independent));
  }
  c.finalProbe=await set(false);c.cameraAfter=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getVolumeCameraPose());assert.deepEqual(c.cameraAfter,c.cameraBefore);
  c.attestation=await finishCampaignBuildVerification(root,page,build);assert.deepEqual(c.errors,[]);c.status='pass-receipts';c.workloadAfter=await workload();
 }catch(e){c.status='fail';c.failure=e.stack||e.message;c.errors.push(c.failure);report.errors.push(...c.errors);if(page){c.failedWindowUrl=page.url();c.failedDom=await page.evaluate(()=>({readyState:document.readyState,apiPresent:!!window.__FLAME_LAB_TEST_API__,text:document.body?.innerText?.slice(0,1500)})).catch(error=>({error:error.message}));await page.screenshot({path:join(folder,'failure-window.png')}).catch(()=>{});}}
 finally{if(page)await page.evaluate(async()=>{window.__FLAME_LAB_TEST_API__?.setVolumeControls({paused:true});for(let i=0;i<4;i++)await new Promise(resolve=>requestAnimationFrame(resolve));window.__FLAME_LAB_RENDER_WARP_PROBE__?.setEnabled(false);}).catch(()=>{});await app?.close().catch(e=>{c.errors.push(e.message);report.errors.push(e.message);});await rm(userData,{recursive:true,force:true});await writeFile(join(folder,'report.json'),JSON.stringify(c,null,2)+'\n');}
 if(report.errors.length)break matrix;
}
for(const p of protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass-receipts';await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,cases:report.cases.length,errors:report.errors}));if(report.errors.length)process.exitCode=1;
