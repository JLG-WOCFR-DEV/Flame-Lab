/** Production desktop: actual default/welcome windows, then the unchanged fixture baseline. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { _electron as electron } from 'playwright';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
const root=process.cwd(),out=resolve(process.env.FLAME_QA_OUTPUT??'artifacts/plan-codex-2026-10-16/5.1/native');
await mkdir(out,{recursive:true});
const verified=await verifyCurrentDesktopBuild(root);
const referencePath=process.env.FLAME_QA_PERFORMANCE_REFERENCE;
const reference=referencePath?JSON.parse(await readFile(resolve(referencePath),'utf8')):null;
if(reference){assert.equal(reference.cases.length,4);assert.deepEqual(reference.errors,[]);assert.notEqual(reference.sourceSha256,verified.identity.sourceSha256);}
const observe=process.env.FLAME_QA_OBSERVE_PERFORMANCE==='1';
const report={method:'plan-final-production-default-welcome-baseline-v1',sourceSha256:verified.identity.sourceSha256,buildId:verified.identity.buildId,cases:[],errors:[],sharedMachine:true,performanceReference:referencePath??null,observationOnly:observe,windowsQualification:false,readbackPolicy:'None in measurement windows; explicit snapshots/diagnostics only in the existing fixture campaign.'};
let app,page,userData;
try{
 for(const quality of ['safe','balanced'])for(const scene of ['default','welcome']){
  const directory=join(out,quality+'-'+scene);await mkdir(directory,{recursive:true});
  userData=await mkdtemp(join(tmpdir(),'flame-final-baseline-'));
  app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData},timeout:30000});
  page=await app.firstWindow();page.setDefaultTimeout(120000);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1280,900));
  // This storage belongs only to the new, disposable validation profile above.
  await page.addInitScript(q=>{
   localStorage.clear();localStorage.setItem('flame-lab-volume-quality-v1',q);localStorage.setItem('flame-lab-volume-quality-source-v1','user');
   const p=window.__finalWelcomeProbe={firstReady:null,firstIgnition:null,active:true};
   const tick=()=>{if(!p.active)return;const s=window.__FLAME_LAB_TEST_API__?.getState();if(s?.status.phase==='ready'&&p.firstReady===null)p.firstReady=performance.now();
    if(p.firstIgnition===null&&s?.emitterScene.emitters.some(e=>e.model.name==='Foyer de bois'&&['igniting','burning'].includes(e.lifecycle)))p.firstIgnition=performance.now();requestAnimationFrame(tick);};requestAnimationFrame(tick);
  },quality);
  const ready=()=>page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__?.getState();return s?.status.phase==='ready'&&!s.sceneBusy&&!document.querySelector('.volume-loading-preview');});
  const frames=n=>page.evaluate(n=>new Promise(resolve=>{let left=n;const tick=()=>--left?requestAnimationFrame(tick):resolve();requestAnimationFrame(tick);}),n);
  const command=async label=>{await page.keyboard.press('Meta+k');await page.getByRole('searchbox',{name:'Rechercher une commande'}).fill(label);await page.getByRole('option').filter({hasText:label}).click();};
  await page.goto('flame-lab://app/legacy.html'+(scene==='default'?'?quality='+quality:''));await ready();
  await verifyRendererForCampaign(page,verified);
  const record={quality,scene};report.cases.push(record);
  if(scene==='welcome'){
   await page.locator('.volume-welcome').waitFor();await page.waitForFunction(()=>window.__finalWelcomeProbe.firstIgnition!==null);
   record.timing=await page.evaluate(()=>{const p=window.__finalWelcomeProbe;return {...p,ignitionAfterFirstReadyMs:p.firstIgnition-p.firstReady,navigationToFirstReadyMs:p.firstReady};});
   await page.waitForFunction(()=>performance.now()>=window.__finalWelcomeProbe.firstReady+3000);
   assert(record.timing.ignitionAfterFirstReadyMs<=3000,'Welcome ignition within3s after first ready frame');
   assert.equal(await page.locator('.control-panel:visible').count(),0);
   await page.screenshot({path:join(directory,'welcome-at-three-seconds.png')});
  }else{
   const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();await command('Mode Expert');
   await page.locator('.panel-category-nav [data-category="principal"]').click();const section=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});
   if(await section.getAttribute('data-open')==='false')await section.locator('.control-section__toggle').click();
   await page.getByRole('button',{name:'Nouvelle scène',exact:true}).click();await ready();await page.getByRole('button',{name:'Présentation',exact:true}).click();
  }
  await page.evaluate(()=>{window.__finalWelcomeProbe.active=false;window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:false});});
  await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds>=3);await frames(6);
  record.performance=await page.evaluate(()=>new Promise(resolve=>{
   const api=window.__FLAME_LAB_TEST_API__,startSnapshot=api.getPerformanceSnapshot(),simulationStart=api.getState().metrics.simulatedSeconds,start=performance.now(),values=[];let previous;
   const tick=now=>{if(previous!==undefined)values.push(now-previous);previous=now;if(now-start<10000)return requestAnimationFrame(tick);
    const sorted=[...values].sort((a,b)=>a-b),endSnapshot=api.getPerformanceSnapshot(),simulationEnd=api.getState().metrics.simulatedSeconds;
    resolve({durationMs:now-start,samples:values.length,medianFps:1000/sorted[Math.floor(sorted.length*.5)],p95:sorted[Math.floor(sorted.length*.95)],mean:values.reduce((a,b)=>a+b,0)/values.length,
     simulationStart,simulationEnd,simulatedSecondsPerRealSecond:(simulationEnd-simulationStart)/((now-start)/1000),startSnapshot,endSnapshot,viewport:[innerWidth,innerHeight,devicePixelRatio]});
   };requestAnimationFrame(tick);
  }));
  const p=record.performance;assert.deepEqual(p.viewport,[1280,900,1]);assert(p.durationMs>=10000&&p.samples>0);
  assert.equal(p.endSnapshot.quality,quality);assert(p.endSnapshot.estimatedWorkingSetMiB>0);assert(p.simulatedSecondsPerRealSecond>0);
  const prior=reference?.cases.find(c=>c.quality===quality&&c.scene===scene)?.performance;
  if(prior)assert(prior.durationMs>=10000&&prior.samples>0&&prior.mean>0);
  record.performanceAcceptance={absolute:p.medianFps>=55&&p.p95<=20,meanChangePercent:prior?100*(p.mean/prior.mean-1):null};
  record.performanceAcceptance.accepted=quality!=='safe'||record.performanceAcceptance.absolute||Boolean(prior&&record.performanceAcceptance.meanChangePercent<=10);
  if(!observe)assert(record.performanceAcceptance.accepted,'Current actual Fluide: absolute target or paired mean regression <=10%');
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true}));await frames(6);
  record.before=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getState().emitterScene);
  assert.equal(record.before.emitters.length,1);assert.equal(record.before.emitters[0].model.name,scene==='welcome'?'Foyer de bois':'Flamme au sol');
  await page.screenshot({path:join(directory,'measured-scene.png')});
  const artifact=await page.evaluate(async()=>{const a=await window.__FLAME_LAB_TEST_API__.runBaseline({fixture:'teapot',rebuildIterations:1,warmupSeconds:.5,soakSeconds:1,coldCache:true,preserveSceneFields:true});return {report:a.report,capture:a.capture?[...new Uint8Array(await a.capture.arrayBuffer())]:null};});
  record.fixtureBaseline=artifact.report;
  await writeFile(join(directory,'fixture-baseline.json'),JSON.stringify(artifact.report,null,2)+'\n');
  if(artifact.capture)await writeFile(join(directory,'fixture-baseline.png'),Buffer.from(artifact.capture));
  assert.deepEqual(artifact.report.errors,[]);assert.deepEqual(artifact.report.runtimeIssues,[]);assert(artifact.report.restoration.succeeded);assert(artifact.capture?.length>0);
  assert.notEqual(artifact.report.outcome,'no-go','Keep a fixture refusal explicit');
  record.after=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getState().emitterScene);
  const authored=s=>s.emitters.map(e=>({id:e.id,settings:e.settings,transform:e.transform,material:e.material,lifecycle:e.lifecycle,envelope:e.envelope}));
  assert.deepEqual(authored(record.after),authored(record.before),'Existing campaign restores the authored scene');
  record.attestation=await finishCampaignBuildVerification(root,page,verified);assert.deepEqual(report.errors,[]);
  await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({quality,scene,medianFps:p.medianFps,p95:p.p95,clock:p.simulatedSecondsPerRealSecond,estimatedMiB:p.endSnapshot.estimatedWorkingSetMiB,fixture:artifact.report.outcome}));
  await app.close();app=null;page=null;await rm(userData,{recursive:true,force:true});userData=null;
 }
 report.result=report.cases.every(c=>c.performanceAcceptance.accepted)?'PASS':'NO-GO';if(report.result!=='PASS')process.exitCode=1;
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});}
finally{await app?.close();if(userData)await rm(userData,{recursive:true,force:true});await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,cases:report.cases.length,out,failure:report.failure}));
