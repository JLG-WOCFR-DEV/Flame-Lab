import assert from 'node:assert/strict';
import { mkdir,mkdtemp,readFile,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { _electron as electron } from 'playwright';
import { sha256 } from './build-provenance/identity.mjs';
import { verifyCurrentDesktopBuild,verifyRendererForCampaign,finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
const arg=(key,fallback)=>{const i=process.argv.indexOf('--'+key);return i<0?fallback:process.argv[i+1];};
const root=process.cwd(),build=await verifyCurrentDesktopBuild(root),out=resolve(arg('out','artifacts/emission-option-native-2026-10-12/cost-r1'));
const rounds=Number(arg('rounds','4')),seconds=Number(arg('seconds','8'));assert(rounds>=1&&rounds<=6&&seconds>=4&&seconds<=30);
await mkdir(out,{recursive:true});const script='scripts/run-emission-option-native-cost.mjs',scriptSha256=sha256(await readFile(script));
const report={method:'native-world-emission-whole-frame-raf-cost-v1',startedAt:new Date().toISOString(),buildId:build.identity.buildId,
  sourceSha256:build.source.value,scriptSha256,rounds,seconds,cases:[],errors:[],warnings:[],
  scope:{exactRafNotDisplayPresentation:true,pureGpuKernelCost:false,sameFrozenFields:false,
    nativeWholeAppIncludesProfiler:true,sameResetRecipeAndFixedBudgets:true,performanceSla:false,windowsNvidia:false}};
for(const quality of arg('quality','safe,balanced').split(',')) {
  const userData=await mkdtemp(join(tmpdir(),'flame-emission-cost-'));let app;
  const record={quality,windows:[]};report.cases.push(record);
  try {
    app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
    const page=await app.firstWindow();page.setDefaultTimeout(45000);
    page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());if(m.type()==='warning')report.warnings.push(m.text());});
    await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1600,1000);w.show();w.focus();});await page.bringToFront();
    const ready=()=>page.evaluate(()=>window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));
    await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__);await ready();await verifyRendererForCampaign(page,build);
    const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
    await page.evaluate(q=>window.__FLAME_LAB_TEST_API__.setQuality(q),quality);await ready();
    const open=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await open.count())await open.click();
    await page.getByRole('radio',{name:'Sources',exact:true}).check();await page.getByRole('region',{name:'Recettes de sources',exact:true}).getByRole('button').filter({hasText:'Jet animé'}).click();await ready();
    await page.getByRole('button',{name:'Lancer la recette',exact:true}).click();
    const controls={paused:false,qualityPolicy:'fixed',adaptiveSimulationQuality:false,simulationQuality:1,simulationSpeed:1,temporalDenoise:false,debugView:'beauty'};
    await page.evaluate(p=>window.__FLAME_LAB_TEST_API__.setVolumeControls(p),controls);await ready();
    // Compile/allocate both paths outside the measurements. The disabled path
    // subsequently retains the same cache allocation as the enabled path.
    for(const enabled of [true,false]) {
      await page.evaluate(enabled=>window.__FLAME_LAB_TEST_API__.setVolumeControls({emissionReconstruction:enabled}),enabled);
      await page.waitForTimeout(1200);
    }
    await page.getByRole('button',{name:'Ouvrir le profiler (P)',exact:true}).click();
    const profiler=page.locator('.workbench-drawer[data-open="true"] .perf-session');await profiler.waitFor();
    const reset=page.getByRole('button',{name:'Réinitialiser la simulation',exact:true});
    const saveControls=async()=>{const previous=await page.evaluate(()=>JSON.parse(localStorage.getItem('flame-lab:volume-scene:v9')||'null')?.savedAt);await page.keyboard.press('Meta+k');const dialog=page.getByRole('dialog',{name:'Commandes'}),search=dialog.getByLabel('Rechercher une commande',{exact:true});await search.fill('Sauvegarder dans Flame Lab');await dialog.getByRole('option').filter({hasText:'Sauvegarder dans Flame Lab'}).waitFor();await search.press('Enter');await dialog.waitFor({state:'hidden'});await page.waitForFunction(previous=>{const d=JSON.parse(localStorage.getItem('flame-lab:volume-scene:v9')||'null');return d&&d.savedAt!==previous;},previous);await ready();return page.evaluate(()=>JSON.parse(localStorage.getItem('flame-lab:volume-scene:v9')).controls);};
    for(let round=0;round<rounds;round++)for(const mode of ['current-open','linear','current-close']) {
      const enabled=mode==='linear';await page.evaluate(enabled=>window.__FLAME_LAB_TEST_API__.setVolumeControls({emissionReconstruction:enabled,paused:true}),enabled);await ready();
      await reset.click();await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__.getState().emitterScene.timelineTime===0);
      await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:false}));
      await page.waitForFunction(()=>{const api=window.__FLAME_LAB_TEST_API__;return api.getRuntimeHealth().simulatedSeconds>=3&&api.getState().emitterScene.timelineTime>=3;},null,{timeout:120000});
      const beforeControls=await saveControls();
      const before=await page.evaluate(()=>({health:window.__FLAME_LAB_TEST_API__.getRuntimeHealth(),state:window.__FLAME_LAB_TEST_API__.getState(),canvas:(()=>{const c=document.querySelector('canvas.flame-canvas');return [c.width,c.height,c.clientWidth,c.clientHeight];})()}));
      before.controls=beforeControls;
      const start=profiler.getByRole('button',{name:record.windows.length?'Nouvelle':'Démarrer',exact:true});await start.click();
      await page.waitForTimeout(seconds*1000);await profiler.getByRole('button',{name:'Arrêter',exact:true}).click();
      await page.waitForFunction(()=>window.__FLAME_LAB_PERFORMANCE_SESSION__);
      const after=await page.evaluate(()=>({profiler:window.__FLAME_LAB_PERFORMANCE_SESSION__,health:window.__FLAME_LAB_TEST_API__.getRuntimeHealth(),state:window.__FLAME_LAB_TEST_API__.getState(),canvas:(()=>{const c=document.querySelector('canvas.flame-canvas');return [c.width,c.height,c.clientWidth,c.clientHeight];})()}));
      after.controls=await saveControls();
      const frame=after.profiler.frameIntervals,values=frame.intervalsMs;
      assert.equal(frame.method,'exact-raf-intervals-v1');assert.equal(frame.completeness,'complete');assert.equal(frame.exactGateEligible,true);
      assert.equal(frame.overflowCount,0);assert(values.length>=80&&values.every(v=>Number.isFinite(v)&&v>0));
      assert(after.profiler.durationMs>=seconds*1000*.95);
      const sorted=[...values].sort((a,b)=>a-b),quantile=p=>{const index=(sorted.length-1)*p,lo=Math.floor(index),hi=Math.ceil(index);return sorted[lo]+(sorted[hi]-sorted[lo])*(index-lo);};
      const average=values.reduce((a,b)=>a+b,0)/values.length;
      const window={round,mode,enabled,before,after,independent:{intervals:values.length,fps:1000/average,p50:quantile(.5),p95:quantile(.95),p99:quantile(.99),max:sorted.at(-1),mean:average,
        sampledSimulationAdvance:after.health.simulatedSeconds-before.health.simulatedSeconds,
        sampledSimulationPerWallSecond:(after.health.simulatedSeconds-before.health.simulatedSeconds)/(after.profiler.durationMs/1000)}};
      record.windows.push(window);await writeFile(join(out,`${quality}-${round}-${mode}.json`),JSON.stringify(window,null,2)+'\n');
      assert.equal(after.controls.emissionReconstruction,enabled);assert.equal(after.controls.qualityPolicy,'fixed');assert.equal(after.controls.paused,false);
      assert.deepEqual(after.canvas,before.canvas);assert.equal(after.health.adapter.isFallback,false);assert.equal(after.health.deviceLost,false);
      if(mode==='linear'&&round===0) {
        const image=Buffer.from(await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64')),'base64');
        await writeFile(join(out,quality+'-profiler.png'),image);record.profilerScreenshot={file:quality+'-profiler.png',sha256:sha256(image)};
      }
      console.log('[emission-native-cost]',quality,round,mode,window.independent);
    }
    record.attestation=await finishCampaignBuildVerification(root,page,build);record.status='pass';
  } catch(error) {record.status='fail';record.failure=error.stack||error.message;report.errors.push(record.failure);}
  finally {await app?.close();await rm(userData,{recursive:true,force:true});}
  if(report.errors.length)break;
}
assert.equal(sha256(await readFile(script)),scriptSha256);report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass';
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log('[emission-native-cost]',report.status,report.errors);if(report.errors.length)process.exitCode=1;
