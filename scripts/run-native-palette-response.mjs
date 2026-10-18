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
const out=resolve(arg('out','artifacts/native-palette-response-2026-10-13/campaign-r1'));await mkdir(out);
const protocol=await Promise.all(['scripts/run-native-palette-response.mjs','scripts/lib/native-source-session.mjs'].map(async path=>({path,sha256:sha256(await readFile(path))})));
const model={enabled:true,lifespanSeconds:1,smokePerSecond:0,heatTarget:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0,activeBox:false};
const optical=enabled=>({enabled,opacity:.1125,brightness:32,reconstruction:'linear',depthMode:'historical'});
const warmRamp={fireColorMode:'ramp',fireStartColor:'#fff4dd',fireMidColor:'#ffcc55',fireEndColor:'#b8230e'};
const clearRamp={fireColorMode:'ramp',fireStartColor:'#fffbe3',fireMidColor:'#fff0b3',fireEndColor:'#ffb347'};
const variants=[{id:'source',patch:{}},{id:'blackbody-upper',patch:{fireColorMode:'blackbody',blackbodyTemperatureK:4500}},
 {id:'ramp-stock',patch:{fireColorMode:'ramp'}},{id:'ramp-warm',patch:warmRamp},{id:'ramp-clear',patch:clearRamp},{id:'response',patch:{glowSpread:2.5}},
 {id:'blackbody-response',patch:{fireColorMode:'blackbody',blackbodyTemperatureK:4500,glowSpread:2.5}},
 {id:'warm-response',patch:{...warmRamp,glowSpread:2.5}},{id:'clear-response',patch:{...clearRamp,glowSpread:2.5}},{id:'source-return',patch:{}}];
const paletteKeys=['fireColorMode','blackbodyTemperatureK','fireStartColor','fireMidColor','fireEndColor','glowSpread'];
const specs=pilot?[{quality:'safe',recipe:'animated-jet',targets:[3]}]:[
 ...['safe','balanced'].flatMap(quality=>['torche','animated-jet'].map(recipe=>({quality,recipe,targets:[3,6]}))),
 {quality:'safe',recipe:'fumee-froide',targets:[3]},
];
const r={method:'native-held-palette-and-emission-response-v1',pilot,startedAt:new Date().toISOString(),
 buildId:build.identity.buildId,sourceSha256:build.source.value,outputsSha256:build.outputs.value,protocol,variants,paletteKeys,model,
 cases:[],errors:[],warnings:[],scope:{nativePausedState:true,exactCrossCaseTimes:false,rawGpuPayloadsRetained:false,
 physicalKelvinCalibration:false,authoringMaximumKelvin:4500,performanceBaseline:false,visualApproval:false,defaultPromotion:false,windowsNvidia:false}};
for(const spec of specs){const userData=await mkdtemp(join(tmpdir(),'flame-palette-'));let app;const dir=join(out,spec.quality+'-'+spec.recipe);await mkdir(dir);const c={...spec,series:[]};r.cases.push(c);
 try{
  app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
  const page=await app.firstWindow();page.on('pageerror',e=>r.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')r.errors.push(m.text());if(m.type()==='warning')r.warnings.push(m.text())});
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1280,900);w.show();w.focus()});await page.bringToFront();
  const cold=spec.recipe==='fumee-froide';const s=await prepareNativeSourceSession(page,spec.quality,cold?'torche':spec.recipe);await verifyRendererForCampaign(page,build);
  if(cold){await page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true}).click();await page.locator('.volume-fx-card').filter({hasText:'Fumée froide'}).first().click();await s.ready();
   const close=page.getByRole('button',{name:'Replier la bibliothèque',exact:true});if(await close.count())await close.click();await s.patch({...s.controls,raySteps:128});
  }else await s.patch({raySteps:128});
  assert.deepEqual(await page.evaluate(v=>window.__FLAME_LAB_TEST_API__.setFlameOptions(v),model),model);
  const setOptics=async enabled=>{const options=optical(enabled);const actual=await page.evaluate(v=>window.__FLAME_LAB_TEST_API__.setFlameRenderOptions(v),options);assert.deepEqual(actual,options)};
  await setOptics(false);c.source=await s.reset();c.basePalette=Object.fromEntries(paletteKeys.map(k=>[k,c.source.controls[k]]));
  if(cold){assert.equal(c.source.controls.fireIntensity,0);assert.equal(c.source.controls.temperature,.22)}
  await page.waitForFunction(v=>{const m=window.__FLAME_LAB_TEST_API__.getState().metrics;return m.raySteps===128&&m.effectiveRaySteps===128&&m.renderScale===v&&m.effectiveRenderScale===v},s.profile.defaultRenderScale);
  const shape=()=>page.evaluate(()=>{const e=document.querySelector('canvas.flame-canvas');return[e.width,e.height,e.clientWidth,e.clientHeight]});c.canvas=await shape();assert.deepEqual(c.canvas,[879,779,879,779]);
  const camera=async()=>{const filled=page.getByRole('button',{name:'Bookmark caméra A',exact:true});if(await filled.count())await filled.click({modifiers:['Shift']});else await page.getByRole('button',{name:'Enregistrer bookmark A',exact:true}).click();return page.evaluate(()=>JSON.parse(localStorage.getItem('flame-lab-camera-bookmarks-v1')).volume.a)};
  await page.evaluate(()=>{window.__paletteBlobs=[];const original=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(callback,...args){original.call(this,b=>{if(b)window.__paletteBlobs.push(b);callback(b)},...args)}});
  const capture=async label=>{
   const before=await s.save({paused:true});await page.evaluate(()=>window.__paletteBlobs=[]);const pair=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
   const encoded=await page.evaluate(async()=>Promise.all(window.__paletteBlobs.map(async b=>{const a=new Uint8Array(await b.arrayBuffer());let t='';for(let i=0;i<a.length;i+=32768)t+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(t)})));
   assert.equal(encoded.length,2);const images=[];for(let i=0;i<2;i++){const data=Buffer.from(encoded[i],'base64'),p=utilsBundle.PNG.sync.read(data),file=label+'-'+(i?'b':'a')+'.png';await writeFile(join(dir,file),data);assert.equal(sha256(data),i?pair.hashB:pair.hashA);images.push({file,bytes:data.length,sha256:sha256(data),pixelSha256:sha256(p.data),width:p.width,height:p.height})}
   const after=await s.save({paused:true});assert.equal(after.simulationTime,before.simulationTime);assert.deepEqual(after.controls,before.controls);assert.equal(pair.pixels.identical,true);assert.equal(images[0].pixelSha256,images[1].pixelSha256);
   const budgetMetrics=await page.evaluate(()=>{const m=window.__FLAME_LAB_TEST_API__.getState().metrics;return{raySteps:m.raySteps,effectiveRaySteps:m.effectiveRaySteps,renderScale:m.renderScale,effectiveRenderScale:m.effectiveRenderScale}});
   const shot={label,before,after,pair,images,budgetMetrics,health:await s.health(),optics:await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getFlameRenderState()),canvas:await shape()};await writeFile(join(dir,label+'-receipt.json'),JSON.stringify(shot,null,2)+'\n');return shot;
  };
  for(const target of spec.targets){await s.patch(c.basePalette);await setOptics(false);const warm=await s.pauseAt(target),pose=await camera(),series={target,warm,camera:pose,contexts:[]};c.series.push(series);
   for(const mode of ['current','compensated']){await setOptics(mode==='compensated');const context={mode,shots:[]};series.contexts.push(context);
    for(const v of variants){await s.patch({...c.basePalette,...v.patch});const shot=await capture(target+'-'+mode+'-'+v.id);
     assert.equal(shot.before.simulationTime,warm.simulationTime);assert.deepEqual(shot.before.controls,{...warm.controls,...v.patch});assert.deepEqual(shot.canvas,c.canvas);assert.equal(shot.optics.active,mode==='compensated');assert.equal(shot.optics.fieldAvailable,true);context.shots.push({...v,...shot});
    }assert.equal(context.shots[0].images[0].pixelSha256,context.shots.at(-1).images[0].pixelSha256);
   }
   await setOptics(false);series.crossContextReturn=await capture(target+'-current-cross-return');assert.equal(series.crossContextReturn.images[0].pixelSha256,series.contexts[0].shots[0].images[0].pixelSha256);
   series.cameraAfter=await camera();assert.deepEqual(series.cameraAfter,pose);console.log('[native-palette]',spec.quality,spec.recipe,target,warm.simulationTime,'21 AA/3 returns PASS');
  }
  await s.patch({...c.basePalette,paused:true,emissionEnabled:false});await setOptics(false);await page.evaluate(v=>window.__FLAME_LAB_TEST_API__.setFlameOptions({...v,enabled:false}),model);
  c.attestation=await finishCampaignBuildVerification(root,page,build);c.status='pass-receipts';
 }catch(e){c.status='fail';c.failure=e.stack||e.message;r.errors.push(c.failure)}finally{await app?.close();await rm(userData,{recursive:true,force:true});await writeFile(join(dir,'report.json'),JSON.stringify(c,null,2)+'\n')}
 if(r.errors.length)break;
}
for(const p of protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);r.completedAt=new Date().toISOString();r.status=r.errors.length?'fail':'pass-receipts';await writeFile(join(out,'report.json'),JSON.stringify(r,null,2)+'\n');console.log('[native-palette]',r.status,r.errors);if(r.errors.length)process.exitCode=1;
