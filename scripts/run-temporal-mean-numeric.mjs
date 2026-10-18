import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {fingerprintRuntimeSource,sha256} from './build-provenance/identity.mjs';
const base='artifacts/temporal-mean-grain-2026-10-14',out=base+'/numeric-r1';await mkdir(out);
const files=['scripts/run-temporal-mean-numeric.mjs','scripts/fixtures/TemporalMeanNode.mjs','scripts/fixtures/temporal-mean-probes.mjs','src/volume/frozenRendererFrames.ts','node_modules/three/examples/jsm/tsl/display/AfterimageNode.js'];
const protocol=await Promise.all(files.map(async path=>({path,sha256:sha256(await readFile(path))})));
const r={method:'temporal-mean-numeric-gpu-campaign-v1',startedAt:new Date().toISOString(),sourceBefore:await fingerprintRuntimeSource(process.cwd()),protocol,errors:[],warnings:[]};
const browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
let context,page;
try{
 context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});page=await context.newPage();page.setDefaultTimeout(180000);
 page.on('pageerror',e=>r.errors.push(e.stack||e.message));page.on('console',m=>{if(m.type()==='error')r.errors.push(m.text());if(m.type()==='warning')r.warnings.push(m.text());});
 await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe&small=1');await page.waitForFunction(()=>window.flameCampaign);
 r.environment=await page.evaluate(()=>window.flameCampaign.runtime.capabilities);assert.equal(r.environment.adapterIsFallback,false);
 r.result=await page.evaluate(async()=>{const m=await import('/scripts/fixtures/temporal-mean-probes.mjs');return m.temporalMeanNumeric(window.flameCampaign);});
}catch(e){r.errors.push(e.stack||e.message);}
finally{
 if(page)r.cleanup=await page.evaluate(async()=>{const c=window.flameCampaign;c.engine.dispose();await c.engine.waitForPendingGpuTiming(5000);if(c.engine.gpuTimingResolvePromise)throw Error('Timing drain incomplete');c.runtime.device.destroy();return{engineDisposed:c.engine.disposed,timestampDrained:true,deviceDestroyed:true};}).catch(e=>({error:e.message}));
 await context?.close();await browser.close();r.sourceAfter=await fingerprintRuntimeSource(process.cwd());if(r.sourceAfter.value!==r.sourceBefore.value)r.errors.push('Runtime source changed');
 for(const p of protocol)if(sha256(await readFile(p.path))!==p.sha256)r.errors.push('Protocol changed '+p.path);
 r.completedAt=new Date().toISOString();r.status=r.errors.length?'fail':'received-review-pending';await writeFile(out+'/report.json',JSON.stringify(r,null,2)+'\n');
}
console.log(JSON.stringify({status:r.status,records:r.result?.records.length,errors:r.errors}));if(r.errors.length)process.exitCode=1;
