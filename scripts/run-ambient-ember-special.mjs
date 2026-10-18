import assert from 'node:assert/strict';
const uiOnly=process.argv.includes('--ui-only');
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
const base = resolve('artifacts/plan-codex-2026-10-16/2.1');
const before = JSON.parse(await readFile(join(base,'before/report.json'),'utf8'));
const previous = JSON.parse(await readFile(join(base,'candidate/report.json'),'utf8'));
const out = resolve(process.env.FLAME_QA_OUTPUT ?? 'artifacts/plan-codex-2026-10-16/2.7/special');
await mkdir(out,{recursive:true});
const report = { uiOnly, method:'ambient-ember-ab-cold-v1', legacy:[], scenes:[], errors:[], sharedMachine:true };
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
  await page.evaluate(async url=>{
    const {VolumeFireEngine}=await import(url),original=VolumeFireEngine.prototype.captureLookComparisonBlobPair;
    VolumeFireEngine.prototype.captureLookComparisonBlobPair=async function(...args){const pair=await original.apply(this,args);window.__emberLastPair=pair.sidecar;return pair;};
  },report.engineModuleUrl);
  await page.getByRole('radio',{name:'Scènes',exact:true}).check();
  await page.getByRole('button',{name:/^Foyer de bois/}).click();await ready();
  await page.getByRole('button',{name:'Allumer le foyer',exact:true}).click();await ready();
  await controls({embers:.6,paused:false,temporalDenoise:false,qualityPolicy:'fixed'});
  await page.waitForFunction(()=>window.__emberEngine?.simulationTime>=3);await controls({paused:true});await frames(4);
  report.ab=[];
  for(const reverse of [false,true]){
    await page.evaluate(async reverse=>{
      const {createLookSnapshot}=await import('/src/diagnostics/lookSnapshot.ts');
      const {saveLookSlots}=await import('/src/workbench/lookSlots.ts');
      const controls=window.__emberEngine.controlsSnapshot;
      const off=createLookSnapshot({controls:{...controls,embers:0},label:'Sans braises'});
      const on=createLookSnapshot({controls:{...controls,embers:.6},label:'Braises 0,6'});
      saveLookSlots(reverse?{a:on,b:off}:{a:off,b:on});window.__emberLastPair=null;
    },reverse);
    await page.locator('.panel-category-nav [data-category="look"]').click();await frames(4);
    const before=await page.evaluate(()=>window.__emberDigest());
    await page.getByRole('button',{name:'Comparer les images A/B',exact:true}).click();
    await page.waitForFunction(()=>window.__emberLastPair);
    const result=await page.evaluate(()=>({png:window.__emberLastPair.png,count:window.__emberEngine.interactionParticlePool?.ambientCount??0}));
    assert.equal(await page.evaluate(()=>window.__emberDigest()),before);
    report.ab.push({reverse,...result,cpuRestored:true});
    await page.locator('#look-image-comparison-dialog').getByRole('button',{name:'Fermer',exact:true}).click();
  }
  assert.equal(report.ab[0].png.a.sha256,report.ab[1].png.b.sha256);
  assert.equal(report.ab[0].png.b.sha256,report.ab[1].png.a.sha256);
  assert.notEqual(report.ab[0].png.a.sha256,report.ab[0].png.b.sha256);
  await page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true}).click();
  await page.getByRole('radio',{name:'Effets',exact:true}).check();
  await page.getByRole('button',{name:/^Fumée froide/}).click();await ready();
  await controls({embers:1,paused:false});await frames(120);await controls({paused:true});await frames(4);
  const coldCount=await page.evaluate(()=>window.__emberEngine.interactionParticlePool?.ambientCount??0);assert.equal(coldCount,0);
  const coldOn=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
  await controls({embers:0});await frames(4);
  const coldOff=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
  assert.equal(coldOn.hashA,coldOff.hashA);report.cold={count:coldCount,on:coldOn.hashA,off:coldOff.hashA,identical:true};
  assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,failure:report.failure,ab:report.ab,cold:report.cold}));
