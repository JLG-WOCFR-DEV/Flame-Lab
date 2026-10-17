import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
import { prepareNativeSourceSession } from './lib/native-source-session.mjs';
const arg=(k,f)=>{const i=process.argv.indexOf('--'+k);return i<0?f:process.argv[i+1]};
const root=process.cwd(),build=await verifyCurrentDesktopBuild(root),out=resolve(arg('out','artifacts/native-ray-budget-2026-10-13/campaign-r1'));
const qualities=arg('qualities','safe,balanced').split(','),modes=arg('modes','current,emission-linear,lifetime').split(','),targets=arg('targets','3,6').split(',').map(Number);
assert(qualities.every(q=>['safe','balanced'].includes(q))&&modes.every(m=>['current','emission-linear','lifetime'].includes(m))&&targets.every(t=>t===3||t===6));
await mkdir(out);const protocol=await Promise.all(['scripts/run-native-ray-budget.mjs','scripts/lib/native-source-session.mjs'].map(async path=>({path,sha256:sha256(await readFile(path))})));
const model=enabled=>({enabled,lifespanSeconds:1,smokePerSecond:0,heatTarget:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0,activeBox:false});
const optics=enabled=>({enabled,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'});
const r={method:'native-jet-held-ray-and-scale-budget-v1',buildId:build.identity.buildId,sourceSha256:build.source.value,outputsSha256:build.outputs.value,
 protocol,qualities,modes,targets,cases:[],errors:[],scope:{nativePausedState:true,exactCrossCaseTimes:false,rawGpuPayloadsRetained:false,
 scaleAlsoChangesDomainEdgeSoftness:true,scaleReferenceNotPhysicalTruth:true,performanceBaseline:false,visualApproval:false,defaultPromotion:false,windowsNvidia:false}};
for(const quality of qualities){const userData=await mkdtemp(join(tmpdir(),'flame-ray-budget-'));let app;const dir=join(out,quality);await mkdir(dir);const c={quality,series:[]};r.cases.push(c);
 try{
  app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
  const page=await app.firstWindow();page.on('pageerror',e=>r.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')r.errors.push(m.text())});
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1280,900);w.show();w.focus()});await page.bringToFront();
  const s=await prepareNativeSourceSession(page,quality,'animated-jet');await verifyRendererForCampaign(page,build);c.source=s.source;
  const shape=()=>page.evaluate(()=>{const e=document.querySelector('canvas.flame-canvas');return[e.width,e.height,e.clientWidth,e.clientHeight]});c.canvas=await shape();
  const camera=async()=>{const filled=page.getByRole('button',{name:'Bookmark caméra A',exact:true});if(await filled.count())await filled.click({modifiers:['Shift']});else await page.getByRole('button',{name:'Enregistrer bookmark A',exact:true}).click();
   return page.evaluate(()=>JSON.parse(localStorage.getItem('flame-lab-camera-bookmarks-v1')).volume.a)};
  await page.evaluate(()=>{window.__rayBudgetBlobs=[];const original=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(callback,...args){original.call(this,b=>{if(b)window.__rayBudgetBlobs.push(b);callback(b)},...args)}});
  const setMode=async mode=>{const life=mode==='lifetime';const value=await page.evaluate(({model,optics})=>({model:window.__FLAME_LAB_TEST_API__.setFlameOptions(model),optics:window.__FLAME_LAB_TEST_API__.setFlameRenderOptions(optics)}),{model:model(life),optics:optics(life)});
   assert.deepEqual(value,{model:model(life),optics:optics(life)});await s.patch({emissionReconstruction:mode==='emission-linear'});return{...value,emissionReconstruction:mode==='emission-linear'}};
  const capture=async label=>{
   const before=await s.save({paused:true});await page.evaluate(()=>window.__rayBudgetBlobs=[]);
   const pair=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
   const encoded=await page.evaluate(async()=>Promise.all(window.__rayBudgetBlobs.map(async b=>{const a=new Uint8Array(await b.arrayBuffer());let t='';for(let i=0;i<a.length;i+=32768)t+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(t)})));
   assert.equal(encoded.length,2);const images=[];for(let i=0;i<2;i++){const data=Buffer.from(encoded[i],'base64'),p=utilsBundle.PNG.sync.read(data),file=label+'-'+(i?'b':'a')+'.png';await writeFile(join(dir,file),data);assert.equal(sha256(data),i?pair.hashB:pair.hashA);images.push({file,bytes:data.length,sha256:sha256(data),pixelSha256:sha256(p.data),width:p.width,height:p.height})}
   const after=await s.save({paused:true});assert.equal(after.simulationTime,before.simulationTime);assert.deepEqual(after.controls,before.controls);assert.equal(pair.pixels.identical,true);assert.equal(images[0].pixelSha256,images[1].pixelSha256);
   const budgetMetrics=await page.evaluate(()=>{const m=window.__FLAME_LAB_TEST_API__.getState().metrics;return{raySteps:m.raySteps,effectiveRaySteps:m.effectiveRaySteps,renderScale:m.renderScale,effectiveRenderScale:m.effectiveRenderScale}});
   const shot={label,before,after,pair,images,budgetMetrics,health:await s.health(),optics:await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getFlameRenderState()),canvas:await shape()};await writeFile(join(dir,label+'-receipt.json'),JSON.stringify(shot,null,2)+'\n');return shot;
  };
  const defaults={raySteps:s.source.controls.raySteps,renderScale:s.source.controls.renderScale};
  const variants=[{id:'default',...defaults},{id:'rays-80',...defaults,raySteps:80},{id:'rays-128',...defaults,raySteps:128},
   {id:'scale-075',...defaults,renderScale:.75},{id:'scale-1',...defaults,renderScale:1},{id:'reference-128-full',raySteps:128,renderScale:1},{id:'return',...defaults}];
  c.variants=variants;
  for(const mode of modes){await s.patch({paused:true,...defaults});const variant=await setMode(mode);await s.patch({emissionEnabled:true});await s.reset();
   for(const target of targets){const warm=await s.pauseAt(target),pose=await camera(),series={mode,target,warm,camera:pose,variant,shots:[]};c.series.push(series);
    for(const v of variants){await s.patch({raySteps:v.raySteps,renderScale:v.renderScale});
     await page.waitForFunction(v=>{const m=window.__FLAME_LAB_TEST_API__.getState().metrics;return m.raySteps===v.raySteps&&m.effectiveRaySteps===v.raySteps&&m.renderScale===v.renderScale&&m.effectiveRenderScale===v.renderScale},v,{timeout:15000});
     const shot=await capture(mode+'-'+target+'-'+v.id);
     assert.equal(shot.before.simulationTime,warm.simulationTime);assert.deepEqual(shot.canvas,c.canvas);
     assert.equal(shot.before.controls.raySteps,v.raySteps);assert.equal(shot.before.controls.renderScale,v.renderScale);
     assert.equal(shot.budgetMetrics.effectiveRaySteps,v.raySteps);assert.equal(shot.budgetMetrics.effectiveRenderScale,v.renderScale);
     series.shots.push({id:v.id,budget:v,expectedDomainEdgeSoftness:Math.max(.025,Math.min(.055,.065-.04*v.renderScale)),...shot});
    }
    assert.equal(series.shots[0].images[0].pixelSha256,series.shots.at(-1).images[0].pixelSha256);series.cameraAfter=await camera();assert.deepEqual(series.cameraAfter,pose);
    console.log('[native-ray-budget]',quality,mode,target,warm.simulationTime,'seven AA/return PASS');
   }
  }
  await s.patch({paused:true,...defaults,emissionEnabled:false});await setMode('current');c.attestation=await finishCampaignBuildVerification(root,page,build);c.status='pass-receipts';
 }catch(e){c.status='fail';c.failure=e.stack||e.message;r.errors.push(c.failure)}finally{await app?.close();await rm(userData,{recursive:true,force:true});await writeFile(join(dir,'report.json'),JSON.stringify(c,null,2)+'\n')}
 if(r.errors.length)break;
}
for(const p of protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);r.status=r.errors.length?'fail':'pass-receipts';await writeFile(join(out,'report.json'),JSON.stringify(r,null,2)+'\n');console.log('[native-ray-budget]',r.status,r.errors);if(r.errors.length)process.exitCode=1;
