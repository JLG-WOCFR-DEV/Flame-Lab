#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {chromium} from 'playwright';
import {fingerprintRuntimeSource,canonicalJson,sha256} from './build-provenance/identity.mjs';
const root=process.cwd(),arg=(k,d)=>{const i=process.argv.indexOf('--'+k);return i<0?d:process.argv[i+1];};
const out=resolve(arg('out','output/playwright/cache-exports-2026-10-12/full-r1'));await mkdir(resolve(out,'..'),{recursive:true});await mkdir(out,{recursive:false});
const qualities=arg('quality','low,safe,balanced,reference,high').split(','),kinds=arg('kind','animated-jet,vortex,impulse,blown-smoke,nappe,bois,piece').split(',');
assert(qualities.every(v=>['low','safe','balanced','reference','high'].includes(v)));assert(kinds.every(v=>['animated-jet','vortex','impulse','blown-smoke','nappe','bois','piece'].includes(v)));
const paths=['scripts/run-cache-exports-browser.mjs','scripts/fixtures/cache-export-probes.mjs','scripts/fixtures/flame-bake-checkpoint-probes.mjs','scripts/fixtures/flame-field-gpu.html'];
async function fingerprint(){const runtime=await fingerprintRuntimeSource(root),files=[];for(const path of paths)files.push({path,sha256:sha256(await readFile(join(root,path)))});return {runtime,files,value:sha256(canonicalJson({runtime,files}))};}
const report={method:'opt-in-cache-export-restoration-campaign-v1',startedAt:new Date().toISOString(),sourceBefore:await fingerprint(),requested:{qualities,kinds},cases:[],errors:[],warnings:[],cleanup:[],scope:{nativeApplication:false,portableCheckpoint:false,performance:false,physical:false,windowsNvidia:false,perFrameReadback:false}};
async function receive(o,prefix){for(const [k,v]of Object.entries(o??{})){if(typeof v==='string'&&['archive','beforeImage','afterImage','gzip','bundle'].includes(k)){const data=Buffer.from(v,'base64'),file=prefix+'-'+k+({archive:'.zip',gzip:'.raw.gz',bundle:'.flame-scene'}[k]??'.png');await writeFile(join(out,file),data);o[k]={file,bytes:data.length,sha256:sha256(data)};}else if(v&&typeof v==='object')await receive(v,prefix+'-'+k);}}
let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});report.browser=browser.version();
 for(const quality of qualities)for(const kind of kinds){
  const guided=['nappe','bois','piece'].includes(kind),source=join(root,'artifacts',guided?'native-guided-export-matrix-2026-10-12':'native-source-export-matrix-2026-10-12','campaign-r2','cases',quality+'-'+kind);
  const nativeBytes=await readFile(join(source,'report.json')),native=JSON.parse(nativeBytes),json=await readFile(join(source,'flame-lab.config.json')),bundle=await readFile(join(source,'scene.flame-scene'));
  assert.equal(native.result,'PASS');assert.equal(native.quality,quality);assert.equal(sha256(json),native.configuration.jsonSha256);assert.equal(sha256(bundle),native.configuration.bundleSha256);
  console.log('[cache-exports]',quality,kind);const context=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1}),page=await context.newPage();page.setDefaultTimeout(300000);page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());if(m.type()==='warning')report.warnings.push(m.text());});
  try{await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality='+quality);await page.waitForFunction(()=>window.flameCampaign,null,{timeout:90000});const environment=await page.evaluate(()=>window.flameCampaign.runtime.capabilities);assert.equal(environment.adapterIsFallback,false);report.environment??=environment;
   const result=await page.evaluate(async input=>{const c=window.flameCampaign;await c.engine.prepareInteractiveMaterials();return (await import('/scripts/fixtures/cache-export-probes.mjs')).cacheExportCase(c,input);},{kind,json:json.toString('utf8'),bundle:bundle.toString('base64')});
   result.nativeReceipt={path:source,reportSha256:sha256(nativeBytes),jsonSha256:sha256(json),bundleSha256:sha256(bundle),buildId:native.buildId};await receive(result,quality+'-'+kind);report.cases.push(result);report.errors.push(...await page.evaluate(()=>window.flameCampaign.errors));
  }finally{report.cleanup.push(await page.evaluate(()=>{const c=window.flameCampaign;c.engine.dispose();c.runtime.device.destroy();return {disposed:c.engine.disposed,cacheDisposed:c.engine.getFlameSceneLightStatus().disposed,checkpointReleased:c.engine.activeBakeCheckpoint===null,deviceDestroyed:true};}).catch(e=>({error:e.message})));await context.close();}
  await writeFile(join(out,'progress.json'),JSON.stringify({completed:report.cases.length,total:qualities.length*kinds.length,last:quality+'-'+kind})+'\n');
 }
}catch(error){report.errors.push(error.stack||String(error));}finally{await browser?.close();report.sourceAfter=await fingerprint();if(report.sourceBefore.value!==report.sourceAfter.value)report.errors.push('Sources changed');if(report.cleanup.some(v=>!v.disposed||!v.cacheDisposed||!v.checkpointReleased||!v.deviceDestroyed))report.errors.push('Cleanup incomplete');report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass';await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log('[cache-exports]',report.status,out);if(report.errors.length){console.error(report.errors);process.exitCode=1;}
