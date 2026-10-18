#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {_electron as electron} from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {verifyCurrentDesktopBuild,verifyRendererForCampaign,finishCampaignBuildVerification} from './build-provenance/preflight.mjs';

const root=process.cwd(),build=await verifyCurrentDesktopBuild(root);
const out=resolve(process.argv.includes('--out')?process.argv[process.argv.indexOf('--out')+1]:'artifacts/source-preview-2026-10-11/native-r1');
await mkdir(out,{recursive:true});
const userData=await mkdtemp(join(tmpdir(),'flame-source-preview-'));
const scriptPath=join(root,'scripts/run-source-preview-qa-electron.mjs');
const scriptSha256=createHash('sha256').update(await readFile(scriptPath)).digest('hex');
const report={method:'source-preview-native-ui-receipt-v1',startedAt:new Date().toISOString(),buildId:build.identity.buildId,scriptSha256,errors:[],cases:[],captures:[],physicalQualification:false,performanceBaseline:false};
let app;
try {
  app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
  const page=await app.firstWindow();page.setDefaultTimeout(30000);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1280,900);w.show();w.focus()});
  await page.bringToFront();
  const ready=()=>page.evaluate(()=>window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));
  await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__);await ready();await verifyRendererForCampaign(page,build);
  const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true}));
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setQuality('safe'));await ready();
  const reveal=()=>page.getByRole('button',{name:/^Afficher la bibliothèque,/});
  const hide=()=>page.getByRole('button',{name:'Masquer',exact:true});
  const focusIs=locator=>locator.evaluate(e=>document.activeElement===e);
  const time=()=>page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds);
  const capture=async name=>{
    const base64=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64'));
    const bytes=Buffer.from(base64,'base64'),png=utilsBundle.PNG.sync.read(bytes);
    await writeFile(join(out,name),bytes);
    report.captures.push({file:name,width:png.width,height:png.height,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
  };
  const load=async label=>{
    if(await reveal().count())await reveal().click();
    const open=page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true});if(await open.count())await open.click();
    await page.getByRole('radio',{name:'Sources',exact:true}).check();
    await page.getByRole('region',{name:'Recettes de sources',exact:true}).getByRole('button').filter({hasText:label}).click();
    await page.getByRole('region',{name:'Recette active',exact:true}).getByText(label,{exact:true}).waitFor();await ready();
  };
  const launch=async(label,id,input,width)=>{
    await load(label);
    assert.equal(await time(),0);assert.equal(await hide().count(),1);
    const beforeBox=await page.locator('.volume-layers').boundingBox();
    await capture(`${id}-${width}-ready.png`);
    const start=page.getByRole('button',{name:'Lancer la recette',exact:true});
    if(input==='keyboard')await start.press('Enter');else await start.click();
    await reveal().waitFor();await page.waitForFunction(()=>document.activeElement?.classList.contains('volume-layers__chip'));
    assert.equal(await page.locator('#volume-layers-panel').count(),0);
    assert.equal(await reveal().getAttribute('aria-expanded'),'false');assert.equal(await focusIs(reveal()),true);
    await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds>1.2);
    await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true}));
    const elapsed=await time(),chipBox=await page.locator('.volume-layers').boundingBox();
    assert(chipBox.width<beforeBox.width);assert(chipBox.height<beforeBox.height);
    await capture(`${id}-${width}-playing.png`);
    await reveal().press('Enter');await hide().waitFor();
    await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Masquer');
    assert.equal(await focusIs(hide()),true);
    await page.getByRole('region',{name:'Recette active',exact:true}).getByText(label,{exact:true}).waitFor();
    assert.equal(await time(),elapsed);
    await page.getByRole('button',{name:'Recommencer la recette',exact:true}).click();await ready();
    assert.equal(await time(),0);assert.equal(await hide().count(),1);
    await hide().press('Enter');await reveal().waitFor();
    await page.waitForFunction(()=>document.activeElement?.classList.contains('volume-layers__chip'));
    assert.equal(await focusIs(reveal()),true);
    report.cases.push({id,input,width,beforeBox,chipBox,simulatedSeconds:elapsed,launchCollapsed:true,keyboardReopenFocused:true,reopenClockUnchanged:true,restartPausedAtZero:true,manualHideFocused:true});
    console.log(`[source-preview] ${id} ${width}px ${input} PASS`);
  };
  for(const [label,id,input] of [['Jet animé','animated-jet','pointer'],['Fumée soufflée','blown-smoke','keyboard'],['Vortex','vortex','pointer'],['Impulsion','impulse','keyboard']])await launch(label,id,input,1280);
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setMinimumSize(560,650);w.setSize(560,900)});
  report.narrowViewportOverride={productionMinimumWidth:840,testMinimumWidth:560};
  await launch('Jet animé','animated-jet','keyboard',560);
  const viewport=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));
  assert.equal(viewport.width,560);assert(viewport.scrollWidth<=viewport.width+1);report.narrowViewport=viewport;
  await page.reload();await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__);await ready();
  await reveal().waitFor();assert.equal(await reveal().getAttribute('aria-expanded'),'false');report.hiddenPreferenceSurvivesReload=true;
  await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth().adapter.isFallback!==null);
  report.environment=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getRuntimeHealth());assert.equal(report.environment.adapter.isFallback,false);
  report.attestation=await finishCampaignBuildVerification(root,page,build);assert.equal(createHash('sha256').update(await readFile(scriptPath)).digest('hex'),scriptSha256);assert.deepEqual(report.errors,[]);report.result='PASS';
} catch(error) {
  report.result='FAIL';report.failure=error.stack||error.message;
  if(app){const page=await app.firstWindow();report.diagnostic=await page.evaluate(()=>({health:window.__FLAME_LAB_TEST_API__?.getRuntimeHealth(),body:document.body.innerText.slice(0,7000)})).catch(()=>null);
    const encoded=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64')).catch(()=>null);
    if(encoded)await writeFile(join(out,'failure.png'),Buffer.from(encoded,'base64'));
  }
} finally {
  await app?.close();await rm(userData,{recursive:true,force:true});report.completedAt=new Date().toISOString();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
console.log(JSON.stringify({result:report.result,out,failure:report.failure}));if(report.result!=='PASS')process.exitCode=1;
