import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
const base = resolve('artifacts/plan-codex-2026-10-16/2.1');
const before = JSON.parse(await readFile(join(base,'before/report.json'),'utf8'));
const previous = JSON.parse(await readFile(join(base,'candidate/report.json'),'utf8'));
const out = resolve(process.env.FLAME_QA_OUTPUT ?? 'artifacts/plan-codex-2026-10-16/2.4/native-pilot');
await mkdir(out,{recursive:true});
const uiOnly=process.argv.includes('--ui-only');
const report = { uiOnly, method:'native-agx-bloom-held-fields-v1', scenes:[], errors:[], sharedMachine:true };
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
      window.__colourUniforms={outputColorTransform:this.renderPipeline.outputColorTransform,toneMapping:this.renderer.toneMapping,exposure:this.renderer.toneMappingExposure,bloomActive:Boolean(this.bloomPass),bloomScale:this.bloomPass?.getResolutionScale(),gamma:this.uEmissionGamma.value,blue:this.uFlameBlueStrength.value,soot:this.uSootStrength.value,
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
  for(const scene of before.scenes.filter(()=>!uiOnly))for(const reference of scene.captures.filter(r=>!process.env.FLAME_QA_TARGET||r.target===Number(process.env.FLAME_QA_TARGET))){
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
    result.patch={toneMapper:'agx',bloom:true,bloomStrength:.05,bloomThreshold:.6,toneLut:1,exposure:scene.scene==='default'?1:.9,fireIntensity:result.oldControls.fireIntensity*2.5};
    await controls(result.patch);await frames(90);assert.deepEqual(report.errors,[]);
    result.toneRuntime=await page.evaluate(()=>window.__colourUniforms);
    assert.equal(result.toneRuntime.toneMapping,6);assert.equal(result.toneRuntime.bloomScale,.25);
    await page.locator('.flame-canvas').screenshot({path:join(out,`${stem}-tone.png`)});
    await controls({bloom:false});await frames(90);
    await page.locator('.flame-canvas').screenshot({path:join(out,`${stem}-no-bloom.png`)});
    await controls({bloom:true});await frames(90);
    if(scene.scene==='default'&&reference.target===6){
      await controls({paused:false});
      result.performance=await measure();await controls({paused:true});
    }
    await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({scene:scene.scene,target:reference.target,rollbackExact:aa.hashA===expected,performance:result.performance}));
  }
  await page.keyboard.press('Escape');
  await page.locator('.panel-category-nav [data-category="look"]').click();
  const section=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Couleurs et diagnostic'})});
  if(await section.getAttribute('data-open')==='false')await section.locator('.control-section__toggle').click();
  const tone=page.getByRole('combobox',{name:'Rendu des couleurs',exact:true});
  const debug=page.getByRole('combobox',{name:/Vue de debug/});
  await tone.selectOption('aces');await frames(4);
  assert.equal((await page.evaluate(()=>window.__colourUniforms)).toneMapping,4);
  await page.bringToFront();
  await tone.evaluate(el=>{window.__toneKeys=[];for(const type of ['keydown','keyup','input','change'])el.addEventListener(type,event=>{
    queueMicrotask(()=>window.__toneKeys.push({type,key:event.key,prevented:event.defaultPrevented,value:el.value,focused:document.activeElement===el}));
  });});
  await tone.focus();await tone.press('ArrowDown',{delay:150});await tone.press('ArrowDown',{delay:150});await tone.press('Enter',{delay:150});await frames(4);
  report.keyboardEvents=await page.evaluate(()=>window.__toneKeys);
  report.nativeArrowSelection=(await tone.inputValue())==='agx';
  assert(await tone.evaluate(el=>document.activeElement===el),'native select keeps keyboard focus');
  if(!report.nativeArrowSelection)await tone.selectOption('agx');
  await frames(4);
  assert.equal((await page.evaluate(()=>window.__colourUniforms)).outputColorTransform,false);
  await debug.selectOption('temperature');await frames(4);assert(await tone.isDisabled());
  assert.equal((await page.evaluate(()=>window.__colourUniforms)).toneMapping,0);
  assert.equal((await page.evaluate(()=>window.__colourUniforms)).outputColorTransform,true);
  await debug.selectOption('beauty');await frames(4);assert(await tone.isEnabled());
  assert.equal((await page.evaluate(()=>window.__colourUniforms)).toneMapping,6);
  await command('Sauvegarder dans Flame Lab');await ready();
  const saved=await page.evaluate(async()=>{
    const {sceneAssetStore}=await import('/src/scene/SceneAssetStore.ts');
    const {DEFAULT_VOLUME_CONTROLS}=await import('/src/components/volumeControlConfig.ts');
    return sceneAssetStore.loadAutosave(DEFAULT_VOLUME_CONTROLS);
  });assert.equal(saved.controls.toneMapper,'agx');
  await page.screenshot({path:join(out,'expert-option.png')});
  await controls({toneMapper:'aces'});await command('Restaurer la sauvegarde locale');await ready();
  assert.equal(await tone.inputValue(),'agx');
  report.uiChecks=['native ACES/AgX selection and keyboard focus','single output transform','diagnostic NoToneMapping and disabled curve','AgX save/restore'];
  assert(report.scenes.every(s=>s.rollbackExact),'neutral render must match previous renderer on all restored fields');
  assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,failure:report.failure}));
