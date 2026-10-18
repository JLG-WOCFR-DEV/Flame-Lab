#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {chromium} from 'playwright';
import {fingerprintRuntimeSource,sha256} from './build-provenance/identity.mjs';
const out=resolve(process.argv[2]);await mkdir(resolve(out,'..'),{recursive:true});await mkdir(out,{recursive:false});
const report={method:'alpha-coverage-resource-lifecycle-campaign-v1',sourceBefore:await fingerprintRuntimeSource(process.cwd()),errors:[],startedAt:new Date().toISOString()};let browser;
try{browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});const page=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1});page.on('pageerror',e=>report.errors.push(e.message));
 await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe');await page.waitForFunction(()=>window.flameCampaign,null,{timeout:90000});
 report.environment=await page.evaluate(()=>window.flameCampaign.runtime.capabilities);assert.equal(report.environment.adapterIsFallback,false);
 const observed=await page.evaluate(async()=>{const c=window.flameCampaign;try{return {result:await(await import('/scripts/fixtures/alpha-coverage-lifecycle.mjs')).alphaLifecycle(c)};}catch(e){return {failure:e.stack||String(e),late:window.alphaLifecycleLate};}finally{c.engine.dispose();c.runtime.device.destroy();}});report.result=observed.result;report.late=observed.late;if(observed.failure)throw new Error(observed.failure);
 report.errors.push(...await page.evaluate(()=>window.flameCampaign.errors));assert.deepEqual(report.errors,[]);report.status='pass';
}catch(error){report.status='fail';report.failure=error.stack||String(error);}finally{await browser?.close();report.sourceAfter=await fingerprintRuntimeSource(process.cwd());assert.equal(report.sourceAfter.value,report.sourceBefore.value);report.runnerSha256=sha256(await readFile(new URL(import.meta.url)));report.completedAt=new Date().toISOString();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({status:report.status,lifetime:report.result?.lifetime,failure:report.failure}));if(report.status!=='pass')process.exitCode=1;
