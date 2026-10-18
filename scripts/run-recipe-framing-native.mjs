/** Nine recipes, two explicit paused checkpoints. Readbacks are QA-only. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const stage=process.env.FLAME_QA_STAGE??'before';
const legacyOnly=process.argv.includes('--legacy-only');
const bookmarkOnly=process.argv.includes('--bookmark-only');
const recipeControlsById=JSON.parse(process.env.FLAME_QA_RECIPE_CONTROLS_BY_ID??'{}');
const camerasById=JSON.parse(process.env.FLAME_QA_RECIPE_CAMERAS_BY_ID??'{}');
const targets=(process.env.FLAME_QA_TARGETS??'3,6').split(',').map(Number);
assert(targets.length>0&&targets.every((t,i)=>Number.isFinite(t)&&t>0&&(i===0||t>targets[i-1])),'Increasing positive checkpoint times.');
const out=resolve(process.env.FLAME_QA_OUTPUT??`artifacts/plan-codex-2026-10-16/3.1/${stage}`);await mkdir(out,{recursive:true});
const base=resolve('artifacts/plan-codex-2026-10-16/2.1/before'),references=JSON.parse(await readFile(join(base,'report.json'),'utf8'));
const defaultReference=references.scenes.find(s=>s.scene==='default').captures[0];
const entries=[['effect','torche','Torche'],['effect','brasier','Brasier'],['effect','foyer','Foyer'],['effect','braise','Braise'],['effect','fumee-froide','Fumée froide'],['effect','panache','Panache'],['scene','bois','Foyer de bois'],['scene','nappe','Nappe de carburant'],['scene','piece','Pièce en feu'],['source','animated-jet','Jet animé'],['source','vortex','Vortex'],['source','impulse','Impulsion'],['source','blown-smoke','Fumée soufflée'],['candidate','bougie','Bougie candidate']].filter(([kind,id])=>!legacyOnly&&!bookmarkOnly&&(!process.env.FLAME_QA_ONLY?kind!=='source'&&kind!=='candidate':process.env.FLAME_QA_ONLY.split(',').includes(id))).map(([kind,id,label])=>[kind==='candidate'&&!process.env.FLAME_QA_BUNDLE?'effect':kind,id,kind==='candidate'&&!process.env.FLAME_QA_BUNDLE?'Bougie':label]);
const report={method:'native-nine-recipe-framing-v1',stage,recipeControlsById,camerasById,source:await fingerprintRuntimeSource(process.cwd()),scenes:[],errors:[],sharedMachine:true};let browser,page;
try{
  browser=await chromium.launch({channel:'chrome',headless:false});page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});page.setDefaultTimeout(120000);
  page.on('response',r=>{if(r.url().includes('/volume/VolumeFireEngine.ts'))report.engineModuleUrl=r.url();});page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&/WebGPU|pipeline|device.?lost|validation/i.test(m.text()))report.errors.push(m.text().slice(0,1500));});
  const ready=async()=>{await page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__?.getState();return s?.status.phase==='error'||s?.status.phase==='ready'&&!s.sceneBusy&&!document.querySelector('.volume-loading-preview');});const s=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getState());assert.equal(s.status.phase,'ready',s.status.message);};
  const controls=p=>page.evaluate(p=>window.__FLAME_LAB_TEST_API__.setVolumeControls(p),p);
  const frames=n=>page.evaluate(n=>new Promise(resolve=>{let left=n;const tick=()=>--left<=0?resolve():requestAnimationFrame(tick);requestAnimationFrame(tick);}),n);
  const command=async label=>{await page.keyboard.press('Meta+k');await page.getByRole('searchbox',{name:'Rechercher une commande'}).fill(label);await page.getByRole('option').filter({hasText:label}).click();};
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe',{waitUntil:'domcontentloaded'});await ready();
  const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();await command('Mode Expert');
  await page.evaluate(async url=>{const {VolumeFireEngine}=await import(url),original=VolumeFireEngine.prototype.applyControls;VolumeFireEngine.prototype.applyControls=function(...args){window.__framingEngine=this;return original.apply(this,args);};},report.engineModuleUrl);
  const leavePresentation=async()=>{if(await page.locator('.app-shell[data-presentation="true"]').count())await page.keyboard.press('Escape');};
  const openLibrary=async()=>{const outer=page.getByRole('button',{name:/^Afficher la bibliothèque,/});if(await outer.count())await outer.click();const inner=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await inner.count())await inner.click();};
  if(legacyOnly){
    const previous=JSON.parse(await readFile(resolve(base,'../candidate/report.json'),'utf8'));report.legacy=[];
    for(const scene of references.scenes.filter(s=>!process.env.FLAME_QA_ONLY||process.env.FLAME_QA_ONLY.split(',').includes(s.scene)))for(const ref of scene.captures){
      await leavePresentation();await page.locator('.panel-category-nav [data-category="principal"]').click();
      const section=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});
      if(await section.getAttribute('data-open')==='false')await section.locator('.control-section__toggle').click();
      await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(join(base,ref.bundle));await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();
      await page.getByRole('button',{name:'Présentation',exact:true}).click();await page.evaluate(camera=>window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose(camera),ref.camera);await frames(6);
      const aa=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
      const expected=previous.scenes.find(s=>s.scene===scene.scene&&s.target===ref.target).rollbackAa.hashA;
      assert(aa.pixels.identical);assert.equal(aa.hashA,expected);report.legacy.push({scene:scene.scene,target:ref.target,aa,expected});
      await page.locator('.flame-canvas').screenshot({path:join(out,`${scene.scene}-${ref.target}s.png`)});
    }
  }
  const setup=async(kind,id,label)=>{
    if(kind==='candidate'&&!process.env.FLAME_QA_BUNDLE){kind='effect';label='Bougie';}
    await leavePresentation();
    if(kind==='candidate'){
      assert(process.env.FLAME_QA_BUNDLE,'An explicit candidate bundle is required');
      await page.locator('.panel-category-nav [data-category="principal"]').click();
      const section=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});
      if(await section.getAttribute('data-open')==='false')await section.locator('.control-section__toggle').click();
      await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(resolve(process.env.FLAME_QA_BUNDLE));
      await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();
      await page.evaluate(async()=>{const {EFFECT_LIBRARY_FRAMES}=await import('/src/workbench/effectLibraryFrames.ts');window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose({...EFFECT_LIBRARY_FRAMES.bougie,freeFly:false});});
    }else if(kind==='effect'){
      await page.locator('.panel-category-nav [data-category="principal"]').click();const persistence=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});
      if(await persistence.getAttribute('data-open')==='false')await persistence.locator('.control-section__toggle').click();
      await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(join(base,defaultReference.bundle));await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();
      await openLibrary();await page.getByRole('radio',{name:'Effets',exact:true}).check();await page.locator('.volume-fx-card').filter({has:page.getByText(label,{exact:true})}).click();await ready();
      await controls({paused:true,qualityPolicy:'fixed'});await frames(4);
      if(process.env.FLAME_QA_LEGACY_WICK==='1')await page.evaluate(()=>{const e=window.__framingEngine;for(const record of e.emitters.values())e.updateEmitterSettings(record.id,{vfxSeedShape:undefined});});
      await page.evaluate(()=>window.__framingEngine.reset({rewindTimeline:true}));await frames(4);
    }else if(kind==='source'){
      await openLibrary();await page.getByRole('radio',{name:'Sources',exact:true}).check();await page.getByRole('button',{name:new RegExp(`^${label}`)}).click();await ready();
      await page.getByRole('button',{name:'Lancer la recette',exact:true}).click();await ready();
    }else{
      await openLibrary();await page.getByRole('radio',{name:'Scènes',exact:true}).check();await page.getByRole('button',{name:new RegExp(`^${label}`)}).click();await ready();
      await page.getByRole('button',{name:{bois:'Allumer le foyer',nappe:'Allumer la nappe',piece:'Allumer le mobilier'}[id],exact:true}).click();await ready();
    }
    await controls({paused:true,qualityPolicy:'fixed',temporalDenoise:true,temporalDenoiseDamp:.84,...JSON.parse(process.env.FLAME_QA_RECIPE_CONTROLS??'{}'),...recipeControlsById[id]});await ready();
    if(camerasById[id])await page.evaluate(p=>window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose(p),camerasById[id]);
    await page.getByRole('button',{name:'Présentation',exact:true}).click();await frames(90);
  };
  for(const [kind,id,label]of entries){
    await setup(kind,id,label);const row={kind,id,label,captures:[]};report.scenes.push(row);
    for(const target of targets){
      await controls({paused:false});await page.waitForFunction(t=>window.__framingEngine.simulationTime>=t,target);await controls({paused:true});await frames(90);
      const c=await page.evaluate(async()=>{
        const e=window.__framingEngine,snapshot=await e.readNativeTexture3D(e.dyeReadNode.value,'explicit-recipe-framing-checkpoint');
        const {float16BitsToFloat32,unpackVolumeFieldTexture}=await import('/src/volume/fieldMigration.ts');const data=unpackVolumeFieldTexture(snapshot);
        const [nx,ny,nz]=snapshot.grid,rows=Array.from({length:ny},()=>({maxTemperature:0,maxDensity:0,density:0,heat:0}));let peak=0,nonfinite=0;
        for(let z=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
          const index=((z*ny+y)*nx+x)*4,d=float16BitsToFloat32(data[index]),t=float16BitsToFloat32(data[index+1]);
          if(!Number.isFinite(d)||!Number.isFinite(t)){nonfinite++;continue;}const r=rows[y];r.maxTemperature=Math.max(r.maxTemperature,t);r.maxDensity=Math.max(r.maxDensity,d);r.density+=Math.max(0,d);r.heat+=Math.max(0,t)*Math.max(0,d);peak=Math.max(peak,t);
        }
        const threshold=.1,active=rows.flatMap((r,y)=>r.maxTemperature>=threshold?[y]:[]);
        const raw=new Uint8Array(snapshot.data);let binary='';for(let start=0;start<raw.length;start+=32768)binary+=String.fromCharCode(...raw.subarray(start,start+32768));
        return {time:e.simulationTime,camera:e.getCameraPose(),controls:{...e.controlsSnapshot},emitters:e.getEmitterSceneInfo().emitters,
          collisionStatus:e.collisionStatus,collisionRevision:e.collisionRevision,
          backdrop:{room:e.studioRoom.scale.toArray(),floor:e.floor.scale.toArray()},
          grid:snapshot.grid,domainWorldSize:e.volumeWorldSize.toArray(),bytesPerRow:snapshot.bytesPerRow,sha256:[...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(v=>v.toString(16).padStart(2,'0')).join(''),rawBase64:btoa(binary),rows,peak,threshold,nonfinite,
          tipFraction:active.length?(active.at(-1)+.5)/ny:null,topTwoRowsHot:rows.slice(-2).some(r=>r.maxTemperature>=threshold)};
      });assert.equal(c.nonfinite,0);
      const scale=c.controls.studioScale??1,size=c.domainWorldSize;
      for(let axis=0;axis<3;axis++)assert(Math.abs(c.backdrop.room[axis]-Math.max(size[axis]*[1.45,1.25,1.35][axis],[14,10,16][axis])*scale)<1e-8,'restoration preserves the requested backdrop size');
      await writeFile(join(out,`${id}-${target}s-dye.bin.gz`),gzipSync(Buffer.from(c.rawBase64,'base64')));delete c.rawBase64;
      c.target=target;row.captures.push(c);await page.locator('.flame-canvas').screenshot({path:join(out,`${id}-${target}s-beauty.png`)});
      await controls({debugView:'temperature',sliceAxis:'xy',slicePosition:.5,diagnosticGain:12});await frames(6);await page.locator('.flame-canvas').screenshot({path:join(out,`${id}-${target}s-temperature.png`)});
      await controls({debugView:'beauty'});await frames(90);
      await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({id,target,time:c.time,tipFraction:c.tipFraction,topTwoRowsHot:c.topTwoRowsHot}));
    }
  }
  // Cadence on a fresh wood scene; no readback/capture or recorder in this window.
  if(!legacyOnly&&!process.argv.includes('--skip-performance')){
  if(process.env.FLAME_QA_PERF_ID==='bougie')await setup('candidate','bougie','Bougie candidate');
  else if(process.env.FLAME_QA_PERF_ID==='torche')await setup('effect','torche','Torche');
  else if(process.env.FLAME_QA_PERF_ID&&entries.find(e=>e[1]===process.env.FLAME_QA_PERF_ID))await setup(...entries.find(e=>e[1]===process.env.FLAME_QA_PERF_ID));
  else await setup('scene','bois','Foyer de bois');await controls({paused:false});await page.waitForFunction(()=>window.__framingEngine.simulationTime>=3);
  if(!bookmarkOnly)report.performance=await page.evaluate(()=>new Promise(resolve=>{const intervals=[];let previous;const start=performance.now();const tick=now=>{
    if(previous!==undefined)intervals.push(now-previous);previous=now;if(now-start<10000)return requestAnimationFrame(tick);
    const sorted=[...intervals].sort((a,b)=>a-b),p=q=>sorted[Math.floor(q*(sorted.length-1))];resolve({durationMs:now-start,samples:intervals.length,medianFps:1000/p(.5),intervalP95Ms:p(.95),intervalMeanMs:intervals.reduce((a,b)=>a+b,0)/intervals.length});
  };requestAnimationFrame(tick);}));await controls({paused:true});
  report.performanceContext=await page.evaluate(()=>{const e=window.__framingEngine;return {canvas:[e.canvas.width,e.canvas.height],renderScale:e.volumePass.getResolutionScale(),requestedScale:e.controlsSnapshot.renderScale,raySteps:e.volumeMaterial.steps,domainHeight:e.controlsSnapshot.domainHeight,jitter:e.uTemporalJitter.value,temporalPass:Boolean(e.temporalPass)};});
  if(!process.argv.includes('--skip-bookmarks')){
  await leavePresentation();
  const expectedCamera=await page.evaluate(async()=>{const {loadCameraBookmarks}=await import('/src/workbench/cameraBookmarks.ts');return loadCameraBookmarks().volume.a;});
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose({position:[2,3,4],target:[0,2,0],fov:45,freeFly:false}));await frames(6);
  const expectedB=await page.evaluate(()=>window.__framingEngine.getCameraPose());
  await page.keyboard.press('Shift+2');await frames(6);
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose({position:[3,4,6],target:[0,1,0],fov:40,freeFly:false}));await frames(6);
  await page.getByRole('button',{name:'Bookmark caméra B',exact:true}).click();await frames(90);
  const actualB=await page.evaluate(()=>window.__framingEngine.getCameraPose());
  for(const key of ['position','target'])for(let axis=0;axis<3;axis++)assert(Math.abs(actualB[key][axis]-expectedB[key][axis])<1e-5);
  assert.equal(actualB.fov,expectedB.fov);report.manualBookmarkB={expected:expectedB,actual:actualB};
  await page.getByRole('button',{name:'Bookmark caméra A',exact:true}).click();await frames(90);
  const camera=await page.evaluate(()=>window.__framingEngine.getCameraPose());
  for(const key of ['position','target'])for(let axis=0;axis<3;axis++)assert(Math.abs(camera[key][axis]-expectedCamera[key][axis])<1e-5);
  assert.equal(camera.fov,expectedCamera.fov);report.bookmarkA={expected:expectedCamera,actual:camera};
  }
  }
  if(process.argv.includes('--miniature-ui')){
    await leavePresentation();await controls({paused:true});await page.locator('.panel-category-nav [data-category="look"]').click();
    const gain=page.getByRole('slider',{name:'Éclat VFX',exact:true});await gain.focus();await page.keyboard.press('Home');
    await page.waitForFunction(()=>window.__framingEngine.controlsSnapshot.volumeEmissionGain===1&&window.__framingEngine.uVolumeEmissionGain.value===1);
    await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>window.__framingEngine.uVolumeEmissionGain.value===1.5);
    const ambient=page.getByRole('slider',{name:'Ambiance du studio',exact:true});await ambient.focus();await page.keyboard.press('End');
    await page.waitForFunction(()=>window.__framingEngine.controlsSnapshot.studioAmbient===2);
    const lighting=await page.evaluate(()=>{const e=window.__framingEngine;return {environment:e.scene.environmentIntensity,ambient:e.ambientLight.intensity,hemisphere:e.hemiLight.intensity};});
    assert(Math.abs(lighting.environment-1.56)<1e-12);assert(Math.abs(lighting.ambient-.56)<1e-12);assert(Math.abs(lighting.hemisphere-.84)<1e-12);
    await controls({volumeEmissionGain:32,studioAmbient:.05});await page.locator('.panel-category-nav [data-category="emitters"]').click();
    await page.getByRole('button',{name:'Standard',exact:true}).click();await frames(8);
    assert.equal(await page.evaluate(()=>window.__framingEngine.controlsSnapshot.miniatureDomain),false);
    assert.deepEqual(await page.evaluate(()=>window.__framingEngine.volumeWorldSize.toArray()),[12,12,24]);
    await page.getByRole('button',{name:'Petite flamme',exact:true}).click();await frames(8);
    assert.equal(await page.evaluate(()=>window.__framingEngine.controlsSnapshot.miniatureDomain),true);
    assert.deepEqual(await page.evaluate(()=>window.__framingEngine.volumeWorldSize.toArray()),[2,2,2.5]);
    assert.equal(await page.getByRole('slider',{name:'Largeur monde X',exact:true}).getAttribute('min'),'1.5');report.miniatureUi={keyboardGain:1.5,lighting,standard:[12,12,24],miniature:[2,2,2.5]};
  }
  if(process.argv.includes('--record-candle-motion')){
    await setup('candidate','bougie','Bougie candidate');await controls({paused:false});await page.waitForFunction(()=>window.__framingEngine.simulationTime>=3);
    const video=await page.evaluate(()=>new Promise((resolve,reject)=>{const e=window.__framingEngine,canvas=e.canvas,stream=canvas.captureStream(30),mimeType=['video/webm;codecs=vp9','video/webm;codecs=vp8'].find(t=>MediaRecorder.isTypeSupported(t));
      const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:2400000}),parts=[],startTime=e.simulationTime,startWall=performance.now();recorder.ondataavailable=event=>parts.push(event.data);recorder.onerror=reject;
      recorder.onstop=()=>{stream.getTracks().forEach(track=>track.stop());const endTime=e.simulationTime,durationMs=performance.now()-startWall,reader=new FileReader();reader.onload=()=>resolve({mimeType,startTime,endTime,durationMs,base64:reader.result.split(',')[1]});reader.onerror=reject;reader.readAsDataURL(new Blob(parts,{type:mimeType}));};recorder.start();setTimeout(()=>recorder.stop(),3000);
    }));await controls({paused:true});const {base64,...metadata}=video;await writeFile(join(out,'candle-motion.webm'),Buffer.from(base64,'base64'));report.motion={...metadata,file:'candle-motion.webm'};
  }
  report.sourceAfter=await fingerprintRuntimeSource(process.cwd());assert.equal(report.sourceAfter.value,report.source.value);
  assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,failure:report.failure,performance:report.performance}));
