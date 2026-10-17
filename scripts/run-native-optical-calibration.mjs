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
const root=process.cwd(),build=await verifyCurrentDesktopBuild(root),pilot=process.argv.includes('--pilot');
const out=resolve(arg('out','artifacts/native-optical-calibration-2026-10-13/campaign-r1'));await mkdir(out);
const protocol=await Promise.all(['scripts/run-native-optical-calibration.mjs','scripts/lib/native-source-session.mjs'].map(async path=>({path,sha256:sha256(await readFile(path))})));
const model={enabled:true,lifespanSeconds:1,smokePerSecond:0,heatTarget:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0,activeBox:false};
const optical=(enabled,opacity=.9,brightness=4)=>({enabled,opacity,brightness,reconstruction:'linear',depthMode:'historical'});
// j_life is proportional to opacity * brightness. Compensated rows preserve that coefficient.
const variants=[
 {id:'current',options:optical(false)}, {id:'lifetime',options:optical(true)},
 {id:'half-opacity',options:optical(true,.45,4)},
 {id:'half-compensated',options:optical(true,.45,8)},
 {id:'quarter-compensated',options:optical(true,.225,16)},
 {id:'eighth-compensated',options:optical(true,.1125,32)},
 {id:'brightness-1',options:optical(true,.9,1)}, {id:'brightness-2',options:optical(true,.9,2)},
 {id:'brightness-8',options:optical(true,.9,8)},
 {id:'no-radiance',options:optical(true,.9,0)},
 {id:'no-flame-extinction',options:optical(true,0,0)},
 {id:'lifetime-return',options:optical(true)}, {id:'current-return',options:optical(false)},
].map(v=>({...v,emissionCoefficient:v.options.opacity*v.options.brightness}));
const coldZeroOnly=process.argv.includes('--cold-zero-only');assert(!(pilot&&coldZeroOnly));
const cases=coldZeroOnly?[{quality:'safe',recipe:'fumee-zero-heat',targets:[3]}]:pilot?[{quality:'safe',recipe:'animated-jet',targets:[3]}]:[
 ...['safe','balanced'].flatMap(quality=>['torche','animated-jet'].map(recipe=>({quality,recipe,targets:[3,6]}))),
 {quality:'safe',recipe:'fumee-froide',targets:[3]}, {quality:'safe',recipe:'fumee-zero-heat',targets:[3]},
];
const r={method:'native-compensated-opacity-held-calibration-v1',pilot,startedAt:new Date().toISOString(),
 buildId:build.identity.buildId,sourceSha256:build.source.value,outputsSha256:build.outputs.value,
 protocol,variants,model,cases:[],errors:[],warnings:[],scope:{nativePausedState:true,exactCrossCaseTimes:false,
 rawGpuPayloadsRetained:false,performanceBaseline:false,visualApproval:false,defaultPromotion:false,windowsNvidia:false,
 opacityAndEmissionCoupled:true,compensatedEmissionCoefficient:3.6,sourceZeroHeatGpuFieldRead:false}};
for(const spec of cases){const userData=await mkdtemp(join(tmpdir(),'flame-optical-calibration-'));let app;const dir=join(out,spec.quality+'-'+spec.recipe);await mkdir(dir);const c={...spec,series:[]};r.cases.push(c);
 try{
  app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
  const page=await app.firstWindow();page.on('pageerror',e=>r.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')r.errors.push(m.text());if(m.type()==='warning')r.warnings.push(m.text())});
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1280,900);w.show();w.focus()});await page.bringToFront();
  const cold=spec.recipe.startsWith('fumee-');const s=await prepareNativeSourceSession(page,spec.quality,cold?'torche':spec.recipe);
  await verifyRendererForCampaign(page,build);
  if(cold){
   await page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true}).click();
   await page.locator('.volume-fx-card').filter({hasText:'Fumée froide'}).first().click();await s.ready();
   const close=page.getByRole('button',{name:'Replier la bibliothèque',exact:true});if(await close.count())await close.click();
   await s.patch({...s.controls,...(spec.recipe==='fumee-zero-heat'?{temperature:0}:{}),raySteps:128});
   if(spec.recipe==='fumee-zero-heat'){
    await page.getByRole('tab',{name:'Sélection. Matière · domaine · collision',exact:true}).click();
    const input=page.getByRole('region',{name:'Inspecteur sélection',exact:true}).getByRole('slider',{name:'Température',exact:true});
    await input.focus();const beforeValue=await input.inputValue();await input.press('Home');const afterHome=await input.inputValue();
    for(let i=0;i<8;i++)await input.press('ArrowLeft');
    c.zeroHeatInput={beforeValue,afterHome,afterArrows:await input.inputValue()};assert.equal(Number(c.zeroHeatInput.afterArrows),0);
    await page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__.getState().emitterScene;return s.emitters.length===1&&s.emitters[0].settings.temperature===0;});
   }
  }else await s.patch({raySteps:128});
  c.preModel=await s.save({paused:true,raySteps:128});
  assert.deepEqual(await page.evaluate(v=>window.__FLAME_LAB_TEST_API__.setFlameOptions(v),model),model);
  const setOptics=async value=>{const actual=await page.evaluate(v=>window.__FLAME_LAB_TEST_API__.setFlameRenderOptions(v),value);assert.deepEqual(actual,value);return actual};
  await setOptics(optical(false));c.source=await s.reset();
  if(cold){assert.equal(c.source.controls.fireIntensity,0);if(spec.recipe==='fumee-zero-heat'){
   assert.equal(c.source.controls.temperature,0);assert(c.source.emitters.every(e=>e.settings.temperature===0));
  }else assert.equal(c.source.controls.temperature,.22)}
  await page.waitForFunction(v=>{const m=window.__FLAME_LAB_TEST_API__.getState().metrics;return m.raySteps===128&&m.effectiveRaySteps===128&&m.renderScale===v&&m.effectiveRenderScale===v},s.profile.defaultRenderScale);
  const shape=()=>page.evaluate(()=>{const e=document.querySelector('canvas.flame-canvas');return[e.width,e.height,e.clientWidth,e.clientHeight]});c.canvas=await shape();assert.deepEqual(c.canvas,[879,779,879,779]);
  const camera=async()=>{const filled=page.getByRole('button',{name:'Bookmark caméra A',exact:true});if(await filled.count())await filled.click({modifiers:['Shift']});else await page.getByRole('button',{name:'Enregistrer bookmark A',exact:true}).click();return page.evaluate(()=>JSON.parse(localStorage.getItem('flame-lab-camera-bookmarks-v1')).volume.a)};
  await page.evaluate(()=>{window.__opticalBlobs=[];const original=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(callback,...args){original.call(this,b=>{if(b)window.__opticalBlobs.push(b);callback(b)},...args)}});
  const capture=async label=>{
   const before=await s.save({paused:true});await page.evaluate(()=>window.__opticalBlobs=[]);
   const pair=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
   const encoded=await page.evaluate(async()=>Promise.all(window.__opticalBlobs.map(async b=>{const a=new Uint8Array(await b.arrayBuffer());let t='';for(let i=0;i<a.length;i+=32768)t+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(t)})));
   assert.equal(encoded.length,2);const images=[];for(let i=0;i<2;i++){const data=Buffer.from(encoded[i],'base64'),p=utilsBundle.PNG.sync.read(data),file=label+'-'+(i?'b':'a')+'.png';await writeFile(join(dir,file),data);assert.equal(sha256(data),i?pair.hashB:pair.hashA);images.push({file,bytes:data.length,sha256:sha256(data),pixelSha256:sha256(p.data),width:p.width,height:p.height})}
   const after=await s.save({paused:true});assert.equal(after.simulationTime,before.simulationTime);assert.deepEqual(after.controls,before.controls);assert.equal(pair.pixels.identical,true);assert.equal(images[0].pixelSha256,images[1].pixelSha256);
   const budgetMetrics=await page.evaluate(()=>{const m=window.__FLAME_LAB_TEST_API__.getState().metrics;return{raySteps:m.raySteps,effectiveRaySteps:m.effectiveRaySteps,renderScale:m.renderScale,effectiveRenderScale:m.effectiveRenderScale}});
   const shot={label,before,after,pair,images,budgetMetrics,health:await s.health(),optics:await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getFlameRenderState()),canvas:await shape()};await writeFile(join(dir,label+'-receipt.json'),JSON.stringify(shot,null,2)+'\n');return shot;
  };
  for(const target of spec.targets){await setOptics(optical(false));const warm=await s.pauseAt(target),pose=await camera(),series={target,warm,camera:pose,shots:[]};c.series.push(series);
   for(const v of variants){await setOptics(v.options);const shot=await capture(target+'-'+v.id);
    assert.equal(shot.before.simulationTime,warm.simulationTime);assert.deepEqual(shot.before.controls,warm.controls);assert.deepEqual(shot.canvas,c.canvas);
    assert.deepEqual(shot.optics.options,v.options);assert.equal(shot.optics.active,v.options.enabled);assert.equal(shot.optics.fieldAvailable,true);
    series.shots.push({...v,...shot});
   }
   for(const[a,b]of[['current','current-return'],['lifetime','lifetime-return']])assert.equal(series.shots.find(v=>v.id===a).images[0].pixelSha256,series.shots.find(v=>v.id===b).images[0].pixelSha256);
   series.cameraAfter=await camera();assert.deepEqual(series.cameraAfter,pose);console.log('[native-optical-calibration]',spec.quality,spec.recipe,target,warm.simulationTime,'13 AA/2 returns PASS');
  }
  await s.patch({paused:true,emissionEnabled:false});await setOptics(optical(false));await page.evaluate(v=>window.__FLAME_LAB_TEST_API__.setFlameOptions({...v,enabled:false}),model);
  c.attestation=await finishCampaignBuildVerification(root,page,build);c.status='pass-receipts';
 }catch(e){c.status='fail';c.failure=e.stack||e.message;r.errors.push(c.failure)}finally{await app?.close();await rm(userData,{recursive:true,force:true});await writeFile(join(dir,'report.json'),JSON.stringify(c,null,2)+'\n')}
 if(r.errors.length)break;
}
for(const p of protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);r.completedAt=new Date().toISOString();r.status=r.errors.length?'fail':'pass-receipts';await writeFile(join(out,'report.json'),JSON.stringify(r,null,2)+'\n');console.log('[native-optical-calibration]',r.status,r.errors);if(r.errors.length)process.exitCode=1;
