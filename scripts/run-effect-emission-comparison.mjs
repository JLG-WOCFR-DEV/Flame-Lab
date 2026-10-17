/** Exploratory QA only. Recorded optical overrides at held simulation time; never imported by the app. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const out=resolve(process.env.FLAME_QA_OUTPUT??'artifacts/plan-codex-2026-10-16/3.3/emission-r1');await mkdir(out,{recursive:true});
const zeroHue=process.env.FLAME_QA_HUE_ZERO==='1';
const calibrated=process.env.FLAME_QA_CALIBRATED==='1';
const candidatePatch=JSON.parse(process.env.FLAME_QA_OPTICAL_PATCH??'{}');
const patchesById=JSON.parse(process.env.FLAME_QA_OPTICAL_PATCH_BY_ID??'{}');
const camerasById=JSON.parse(process.env.FLAME_QA_CANDIDATE_CAMERA_BY_ID??'{}');
const baselineCamerasById=JSON.parse(process.env.FLAME_QA_BASELINE_CAMERA_BY_ID??'{}');
const baselinePatch=JSON.parse(process.env.FLAME_QA_BASELINE_PATCH??'{}');
const baselinePatchesById=JSON.parse(process.env.FLAME_QA_BASELINE_PATCH_BY_ID??'{}');
const costOnly=process.argv.includes('--cost-only');
const invariantIds=new Set((process.env.FLAME_QA_INVARIANT_IDS??'').split(',').filter(Boolean));
const targets=(process.env.FLAME_QA_TARGETS??'3,6').split(',').map(Number);
assert(targets.length>0&&targets.every((t,i)=>Number.isFinite(t)&&t>0&&(i===0||t>targets[i-1])));
const refs=JSON.parse(await readFile('artifacts/plan-codex-2026-10-16/2.1/before/report.json','utf8'));
const report={method:'held-time-recipe-emission-comparison-v1',zeroHue,calibrated,candidatePatch,patchesById,camerasById,baselineCamerasById,baselinePatch,baselinePatchesById,costOnly,source:await fingerprintRuntimeSource(process.cwd()),cases:[],errors:[],sharedMachine:true};
let browser,page;
try{
  browser=await chromium.launch({channel:'chrome',headless:false});page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});page.setDefaultTimeout(120000);
  page.on('response',r=>{if(r.url().includes('/volume/VolumeFireEngine.ts'))report.engineModuleUrl=r.url();});
  page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
  const ready=()=>page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__?.getState();return s?.status.phase==='ready'&&!s.sceneBusy&&!document.querySelector('.volume-loading-preview');});
  const frames=n=>page.evaluate(n=>new Promise(resolve=>{let left=n;const tick=()=>--left?requestAnimationFrame(tick):resolve();requestAnimationFrame(tick);}),n);
  const patch=async p=>{await page.evaluate(p=>window.__FLAME_LAB_TEST_API__.setVolumeControls(p),p);await frames(6);};
  const command=async label=>{await page.keyboard.press('Meta+k');await page.getByRole('searchbox',{name:'Rechercher une commande'}).fill(label);await page.getByRole('option').filter({hasText:label}).click();};
  const openLibrary=async()=>{const outer=page.getByRole('button',{name:/^Afficher la bibliothèque,/});if(await outer.count())await outer.click();const inner=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await inner.count())await inner.click();};
  const sample=()=>page.evaluate(()=>new Promise(resolve=>{const values=[];let previous;const e=window.__emissionEngine,start=performance.now(),simulationStart=e.simulationTime;
    const render=()=>({camera:e.getCameraPose(),requested:e.controlsSnapshot.temporalDenoise,jitter:e.uTemporalJitter.value,hasPass:Boolean(e.temporalPass),historyValid:e.temporalPass?.historyValid.value??null,requestedScale:e.controlsSnapshot.renderScale,volumeScale:e.volumePass.getResolutionScale(),raySteps:e.volumeMaterial.steps,
      targets:e.temporalPass?[e.temporalPass._oldRT,e.temporalPass._compRT].map(t=>({width:t.width,height:t.height,type:t.texture.type})):[],inputRtt:e.temporalPass?Boolean(e.temporalPass.textureNode.isRTTNode):null});
    const renderStart=render();const tick=now=>{if(previous)values.push(now-previous);previous=now;if(now-start<10000)requestAnimationFrame(tick);else{const sorted=[...values].sort((a,b)=>a-b),mean=values.reduce((a,b)=>a+b,0)/values.length;resolve({durationMs:now-start,samples:values.length,mean,medianFps:1000/sorted[Math.floor(sorted.length*.5)],p95:sorted[Math.floor(sorted.length*.95)],simulationStart,simulationEnd:e.simulationTime,renderStart,renderEnd:render(),viewport:[innerWidth,innerHeight,devicePixelRatio],canvas:[e.canvas.width,e.canvas.height]});}};requestAnimationFrame(tick);}));
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe');await ready();const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();await command('Mode Expert');
  await page.evaluate(async url=>{const {VolumeFireEngine}=await import(url),apply=VolumeFireEngine.prototype.applyControls;VolumeFireEngine.prototype.applyControls=function(...args){const r=apply.apply(this,args);window.__emissionEngine=this;return r;};},report.engineModuleUrl);
  const sceneStart={bois:'Allumer le foyer',piece:'Allumer le mobilier',nappe:'Allumer la nappe'};
  for(const [id,label,kind]of [['default','Flamme au sol','default'],['bois','Foyer de bois','scene'],['piece','Pièce en feu','scene'],['nappe','Nappe de carburant','scene'],['bougie','Bougie','effect'],['torche','Torche','effect'],['brasier','Brasier','effect'],['foyer','Foyer','effect'],['braise','Braise','effect'],['panache','Panache','effect'],['fumee-froide','Fumée froide','effect'],['animated-jet','Jet animé','source'],['vortex','Vortex','source'],['impulse','Impulsion','source'],['blown-smoke','Fumée soufflée','source']].filter(([id])=>process.env.FLAME_QA_ONLY?process.env.FLAME_QA_ONLY.split(',').includes(id):['default','bois','bougie','torche','brasier','foyer'].includes(id))){
    if(await page.locator('.app-shell[data-presentation="true"]').count())await page.keyboard.press('Escape');
    if(kind==='default'){
      await page.locator('.panel-category-nav [data-category="principal"]').click();const section=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});if(await section.getAttribute('data-open')==='false')await section.locator('.control-section__toggle').click();
      if(process.env.FLAME_QA_DEFAULT_NEW==='1'){await page.getByRole('button',{name:'Nouvelle scène',exact:true}).click();await ready();}
      else{const ref=refs.scenes.find(s=>s.scene==='default').captures[0];await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(resolve('artifacts/plan-codex-2026-10-16/2.1/before',ref.bundle));await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();await page.evaluate(camera=>window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose(camera),ref.camera);}
    }else{
      await openLibrary();await page.getByRole('radio',{name:kind==='effect'?'Effets':kind==='source'?'Sources':'Scènes',exact:true}).check();
      if(kind==='effect'){await page.locator('.volume-fx-card').filter({has:page.getByText(label,{exact:true})}).click();await ready();await page.waitForFunction(id=>window.__FLAME_LAB_TEST_API__.getState().emitterScene.emitters[0]?.id===`effect-${id}-v1`,id);}
      else{await page.getByRole('button',{name:new RegExp(`^${label}`)}).click();await ready();if(kind==='scene'){await page.getByRole('button',{name:sceneStart[id],exact:true}).click();await ready();}else await page.waitForFunction(id=>window.__FLAME_LAB_TEST_API__.getState().emitterScene.emitters[0]?.id===`source-recipe-${id}-v1`,id);}
    }
    await patch({paused:true,qualityPolicy:'fixed',temporalDenoise:true,temporalDenoiseDamp:.84,...baselinePatch,...baselinePatchesById[id]});
    if(baselineCamerasById[id]){await page.evaluate(p=>window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose(p),baselineCamerasById[id]);await frames(6);}
    const before=await page.evaluate(()=>({controls:window.__emissionEngine.controlsSnapshot,scene:window.__FLAME_LAB_TEST_API__.getState().emitterScene,camera:window.__emissionEngine.getCameraPose()}));
    const candidateCamera=camerasById[id],camera=async pose=>{if(pose){await page.evaluate(p=>window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose(p),pose);await frames(6);}};
    const casePatch={...candidatePatch,...patchesById[id]};
    for(const key of Object.keys(casePatch))assert(Object.hasOwn(before.controls,key),`Unknown optical control: ${key}`);
    const initialGain=before.controls.volumeEmissionGain??1,candidateGain=casePatch.volumeEmissionGain??(process.env.FLAME_QA_PRESERVE_GAIN==='1'||['bougie','panache'].includes(id)?initialGain:calibrated&&id!=='torche'?8:16);
    const restoreOptical=Object.fromEntries(Object.keys(casePatch).map(key=>[key,before.controls[key]]));
    await page.evaluate(()=>window.__emissionEngine.reset({rewindTimeline:true}));await frames(6);
    if(kind==='scene'){const start=page.getByRole('button',{name:sceneStart[id],exact:true});if(await start.count())await start.click();}
    await page.getByRole('button',{name:'Présentation',exact:true}).click();await frames(6);
    const record={id,label,initialGain,candidateGain,candidatePatch:casePatch,candidateCamera,before,captures:[]};report.cases.push(record);
    for(const target of costOnly?[]:targets){
      await patch({paused:false});await page.waitForFunction(t=>window.__emissionEngine.simulationTime>=t,target);await patch({paused:true});await frames(90);
      const time=await page.evaluate(()=>window.__emissionEngine.simulationTime),aa=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));assert(aa.pixels.identical);
      // The A/A API deliberately leaves the live temporal filter disabled.
      // Restore the comparison's requested filter before photographing it.
      await patch({temporalDenoise:before.controls.temporalDenoise});
      const photoBefore=await page.evaluate(()=>{const e=window.__emissionEngine;return {requested:e.controlsSnapshot.temporalDenoise,jitter:e.uTemporalJitter.value,hasPass:Boolean(e.temporalPass),scale:e.volumePass.getResolutionScale(),requestedScale:e.controlsSnapshot.renderScale};});
      assert.equal(photoBefore.hasPass,Boolean(before.controls.temporalDenoise));assert.equal(photoBefore.scale,photoBefore.requestedScale);
      await frames(90);await page.locator('canvas.flame-canvas').screenshot({path:join(out,`${id}-${target}s-before.png`)});
      await patch({volumeEmissionGain:candidateGain});await frames(90);assert.equal(await page.evaluate(()=>window.__emissionEngine.simulationTime),time);
      if(zeroHue){
        await page.locator('canvas.flame-canvas').screenshot({path:join(out,`${id}-${target}s-gain-only.png`)});
        await patch({fireHue:0});await frames(90);assert.equal(await page.evaluate(()=>window.__emissionEngine.simulationTime),time);
      }
      await patch(casePatch);await camera(candidateCamera);await frames(90);assert.equal(await page.evaluate(()=>window.__emissionEngine.simulationTime),time);
      const photoAfter=await page.evaluate(()=>{const e=window.__emissionEngine;return {requested:e.controlsSnapshot.temporalDenoise,jitter:e.uTemporalJitter.value,hasPass:Boolean(e.temporalPass),scale:e.volumePass.getResolutionScale(),requestedScale:e.controlsSnapshot.renderScale,
        camera:e.getCameraPose(),controls:{...e.controlsSnapshot},detail:e.uFlameDetail.value,detailActive:e.volumeMaterial.flameDetailActive,toneMapping:e.renderer.toneMapping,outputColorTransform:e.renderPipeline.outputColorTransform,bloomActive:Boolean(e.bloomPass),bloomScale:e.bloomPass?.getResolutionScale()??null};});
      record.lastPhotographedState={target,time,photoAfter};
      if(candidateCamera){for(const axis of ['position','target'])for(let i=0;i<3;i++)assert(Math.abs(photoAfter.camera[axis][i]-candidateCamera[axis][i])<1e-5,`${id}: photographed camera ${axis}[${i}]`);assert.equal(photoAfter.camera.fov,candidateCamera.fov);}
      for(const [key,value]of Object.entries(casePatch))assert.deepEqual(photoAfter.controls[key],value,`${id}: the photographed optical value must match ${key}`);
      if(Object.hasOwn(casePatch,'flameDetail')){assert.equal(photoAfter.detail,casePatch.flameDetail);assert.equal(photoAfter.detailActive,casePatch.flameDetail>0);}
      if(casePatch.toneMapper)assert.equal(photoAfter.toneMapping,casePatch.toneMapper==='agx'?6:4);
      if(casePatch.bloom===true&&casePatch.bloomStrength>.02){assert.equal(photoAfter.bloomActive,true);assert.equal(photoAfter.bloomScale,.25);}
      assert.equal(photoAfter.hasPass,Boolean(casePatch.temporalDenoise??before.controls.temporalDenoise));assert.equal(photoAfter.scale,photoAfter.requestedScale);
      await page.locator('canvas.flame-canvas').screenshot({path:join(out,`${id}-${target}s-after.png`)});
      if(process.env.FLAME_QA_BLOOM_PROBE==='1'&&photoAfter.bloomActive){
        await patch({bloom:false});await frames(90);assert.equal(await page.evaluate(()=>window.__emissionEngine.simulationTime),time);
        await page.locator('canvas.flame-canvas').screenshot({path:join(out,`${id}-${target}s-without-bloom.png`)});
        await patch({bloom:true});await frames(90);
        await page.locator('canvas.flame-canvas').screenshot({path:join(out,`${id}-${target}s-after-again.png`)});
      }
      const invariantAa=invariantIds.has(id)?await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'})):null;
      if(invariantAa){assert(invariantAa.pixels.identical);assert.equal(invariantAa.hashA,aa.hashA,`${id}: candidate must preserve the actual pixels`);}
      await patch({volumeEmissionGain:initialGain,fireHue:before.controls.fireHue,...restoreOptical});if(candidateCamera)await camera(before.camera);await frames(90);const rollback=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));assert.equal(rollback.hashA,aa.hashA);assert(rollback.pixels.identical);
      record.captures.push({target,time,aa,rollback,photoBefore,photoAfter,invariantAa});
    }
    if(!process.argv.includes('--skip-performance')&&(id==='default'||process.env.FLAME_QA_PERF_ID===id)){
      if(costOnly){await patch({paused:false});await page.waitForFunction(()=>window.__emissionEngine.simulationTime>=3);await patch({paused:true});}
      await patch({paused:false,temporalDenoise:before.controls.temporalDenoise});record.performanceBefore=await sample();await patch({volumeEmissionGain:candidateGain,...(zeroHue?{fireHue:0}:{}),...casePatch});await camera(candidateCamera);record.performanceAfter=await sample();await patch({paused:true,volumeEmissionGain:initialGain,fireHue:before.controls.fireHue,...restoreOptical});if(candidateCamera)await camera(before.camera);
      assert(record.performanceAfter.medianFps>=55&&record.performanceAfter.p95<=20||record.performanceAfter.mean<=record.performanceBefore.mean*1.1);
    }
    await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');console.log('[emission]',id,costOnly?'cost windows PASS':'comparison and exact rollback PASS');
  }
  report.sourceAfter=await fingerprintRuntimeSource(process.cwd());assert.equal(report.sourceAfter.value,report.source.value);assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});process.exitCode=1;}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,out,failure:report.failure}));
