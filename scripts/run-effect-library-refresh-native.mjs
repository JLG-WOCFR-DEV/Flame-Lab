/** Explicit recipe exports and preview cost; no normal-frame volume readback. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { EFFECT_LIBRARY } from '../src/workbench/effectLibrary.ts';
import { EFFECT_RECIPE_FRAMING } from '../src/workbench/effectRecipeFraming.ts';
import { VOLUME_QUALITY_PROFILES } from '../src/volume/quality.ts';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const root=process.cwd(),out=resolve(process.env.FLAME_QA_OUTPUT??'artifacts/plan-codex-2026-10-16/3.3/native');
await mkdir(out,{recursive:true});
const report={method:'effect-library-refresh-native-v1',source:await fingerprintRuntimeSource(root),recipes:[],errors:[],sharedMachine:true};
let browser;
try {
  browser=await chromium.launch({channel:'chrome',headless:false});
  const page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});
  page.setDefaultTimeout(120000);
  page.on('response',r=>{if(r.url().includes('/volume/VolumeFireEngine.ts'))report.engineModuleUrl=r.url();});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
  const ready=()=>page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__?.getState();return s?.status.phase==='ready'&&!s.sceneBusy&&!document.querySelector('.volume-loading-preview');});
  const frames=(count=6)=>page.evaluate(count=>new Promise(resolve=>{let left=count;const tick=()=>--left?requestAnimationFrame(tick):resolve();requestAnimationFrame(tick);}),count);
  const command=async label=>{await page.keyboard.press('Meta+k');await page.getByRole('searchbox',{name:'Rechercher une commande'}).fill(label);await page.getByRole('option').filter({hasText:label}).click();};
  const waitForRecipe=async id=>{
    try{await page.waitForFunction(id=>{const s=window.__FLAME_LAB_TEST_API__.getState();return !s.sceneBusy&&s.emitterScene.emitters.length===1&&s.emitterScene.emitters[0].id===id;},id,{timeout:20000});}
    catch(error){report.failureState=await page.evaluate(()=>({state:window.__FLAME_LAB_TEST_API__.getState(),debug:window.__FLAME_LAB_TEST_API__.dumpDebugSnapshot(),focus:document.activeElement?.outerHTML}));await page.screenshot({path:join(out,'failure.png')});throw error;}
  };
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe');await ready();
  const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
  await command('Mode Expert');
  await page.evaluate(async url=>{const {VolumeFireEngine}=await import(url),original=VolumeFireEngine.prototype.applyControls;VolumeFireEngine.prototype.applyControls=function(...args){window.__libraryRefreshEngine=this;return original.apply(this,args);};},report.engineModuleUrl);
  for(const [index,entry] of EFFECT_LIBRARY.entries()) {
    const directory=join(out,entry.id);await mkdir(directory,{recursive:true});
    const outer=page.getByRole('button',{name:/^Afficher la bibliothèque,/});if(await outer.count())await outer.click();
    const inner=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await inner.count())await inner.click();
    await page.getByRole('radio',{name:'Effets',exact:true}).check();
    await page.locator('.volume-fx-card').filter({has:page.getByText(entry.label,{exact:true})}).click();await ready();
    await page.waitForFunction(id=>{const s=window.__FLAME_LAB_TEST_API__.getState();return !s.sceneBusy&&s.emitterScene.emitters.length===1&&s.emitterScene.emitters[0].id===`effect-${id}-v1`;},entry.id);
    await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true,qualityPolicy:'fixed'}));await frames();
    if(index>0){
      await command('Annuler');await waitForRecipe(`effect-${EFFECT_LIBRARY[index-1].id}-v1`);
      await command('Rétablir');await waitForRecipe(`effect-${entry.id}-v1`);
      await frames();
    }
    const received=await page.evaluate(async()=>{
      const engine=window.__libraryRefreshEngine;
      const original=await engine.exportSceneSessionSnapshot({includeFields:false});
      const artifact=await engine.exportSceneConfiguration();
      const {decodeSceneConfiguration}=await import('/src/scene/sceneConfiguration.ts');
      const {decodeVolumeSceneBundle}=await import('/src/scene/scenePersistence.ts');
      const {DEFAULT_VOLUME_CONTROLS}=await import('/src/components/volumeControlConfig.ts');
      const decoded=await decodeSceneConfiguration(artifact.json,artifact.bundle,DEFAULT_VOLUME_CONTROLS);
      const portable=await decodeVolumeSceneBundle(artifact.bundle,DEFAULT_VOLUME_CONTROLS);
      return {json:await artifact.json.text(),bundle:[...new Uint8Array(await artifact.bundle.arrayBuffer())],
        original:original.document,decoded:decoded.snapshot.document,portable:portable.document,camera:decoded.configuration.camera,
        temporal:{requested:engine.controlsSnapshot.temporalDenoise,jitter:engine.uTemporalJitter.value,hasPass:Boolean(engine.temporalPass)},
        render:{toneMapping:engine.renderer.toneMapping,outputTransform:engine.renderPipeline.outputColorTransform,bloom:Boolean(engine.bloomPass),bloomScale:engine.bloomPass?.getResolutionScale()??null}};
    });
    const configuration=JSON.parse(received.json),bundle=Buffer.from(received.bundle);
    assert.equal(received.original.controls.temporalDenoise,VOLUME_QUALITY_PROFILES.safe.defaultTemporalDenoise);
    assert.deepEqual(received.temporal,{requested:true,jitter:1,hasPass:true},'The card really renders with its temporal mean, not only a stored flag.');
    assert.equal(received.original.controls.toneMapper,'agx');assert.equal(received.render.toneMapping,6);assert.equal(received.render.outputTransform,false);
    assert.equal(received.render.bloom,received.original.controls.bloom);assert.equal(received.render.bloomScale,received.render.bloom?.25:null);
    assert.equal(received.original.emitters.length,1);
    const source=received.original.emitters[0];
    assert.equal(source.id,`effect-${entry.id}-v1`);
    assert.equal(source.source,EFFECT_RECIPE_FRAMING[entry.id]?.reference?'imported':'ground-flame');
    assert(source.selectedPrimitiveIds.length>0,'The restored recipe really selects an emitting surface.');
    for(const key of ['temperature','smokeDensity','surfaceEmissionRate'])assert.equal(source.settings[key],received.original.controls[key],`${entry.id}: source matches recipe controls`);
    assert.equal(configuration.schemaVersion,1);assert.equal(configuration.bundle.schemaVersion,2);
    assert.equal(sha256(bundle),configuration.bundle.sha256);
    assert.deepEqual(received.portable,received.decoded);
    assert.deepEqual(received.decoded.controls,{...received.original.controls,paused:true});
    assert.equal(received.decoded.simulationTime,0);
    await writeFile(join(directory,'flame-lab.config.json'),received.json);
    await writeFile(join(directory,'scene.flame-scene'),bundle);
    await page.locator('.panel-category-nav [data-category="principal"]').click();
    const section=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});
    if(await section.getAttribute('data-open')==='false')await section.locator('.control-section__toggle').click();
    await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(join(directory,'scene.flame-scene'));
    await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();await frames();
    const restored=await page.evaluate(async()=>{const s=await window.__libraryRefreshEngine.exportSceneSessionSnapshot({includeFields:false});return s.document;});
    assert.deepEqual(restored.controls,received.decoded.controls);
    assert.deepEqual(restored.emitters,received.decoded.emitters);
    await page.locator('canvas.flame-canvas').screenshot({path:join(directory,'restored.png')});
    report.recipes.push({id:entry.id,jsonSha256:sha256(received.json),bundleSha256:sha256(bundle),configurationVersion:1,bundleVersion:2,
      controls:received.decoded.controls,emitterCount:restored.emitters.length,nativeImport:true,history:index>0,temporal:received.temporal,render:received.render});
    console.log('[library-refresh]',entry.id,'export/configuration/read/import PASS');
  }
  const open=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await open.count())await open.click();
  await page.getByRole('radio',{name:'Effets',exact:true}).check();
  await page.locator('.volume-fx-card').filter({hasText:'Brasier'}).hover();
  await page.locator('.volume-fx-card__animation[data-ready="true"]').waitFor();
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:false,temporalDenoise:false}));
  await frames(60);
  const sample=()=>page.evaluate(()=>new Promise(resolve=>{const values=[];let previous;const start=performance.now();const tick=now=>{if(previous)values.push(now-previous);previous=now;if(now-start<10000)requestAnimationFrame(tick);else{const sorted=[...values].sort((a,b)=>a-b),mean=values.reduce((a,b)=>a+b,0)/values.length;resolve({durationMs:now-start,count:values.length,mean,p95:sorted[Math.floor(sorted.length*.95)],medianFps:1000/sorted[Math.floor(sorted.length*.5)],fps:1000/mean});}};requestAnimationFrame(tick);}));
  report.static=await sample();
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({temporalDenoise:true}));await frames(60);
  report.playback=await sample();report.performanceScope='Same public atlas playing in both windows, old card filter off then corrected filter on; continuous unlit Panache, shared machine.';
  report.canvas=await page.locator('canvas.flame-canvas').evaluate(c=>[c.width,c.height]);
  await page.screenshot({path:join(out,'library.png')});
  assert(report.playback.fps>=55&&report.playback.p95<=20||report.playback.mean<=report.static.mean*1.1);
  report.temporalTargets=await page.evaluate(()=>{const p=window.__libraryRefreshEngine.temporalPass;return {historyValid:p.historyValid.value,targets:[p._oldRT,p._compRT].map(t=>({width:t.width,height:t.height,type:t.texture.type}))};});
  assert.equal(report.temporalTargets.historyValid,1);assert(report.temporalTargets.targets.every(t=>t.width>0&&t.height>0));
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setQuality('low'));await ready();
  const effectsOpen=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await effectsOpen.count())await effectsOpen.click();
  await page.getByRole('radio',{name:'Effets',exact:true}).check();await page.locator('.volume-fx-card').filter({has:page.getByText('Foyer',{exact:true})}).click();await ready();await frames();
  report.economyCard=await page.evaluate(()=>({id:'foyer',quality:window.__FLAME_LAB_TEST_API__.getState().quality,requested:window.__libraryRefreshEngine.controlsSnapshot.temporalDenoise,jitter:window.__libraryRefreshEngine.uTemporalJitter.value,hasPass:Boolean(window.__libraryRefreshEngine.temporalPass),bloom:window.__libraryRefreshEngine.controlsSnapshot.bloom,bloomPass:Boolean(window.__libraryRefreshEngine.bloomPass),denoise:window.__libraryRefreshEngine.controlsSnapshot.denoise}));
  assert.deepEqual(report.economyCard,{id:'foyer',quality:'low',requested:false,jitter:0,hasPass:false,bloom:false,bloomPass:false,denoise:false});
  await page.locator('.panel-category-nav [data-category="principal"]').click();
  const persistence=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});if(await persistence.getAttribute('data-open')==='false')await persistence.locator('.control-section__toggle').click();
  await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(resolve('artifacts/plan-codex-2026-10-16/3.3/temporal-defaults/historical-candle.flame-scene'));
  await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();await frames();
  report.historicalCandle=await page.evaluate(()=>({quality:window.__FLAME_LAB_TEST_API__.getState().quality,requested:window.__libraryRefreshEngine.controlsSnapshot.temporalDenoise,jitter:window.__libraryRefreshEngine.uTemporalJitter.value,hasPass:Boolean(window.__libraryRefreshEngine.temporalPass)}));
  assert.deepEqual(report.historicalCandle,{quality:'safe',requested:false,jitter:0,hasPass:false},'An existing scene keeps its explicit disabled filter.');
  report.sourceAfter=await fingerprintRuntimeSource(root);assert.equal(report.sourceAfter.value,report.source.value);
  assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.errors.push(error.stack??String(error));}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,recipes:report.recipes.length,out}));
process.exitCode=report.result==='PASS'?0:1;
