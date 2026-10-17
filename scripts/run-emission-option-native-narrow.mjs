import assert from 'node:assert/strict';
import { mkdir,mkdtemp,readFile,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { _electron as electron } from 'playwright';
import { sha256 } from './build-provenance/identity.mjs';
import { verifyCurrentDesktopBuild,verifyRendererForCampaign,finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
const root=process.cwd(),out=resolve('artifacts/emission-option-native-2026-10-12/narrow-r1'),build=await verifyCurrentDesktopBuild(root);
await mkdir(out,{recursive:true});const userData=await mkdtemp(join(tmpdir(),'flame-emission-narrow-'));
let app;const report={method:'native-emission-narrow-settled-control-v1',buildId:build.identity.buildId,sourceSha256:build.source.value,errors:[]};
try {
  app=await electron.launch({args:['.', '--entry=legacy.html','--force-device-scale-factor=1'],cwd:root,env:{...process.env,FLAME_LAB_VALIDATION_USER_DATA_DIR:userData}});
  const page=await app.firstWindow();page.setDefaultTimeout(45000);page.on('pageerror',e=>report.errors.push(e.message));
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setSize(1280,900);w.show();w.focus();});
  await page.waitForFunction(()=>window.__FLAME_LAB_TEST_API__);await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));await verifyRendererForCampaign(page,build);
  const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setQuality('safe'));await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));
  await page.getByRole('tab',{name:'Rendu. Raymarch · feu · lumière',exact:true}).click();await page.locator('details.look-quality-more summary').click();
  const toggle=page.getByRole('checkbox',{name:'Lisser l’émission · expérimental',exact:true});await toggle.focus();await toggle.press('Space');assert.equal(await toggle.isChecked(),true);
  await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true}));
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setMinimumSize(480,640);w.setSize(560,900);});
  const settled=()=>page.evaluate(()=>new Promise(resolve=>{let previous='',stable=0;const tick=()=>{const c=document.querySelector('canvas.flame-canvas'),e=document.querySelector('[aria-label="Lisser l’émission · expérimental"]'),r=e.getBoundingClientRect();const key=[innerWidth,innerHeight,scrollX,scrollY,c.width,c.height,r.x,r.y,r.width,r.height].join(',');stable=key===previous?stable+1:0;previous=key;if(stable>=8)resolve(key);else requestAnimationFrame(tick);};requestAnimationFrame(tick);}));
  await settled();await toggle.scrollIntoViewIfNeeded();await settled();await toggle.scrollIntoViewIfNeeded();await settled();
  const observe=()=>toggle.evaluate(e=>({name:e.getAttribute('aria-label'),checked:e.checked,box:e.getBoundingClientRect().toJSON(),innerWidth,innerHeight,scrollY}));
  report.before=await observe();assert.equal(report.before.innerWidth,560);assert.equal(report.before.checked,true);assert(report.before.box.x>=0&&report.before.box.right<=560&&report.before.box.y>=0&&report.before.box.bottom<=report.before.innerHeight);
  const bytes=Buffer.from(await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64')),'base64');await writeFile(join(out,'enabled-560-settled.png'),bytes);
  report.after=await observe();assert.deepEqual(report.after,report.before);report.screenshot={file:'enabled-560-settled.png',sha256:sha256(bytes)};
  report.attestation=await finishCampaignBuildVerification(root,page,build);report.status='pass';
} catch(error){report.status='fail';report.errors.push(error.stack||error.message);}
finally{await app?.close();await rm(userData,{recursive:true,force:true});}
report.protocolSha256=sha256(await readFile('scripts/run-emission-option-native-narrow.mjs'));await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log('[native-emission-narrow]',report.status,report.errors);if(report.errors.length)process.exitCode=1;
