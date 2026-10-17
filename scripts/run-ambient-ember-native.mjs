import assert from 'node:assert/strict';
const uiOnly=process.argv.includes('--ui-only');
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
const base = resolve('artifacts/plan-codex-2026-10-16/2.1');
const before = JSON.parse(await readFile(join(base,'before/report.json'),'utf8'));
const previous = JSON.parse(await readFile(join(base,'candidate/report.json'),'utf8'));
const out = resolve(process.env.FLAME_QA_OUTPUT ?? 'artifacts/plan-codex-2026-10-16/2.7/native');
await mkdir(out,{recursive:true});
const report = { uiOnly, method:'native-ambient-embers-v1', legacy:[], scenes:[], errors:[], sharedMachine:true };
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
    VolumeFireEngine.prototype.applyControls=function(...args){window.__emberEngine=this;return original.apply(this,args);};
    const clock=window.__emberClock={measuring:false,steps:0,rows:[]};
    for(const method of ['advanceAmbientEmbers','updateInteractionParticles']){
      const original=VolumeFireEngine.prototype[method];
      VolumeFireEngine.prototype[method]=function(...args){
        if(!clock.measuring)return original.apply(this,args);
        const start=performance.now(),result=original.apply(this,args),elapsed=performance.now()-start;
        if(method==='advanceAmbientEmbers')clock.steps+=elapsed;
        else{clock.rows.push(clock.steps+elapsed);clock.steps=0;}
        return result;
      };
    }
    window.__emberDigest=async()=>{
      const state=window.__emberEngine.captureAmbientEmberPresentation();
      const value={states:[...state.states],counters:state.counters,pool:state.pool};
      const data=new TextEncoder().encode(JSON.stringify(value));
      return [...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(v=>v.toString(16).padStart(2,'0')).join('');
    };
  },report.engineModuleUrl);
  const measure=()=>page.evaluate(()=>new Promise(resolve=>{
    const clock=window.__emberClock;clock.steps=0;clock.rows=[];clock.measuring=true;
    const intervals=[];let previous;const start=performance.now();
    const tick=now=>{
      if(previous!==undefined)intervals.push(now-previous);previous=now;
      if(now-start<10000)return requestAnimationFrame(tick);
      clock.measuring=false;
      const stats=values=>{const sorted=[...values].sort((a,b)=>a-b);return {count:values.length,mean:values.reduce((a,b)=>a+b,0)/values.length,p50:sorted[Math.floor(.5*(sorted.length-1))],p95:sorted[Math.floor(.95*(sorted.length-1))],max:sorted.at(-1)};};
      resolve({durationMs:now-start,raf:stats(intervals),medianFps:1000/stats(intervals).p50,particleCpuMs:stats(clock.rows)});
    };requestAnimationFrame(tick);
  }));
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
  if(!uiOnly){
    for(const scene of before.scenes)for(const reference of scene.captures){
      await load(reference);
      const aa=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
      const expected=previous.scenes.find(c=>c.scene===scene.scene&&c.target===reference.target).rollbackAa.hashA;
      assert.equal(aa.pixels.identical,true);assert.equal(aa.hashA,expected);
      report.legacy.push({scene:scene.scene,target:reference.target,aa,expected});
    }
  }
  const setup=async(scene,amount)=>{
    if(scene==='bois'){
      if(await page.locator('.app-shell[data-presentation="true"]').count())await page.keyboard.press('Escape');
      await page.getByRole('radio',{name:'Scènes',exact:true}).check();
      await page.getByRole('button',{name:/^Foyer de bois/}).click();await ready();
      await page.getByRole('button',{name:'Allumer le foyer',exact:true}).click();await ready();
      await controls({embers:amount,paused:false,temporalDenoise:true,temporalDenoiseDamp:.84,qualityPolicy:'fixed'});
      await page.getByRole('button',{name:'Présentation',exact:true}).click();
    }else{
      await load(before.scenes.find(s=>s.scene===scene).captures[0]);
      await controls({embers:amount,paused:true,temporalDenoise:true,temporalDenoiseDamp:.84});await frames(4);
      await page.evaluate(()=>window.__emberEngine.reset({rewindTimeline:true}));await frames(4);
      await controls({paused:false});
    }
  };
  const pauseAt=async target=>{
    await page.waitForFunction(target=>window.__emberEngine?.simulationTime>=target,target);
    await controls({paused:true});await frames(4);
  };
  if(!uiOnly){
    for(const scene of ['default','bois','torche']){
      const amount=scene==='bois'?.6:.2;await setup(scene,amount);
      for(const target of [3,6]){
        if(target===6)await controls({paused:false});await pauseAt(target);await frames(90);
        const result=await page.evaluate(()=>{
          const e=window.__emberEngine;window.__heldEmbers=e.captureAmbientEmberPresentation();
          return {time:e.simulationTime,count:e.interactionParticlePool?.ambientCount??0,slots:e.ambientEmberStates.size};
        });assert(result.count>0,`${scene} must have visible ambient particles`);
        const row={scene,target,amount,...result};report.scenes.push(row);
        const digest=await page.evaluate(()=>window.__emberDigest());await frames(60);
        assert.equal(await page.evaluate(()=>window.__emberDigest()),digest,'pause freezes ages, RNG and positions');
        row.pauseExact=true;
        await controls({embers:0});await frames(90);
        assert.equal(await page.evaluate(()=>window.__emberEngine.interactionParticlePool?.ambientCount??0),0);
        await page.locator('.flame-canvas').screenshot({path:join(out,`${scene}-${target}s-before.png`)});
        await controls({embers:amount});await frames(4);
        await page.evaluate(()=>window.__emberEngine.restoreAmbientEmberPresentation(window.__heldEmbers));await frames(90);
        const aa=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
        assert(aa.pixels.identical);assert.equal(await page.evaluate(()=>window.__emberDigest()),digest,'A/A capture restores CPU particle state');
        row.aa=aa;row.cpuRestored=true;await frames(90);
        await page.locator('.flame-canvas').screenshot({path:join(out,`${scene}-${target}s-after.png`)});
        assert.equal(await page.evaluate(()=>window.__emberEngine.simulationTime),row.time);
        await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({scene,target,count:row.count}));
      }
    }
    report.performance={};
    for(const [name,amount]of [['before',0],['after',.6]]){
      await setup('bois',amount);await pauseAt(3);await frames(90);await controls({paused:false});
      report.performance[name]=await measure();await controls({paused:true});
    }
    const p=report.performance;
    p.cpuMeanDeltaMs=p.after.particleCpuMs.mean-p.before.particleCpuMs.mean;
    p.cpuP95DeltaMs=p.after.particleCpuMs.p95-p.before.particleCpuMs.p95;
    assert(p.cpuMeanDeltaMs<=.3&&p.cpuP95DeltaMs<=.3,'ambient component must fit 0.3 ms CPU/frame');
    assert(p.after.medianFps>=55&&p.after.raf.p95<=20||p.after.raf.mean<=p.before.raf.mean*1.1,'Fluide performance gate');
    await setup('bois',.6);await pauseAt(3);await frames(90);
    const video=await page.evaluate(()=>new Promise((resolve,reject)=>{
      const canvas=document.querySelector('.flame-canvas'),stream=canvas.captureStream(30);
      const mimeType=['video/webm;codecs=vp9','video/webm;codecs=vp8'].find(type=>MediaRecorder.isTypeSupported(type));
      const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:2400000}),parts=[],samples=[];
      recorder.ondataavailable=e=>parts.push(e.data);recorder.onerror=reject;
      recorder.onstop=()=>{stream.getTracks().forEach(t=>t.stop());const reader=new FileReader();reader.onload=()=>resolve({base64:reader.result.split(',')[1],mimeType,samples});reader.readAsDataURL(new Blob(parts,{type:mimeType}));};
      recorder.start();const start=performance.now();window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:false});
      const tick=()=>{const e=window.__emberEngine;samples.push({wallSeconds:(performance.now()-start)/1000,time:e.simulationTime,count:e.interactionParticlePool?.ambientCount??0});
        if(performance.now()-start<10000)return requestAnimationFrame(tick);window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true});recorder.stop();};requestAnimationFrame(tick);
    }));
    await writeFile(join(out,'bois-10s.webm'),Buffer.from(video.base64,'base64'));delete video.base64;report.video=video;
  }
  if(!uiOnly){
    await page.emulateMedia({reducedMotion:'reduce'});await controls({embers:1,paused:false});await frames(30);
    assert.equal(await page.evaluate(()=>window.__emberEngine.interactionParticlePool?.ambientCount??0),0);
    assert.equal(await page.evaluate(()=>window.__emberEngine.ambientEmberStates.size),0);report.reducedMotion=true;
    await controls({paused:true});await page.emulateMedia({reducedMotion:'no-preference'});
  }
  if(await page.locator('.app-shell[data-presentation="true"]').count())await page.keyboard.press('Escape');
  await controls({paused:true});await page.locator('.panel-category-nav [data-category="look"]').click();
  const slider=page.getByRole('slider',{name:'Braises visuelles',exact:true});
  await slider.focus();await slider.press('Home');await slider.press('ArrowRight');await frames(4);
  assert.equal(await slider.inputValue(),'0.01');
  for(let i=0;i<59;i++)await slider.press('ArrowRight');await frames(4);assert.equal(await slider.inputValue(),'0.6');
  await command('Sauvegarder dans Flame Lab');await ready();await page.screenshot({path:join(out,'expert-embers.png')});
  await page.evaluate(()=>{
    const e=window.__emberEngine;window.__emberReleased={geometry:0,material:0,texture:0};
    for(const key of ['geometry','material','texture']){
      const property={geometry:'interactionParticleGeometry',material:'interactionParticleMaterial',texture:'interactionParticleTexture'}[key];
      e[property].addEventListener('dispose',()=>window.__emberReleased[key]++);
    }
  });
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setQuality('low'));await ready();
  const low=await page.evaluate(()=>({pool:Boolean(window.__emberEngine.interactionParticlePool),released:window.__emberReleased}));
  assert.equal(low.pool,false);assert.deepEqual(low.released,{geometry:1,material:1,texture:1});report.lifecycle=low;
  await page.reload();await ready();await command('Restaurer la sauvegarde locale');await ready();
  await page.locator('.panel-category-nav [data-category="look"]').click();assert.equal(await slider.inputValue(),'0.6');
  report.uiChecks=['native range keyboard','save/reload/restore'];
  assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,failure:report.failure,performance:report.performance}));
