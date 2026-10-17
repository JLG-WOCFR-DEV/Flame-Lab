import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
import { prepareNativeSourceSession } from './lib/native-source-session.mjs';
const base='artifacts/bounded-warp-native-motion-2026-10-14',pilot=false,folder=resolve(base+'/motion-resume-r2'),root=process.cwd();
const build=await verifyCurrentDesktopBuild(root),active=JSON.parse(await readFile(base+'/operations/active-prototype.json'));assert.equal(build.source.value,active.after.value);
const remaining=JSON.parse(await readFile(base+'/operations/remaining-case-ids.json'));await mkdir(folder);const protocol=await Promise.all(['scripts/run-bounded-warp-native-motion-resume.mjs','scripts/lib/native-source-session.mjs','src/volume/engine/volumeRenderWarpProbe.ts'].map(async path=>({path,sha256:sha256(await readFile(path))})));
const report={method:'native-four-cell-render-warp-normal-motion-v1',startedAt:new Date().toISOString(),pilot,buildId:build.identity.buildId,sourceSha256:build.source.value,outputsSha256:build.outputs.value,protocol,selectionCaseIds:remaining,cases:[],errors:[],
 scope:{nativeUi:true,normalWallSpeed:true,videoRetimed:false,videoReencoded:false,normalSpeedVisualApproval:false,continuousMotionQualified:false,videoIsCostEvidence:false,
 perFrameVolumeReadback:false,traceCadenceMs:100,wholeGpuStateQualified:false,rawGpuPayloadsRetained:false,defaultPromotion:false,windowsNvidia:false,physicalQualification:false,exactCrossCaseTimes:false}};
matrix:for(const quality of ['safe','balanced'])for(const recipe of ['torche','animated-jet'])for(const scheme of ['semi-lagrangian','maccormack'])for(const f1 of [false,true])for(const bounded of [false,true]){
 if(pilot&&!(quality==='safe'&&recipe==='animated-jet'&&scheme==='maccormack'&&f1))continue;
 const id=[quality,recipe,scheme,f1?'life':'off',bounded?'bounded':'original'].join('-'),out=join(folder,id);await mkdir(out);
 if(!remaining.includes(id))continue;
 const userData=await mkdtemp(join(tmpdir(),'flame-native-warp-motion-'));
 const c={id,quality,recipe,scheme,f1,bounded,errors:[],warnings:[],cycles:[]};report.cases.push(c);let app,video,page;c.bootstrapEvents=[];
 try{
  app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,recordVideo:{dir:join(out,'raw-video'),size:{width:1280,height:900}},env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
  page=await app.firstWindow();video=page.video();assert(video);
  app.process().stderr?.on('data',b=>{if(c.bootstrapEvents.length<100)c.bootstrapEvents.push({type:'main-stderr',text:String(b).slice(0,2000)});});
  page.on('crash',()=>c.bootstrapEvents.push({type:'page-crash'}));page.on('framenavigated',f=>{if(f===page.mainFrame()&&c.bootstrapEvents.length<100)c.bootstrapEvents.push({type:'navigation',url:f.url()});});
  c.firstWindowUrl=page.url();await page.waitForURL('flame-lab://app/**',{timeout:45000});c.loadedWindowUrl=page.url();
  page.on('pageerror',e=>c.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')c.errors.push(m.text());if(m.type()==='warning')c.warnings.push(m.text());});
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1280,900);w.show();w.focus();});await page.bringToFront();
  const s=await prepareNativeSourceSession(page,quality,recipe);c.rendererIdentity=await verifyRendererForCampaign(page,build);c.source=s.source;
  c.options=await page.evaluate(enabled=>({model:window.__FLAME_LAB_TEST_API__.setFlameOptions({enabled,lifespanSeconds:1,smokePerSecond:0,heatTarget:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0,activeBox:false}),
   optics:window.__FLAME_LAB_TEST_API__.setFlameRenderOptions({enabled,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'})}),f1);
  await s.patch({advectionScheme:scheme,emissionReconstruction:false,paused:true});await s.reset();
  const set=enabled=>page.evaluate(v=>window.__FLAME_LAB_RENDER_WARP_PROBE__.setEnabled(v),enabled);
  // Warm both programs on an emitting state, then reset before the continuous cycle.
  c.warmDocument=await s.pauseAt(3);c.warm=[];
  for(const value of [false,true,false]){const state=await set(value),pair=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));assert.equal(pair.pixels.identical,true);c.warm.push({enabled:value,state,pair});}
  c.cold=await s.reset();c.selected=await set(bounded);
  c.shape=await page.evaluate(()=>{const v=document.querySelector('canvas.flame-canvas'),r=v.getBoundingClientRect();return{canvas:[v.width,v.height,v.clientWidth,v.clientHeight],dpr:devicePixelRatio,rect:{x:r.x,y:r.y,width:r.width,height:r.height}};});
  c.cameraBefore=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getVolumeCameraPose());
  assert.equal(c.selected.simulatedSeconds,0);assert.equal(c.selected.enabled,bounded);
  await page.evaluate(label=>{
   const marker=document.createElement('div');marker.id='motion-phase-marker';marker.style.cssText='position:fixed;left:8px;top:8px;width:24px;height:24px;z-index:99999;background:#222;pointer-events:none';
   const caption=document.createElement('div');caption.id='motion-phase-label';caption.style.cssText='position:fixed;left:42px;top:8px;padding:5px;background:#111;color:white;z-index:99999;font:12px monospace;pointer-events:none';
   document.body.append(marker,caption);const canvas=document.querySelector('canvas.flame-canvas'),shape=[canvas.width,canvas.height].join(',');
   window.__warpDimensions=[];window.__warpObserver=new MutationObserver(()=>{const current=[canvas.width,canvas.height].join(',');if(current!==shape&&window.__warpDimensions.length<100)window.__warpDimensions.push(current);});
   window.__warpObserver.observe(canvas,{attributes:true,attributeFilter:['width','height']});
   window.__warpTrace=[];window.__warpPhase='source';window.__warpStarted=performance.now();
   window.__warpTick=()=>{if(window.__warpTrace.length>=6000)throw Error('Native motion trace exceeded capacity');const api=window.__FLAME_LAB_TEST_API__,probe=window.__FLAME_LAB_RENDER_WARP_PROBE__.getState(),health=api.getRuntimeHealth();
    const p={wallSeconds:(performance.now()-window.__warpStarted)/1000,phase:window.__warpPhase,probe,deviceLost:health.deviceLost,emissionReported:api.getState().metrics.emissionEnabled,opticsActive:api.getFlameRenderState().active,visibility:document.visibilityState};
    window.__warpTrace.push(p);caption.textContent=label+' | '+p.phase+' | sim='+probe.simulatedSeconds.toFixed(3)+'s | wall='+p.wallSeconds.toFixed(2)+'s';};
   marker.style.backgroundColor='#ff00ff';window.__warpTick();window.__warpTimer=setInterval(window.__warpTick,100);
   window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:false});
  },id);
  await page.waitForFunction(()=>window.__FLAME_LAB_RENDER_WARP_PROBE__.getState().simulatedSeconds>=6,null,{timeout:120000,polling:'raf'});
  c.cutRequested=await page.evaluate(()=>{
   const p=window.__FLAME_LAB_RENDER_WARP_PROBE__.getState();window.__warpPhase='cut';document.querySelector('#motion-phase-marker').style.backgroundColor='#00ffff';
   window.__warpTick();window.__FLAME_LAB_TEST_API__.setVolumeControls({emissionEnabled:false});
   return{wallSeconds:(performance.now()-window.__warpStarted)/1000,simulatedSeconds:p.simulatedSeconds};
  });
  await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__.getState().metrics.emissionEnabled===false);
  c.cutApplied=await page.evaluate(()=>({wallSeconds:(performance.now()-window.__warpStarted)/1000,probe:window.__FLAME_LAB_RENDER_WARP_PROBE__.getState()}));
  await page.waitForFunction(t=>window.__FLAME_LAB_RENDER_WARP_PROBE__.getState().simulatedSeconds>=t+10,c.cutRequested.simulatedSeconds,{timeout:120000,polling:'raf'});
  c.observation=await page.evaluate(()=>{
   const state=window.__FLAME_LAB_RENDER_WARP_PROBE__.getState();window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true});
   window.__warpPhase='end';document.querySelector('#motion-phase-marker').style.backgroundColor='#ffff00';window.__warpTick();clearInterval(window.__warpTimer);window.__warpObserver.disconnect();
   return{trace:window.__warpTrace,dimensionChanges:window.__warpDimensions,wallSeconds:(performance.now()-window.__warpStarted)/1000,probeAtEnd:state,health:{...window.__FLAME_LAB_TEST_API__.getRuntimeHealth(),simulatedSeconds:state.simulatedSeconds}};
  });
  await s.patch({paused:true,emissionEnabled:false});c.finalDocument=await s.save({paused:true,emissionEnabled:false,emissionReconstruction:false});
  c.cameraAfter=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getVolumeCameraPose());assert.deepEqual(c.cameraAfter,c.cameraBefore);assert.deepEqual(c.observation.dimensionChanges,[]);
  c.cycles=[{mode:bounded?'bounded':'original',observation:{wallSeconds:c.observation.wallSeconds,health:c.observation.health}}];
  await page.waitForTimeout(500);c.finalProbe=await set(false);c.attestation=await finishCampaignBuildVerification(root,page,build);assert.deepEqual(c.errors,[]);c.status='pass-receipts';
  console.log('[native-warp-motion]',id,c.observation.wallSeconds,c.observation.probeAtEnd.simulatedSeconds,c.observation.trace.length);
 }catch(e){
  if(page){c.failedWindowUrl=page.url();c.failedDom=await page.evaluate(()=>({readyState:document.readyState,apiPresent:!!window.__FLAME_LAB_TEST_API__,text:document.body?.innerText?.slice(0,1500)})).catch(error=>({error:error.message}));await page.screenshot({path:join(out,'failure-window.png')}).catch(()=>{});}
  c.status='fail';c.errors.push(e.stack||e.message);report.errors.push(...c.errors);}
 finally{
  await app?.close().catch(e=>{c.errors.push(e.message);report.errors.push(e.message);});
  if(video){await video.saveAs(join(out,'native-observation.webm'));const b=await readFile(join(out,'native-observation.webm'));c.video={file:'native-observation.webm',bytes:b.length,sha256:sha256(b),recordingSize:[1280,900],normalWallSpeed:true,costEvidence:false};}
  await rm(userData,{recursive:true,force:true});await writeFile(join(out,'report.json'),JSON.stringify(c,null,2)+'\n');
 }
 if(report.errors.length)break matrix;
}
for(const p of protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'received-review-pending';await writeFile(join(folder,'report.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,cases:report.cases.length,errors:report.errors}));if(report.errors.length)process.exitCode=1;
