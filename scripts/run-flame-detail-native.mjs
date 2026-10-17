import assert from 'node:assert/strict';
const uiOnly=process.argv.includes('--ui-only');
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
const base = resolve('artifacts/plan-codex-2026-10-16/2.1');
const before = JSON.parse(await readFile(join(base,'before/report.json'),'utf8'));
const previous = JSON.parse(await readFile(join(base,'candidate/report.json'),'utf8'));
const out = resolve(process.env.FLAME_QA_OUTPUT ?? 'artifacts/plan-codex-2026-10-16/2.2/native-pilot');
await mkdir(out,{recursive:true});
const report = { uiOnly, method:'native-sampled-flame-detail-v1', scenes:[], errors:[], sharedMachine:true };
let browser,page;
try {
  browser=await chromium.launch({channel:'chrome',headless:false});
  page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});
  page.setDefaultTimeout(120000);
  page.on('response',response=>{if(response.url().includes('/volume/VolumeFireEngine.ts'))report.engineModuleUrl=response.url();});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error' && /WebGPU|pipeline|device.?lost|validation/i.test(m.text()))report.errors.push(m.text().slice(0,1500));});
  const ready=async()=>{
    await page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__?.getState();return s?.status.phase==='error'||s?.status.phase==='ready'&&!s.sceneBusy&&!document.querySelector('.volume-loading-preview');});
    const s=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getState());assert.equal(s.status.phase,'ready',s.status.message);
  };
  const frames=count=>page.evaluate(count=>new Promise(resolve=>{let left=count;const tick=()=>--left<=0?resolve():requestAnimationFrame(tick);requestAnimationFrame(tick);}),count);
  const controls=patch=>page.evaluate(patch=>window.__FLAME_LAB_TEST_API__.setVolumeControls(patch),patch);
  const command=async label=>{await page.keyboard.press('Meta+k');await page.getByRole('searchbox',{name:'Rechercher une commande'}).fill(label);await page.getByRole('option').filter({hasText:label}).click();};
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe',{waitUntil:'domcontentloaded'});await ready();
  const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
  await command('Mode Expert');
  await page.evaluate(async url=>{
    const {VolumeFireEngine}=await import(url),original=VolumeFireEngine.prototype.applyControls;
    VolumeFireEngine.prototype.applyControls=function(...args){const value=original.apply(this,args);
      window.__detailEngine=this;window.__colourUniforms={detail:this.uFlameDetail.value,detailActive:this.volumeMaterial.flameDetailActive,time:this.uTime.value,texture:this.flameDetailNoiseTexture.uuid,outputColorTransform:this.renderPipeline.outputColorTransform,toneMapping:this.renderer.toneMapping,exposure:this.renderer.toneMappingExposure,bloomActive:Boolean(this.bloomPass),bloomScale:this.bloomPass?.getResolutionScale(),gamma:this.uEmissionGamma.value,blue:this.uFlameBlueStrength.value,soot:this.uSootStrength.value,
        temporalJitter:this.uTemporalJitter.value,simulationTime:this.simulationTime};return value;};
  },report.engineModuleUrl);
  const measure=()=>page.evaluate(()=>new Promise(resolve=>{const intervals=[];let previous;const start=performance.now();const tick=now=>{
        if(previous!==undefined)intervals.push(now-previous);previous=now;if(now-start<10000)return requestAnimationFrame(tick);
        const sorted=[...intervals].sort((a,b)=>a-b),p=q=>sorted[Math.floor(q*(sorted.length-1))];
        resolve({durationMs:now-start,samples:intervals.length,medianFps:1000/p(.5),intervalP95Ms:p(.95),intervalMeanMs:intervals.reduce((a,b)=>a+b,0)/intervals.length});
      };requestAnimationFrame(tick);}));
  const load=async reference=>{
  if(await page.locator('.app-shell[data-presentation="true"]').count())await page.keyboard.press('Escape');
    await page.locator('.panel-category-nav [data-category="principal"]').click();
    const persistence=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});
    if(await persistence.getAttribute('data-open')==='false')await persistence.locator('.control-section__toggle').click();
    await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(join(base,'before',reference.bundle));
    await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();
    await page.getByRole('button',{name:'Présentation',exact:true}).click();await frames(4);
    await page.evaluate(camera=>window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose(camera),reference.camera);await frames(6);
  };
  for(const scene of before.scenes.filter(()=>!uiOnly))for(const reference of scene.captures.filter(r=>(!process.env.FLAME_QA_TARGET||r.target===Number(process.env.FLAME_QA_TARGET)))){
    await load(reference);
    const aa=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
    assert.equal(aa.pixels.identical,true);
    const expected=previous.scenes.find(c=>c.scene===scene.scene&&c.target===reference.target).rollbackAa.hashA;
    const result={scene:scene.scene,target:reference.target,actualTime:reference.capturedAtSimulationTime,rollbackAa:aa,previousHash:expected,
      rollbackExact:aa.hashA===expected,uniforms:await page.evaluate(()=>window.__colourUniforms)};
    report.scenes.push(result);const stem=`${scene.scene}-${reference.target}s`;
    await page.locator('.flame-canvas').screenshot({path:join(out,`${stem}-neutral.png`)});
    await controls({paused:true,temporalDenoise:true,temporalDenoiseDamp:.84});await frames(90);
    await page.locator('.flame-canvas').screenshot({path:join(out,`${stem}-before.png`)});
    if(scene.scene==='default'&&reference.target===6){
      await controls({paused:false});result.beforePerformance=await measure();await controls({paused:true});
      await load(reference);await controls({paused:true,temporalDenoise:true,temporalDenoiseDamp:.84});await frames(90);
    }
    const bytes=await readFile(join(base,'before',reference.bundle));
    result.oldControls=JSON.parse(bytes.subarray(16,16+bytes.readUInt32LE(12)).toString('utf8')).scene.controls;
    result.patch={flameDetail:.35};
    await controls(result.patch);await frames(90);assert.deepEqual(report.errors,[]);
    result.toneRuntime=await page.evaluate(()=>window.__colourUniforms);
    assert.equal(result.toneRuntime.detail,.35);assert.equal(result.toneRuntime.detailActive,true);
    await page.locator('.flame-canvas').screenshot({path:join(out,`${stem}-after.png`)});
    const phase=await page.evaluate(()=>window.__colourUniforms.time);await frames(60);
    assert.equal(await page.evaluate(()=>window.__detailEngine.uTime.value),phase,'paused noise clock stays frozen');
    await controls({flameDetail:0,temporalDenoise:false});await frames(4);
    result.returnAa=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
    assert.equal(result.returnAa.hashA,expected,'detail zero restores the exact historical shader');
    if(scene.scene==='default'&&reference.target===3){
      await page.emulateMedia({reducedMotion:'reduce'});await controls({flameDetail:.35});await frames(4);
      assert.equal(await page.evaluate(()=>window.__colourUniforms.detailActive),false);
      const reduced=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
      assert.equal(reduced.hashA,expected);result.reducedMotionExact=true;
      await page.emulateMedia({reducedMotion:'no-preference'});
    }
    await controls({flameDetail:.35,temporalDenoise:true,temporalDenoiseDamp:.84});await frames(90);
    if(scene.scene==='default'&&reference.target===6){
      await controls({paused:false});
      result.performance=await measure();await controls({paused:true});
    }
    await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({scene:scene.scene,target:reference.target,rollbackExact:aa.hashA===expected,performance:result.performance}));
  }
  if(!uiOnly){
  await page.keyboard.press('Escape');
  await page.getByRole('radio',{name:'Effets',exact:true}).check();
  await page.getByRole('button',{name:/^Fumée froide/}).click();await ready();
  await controls({flameDetail:0,paused:false,temporalDenoise:false});
  await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds>=3);
  await controls({paused:true});await frames(4);
  const coldBefore=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
  await page.locator('.flame-canvas').screenshot({path:join(out,'cold-before.png')});
  await controls({flameDetail:.35});await frames(4);
  const coldAfter=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
  await page.locator('.flame-canvas').screenshot({path:join(out,'cold-after.png')});
  report.cold={before:coldBefore.hashA,after:coldAfter.hashA,identical:coldBefore.hashA===coldAfter.hashA};
  assert(report.cold.identical,'cold smoke must remain exactly unchanged');
  await page.evaluate(()=>{window.__detailDisposed=0;window.__detailEngine.flameDetailNoiseTexture.addEventListener('dispose',()=>window.__detailDisposed++);});
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setQuality('low'));await ready();
  assert.equal(await page.evaluate(()=>window.__detailDisposed),1,'owned detail texture is disposed on backend replacement');
  report.textureDisposed=true;
  }
  if(uiOnly){
    await controls({paused:true});
    await page.locator('.panel-category-nav [data-category="look"]').click();
    const slider=page.getByRole('slider',{name:'Détail visuel',exact:true});
    await slider.focus();await slider.press('Home');await slider.press('ArrowRight');await frames(4);
    assert.equal(await slider.inputValue(),'0.01');
    assert.equal(await page.evaluate(()=>window.__detailEngine.uFlameDetail.value),.01);
    for(let i=0;i<34;i++)await slider.press('ArrowRight');await frames(4);
    assert.equal(await slider.inputValue(),'0.35');
    await command('Sauvegarder dans Flame Lab');await ready();
    const saved=await page.evaluate(async()=>{
      const {sceneAssetStore}=await import('/src/scene/SceneAssetStore.ts');
      const {DEFAULT_VOLUME_CONTROLS}=await import('/src/components/volumeControlConfig.ts');
      return sceneAssetStore.loadAutosave(DEFAULT_VOLUME_CONTROLS);
    });assert.equal(saved.controls.flameDetail,.35);
    await page.screenshot({path:join(out,'expert-detail.png')});
    await page.reload();await ready();await command('Restaurer la sauvegarde locale');await ready();
    await page.locator('.panel-category-nav [data-category="look"]').click();
    assert.equal(await slider.inputValue(),'0.35');
    report.uiChecks=['native range keyboard and uniform sync','save/reload/restore 0.35'];
  }
  assert(report.scenes.every(s=>s.rollbackExact),'neutral render must match previous renderer on all restored fields');
  assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,failure:report.failure}));
