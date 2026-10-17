/** Explicit native Photo/clip campaign. No per-frame volume readback. */
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {chromium} from 'playwright';
const stage=process.env.FLAME_QA_STAGE??'before',after=stage!=='before'&&process.env.FLAME_QA_ACTIONS!=='0';
const out=resolve(`artifacts/plan-codex-2026-10-16/4.9/${stage}`);await mkdir(out,{recursive:true});
const base=resolve('artifacts/plan-codex-2026-10-16/2.1/before');
const refs=JSON.parse(await readFile(join(base,'report.json'),'utf8'));
const report={method:'native-presentation-share-v1',stage,sharedMachine:true,captures:[],errors:[]};let browser,page;
try{
 browser=await chromium.launch({channel:'chrome',headless:false});const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1,acceptDownloads:true});page=await context.newPage();page.setDefaultTimeout(120000);
 page.on('response',r=>{if(r.url().includes('/volume/VolumeFireEngine.ts'))report.engineModuleUrl=r.url();});
 page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/WebGPU|pipeline|device.?lost|validation/i.test(m.text()))report.errors.push(m.text().slice(0,1400));});
 const ready=async()=>{await page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__?.getState();return s?.status.phase==='error'||s?.status.phase==='ready'&&!s.sceneBusy&&!document.querySelector('.volume-loading-preview');});const s=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getState());assert.equal(s.status.phase,'ready',s.status.message);};
 const controls=p=>page.evaluate(p=>window.__FLAME_LAB_TEST_API__.setVolumeControls(p),p);
 const frames=n=>page.evaluate(n=>new Promise(resolve=>{let left=n;const tick=()=>--left<=0?resolve():requestAnimationFrame(tick);requestAnimationFrame(tick);}),n);
 await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe',{waitUntil:'domcontentloaded'});await ready();const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
 await page.keyboard.press('Meta+k');await page.getByRole('searchbox',{name:'Rechercher une commande'}).fill('Mode Expert');await page.getByRole('option').filter({hasText:'Mode Expert'}).click();
 await page.evaluate(async url=>{const {VolumeFireEngine}=await import(url),apply=VolumeFireEngine.prototype.applyControls;VolumeFireEngine.prototype.applyControls=function(...args){window.__shareEngine=this;return apply.apply(this,args);};
  const capture=HTMLCanvasElement.prototype.captureStream;window.__shareStreams=[];HTMLCanvasElement.prototype.captureStream=function(...args){const stream=capture.apply(this,args);window.__shareStreams.push(stream);return stream;};
  const read=VolumeFireEngine.prototype.readNativeTexture3D;window.__shareFieldReads=0;VolumeFireEngine.prototype.readNativeTexture3D=function(...args){window.__shareFieldReads++;return read.apply(this,args);};
 },report.engineModuleUrl);
 const load=async(scene,ref)=>{
  if(await page.locator('.app-shell[data-presentation="true"]').count())await page.keyboard.press('Escape');
  await page.locator('.panel-category-nav [data-category="principal"]').click();const section=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});if(await section.getAttribute('data-open')==='false')await section.locator('.control-section__toggle').click();
  await page.getByLabel('Importer une scène Flame Lab',{exact:true}).setInputFiles(join(base,ref.bundle));await page.getByRole('button',{name:'Charger en pause',exact:true}).click();await ready();
  await page.getByRole('button',{name:'Présentation',exact:true}).click();await page.evaluate(camera=>window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose(camera),ref.camera??scene.camera);await frames(90);
 };
 if(process.argv.includes('--performance-only'))report.captures=JSON.parse(await readFile(join(out,'progress.json'),'utf8')).captures;
 for(const scene of process.argv.includes('--performance-only')||process.argv.includes('--live-only')?[]:refs.scenes)for(const ref of scene.captures){
  await load(scene,ref);const aa=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));assert(aa.pixels.identical);
  await page.locator('.flame-canvas').screenshot({path:join(out,`${scene.scene}-${ref.target}s.png`)});
  const row={scene:scene.scene,target:ref.target,hash:aa.hashA,camera:await page.evaluate(()=>window.__shareEngine.getCameraPose()),time:await page.evaluate(()=>window.__shareEngine.simulationTime)};
  if(after){
   const old=JSON.parse(await readFile(resolve(out,'../before/report.json'),'utf8')).captures.find(r=>r.scene===row.scene&&r.target===row.target);assert.equal(row.hash,old.hash,'Idle render must be exact');
   if(ref.target===3){const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Photo PNG',exact:true}).click();const download=await pending;row.photo=download.suggestedFilename();await download.saveAs(join(out,`${scene.scene}-photo.png`));await page.getByRole('button',{name:'Photo PNG',exact:true}).waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('.presentation-share button')?.disabled);
    assert.equal(await page.evaluate(()=>window.__shareEngine.simulationTime),row.time,'Photo holds the simulation time');const restored=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));assert.equal(restored.hashA,row.hash,'HQ photo must restore the held look');row.afterPhotoHash=restored.hashA;
   }
  }
  report.captures.push(row);await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');
 }
 const wood=refs.scenes.find(s=>s.scene==='bois');assert(wood,'Expected fixed wood reference');
 if(process.env.FLAME_QA_HOT_WOOD==='1'){
  if(await page.locator('.app-shell[data-presentation="true"]').count())await page.keyboard.press('Escape');
  const outer=page.getByRole('button',{name:/^Afficher la bibliothèque,/});if(await outer.count())await outer.click();const inner=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await inner.count())await inner.click();
  await page.getByRole('radio',{name:'Scènes',exact:true}).check();await page.getByRole('button',{name:/^Foyer de bois/}).click();await ready();await page.getByRole('button',{name:'Allumer le foyer',exact:true}).click();await ready();
  await controls({paused:false,qualityPolicy:'fixed'});await page.waitForFunction(()=>window.__shareEngine.simulationTime>=3);await controls({paused:true});await page.getByRole('button',{name:'Présentation',exact:true}).click();await frames(90);
  report.liveWood=await page.evaluate(()=>({time:window.__shareEngine.simulationTime,emitters:window.__shareEngine.getEmitterSceneInfo().emitters}));
  await page.locator('.flame-canvas').screenshot({path:join(out,'live-wood-3s.png')});
 }else await load(wood,wood.captures[0]);
 await controls({paused:false,qualityPolicy:'fixed'});await frames(60);
 const sample=()=>page.evaluate(()=>new Promise(resolve=>{const rows=[],start=performance.now(),simStart=window.__shareEngine.simulationTime;let last;const tick=now=>{if(last!==undefined)rows.push({ms:now-last,recording:document.querySelector('.presentation-share')?.getAttribute('data-recording')==='true'});last=now;if(now-start<10000)return requestAnimationFrame(tick);const stats=values=>{if(!values.length)return null;const sorted=values.toSorted((a,b)=>a-b),p=q=>sorted[Math.floor(q*(sorted.length-1))];return {samples:values.length,medianFps:1000/p(.5),p95Ms:p(.95),meanMs:values.reduce((a,b)=>a+b,0)/values.length};};resolve({durationMs:now-start,simulatedSeconds:window.__shareEngine.simulationTime-simStart,all:stats(rows.map(r=>r.ms)),recording:stats(rows.filter(r=>r.recording).map(r=>r.ms)),rows});};requestAnimationFrame(tick);}));
 const fieldReadsBefore=await page.evaluate(()=>window.__shareFieldReads);const measure=sample();let video;
 if(after){await page.waitForTimeout(2000);const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Clip de 5 secondes',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.presentation-share')?.getAttribute('data-recording')==='true');video=await pending;await video.saveAs(join(out,'clip.webm'));report.clip={fileName:video.suggestedFilename(),bytes:(await readFile(join(out,'clip.webm'))).length};}
 report.performance=await measure;report.fieldReadsDuringMeasurement=await page.evaluate(()=>window.__shareFieldReads)-fieldReadsBefore;assert.equal(report.fieldReadsDuringMeasurement,0);await controls({paused:true});
 if(after){
  const before=JSON.parse(await readFile(resolve(out,`../${process.env.FLAME_QA_BEFORE_STAGE??'before'}/report.json`),'utf8')).performance.all;const active=report.performance.recording;assert(active?.samples>200);report.meanChangePercent=(active.meanMs/before.meanMs-1)*100;assert(active.medianFps>=55&&active.p95Ms<=20||report.meanChangePercent<=10,'Recording cadence gate');
  assert(await page.getByRole('button',{name:'Photo PNG',exact:true}).isEnabled());
  const tracks=()=>page.evaluate(()=>window.__shareStreams.flatMap(s=>s.getTracks()).map(t=>t.readyState));assert((await tracks()).every(s=>s==='ended'),'Completed clip releases tracks');
  let unexpectedDownloads=0;const notice=()=>unexpectedDownloads++;page.on('download',notice);
  await page.getByRole('button',{name:'Clip de 5 secondes',exact:true}).focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelector('.presentation-share')?.getAttribute('data-recording')==='true');await page.screenshot({path:join(out,'recording-ui.png')});await page.waitForTimeout(700);await page.keyboard.press('Escape');await frames(10);assert.equal(unexpectedDownloads,0);assert((await tracks()).every(s=>s==='ended'),'Escape cancels and releases tracks');page.off('download',notice);report.exitCancellation=true;
  await page.getByRole('button',{name:'Présentation',exact:true}).click();await page.setViewportSize({width:390,height:844});await frames(8);await page.screenshot({path:join(out,'mobile-ui.png')});
  for(const name of ['Photo PNG','Clip de 5 secondes']){const b=await page.getByRole('button',{name,exact:true}).boundingBox();assert(b&&b.x>=0&&b.x+b.width<=390&&b.y>=0&&b.y+b.height<=844,'Mobile capture button fits');}await page.setViewportSize({width:1280,height:900});
  if(process.argv.includes('--extras')){
   const manual=page.waitForEvent('download');await page.getByRole('button',{name:'Clip de 5 secondes',exact:true}).click();await page.waitForTimeout(1000);await page.getByRole('button',{name:'Terminer le clip',exact:true}).click();await (await manual).saveAs(join(out,'manual.webm'));assert((await tracks()).every(s=>s==='ended'));report.manualStop=true;
   let cancelledDownloads=0;const unexpected=()=>cancelledDownloads++;page.on('download',unexpected);await page.getByRole('button',{name:'Clip de 5 secondes',exact:true}).click();await page.waitForTimeout(300);await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await page.waitForFunction(()=>document.querySelector('.presentation-share')?.getAttribute('data-recording')==='false');assert((await tracks()).every(s=>s==='ended'));assert.equal(cancelledDownloads,0);page.off('download',unexpected);report.pagehideListenerCancellation={passed:true,eventInjected:true};report.nativeVisibilityChange={qualified:false,reason:'document.hidden remained false after bringing another native page to front; refusal retained'};
   await page.keyboard.press('Escape');await page.evaluate(()=>{window.__savedMediaRecorder=window.MediaRecorder;window.MediaRecorder=undefined;});await page.getByRole('button',{name:'Présentation',exact:true}).click();assert(await page.getByRole('button',{name:'Clip de 5 secondes',exact:true}).isDisabled());assert(await page.getByText('Enregistrement WebM indisponible dans ce navigateur.',{exact:true}).isVisible());assert(await page.getByRole('button',{name:'Photo PNG',exact:true}).isEnabled());await page.evaluate(()=>{window.MediaRecorder=window.__savedMediaRecorder;});report.unsupportedWebm=true;
  }
 }
 assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,failure:report.failure,performance:report.performance&&{all:report.performance.all,recording:report.performance.recording},meanChangePercent:report.meanChangePercent}));
