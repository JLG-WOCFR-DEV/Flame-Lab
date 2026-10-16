#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {chromium} from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {fingerprintRuntimeSource,sha256,canonicalJson} from './build-provenance/identity.mjs';
const root=resolve(import.meta.dirname,'..');
const arg=(key,fallback)=>{const i=process.argv.indexOf('--'+key);return i<0?fallback:process.argv[i+1];};
const zeroKey=process.argv.includes('--zero-key'),pilot=process.argv.includes('--pilot'),out=resolve(arg('out','output/playwright/anchored-jet-light-2026-10-11/pilot-r1'));
await mkdir(out,{recursive:true});
const fingerprint=async()=>{const runtime=await fingerprintRuntimeSource(root),files=[];for(const path of ['scripts/run-anchored-jet-light-browser.mjs','scripts/fixtures/anchored-jet-light-probes.mjs','scripts/fixtures/jet-ray-offset-probes.mjs','scripts/fixtures/source-look-calibration-probes.mjs','scripts/fixtures/flame-field-gpu.html','scripts/fixtures/flame-reconstruction-probes.mjs'])files.push({path,sha256:sha256(await readFile(join(root,path)))});return {runtime,files,value:sha256(canonicalJson({runtime,files}))};};
const report={method:'anchored-source-neutral-receivers-browser-v1',startedAt:new Date().toISOString(),sourceBefore:await fingerprint(),cases:[],errors:[],warnings:[],cleanup:[],scope:{developmentSourcesOnly:true,nativeBuildAttested:false,simulationHeldBeforeExplicitReset:true,additionalPerFrameReadback:false,physicalPower:false,costMeasured:false,defaultPromoted:false,windowsQualified:false}};
let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist','--disable-features=TranslateUI']});report.browser=browser.version();
 for(const quality of pilot||zeroKey?['safe']:['safe','balanced'])for(const [recipe,steps]of zeroKey?[['animated-jet',360],['blown-smoke',360]]:pilot?[['animated-jet',360]]:[['animated-jet',120],['animated-jet',360],['animated-jet',960],['blown-smoke',360]]){
  console.log('[anchored-light]',quality,recipe,steps);
  const context=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1}),page=await context.newPage();
  page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());if(m.type()==='warning')report.warnings.push(m.text());});
  try{
   await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality='+quality);await page.waitForFunction(()=>window.flameCampaign,null,{timeout:90000});
   report.environment??=await page.evaluate(()=>flameCampaign.runtime.capabilities);assert.equal(report.environment.adapterIsFallback,false);
   const prepared=await page.evaluate(async({recipe,steps})=>{window.anchoredLight=await import('/scripts/fixtures/anchored-jet-light-probes.mjs');return anchoredLight.prepareAnchoredJetLight(flameCampaign,recipe,steps);},{recipe,steps});
   const data=await page.evaluate(({recipe,zeroKey})=>anchoredLight.captureAnchoredJetLight(flameCampaign,recipe,{zeroKey}),{recipe,zeroKey});data.prepared=prepared;
   const seen=new Set(),images=new Map();
   for(const record of data.records){const bytes=Buffer.from(record.png,'base64'),png=utilsBundle.PNG.sync.read(bytes);assert.equal(png.width,1280);assert.equal(png.height,640);assert(!seen.has(record.frameId),'Frame reused');seen.add(record.frameId);
    const file=`${quality}-${recipe}-${steps}-${record.label}-${record.view}${record.repeat?'-repeat':''}.png`;record.png={file,sha256:sha256(bytes),pixelSha256:sha256(png.data),bytes:bytes.length,width:png.width,height:png.height};
    const key=record.label+'-'+record.view;if(record.repeat)assert.equal(record.png.pixelSha256,images.get(key),'A/A differs');else images.set(key,record.png.pixelSha256);await writeFile(join(out,file),bytes);
   }
   for(const view of ['composite','receivers'])assert.equal(images.get('off-before-'+view),images.get('off-after-'+view),'Rollback pixels differ');
   assert(data.cleanup.removed&&data.cleanup.loopRestored&&data.cleanup.cacheDisabled);
   data.changedPixels={composite:images.get('off-before-composite')!==images.get('on-composite'),receivers:images.get('off-before-receivers')!==images.get('on-receivers')};
   report.cases.push(data);if(recipe==='animated-jet')assert.equal(data.changedPixels.receivers,true,'Neutral receivers unchanged');assert.equal(data.status,'pass',JSON.stringify(data.errors));
  }finally{
   report.cleanup.push(await page.evaluate(()=>{const c=flameCampaign,cache=c.engine.sceneLightCache,nodes=cache?[cache.anchors,cache.partials,cache.result]:[];c.engine.dispose();const released=nodes.every(n=>!c.engine.renderer.backend.has(n.value));c.runtime.device.destroy();return {disposed:c.engine.disposed,cacheBuffersReleased:released,deviceDestroyed:true};}).catch(e=>({error:e.message})));await context.close();
  }
 }
}catch(e){report.errors.push(e.stack||String(e));}
finally{await browser?.close();for(const c of report.cleanup)if(!c.disposed||!c.cacheBuffersReleased||!c.deviceDestroyed)report.errors.push('Cleanup incomplete '+JSON.stringify(c));report.sourceAfter=await fingerprint();if(report.sourceBefore.value!==report.sourceAfter.value)report.errors.push('Source changed');report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass';await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({status:report.status,cases:report.cases.length,errors:report.errors}));if(report.status!=='pass')process.exitCode=1;
