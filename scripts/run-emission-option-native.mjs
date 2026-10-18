import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
import { sceneLibraryEntry, sceneLibraryEmitterId } from '../src/workbench/sceneLibrary.ts';
const arg=(key,fallback)=>{const i=process.argv.indexOf('--'+key);return i<0?fallback:process.argv[i+1];};
const root=process.cwd(),build=await verifyCurrentDesktopBuild(root),out=resolve(arg('out','artifacts/emission-option-native-2026-10-12/campaign-r1'));
await mkdir(out,{recursive:true});
const protocol='scripts/run-emission-option-native.mjs',protocolSha256=sha256(await readFile(protocol));
const labels={'animated-jet':'Jet animé',vortex:'Vortex',impulse:'Impulsion','blown-smoke':'Fumée soufflée'};
const report={method:'native-world-emission-manual-option-restoration-v1',startedAt:new Date().toISOString(),buildId:build.identity.buildId,
  sourceSha256:build.source.value,protocolSha256,cases:[],errors:[],warnings:[],performanceSla:false,physicalQualification:false,
  windowsNvidiaGateSatisfied:false,rawVolumePayloadsRetained:false};
matrix: for(const quality of arg('quality','safe,balanced').split(','))for(const recipe of arg('recipes','animated-jet,vortex,impulse,blown-smoke,nappe,bois,piece').split(',')) {
  const caseOut=join(out,quality+'-'+recipe);await mkdir(caseOut,{recursive:true});
  const userData=await mkdtemp(join(tmpdir(),'flame-emission-option-'));let app;
  const record={quality,recipe,pairs:[],screenshots:[],controls:[],checks:[]};report.cases.push(record);
  try {
    app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
    const page=await app.firstWindow();page.setDefaultTimeout(45000);
    page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());if(m.type()==='warning')report.warnings.push(m.text());});
    await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1280,900);w.show();w.focus();});await page.bringToFront();
    const ready=()=>page.evaluate(()=>window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));
    await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__);await ready();await verifyRendererForCampaign(page,build);
    const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
    await page.evaluate(q=>window.__FLAME_LAB_TEST_API__.setQuality(q),quality);await ready();
    const open=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await open.count())await open.click();
    if(Object.hasOwn(labels,recipe)) {
      await page.getByRole('radio',{name:'Sources',exact:true}).check();
      await page.getByRole('region',{name:'Recettes de sources',exact:true}).getByRole('button').filter({hasText:labels[recipe]}).click();await ready();
      await page.getByRole('button',{name:'Lancer la recette',exact:true}).click();
    } else {
      const entry=sceneLibraryEntry(recipe);await page.getByRole('radio',{name:'Scènes',exact:true}).check();
      await page.getByRole('region',{name:'Scènes guidées',exact:true}).getByRole('button').filter({hasText:entry.label}).click();await ready();
      await page.waitForFunction(id=>window.__FLAME_LAB_TEST_API__.getState().emitterScene.emitters.some(e=>e.id===id),sceneLibraryEmitterId(recipe));
      await page.getByRole('region',{name:'Parcours '+entry.label,exact:true}).getByRole('button',{name:entry.sourceLabel,exact:true}).click();
    }
    await page.waitForFunction(()=>{const api=window.__FLAME_LAB_TEST_API__;return api.getRuntimeHealth().simulatedSeconds>=3&&api.getState().emitterScene.timelineTime>=3;},{},{timeout:120000});
    const baseline={paused:true,qualityPolicy:'fixed',adaptiveSimulationQuality:false,temporalDenoise:false,debugView:'beauty',emissionReconstruction:false};
    await page.evaluate(p=>window.__FLAME_LAB_TEST_API__.setVolumeControls(p),baseline);await ready();
    const command=async label=>{await page.keyboard.press('Meta+k');const d=page.getByRole('dialog',{name:'Commandes'}),s=d.getByLabel('Rechercher une commande',{exact:true});await s.fill(label);await d.getByRole('option').filter({hasText:label}).first().waitFor();await s.press('Enter');await d.waitFor({state:'hidden'});};
    const document=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('flame-lab:volume-scene:v9')||'null'));
    const settle=async expected=>{const previous=(await document())?.savedAt;await command('Sauvegarder dans Flame Lab');await page.waitForFunction(({expected,previous})=>{const d=JSON.parse(localStorage.getItem('flame-lab:volume-scene:v9')||'null');return d&&d.savedAt!==previous&&Object.entries(expected).every(([k,v])=>d.controls[k]===v);},{expected,previous});await ready();};
    const idle=async()=>{await ready();await page.waitForFunction(()=>{const h=window.__FLAME_LAB_TEST_API__.getRuntimeHealth();return !h.collisionEnabled||h.collisionStatus==='ready';},{},{timeout:45000});};
    await settle(baseline);record.beforeDocument=await document();assert.equal(record.beforeDocument.schemaVersion,9);
    record.frozenTime=record.beforeDocument.simulationTime;
    await page.getByRole('tab',{name:'Rendu. Raymarch · feu · lumière',exact:true}).click();
    const details=page.locator('details.look-quality-more');await details.locator('summary').click();
    const toggle=page.getByRole('checkbox',{name:'Lisser l’émission · expérimental',exact:true});await toggle.scrollIntoViewIfNeeded();assert.equal(await toggle.isChecked(),false);
    const keyboardToggle=async expected=>{await toggle.focus();assert.equal(await toggle.evaluate(e=>document.activeElement===e),true);await toggle.press('Space');await page.waitForFunction(expected=>document.querySelector('[aria-label="Lisser l’émission · expérimental"]').checked===expected,expected);assert.equal(await toggle.isChecked(),expected);record.checks.push({action:'focused-space',expected,checked:await toggle.isChecked()});};
    const dimensionsStable=()=>page.evaluate(()=>new Promise(resolve=>{let previous='',stable=0;const tick=()=>{const c=document.querySelector('canvas.flame-canvas');const key=[c.width,c.height,c.clientWidth,c.clientHeight].join(',');stable=key===previous?stable+1:0;previous=key;if(stable>=5)resolve(key);else requestAnimationFrame(tick);};requestAnimationFrame(tick);}));
    record.canvas=await dimensionsStable();
    await page.evaluate(()=>{window.__emissionBlobs=[];const original=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(callback,...args){original.call(this,blob=>{if(blob)window.__emissionBlobs.push(blob);callback(blob);},...args);};});
    const screenshot=async label=>{const data=Buffer.from(await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64')),'base64');const file=label+'.png';await writeFile(join(caseOut,file),data);record.screenshots.push({file,sha256:sha256(data),bytes:data.length});};
    const capture=async(phase,count=2)=>{
      await idle();
      for(let i=0;i<count;i++) {
        await page.evaluate(()=>window.__emissionBlobs=[]);
        const pair=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
        const blobs=await page.evaluate(async()=>Promise.all(window.__emissionBlobs.map(async blob=>{const bytes=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s);})));assert.equal(blobs.length,2);
        const received=[];
        for(let side=0;side<2;side++) {const bytes=Buffer.from(blobs[side],'base64'),png=utilsBundle.PNG.sync.read(bytes),file=`${phase}-${i}-${side?'b':'a'}.png`;await writeFile(join(caseOut,file),bytes);
          assert.equal(sha256(bytes),side?pair.hashB:pair.hashA);received.push({file,sha256:sha256(bytes),pixelSha256:sha256(png.data),width:png.width,height:png.height,bytes:bytes.length});}
        record.pairs.push({phase,i,pair,received});assert.equal(pair.identicalLooks,true);assert.equal(pair.pixels.identical,true);assert.equal(received[0].pixelSha256,received[1].pixelSha256);
        await idle();
      }
      await settle({paused:true,emissionReconstruction:phase!=='current'&&phase!=='rollback'});
      const d=await document();record.controls.push({phase,document:d});assert.equal(d.simulationTime,record.frozenTime);
    };
    await capture('current');
    await keyboardToggle(true);
    await settle({emissionReconstruction:true});record.enabledDocument=await document();
    for(const k of ['raySteps','renderScale','qualityPolicy','flowForces','domainWidth','domainHeight','domainDepth','pressureIterations','simulationSpeed'])assert.deepEqual(record.enabledDocument.controls[k],record.beforeDocument.controls[k]);
    await capture('linear');await screenshot('enabled-panel');
    await keyboardToggle(false);await settle({emissionReconstruction:false});await capture('rollback');
    const original=record.pairs.find(p=>p.phase==='current').received[0].pixelSha256;
    for(const p of record.pairs.filter(p=>p.phase==='current'||p.phase==='rollback'))assert.equal(p.received[0].pixelSha256,original);
    record.imageChanged=record.pairs.find(p=>p.phase==='linear').received[0].pixelSha256!==original;
    if(recipe==='blown-smoke')assert.equal(record.imageChanged,false,'Cold smoke scattering must be unchanged');
    if(recipe==='animated-jet')assert.equal(record.imageChanged,true,'Jet option must affect the received image');
    await keyboardToggle(true);await settle({emissionReconstruction:true});record.savedEnabledDocument=await document();
    if(quality==='safe'&&recipe==='animated-jet') {
      await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setMinimumSize(480,640);w.setSize(560,900);});
      await toggle.scrollIntoViewIfNeeded();record.narrow=await toggle.evaluate(e=>({name:e.getAttribute('aria-label'),checked:e.checked,box:e.getBoundingClientRect().toJSON(),innerWidth}));assert.equal(record.narrow.innerWidth,560);assert.equal(record.narrow.checked,true);await screenshot('enabled-560');
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1280,900));await dimensionsStable();
    }
    await page.reload();await ready();record.storedAfterReload=await document();assert.equal(record.storedAfterReload.controls.emissionReconstruction,true);
    await command('Restaurer la sauvegarde locale');await ready();await page.waitForFunction(id=>window.__FLAME_LAB_TEST_API__.getState().emitterScene.emitters.some(e=>e.id===id),record.savedEnabledDocument.selectedEmitterId);
    await settle({emissionReconstruction:true,paused:true});record.restoredDocument=await document();
    for(const k of ['emissionReconstruction','raySteps','renderScale','denoise','denoiseMode','qualityPolicy'])assert.equal(record.restoredDocument.controls[k],record.savedEnabledDocument.controls[k]);
    const restoredTime=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds);
    await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:false}));await page.waitForFunction(t=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds>t+.2,restoredTime);
    record.resumed=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth());assert.equal(record.resumed.adapter.isFallback,false);assert.equal(record.resumed.deviceLost,false);
    record.attestation=await finishCampaignBuildVerification(root,page,build);record.status='pass';
    console.log('[emission-native]',quality,recipe,'PASS',record.imageChanged?'changed':'same');
  } catch(error) {
    record.status='fail';record.failure=error.stack||error.message;report.errors.push(record.failure);
    if(app){const page=await app.firstWindow();record.failureState=await page.evaluate(()=>({health:window.__FLAME_LAB_TEST_API__?.getRuntimeHealth(),state:window.__FLAME_LAB_TEST_API__?.getState(),active:document.activeElement?.outerHTML,stored:JSON.parse(localStorage.getItem('flame-lab:volume-scene:v9')||'null'),body:document.body.innerText.slice(-6000)})).catch(()=>null);
      const bytes=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64')).catch(()=>null);if(bytes)await writeFile(join(caseOut,'failure.png'),Buffer.from(bytes,'base64'));}
  } finally {await app?.close();await rm(userData,{recursive:true,force:true});await writeFile(join(caseOut,'report.json'),JSON.stringify(record,null,2)+'\n');}
  if(report.errors.length)break matrix;
}
assert.equal(sha256(await readFile(protocol)),protocolSha256);report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass';
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log('[emission-native]',report.status,report.errors);if(report.errors.length)process.exitCode=1;
