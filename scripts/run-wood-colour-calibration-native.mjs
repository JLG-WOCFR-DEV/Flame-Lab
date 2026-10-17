/** Product paths for the reviewed wood colour; no normal-frame volume readback. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';
import { WOOD_COLOR_LOOK } from '../src/workbench/flameColorPresets.ts';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const out=resolve(process.env.FLAME_QA_OUTPUT??'artifacts/plan-codex-2026-10-16/2.4/wood-colour-native');await mkdir(out,{recursive:true});
const report={method:'reviewed-wood-colour-product-paths-v1',source:await fingerprintRuntimeSource(process.cwd()),errors:[]};let browser,page;
try{
  browser=await chromium.launch({channel:'chrome',headless:false});page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});page.setDefaultTimeout(60000);
  page.on('response',r=>{if(r.url().includes('/volume/VolumeFireEngine.ts'))report.engineModuleUrl=r.url();});page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
  const ready=()=>page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__?.getState();return s?.status.phase==='ready'&&!s.sceneBusy&&!document.querySelector('.volume-loading-preview');});
  const frames=n=>page.evaluate(n=>new Promise(resolve=>{let left=n;const tick=()=>--left?requestAnimationFrame(tick):resolve();requestAnimationFrame(tick);}),n);
  const command=async name=>{await page.keyboard.press('Meta+k');await page.getByRole('searchbox',{name:'Rechercher une commande'}).fill(name);await page.getByRole('option').filter({hasText:name}).click();};
  const state=()=>page.evaluate(()=>{const e=window.__woodColourEngine;return {quality:window.__FLAME_LAB_TEST_API__.getState().quality,controls:{...e.controlsSnapshot},emitters:e.getEmitterSceneInfo().emitters,
    toneMapping:e.renderer.toneMapping,outputColorTransform:e.renderPipeline.outputColorTransform,bloomActive:Boolean(e.bloomPass),bloomScale:e.bloomPass?.getResolutionScale()??null,
    temporalRequested:e.controlsSnapshot.temporalDenoise,jitter:e.uTemporalJitter.value,temporalPass:Boolean(e.temporalPass)};});
  const expectWood=(s,low=false)=>{for(const [k,v]of Object.entries(WOOD_COLOR_LOOK))assert.deepEqual(s.controls[k],k==='bloom'&&low?false:v,k);assert.equal(s.toneMapping,6);assert.equal(s.outputColorTransform,false);assert.equal(s.bloomActive,!low);assert.equal(s.bloomScale,low?null:.25);};
  const persistence=async()=>{await page.locator('.panel-category-nav [data-category="principal"]').click();const section=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});if(await section.getAttribute('data-open')==='false')await section.locator('.control-section__toggle').click();};
  const loadWood=async()=>{const outer=page.getByRole('button',{name:/^Afficher la bibliothèque,/});if(await outer.count())await outer.click();const inner=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await inner.count())await inner.click();await page.getByRole('radio',{name:'Scènes',exact:true}).check();await page.getByRole('button',{name:/^Foyer de bois/}).click();await ready();await frames(30);};
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe');await ready();const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();await command('Mode Expert');
  await page.evaluate(async url=>{const {VolumeFireEngine}=await import(url),apply=VolumeFireEngine.prototype.applyControls;VolumeFireEngine.prototype.applyControls=function(...args){const r=apply.apply(this,args);window.__woodColourEngine=this;return r;};},report.engineModuleUrl);
  const refs=JSON.parse(await readFile('artifacts/plan-codex-2026-10-16/2.1/before/report.json','utf8')),ref=refs.scenes.find(s=>s.scene==='default').captures[0];
  await persistence();await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(resolve('artifacts/plan-codex-2026-10-16/2.1/before',ref.bundle));await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true,qualityPolicy:'fixed',temporalDenoise:true}));await frames(6);report.beforeManual=await state();
  await command('Mode Simple');await page.getByRole('combobox',{name:'Couleur',exact:true}).selectOption('wood');await frames(90);report.manual=await state();expectWood(report.manual);
  assert.equal(report.manual.quality,report.beforeManual.quality);assert.equal(report.manual.controls.fireIntensity,report.beforeManual.controls.fireIntensity);
  for(const k of ['temperature','smokeDensity','surfaceEmissionRate','buoyancy','fireLifespan'])assert.equal(report.manual.controls[k],report.beforeManual.controls[k],`Colour cannot rewrite ${k}`);
  assert.deepEqual(report.manual.emitters.map(e=>[e.id,e.model,e.transform]),report.beforeManual.emitters.map(e=>[e.id,e.model,e.transform]));
  await page.screenshot({path:join(out,'simple-wood.png')});await command('Mode Expert');
  await loadWood();report.guided=await state();expectWood(report.guided);assert.equal(report.guided.controls.fireIntensity,24);assert.equal(report.guided.jitter,1);assert(report.guided.temporalPass);
  const exported=await page.evaluate(async()=>{const e=window.__woodColourEngine,a=await e.exportSceneConfiguration();return {json:await a.json.text(),bundle:[...new Uint8Array(await a.bundle.arrayBuffer())],document:(await e.exportSceneSessionSnapshot({includeFields:false})).document};});
  const bundle=Buffer.from(exported.bundle),config=JSON.parse(exported.json);assert.equal(config.schemaVersion,1);assert.equal(config.bundle.schemaVersion,2);assert.equal(sha256(bundle),config.bundle.sha256);
  await writeFile(join(out,'flame-lab.config.json'),exported.json);await writeFile(join(out,'wood.flame-scene'),bundle);
  await persistence();await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(join(out,'wood.flame-scene'));await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();await frames(30);
  report.restored=await state();expectWood(report.restored);assert.deepEqual(report.restored.controls,exported.document.controls);
  const restored=await page.evaluate(async()=>(await window.__woodColourEngine.exportSceneSessionSnapshot({includeFields:false})).document);assert.deepEqual(restored.emitters,exported.document.emitters);
  report.portable={configurationVersion:1,bundleVersion:2,jsonSha256:sha256(exported.json),bundleSha256:sha256(bundle),nativeImport:true};
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setQuality('low'));await ready();await loadWood();report.economy=await state();expectWood(report.economy,true);assert.equal(report.economy.quality,'low');assert.equal(report.economy.temporalRequested,false);assert.equal(report.economy.jitter,0);assert.equal(report.economy.temporalPass,false);
  report.sourceAfter=await fingerprintRuntimeSource(process.cwd());assert.equal(report.sourceAfter.value,report.source.value);assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(e){report.result='FAIL';report.failure=e.stack??String(e);await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});process.exitCode=1;}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,out,failure:report.failure}));
