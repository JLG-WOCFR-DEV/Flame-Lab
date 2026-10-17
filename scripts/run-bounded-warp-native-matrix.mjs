import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
import { prepareNativeSourceSession } from './lib/native-source-session.mjs';
const base='artifacts/bounded-warp-native-matrix-2026-10-14',root=process.cwd(),folder=resolve(base+'/matrix-r1');
const build=await verifyCurrentDesktopBuild(root),active=JSON.parse(await readFile(base+'/operations/active-prototype.json'));assert.equal(build.source.value,active.after.value);assert.equal(build.identity.buildId,active.identity.buildId);
await mkdir(folder);const protocol=await Promise.all(['scripts/run-bounded-warp-native-matrix.mjs','scripts/lib/native-source-session.mjs','src/volume/engine/volumeRenderWarpProbe.ts'].map(async path=>({path,sha256:sha256(await readFile(path))})));
const scope={nativeUi:true,defaultPromoted:false,normalSpeedVisualApproval:false,continuousMotionQualified:false,costQualified:false,perFrameVolumeReadback:false,rawGpuPayloadsRetained:false,windowsNvidia:false,physicalQualification:false,transientProbeOnly:true,wholeGpuStateQualified:false,identicalFieldsAcrossSchemes:false};
const report={method:'native-four-cell-render-warp-held-scene-matrix-v1',startedAt:new Date().toISOString(),buildId:build.identity.buildId,sourceSha256:build.source.value,outputsSha256:build.outputs.value,protocol,scope,cases:[],errors:[]};
matrix:for(const quality of ['safe','balanced'])for(const recipe of ['torche','animated-jet'])for(const scheme of ['semi-lagrangian','maccormack'])for(const f1 of [false,true]){
const id=[quality,recipe,scheme,f1?'life':'off'].join('-'),out=join(folder,id);await mkdir(out);const userData=await mkdtemp(join(tmpdir(),'flame-native-warp-matrix-'));
const r={id,method:'native-four-cell-render-warp-held-and-resume-case-v1',startedAt:new Date().toISOString(),buildId:build.identity.buildId,sourceSha256:build.source.value,outputsSha256:build.outputs.value,quality,recipe,scheme,f1,phases:[],errors:[],warnings:[],protocol,scope};report.cases.push(r);
let app;
try{
 app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
 const page=await app.firstWindow();page.on('pageerror',e=>r.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')r.errors.push(m.text());if(m.type()==='warning')r.warnings.push(m.text());});
 await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1280,900);w.show();w.focus();});
 await page.bringToFront();const s=await prepareNativeSourceSession(page,r.quality,r.recipe);
 r.rendererIdentity=await verifyRendererForCampaign(page,build);r.source=s.source;
 r.initialProbe=await page.evaluate(()=>window.__FLAME_LAB_RENDER_WARP_PROBE__?.getState());assert(r.initialProbe?.ready);assert.equal(r.initialProbe.enabled,false);
 r.options=await page.evaluate(enabled=>({model:window.__FLAME_LAB_TEST_API__.setFlameOptions({enabled,lifespanSeconds:1,smokePerSecond:0,heatTarget:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0,activeBox:false}),
  optics:window.__FLAME_LAB_TEST_API__.setFlameRenderOptions({enabled,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'})}),r.f1);
 await s.patch({advectionScheme:r.scheme,emissionReconstruction:false,paused:true});await s.reset();
 const shape=()=>page.evaluate(()=>{const c=document.querySelector('canvas.flame-canvas'),b=c.getBoundingClientRect();return{canvas:[c.width,c.height,c.clientWidth,c.clientHeight],dpr:devicePixelRatio,rect:{x:b.x,y:b.y,width:b.width,height:b.height}};});
 r.shape=await shape();assert.equal(r.shape.dpr,1);
 await page.evaluate(()=>{window.__nativeWarpBlobs=[];const original=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(callback,...args){original.call(this,blob=>{if(blob)window.__nativeWarpBlobs.push(blob);callback(blob);},...args);};});
 const set=async enabled=>{const state=await page.evaluate(v=>window.__FLAME_LAB_RENDER_WARP_PROBE__.setEnabled(v),enabled);
  assert.equal(state.enabled,enabled);assert.equal(state.selectedSamplerInstalled,true);assert.equal(state.otherNodesPreserved,true);assert.equal(state.activeReadbackBuffers,0);assert.equal(state.legacySamplerRestored,!enabled);assert.equal(state.legacyCacheKeyRestored,!enabled);return state;};
 const capture=async label=>{
  await page.evaluate(()=>window.__nativeWarpBlobs=[]);
  const pair=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
  const images=await page.evaluate(async()=>Promise.all(window.__nativeWarpBlobs.map(async blob=>{const a=new Uint8Array(await blob.arrayBuffer());let t='';for(let i=0;i<a.length;i+=32768)t+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(t);})));
  assert.equal(images.length,2);const shots=[];
  for(let i=0;i<2;i++){const b=Buffer.from(images[i],'base64'),p=utilsBundle.PNG.sync.read(b),file=label+'-'+i+'.png';await writeFile(join(out,file),b);
   assert.equal(sha256(b),i?pair.hashB:pair.hashA);shots.push({file,bytes:b.length,sha256:sha256(b),pixelSha256:sha256(p.data),size:[p.width,p.height]});}
  assert.equal(pair.pixels.identical,true);assert.equal(shots[0].pixelSha256,shots[1].pixelSha256);
  return {pair,shots,probe:await page.evaluate(()=>window.__FLAME_LAB_RENDER_WARP_PROBE__.getState()),shape:await shape(),optics:await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getFlameRenderState())};
 };
 for(const target of [3,6]){
  const document=await s.pauseAt(target),phase={target,document,beforeProbe:await set(false),cameraBefore:await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getVolumeCameraPose()),records:[]};r.phases.push(phase);
  phase.fieldsBefore=await page.evaluate(()=>window.__FLAME_LAB_RENDER_WARP_PROBE__.captureFieldHashes());
  for(const [mode,enabled] of [['original',false],['bounded',true],['return',false]]){
   const state=await set(enabled),take=await capture('t'+target+'-'+mode);assert.equal(take.probe.enabled,enabled);assert.equal(take.probe.selectedSamplerInstalled,true);assert.equal(take.probe.otherNodesPreserved,true);
   assert.deepEqual(take.shape,r.shape);phase.records.push({mode,state,...take});
  }
  phase.fieldsAfter=await page.evaluate(()=>window.__FLAME_LAB_RENDER_WARP_PROBE__.captureFieldHashes());
  phase.afterProbe=await page.evaluate(()=>window.__FLAME_LAB_RENDER_WARP_PROBE__.getState());
  phase.cameraAfter=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getVolumeCameraPose());
  assert.deepEqual(phase.fieldsBefore.fields,phase.fieldsAfter.fields);assert.equal(phase.fieldsBefore.simulatedSeconds,phase.fieldsAfter.simulatedSeconds);
  assert.equal(phase.fieldsBefore.destroyedReadbackBuffers,7);assert.equal(phase.fieldsAfter.destroyedReadbackBuffers,7);assert.deepEqual(phase.cameraBefore,phase.cameraAfter);
  assert.equal(phase.records[0].shots[0].pixelSha256,phase.records[2].shots[0].pixelSha256);assert.equal(phase.afterProbe.activeReadbackBuffers,0);
  phase.boundedPixelsDiffer=phase.records[0].shots[0].pixelSha256!==phase.records[1].shots[0].pixelSha256;
  phase.savedAfter=await s.save({paused:true});assert.deepEqual(phase.savedAfter.controls,document.controls);
  console.log('[native-warp-held]',r.id,target,phase.fieldsBefore.simulatedSeconds,phase.boundedPixelsDiffer);
 }
 await set(true);r.resumeBefore=await page.evaluate(()=>window.__FLAME_LAB_RENDER_WARP_PROBE__.getState());
 r.resumedDocument=await s.pauseAt(r.resumeBefore.simulatedSeconds+1);
 r.resumeAfter=await page.evaluate(()=>window.__FLAME_LAB_RENDER_WARP_PROBE__.getState());assert(r.resumeAfter.simulatedSeconds>r.resumeBefore.simulatedSeconds);
 assert.equal(r.resumeAfter.enabled,true);assert.equal(r.resumeAfter.selectedSamplerInstalled,true);assert.equal(r.resumeAfter.otherNodesPreserved,true);
 r.finalProbe=await set(false);r.finalHealth=await s.health();assert.equal(r.finalHealth.deviceLost,false);
 r.attestation=await finishCampaignBuildVerification(root,page,build);assert.deepEqual(r.errors,[]);
}catch(e){r.errors.push(e.stack||e.message);}
finally{await app?.close().catch(e=>r.errors.push(e.message));await rm(userData,{recursive:true,force:true});r.completedAt=new Date().toISOString();r.status=r.errors.length?'fail':'received-review-pending';await writeFile(join(out,'report.json'),JSON.stringify(r,null,2)+'\n');}
if(r.errors.length){report.errors.push(...r.errors);break matrix;}
}
for(const p of protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'received-review-pending';await writeFile(join(folder,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,cases:report.cases.length,errors:report.errors}));if(report.errors.length)process.exitCode=1;
