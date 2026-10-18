import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {chromium} from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {canonicalJson,fingerprintRuntimeSource,sha256} from './build-provenance/identity.mjs';
const arg=(key,fallback)=>{const index=process.argv.indexOf('--'+key);return index<0?fallback:process.argv[index+1];};
const phase=arg('phase','capture'),root=process.cwd(),out=resolve(arg('out','output/playwright/jet-density-warp-2026-10-12/pilot-r1'));
assert(['probe','capture','cost'].includes(phase));await mkdir(out,{recursive:true});
const protocolFiles=['scripts/run-jet-density-warp-browser.mjs','scripts/fixtures/jet-density-warp-probes.mjs','scripts/fixtures/jet-temperature-reconstruction-probes.mjs','scripts/review-jet-density-warp.mjs','scripts/fixtures/jet-ray-offset-probes.mjs','scripts/fixtures/source-look-calibration-probes.mjs','scripts/fixtures/flame-reconstruction-probes.mjs','scripts/fixtures/flame-field-gpu.html'];
async function fingerprint(){const runtime=await fingerprintRuntimeSource(root),files=[];for(const path of protocolFiles)files.push({path,sha256:sha256(await readFile(join(root,path)))});return {runtime,files,value:sha256(canonicalJson({runtime,files}))};}
const report={method:'jet-density-warp-browser-v1',phase,startedAt:new Date().toISOString(),sourceBefore:await fingerprint(),cases:[],cleanup:[],errors:[],warnings:[],
  interpretation:{aestheticRankingAutomatic:false,physicalQualification:false,performanceSla:false,windowsNvidiaGateSatisfied:false,temporalDenoise:false,runtimeDefaultChanged:false}};
let browser;
try {
  browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
  for(const quality of arg('quality',phase==='probe'?'safe':'safe,balanced').split(',')) {
    const context=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1}),page=await context.newPage();page.setDefaultTimeout(300000);
    page.on('pageerror',e=>report.errors.push(e.stack||e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());if(m.type()==='warning')report.warnings.push(m.text());});
    try {
      await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality='+quality+(phase==='probe'?'&small=1':''));
      await page.waitForFunction(()=>window.flameCampaign,null,{timeout:90000});
      report.environment=await page.evaluate(()=>window.flameCampaign.runtime.capabilities);assert.equal(report.environment.adapterIsFallback,false);
      await page.evaluate(async()=>{window.densityStudy=await import('/scripts/fixtures/jet-density-warp-probes.mjs');});
      if(phase==='probe') {report.cases.push(await page.evaluate(()=>densityStudy.densityReconstructionProbes(window.flameCampaign)));continue;}
      await page.evaluate(()=>densityStudy.prepareDensityJet(window.flameCampaign));let previous=0;
      for(const steps of arg('steps','120,360,960').split(',').map(Number)) {
        console.log('[jet-density]',phase,quality,steps);assert(steps>=previous);
        await page.evaluate(n=>densityStudy.advanceDensityJet(window.flameCampaign,n),steps-previous);previous=steps;
        const result=await page.evaluate(p=>p==='cost'?densityStudy.costDensityWarp(window.flameCampaign):densityStudy.captureDensityWarp(window.flameCampaign),phase);
        report.cases.push(result);
        if(phase==='capture') {
          const originals=new Map();
          for(const record of result.records) {
            const data=Buffer.from(record.png,'base64'),png=utilsBundle.PNG.sync.read(data);
            const file=`${quality}-${steps}-${record.background.slice(1)}-${record.mode}-${record.seed}${record.repeat?'-repeat':record.rollback?'-rollback':''}.png`;
            assert.equal(png.width,1280);assert.equal(png.height,640);assert(record.renderCalls>=3);
            record.png={file,sha256:sha256(data),pixelSha256:sha256(png.data),bytes:data.length,width:png.width,height:png.height};
            if(record.repeat||record.rollback)assert.equal(record.png.pixelSha256,originals.get(record.background+'-'+record.mode),'A/A or rollback mismatch');
            else if(record.mode==='density-identity')assert.equal(record.png.pixelSha256,originals.get(record.background+'-current-'+record.seed),'Density identity mismatch');
            else if(record.mode==='current'&&!record.repeat&&!record.rollback)originals.set(record.background+'-current-'+record.seed,record.png.pixelSha256);
            if(record.seed===101&&!record.repeat&&!record.rollback)originals.set(record.background+'-'+record.mode,record.png.pixelSha256);
            await writeFile(join(out,file),data);
          }
          assert.deepEqual(result.fieldHashesBefore,result.fieldHashesAfter);assert.equal(result.originalSampleRestored,true);assert.equal(result.loopRestored,true);assert.equal(result.scratch.allocated,result.scratch.destroyed);assert(result.scratch.bytes<=32*1024*1024);
        } else {
          // Retain all timing/memory evidence even when the assertion fails.
          assert.equal(result.markersDisposed,true);assert.equal(result.perFrameReadback,false);assert.deepEqual(result.memoryBefore,result.memoryAfter);
          for(const sample of result.samples)for(const frame of sample.frames){assert(frame.gpuMs>0&&Number.isFinite(frame.gpuMs));assert(frame.renderCalls>=3);}
        }
        if(phase==='cost')break;
      }
    } finally {
      report.cleanup.push(await page.evaluate(()=>{const c=window.flameCampaign;c.engine.dispose();c.runtime.device.destroy();return {disposed:c.engine.disposed,deviceDestroyed:true};}).catch(e=>({error:e.message})));await context.close();
    }
  }
} catch(error){report.errors.push(error.stack||error.message);}
finally {
  await browser?.close();report.sourceAfter=await fingerprint();if(report.sourceBefore.value!==report.sourceAfter.value)report.errors.push('Sources changed');
  report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass';await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
console.log('[jet-density]',report.status,report.errors);if(report.errors.length)process.exitCode=1;
