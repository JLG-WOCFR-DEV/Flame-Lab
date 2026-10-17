/** New-scene order regression, actual renderer budgets and portable files. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { VOLUME_QUALITY_PROFILES } from '../src/volume/quality.ts';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const out=resolve(process.env.FLAME_QA_OUTPUT??'artifacts/plan-codex-2026-10-16/2.3/new-scene/after');await mkdir(out,{recursive:true});
const report={method:'new-scene-order-and-profile-native-v1',source:await fingerprintRuntimeSource(process.cwd()),cases:[],errors:[],sharedMachine:true};let browser,page;
try{
 browser=await chromium.launch({channel:'chrome',headless:false});page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});page.setDefaultTimeout(120000);
 page.on('response',r=>{if(r.url().includes('/volume/VolumeFireEngine.ts'))report.engineModuleUrl=r.url();});page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
 const ready=()=>page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__?.getState();return s?.status.phase==='ready'&&!s.sceneBusy&&!document.querySelector('.volume-loading-preview');});
 const frames=n=>page.evaluate(n=>new Promise(resolve=>{let left=n;const tick=()=>--left?requestAnimationFrame(tick):resolve();requestAnimationFrame(tick);}),n);
 const patch=async p=>{await page.evaluate(p=>window.__FLAME_LAB_TEST_API__.setVolumeControls(p),p);await frames(6);};
 const command=async label=>{await page.keyboard.press('Meta+k');await page.getByRole('searchbox',{name:'Rechercher une commande'}).fill(label);await page.getByRole('option').filter({hasText:label}).click();};
 const persistence=async()=>{await page.locator('.panel-category-nav [data-category="principal"]').click();const p=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});if(await p.getAttribute('data-open')==='false')await p.locator('.control-section__toggle').click();};
 const library=async tab=>{const outer=page.getByRole('button',{name:/^Afficher la bibliothèque,/});if(await outer.count())await outer.click();const inner=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await inner.count())await inner.click();await page.getByRole('radio',{name:tab,exact:true}).check();};
 const previous=async label=>{await library(label==='Vortex'?'Sources':'Effets');if(label==='Vortex')await page.getByRole('button',{name:/^Vortex/}).click();else await page.locator('.volume-fx-card').filter({has:page.getByText(label,{exact:true})}).click();await ready();};
 const state=()=>page.evaluate(async()=>{const e=window.__newSceneEngine;return {document:(await e.exportSceneSessionSnapshot({includeFields:false})).document,camera:e.getCameraPose(),bookmark:(await import('/src/workbench/cameraBookmarks.ts')).loadCameraBookmarks().volume.a,worldSize:e.volumeWorldSize.toArray(),steps:e.volumeMaterial.steps,scale:e.volumePass.getResolutionScale()};});
 const fresh=async()=>{await persistence();await page.getByRole('button',{name:'Nouvelle scène',exact:true}).click();await ready();await patch({paused:true,qualityPolicy:'fixed'});const s=await state();for(const key of ['position','target'])for(let i=0;i<3;i++)assert(Math.abs(s.camera[key][i]-s.bookmark[key][i])<1e-5,'New scene camera A');assert.equal(s.camera.fov,s.bookmark.fov);return s;};
 const compare=(a,b,label)=>{assert.deepEqual(b.document.controls,a.document.controls,label+': controls');const emitter=e=>({source:e.source,settings:e.settings,transform:e.transform,material:e.material,lifecycle:e.lifecycle,envelope:e.envelope,selectedPrimitiveIds:e.selectedPrimitiveIds});assert.deepEqual(b.document.emitters.map(emitter),a.document.emitters.map(emitter),label+': emitters');for(const key of ['position','target'])for(let i=0;i<3;i++)assert(Math.abs(a.camera[key][i]-b.camera[key][i])<1e-5,label+': camera');assert.equal(a.camera.fov,b.camera.fov);assert.deepEqual(b.worldSize,a.worldSize);};
 const exportFiles=async dir=>{await mkdir(dir,{recursive:true});const a=await page.evaluate(async()=>{const a=await window.__newSceneEngine.exportSceneConfiguration();return {json:await a.json.text(),bundle:[...new Uint8Array(await a.bundle.arrayBuffer())]};});const b=Buffer.from(a.bundle);await writeFile(join(dir,'flame-lab.config.json'),a.json);await writeFile(join(dir,'scene.flame-scene'),b);return {jsonSha256:sha256(a.json),bundleSha256:sha256(b)};};
 await page.goto('http://127.0.0.1:5199/?quality=safe');await ready();const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();await command('Mode Expert');
 await page.evaluate(async url=>{const {VolumeFireEngine}=await import(url),old=VolumeFireEngine.prototype.applyControls;VolumeFireEngine.prototype.applyControls=function(...args){window.__newSceneEngine=this;return old.apply(this,args);};},report.engineModuleUrl);
 const initial=await fresh();report.initial=initial;report.initialExport=await exportFiles(join(out,'initial'));
 if(process.env.FLAME_QA_PERFORMANCE==='1'){
  await page.getByRole('button',{name:'Présentation',exact:true}).click();await patch({paused:false});await page.waitForFunction(()=>window.__newSceneEngine.simulationTime>=3);
  report.performance=await page.evaluate(()=>new Promise(resolve=>{const values=[];let previous;const e=window.__newSceneEngine,start=performance.now(),simulationStart=e.simulationTime;const tick=now=>{if(previous!==undefined)values.push(now-previous);previous=now;if(now-start<10000)return requestAnimationFrame(tick);const v=[...values].sort((a,b)=>a-b);resolve({durationMs:now-start,samples:values.length,medianFps:1000/v[Math.floor(v.length*.5)],p95:v[Math.floor(v.length*.95)],mean:values.reduce((a,b)=>a+b,0)/values.length,simulationStart,simulationEnd:e.simulationTime,steps:e.volumeMaterial.steps,scale:e.volumePass.getResolutionScale(),canvas:[e.canvas.width,e.canvas.height]});};requestAnimationFrame(tick);}));
  await patch({paused:true});await page.screenshot({path:join(out,'performance.png')});await page.keyboard.press('Escape');
 }
 for(const tier of ['safe','low','balanced']){
  if(tier!=='safe'){await page.evaluate(q=>window.__FLAME_LAB_TEST_API__.setQuality(q),tier);await ready();}
  const baseline=await fresh();report.active={tier,baseline};
  for(const label of ['Panache','Bougie','Vortex']){await previous(label);const after=await fresh();report.active.after={label,state:after};compare(baseline,after,tier+'/'+label);}
  const p=VOLUME_QUALITY_PROFILES[tier],c=baseline.document.controls;assert.equal(c.miniatureDomain,false);assert.deepEqual(c.flowForces,[]);assert.equal(c.raySteps,p.defaultRaySteps);assert.equal(c.renderScale,p.defaultRenderScale);assert.equal(c.temporalDenoise,p.defaultTemporalDenoise);
  await page.waitForFunction(p=>window.__newSceneEngine.volumeMaterial.steps===p.defaultRaySteps&&window.__newSceneEngine.volumePass.getResolutionScale()===p.defaultRenderScale,p,{timeout:8000});
  const live=await state();assert.equal(live.steps,p.defaultRaySteps);assert.equal(live.scale,p.defaultRenderScale);
  const source=live.document.emitters[0];for(const k of ['temperature','smokeDensity','surfaceEmissionRate','surfaceSampleCount'])assert.equal(source.settings[k],live.document.controls[k],tier+': actual source/global '+k);
  const exported=await exportFiles(join(out,tier));
  await command('Annuler');await ready();await command('Rétablir');await ready();await patch({paused:true,qualityPolicy:'fixed'});const history=await state();compare(live,history,tier+' history');
  await persistence();await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(join(out,tier,'scene.flame-scene'));await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();const restored=await state();compare(live,restored,tier+' import');
  report.cases.push({tier,after:['Panache','Bougie','Vortex'],baseline:live,history:true,nativeImport:true,...exported});console.log('[new-scene]',tier,'order/source/budget/history/import PASS');
 }
 if(process.env.FLAME_QA_LEGACY_DEFAULT){const path=resolve(process.env.FLAME_QA_LEGACY_DEFAULT),bytes=await readFile(path),doc=JSON.parse(bytes.subarray(16,16+bytes.readUInt32LE(12))).scene;await persistence();await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(path);await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();const restored=await state();assert.deepEqual(restored.document.controls,{...doc.controls,paused:true});assert.deepEqual(restored.document.emitters,doc.emitters);report.legacy={bundleSha256:sha256(bytes),controlsUnchanged:true,emittersUnchanged:true};}
 report.sourceAfter=await fingerprintRuntimeSource(process.cwd());assert.equal(report.source.value,report.sourceAfter.value);assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(e){report.result='FAIL';report.failure=e.stack??String(e);await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});process.exitCode=1;}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,cases:report.cases.length,out,failure:report.failure}));
