import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';
import utils from 'playwright-core/lib/utilsBundle';
import { sha256, fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const base='artifacts/jet-stripe-diagnostic-2026-10-14',out=resolve(base,'pilot-r3');await mkdir(out);
const refPath='artifacts/adaptive-ray-refinement-2026-10-14/pilot-r1/report.json',refBytes=await readFile(refPath),reference=JSON.parse(refBytes);
const protocol=await Promise.all(['scripts/run-jet-stripe-browser.mjs','scripts/fixtures/jet-stripe-probes.mjs','scripts/fixtures/scene-dye-transport-probes.mjs',
 'scripts/fixtures/source-look-calibration-probes.mjs','scripts/fixtures/jet-temperature-reconstruction-probes.mjs','scripts/fixtures/flame-field-gpu.html'].map(async path=>({path,sha256:sha256(await readFile(path))})));
const r={method:'held-jet-stripe-field-and-contribution-diagnostic-v1',startedAt:new Date().toISOString(),sourceBefore:await fingerprintRuntimeSource(process.cwd()),protocol,
 reference:{path:refPath,sha256:sha256(refBytes)},errors:[],warnings:[],scope:{productionModified:false,lookApproved:false,nativeUi:false,performanceQualified:false,windowsNvidia:false,physicalQualification:false}};
const browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1}),page=await context.newPage();page.setDefaultTimeout(180000);
page.on('pageerror',e=>r.errors.push(e.stack||e.message));page.on('console',m=>{if(m.type()==='error')r.errors.push(m.text());if(m.type()==='warning')r.warnings.push(m.text());});
try{
 await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe');await page.waitForFunction(()=>window.flameCampaign);
 r.environment=await page.evaluate(()=>window.flameCampaign.runtime.capabilities);assert.equal(r.environment.adapterIsFallback,false);
 await page.addStyleTag({content:'canvas{width:879px!important;height:779px!important}'});await page.evaluate(()=>window.flameCampaign.engine.applyViewportSize(879,779));
 r.prepared=await page.evaluate(async({document,camera})=>{const module=await import('/scripts/fixtures/scene-dye-transport-probes.mjs');return module.prepareSceneDye(window.flameCampaign,document,camera,{scheme:'maccormack',f1:true});},{document:reference.prepared.document,camera:reference.prepared.camera});
 r.result=await page.evaluate(async()=>{const m=await import('/scripts/fixtures/jet-stripe-probes.mjs');return m.diagnoseJetStripes(window.flameCampaign);});
 assert.deepEqual(r.result.fieldHashesBefore,reference.result.fieldHashesBefore);
 for(const field of r.result.fields){const data=field.data,b=Buffer.from(data.gzipBase64,'base64'),file=field.name+'.f32.gz';await writeFile(join(out,file),b);delete data.gzipBase64;Object.assign(data,{file,compressedBytes:b.length,compressedSha256:sha256(b)});}
 for(const slice of r.result.slices)for(const[i,data]of slice.shots.entries()){const b=Buffer.from(data.gzipBase64,'base64'),file='slice-'+slice.z+'-'+i+'.f32.gz';await writeFile(join(out,file),b);delete data.gzipBase64;Object.assign(data,{file,compressedBytes:b.length,compressedSha256:sha256(b)});}
 for(const record of r.result.records)for(const[i,shot]of record.shots.entries()){const b=Buffer.from(shot.png,'base64'),p=utils.PNG.sync.read(b),file=record.budget+'-'+record.mode+'-'+i+'.png';await writeFile(join(out,file),b);shot.png={file,bytes:b.length,sha256:sha256(b),pixelSha256:sha256(p.data),width:p.width,height:p.height};}
}catch(e){r.errors.push(e.stack||e.message);}finally{
 r.cleanup=await page.evaluate(async()=>{const c=window.flameCampaign;c.engine.dispose();await c.engine.waitForPendingGpuTiming(5000);if(c.engine.gpuTimingResolvePromise)throw Error('Pending timestamp drain');c.runtime.device.destroy();return{disposed:c.engine.disposed,timestampDrained:true,deviceDestroyed:true};}).catch(e=>({error:e.message}));
 await context.close();await browser.close();r.sourceAfter=await fingerprintRuntimeSource(process.cwd());if(r.sourceBefore.value!==r.sourceAfter.value)r.errors.push('Runtime changed');
 for(const p of protocol)if(sha256(await readFile(p.path))!==p.sha256)r.errors.push('Protocol changed: '+p.path);
 r.completedAt=new Date().toISOString();r.status=r.errors.length?'fail':'received-review-pending';await writeFile(join(out,'report.json'),JSON.stringify(r,null,2)+'\n');
}
console.log(JSON.stringify({status:r.status,images:r.result?.records.length*2,fields:r.result?.fields.length,slices:r.result?.slices.length,errors:r.errors}));if(r.errors.length)process.exitCode=1;
