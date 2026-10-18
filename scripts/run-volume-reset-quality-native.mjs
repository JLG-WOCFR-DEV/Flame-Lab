/** Regression fixture: an Auto-downscaled pass followed by a real UI reset. No volume readback. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';
import { fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const out=resolve(process.env.FLAME_QA_OUTPUT??'artifacts/plan-codex-2026-10-16/3.3/temporal-defaults/reset-quality');await mkdir(out,{recursive:true});
const report={method:'ui-reset-downscaled-pass-regression-v1',source:await fingerprintRuntimeSource(process.cwd()),errors:[]};let browser,page;
try{
  browser=await chromium.launch({channel:'chrome',headless:false});page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});page.setDefaultTimeout(30000);
  page.on('response',r=>{if(r.url().includes('/volume/VolumeFireEngine.ts'))report.engineModuleUrl=r.url();});page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
  const ready=()=>page.waitForFunction(()=>{const s=window.__FLAME_LAB_TEST_API__?.getState();return s?.status.phase==='ready'&&!s.sceneBusy&&!document.querySelector('.volume-loading-preview');});
  const frames=n=>page.evaluate(n=>new Promise(resolve=>{let left=n;const tick=()=>--left?requestAnimationFrame(tick):resolve();requestAnimationFrame(tick);}),n);
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe');await ready();const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
  await page.keyboard.press('Meta+k');await page.getByRole('searchbox',{name:'Rechercher une commande'}).fill('Mode Expert');await page.getByRole('option').filter({hasText:'Mode Expert'}).click();
  await page.evaluate(async url=>{const {VolumeFireEngine}=await import(url),apply=VolumeFireEngine.prototype.applyControls,reset=VolumeFireEngine.prototype.reset;window.__resetCalls=0;
    VolumeFireEngine.prototype.applyControls=function(...args){const r=apply.apply(this,args);window.__resetEngine=this;return r;};
    VolumeFireEngine.prototype.reset=function(...args){window.__resetCalls++;return reset.apply(this,args);};
  },report.engineModuleUrl);
  await page.locator('.volume-fx-card').filter({hasText:'Panache'}).click();await ready();
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true,qualityPolicy:'fixed',renderScale:.42}));await frames(60);
  report.before=await page.evaluate(()=>{const e=window.__resetEngine;e.volumePass.setResolutionScale(.3125);e.lastEffectiveRenderScale=.3125;e.hybridBudget={...e.hybridBudget,effectiveRenderScale:.3125};e.lastRenderScaleAppliedAt=performance.now();
    return {fixture:'Synthetic state of a previous Auto throttle, real engine/pass and UI reset.',requested:e.controlsSnapshot.renderScale,pass:e.volumePass.getResolutionScale(),metadata:e.lastEffectiveRenderScale,calls:window.__resetCalls};});
  await page.getByRole('button',{name:'Réinitialiser la simulation',exact:true}).click();
  await page.waitForFunction(count=>window.__resetCalls>count,report.before.calls);await frames(12);
  report.after=await page.evaluate(()=>{const e=window.__resetEngine;return {requested:e.controlsSnapshot.renderScale,pass:e.volumePass.getResolutionScale(),metadata:e.lastEffectiveRenderScale,calls:window.__resetCalls};});
  assert.equal(report.after.requested,.42);assert.equal(report.after.metadata,.42);assert.equal(report.after.pass,report.after.requested,'UI reset must apply the scale that its metadata reports.');
  await page.getByRole('button',{name:'Présentation',exact:true}).click();await frames(90);
  report.presentation=await page.evaluate(()=>{const e=window.__resetEngine;return {canvas:[e.canvas.width,e.canvas.height],requested:e.controlsSnapshot.renderScale,pass:e.volumePass.getResolutionScale(),targets:[e.temporalPass._oldRT,e.temporalPass._compRT].map(t=>[t.width,t.height]),jitter:e.uTemporalJitter.value,damp:e.temporalPass.damp.value,historyValid:e.temporalPass.historyValid.value};});
  assert.equal(report.presentation.pass,.42);assert.equal(report.presentation.jitter,1);assert.equal(report.presentation.damp,.84);assert.equal(report.presentation.historyValid,1);
  assert.deepEqual(report.presentation.targets,Array(2).fill([Math.floor(report.presentation.canvas[0]*.42),Math.floor(report.presentation.canvas[1]*.42)]));
  report.sourceAfter=await fingerprintRuntimeSource(process.cwd());assert.equal(report.sourceAfter.value,report.source.value);assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});process.exitCode=1;}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report));
