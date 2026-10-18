import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
const beforeRun=process.argv.includes('--before');
const freshMotion=process.argv.includes('--fresh-motion');
const base=resolve('artifacts/plan-codex-2026-10-16/2.1');
const source=JSON.parse(await readFile(join(base,'before/report.json'),'utf8'));
const old=JSON.parse(await readFile('artifacts/plan-codex-2026-10-16/2.3/native-variant/report.json','utf8'));
const out=resolve(process.env.FLAME_QA_OUTPUT??`artifacts/plan-codex-2026-10-16/2.6/${beforeRun?'before':'after'}`);
await mkdir(out,{recursive:true});
const report={method:'native-simulation-time-flame-light-v1',beforeRun,freshMotion,scenes:[],errors:[],sharedMachine:true};
let browser,page;
try{
  browser=await chromium.launch({channel:'chrome',headless:false});
  page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});page.setDefaultTimeout(120000);
  page.on('response',r=>{if(r.url().includes('/volume/VolumeFireEngine.ts'))report.engineModuleUrl=r.url();});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&/WebGPU|pipeline|device.?lost|validation/i.test(m.text()))report.errors.push(m.text().slice(0,1500));});
  const ready=async()=>{await page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__?.getState();return s?.status.phase==='error'||s?.status.phase==='ready'&&!s.sceneBusy&&!document.querySelector('.volume-loading-preview');});
    const s=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getState());assert.equal(s.status.phase,'ready',s.status.message);};
  const frames=count=>page.evaluate(count=>new Promise(resolve=>{let n=count;const tick=()=>--n<=0?resolve():requestAnimationFrame(tick);requestAnimationFrame(tick);}),count);
  const controls=patch=>page.evaluate(patch=>window.__FLAME_LAB_TEST_API__.setVolumeControls(patch),patch);
  const command=async label=>{await page.keyboard.press('Meta+k');await page.getByRole('searchbox',{name:'Rechercher une commande'}).fill(label);await page.getByRole('option').filter({hasText:label}).click();};
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe',{waitUntil:'domcontentloaded'});await ready();
  const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
  await command('Mode Expert');
  await page.evaluate(async url=>{const {VolumeFireEngine}=await import(url),original=VolumeFireEngine.prototype.updateEmitterLighting;
    VolumeFireEngine.prototype.updateEmitterLighting=function(...args){window.__lightEngine=this;return original.apply(this,args);};
    window.__lightSample=()=>{const e=window.__lightEngine;return {time:e.simulationTime,amount:e.controlsSnapshot.flickerAmount??0,
      shadows:e.renderer.shadowMap.enabled,volumeShadow:e.volumeShadowMesh.castShadow,
      lights:[...e.emitters.values()].map(r=>({id:r.id,slot:r.slot,activity:r.envelope,intensity:r.pointLight.intensity,
        colour:r.pointLight.color.toArray(),position:r.pointLight.getWorldPosition(new e.camera.position.constructor()).toArray(),
        distance:r.pointLight.distance,shadow:r.pointLight.castShadow}))};};
  },report.engineModuleUrl);
  const load=async reference=>{
    if(await page.locator('.app-shell[data-presentation="true"]').count())await page.keyboard.press('Escape');
    await page.locator('.panel-category-nav [data-category="principal"]').click();
    const section=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});
    if(await section.getAttribute('data-open')==='false')await section.locator('.control-section__toggle').click();
    await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(join(base,'before',reference.bundle));
    await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();
    await page.getByRole('button',{name:'Présentation',exact:true}).click();await frames(4);
    await page.evaluate(camera=>window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose(camera),reference.camera);await frames(6);
  };
  for(const scene of source.scenes.filter(s=>!freshMotion||s.scene==='bois')){const result={scene:scene.scene,captures:[]};report.scenes.push(result);
    for(const reference of scene.captures){await load(reference);
      const aa=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));assert(aa.pixels.identical);
      const expected=old.scenes.find(s=>s.scene===scene.scene&&s.target===reference.target).rollbackAa.hashA;assert.equal(aa.hashA,expected,'old scenes stay exact');
      const state={target:reference.target,actualTime:reference.capturedAtSimulationTime,aa};result.captures.push(state);
      if(!beforeRun)await controls({flickerAmount:1,pointLightIntensity:scene.scene==='bois'?8:6.4});
      await controls({paused:true,temporalDenoise:true,temporalDenoiseDamp:.84});await frames(90);
      state.light=await page.evaluate(()=>window.__lightSample());
      await page.locator('.flame-canvas').screenshot({path:join(out,`${scene.scene}-${reference.target}s.png`)});
      const pausedA=await page.evaluate(()=>window.__lightSample());await frames(60);const pausedB=await page.evaluate(()=>window.__lightSample());
      assert.deepEqual(pausedA,pausedB,'paused light must stay frozen');state.pauseExact=true;
    }
    if(scene.scene==='bois'){
      const reference=scene.captures.find(c=>c.target===6);
      const setup=async()=>{
        if(freshMotion){
          if(await page.locator('.app-shell[data-presentation="true"]').count())await page.keyboard.press('Escape');
          await page.getByRole('radio',{name:'Scènes',exact:true}).check();
          await page.getByRole('button',{name:/^Foyer de bois/}).click();await ready();
          await page.getByRole('button',{name:'Allumer le foyer',exact:true}).click();await ready();
          await controls({paused:false,temporalDenoise:true,temporalDenoiseDamp:.84,flickerAmount:beforeRun?0:1,pointLightIntensity:beforeRun?3:8});
          await page.waitForFunction(()=>window.__lightEngine?.simulationTime>=3);
          await controls({paused:true});await page.getByRole('button',{name:'Présentation',exact:true}).click();
        }else{await load(reference);await controls({paused:true,temporalDenoise:true,temporalDenoiseDamp:.84,
          ...(!beforeRun?{flickerAmount:1,pointLightIntensity:8}:{})});}
        await frames(90);
      };
      await setup();await controls({paused:false});
      result.performance=await page.evaluate(()=>new Promise(resolve=>{const intervals=[];let previous;const start=performance.now();const tick=now=>{
        if(previous!==undefined)intervals.push(now-previous);previous=now;if(now-start<10000)return requestAnimationFrame(tick);
        const sorted=[...intervals].sort((a,b)=>a-b),p=q=>sorted[Math.floor(q*(sorted.length-1))];
        resolve({durationMs:now-start,samples:intervals.length,medianFps:1000/p(.5),intervalP95Ms:p(.95),intervalMeanMs:intervals.reduce((a,b)=>a+b,0)/intervals.length});};requestAnimationFrame(tick);}));
      await controls({paused:true});await setup();
      const video=await page.evaluate(()=>new Promise((resolve,reject)=>{
        const canvas=document.querySelector('.flame-canvas'),stream=canvas.captureStream(30);
        const mimeType=['video/webm;codecs=vp9','video/webm;codecs=vp8'].find(type=>MediaRecorder.isTypeSupported(type));
        const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:1800000}),parts=[],samples=[];
        recorder.ondataavailable=e=>parts.push(e.data);recorder.onerror=reject;
        recorder.onstop=async()=>{stream.getTracks().forEach(t=>t.stop());const blob=new Blob(parts,{type:mimeType}),reader=new FileReader();
          reader.onload=()=>resolve({base64:reader.result.split(',')[1],mimeType,samples});reader.onerror=reject;reader.readAsDataURL(blob);};
        recorder.start();const start=performance.now();window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:false});
        const tick=()=>{const elapsed=performance.now()-start;samples.push({wallSeconds:elapsed/1000,...window.__lightSample()});
          if(elapsed<10000)return requestAnimationFrame(tick);window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true});recorder.stop();};requestAnimationFrame(tick);
      }));
      await writeFile(join(out,'bois-10s.webm'),Buffer.from(video.base64,'base64'));delete video.base64;result.video=video;
    }
    assert.deepEqual(report.errors,[]);await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({scene:result.scene,performance:result.performance}));
  }
  assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,failure:report.failure}));
