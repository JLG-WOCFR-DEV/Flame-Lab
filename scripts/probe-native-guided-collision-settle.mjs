/** Observe native collision readiness after an unchanged guided bake; no runtime patch. */
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {_electron as electron} from 'playwright';
import {verifyCurrentDesktopBuild,verifyRendererForCampaign,finishCampaignBuildVerification} from './build-provenance/preflight.mjs';
import {sha256} from './build-provenance/identity.mjs';
const root=process.cwd(),out=resolve(process.argv[process.argv.indexOf('--out')+1]);
await mkdir(out,{recursive:false});const build=await verifyCurrentDesktopBuild(root),runnerSha256=sha256(await readFile(new URL(import.meta.url)));
const failedReportBytes=await readFile('artifacts/native-guided-export-matrix-2026-10-12/campaign-r1/cases/safe-piece/report.json'),failedReport=JSON.parse(failedReportBytes);assert.equal(failedReport.result,'FAIL');assert.equal(failedReport.buildId,build.identity.buildId);
const report={method:'native-guided-post-bake-collision-readiness-observation-v1',buildId:build.identity.buildId,runtimeSourceSha256:build.source.value,runnerSha256,failedReportSha256:sha256(failedReportBytes),repetitions:[],errors:[],warnings:[],scope:{runtimeChanged:false,perFrameVolumeReadback:false,performanceBaseline:false,windowsNvidia:false}};
for(let repetition=1;repetition<=2;repetition++){
  const userData=await mkdtemp(join(tmpdir(),'flame-guided-collision-probe-'));let app;
  try{
    app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});const page=await app.firstWindow();page.setDefaultTimeout(90000);
    page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());if(m.type()==='warning')report.warnings.push(m.text());});
    await app.evaluate(({BrowserWindow},out)=>{globalThis.probeDownloads=[];BrowserWindow.getAllWindows()[0].webContents.session.on('will-download',(_event,item)=>{const name=item.getFilename();if(!/^[a-zA-Z0-9_.-]+$/.test(name))throw new Error('Invalid filename');item.setSavePath(out+'/'+name);const record={name,state:'pending'};globalThis.probeDownloads.push(record);item.once('done',(_event,state)=>Object.assign(record,{state,bytes:item.getReceivedBytes()}));});},out);
    await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__);await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));await verifyRendererForCampaign(page,build);
    const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
    await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setQuality('safe'));await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));
    const open=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await open.count())await open.click();await page.getByRole('radio',{name:'Scènes',exact:true}).check();
    await page.getByRole('region',{name:'Scènes guidées',exact:true}).getByRole('button').filter({hasText:'Pièce en feu'}).click();const guide=page.getByRole('region',{name:'Parcours Pièce en feu',exact:true});await guide.waitFor();await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));await guide.getByRole('button',{name:'Allumer le mobilier',exact:true}).click();
    await page.evaluate(controls=>window.__FLAME_LAB_TEST_API__.setVolumeControls(controls),failedReport.requestedControls);
    await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds>=3,null,{timeout:120000});await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true}));await page.waitForTimeout(300);
    const before=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth());assert.equal(before.quality,'safe');assert.equal(before.collisionStatus,'ready');assert.equal(before.adapter.isFallback,false);
    await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureHighQualityStill({seed:1179402573,raySteps:96,renderScale:1,denoise:false,still:{width:1280,height:720,framing:'contain',background:'viewport'}}));
    await page.evaluate(()=>window.dispatchEvent(new Event('flame-lab:open-flipbook-wizard')));const form=page.getByRole('form',{name:'Capture haute qualité'});await form.getByRole('combobox',{name:'Sortie animée',exact:true}).selectOption('sequence');await form.getByRole('spinbutton',{name:'Nombre d’images du flipbook'}).fill('64');await form.getByRole('spinbutton',{name:'Images par seconde du flipbook'}).fill('2');await form.getByRole('button',{name:'Exporter séquence PNG',exact:true}).click();await form.getByRole('button',{name:'Annuler l’export',exact:true}).waitFor();await form.waitFor({state:'hidden',timeout:900000});
    const observation=await page.evaluate(async()=>{const api=window.__FLAME_LAB_TEST_API__,start=performance.now(),samples=[];for(let i=0;i<101;i++){const h=api.getRuntimeHealth();samples.push({elapsedMs:performance.now()-start,collisionStatus:h.collisionStatus,collisionEnabled:h.collisionEnabled,simulatedSeconds:h.simulatedSeconds,anyBusy:h.anyBusy,deviceLost:h.deviceLost});if(h.collisionStatus==='ready')return {ready:true,samples};await new Promise(r=>setTimeout(r,50));}return {ready:false,samples};});
    const downloads=await app.evaluate(()=>globalThis.probeDownloads);assert.equal(downloads.length,2);assert(downloads.every(d=>d.state==='completed'&&d.bytes>0));for(const d of downloads){const bytes=await readFile(join(out,d.name));assert.equal(bytes.length,d.bytes);d.sha256=sha256(bytes);}
    assert(observation.ready,'Collision did not become ready within five seconds');for(const s of observation.samples){assert.equal(s.deviceLost,false);assert(s.collisionEnabled);assert(Math.abs(s.simulatedSeconds-before.simulatedSeconds)<.05);}
    report.repetitions.push({repetition,before,observation,downloads,attestation:await finishCampaignBuildVerification(root,page,build)});
  }catch(e){report.errors.push(e.stack||String(e));}
  finally{await app?.close();await rm(userData,{recursive:true,force:true});await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');}
  if(report.errors.length)break;
}
assert.equal(sha256(await readFile(new URL(import.meta.url))),runnerSha256);report.result=report.errors.length?'fail':'pass';report.completedAt=new Date().toISOString();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log('[guided-collision-settle]',report.result,report.repetitions.map(r=>({repetition:r.repetition,samples:r.observation.samples})),report.errors);process.exitCode=report.errors.length?1:0;
