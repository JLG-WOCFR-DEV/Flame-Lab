#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {chromium} from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {fingerprintRuntimeSource,sha256,canonicalJson} from './build-provenance/identity.mjs';
const root=resolve(import.meta.dirname,'..'),i=process.argv.indexOf('--out'),out=resolve(i<0?'output/playwright/empty-volume-light-2026-10-12/red-r1':process.argv[i+1]);await mkdir(dirname(out),{recursive:true});await mkdir(out,{recursive:false});
async function fingerprint(){const runtime=await fingerprintRuntimeSource(root),files=[];for(const path of ['scripts/run-empty-volume-light-browser.mjs','scripts/fixtures/empty-volume-light.html'])files.push({path,sha256:sha256(await readFile(join(root,path)))});return {runtime,files,value:sha256(canonicalJson({runtime,files}))};}
const rollback=process.argv.includes('--rollback');
const report={rollbackRequested:rollback,method:'empty-light-volume-regression-browser-v1',startedAt:new Date().toISOString(),sourceBefore:await fingerprint(),errors:[],warnings:[],assertions:[],cases:[],scope:{developmentSourcesOnly:true,native:false,cost:false,physical:false}};
const check=(v,m)=>{report.assertions.push({assertion:m,pass:!!v});if(!v)report.errors.push(m);};let browser,page;
try{
 browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});report.browser=browser.version();page=await browser.newPage({viewport:{width:520,height:400},deviceScaleFactor:1});page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());if(m.type()==='warning')report.warnings.push(m.text());});
 await page.goto('http://127.0.0.1:5199/scripts/fixtures/empty-volume-light.html');await page.waitForFunction(()=>window.emptyLightProbe,null,{timeout:90000});report.environment=await page.evaluate(()=>emptyLightProbe.runtime.capabilities);assert.equal(report.environment.adapterIsFallback,false);
 const data=await page.evaluate(rollback=>emptyLightProbe.run({evaluateEmptyLights:!rollback}),rollback);report.errors.push(...data.errors);const seen=new Set();
 for(const c of data.cases){const images=new Map();
  for(const r of c.records){const bytes=Buffer.from(r.png,'base64'),png=utilsBundle.PNG.sync.read(bytes);assert.equal(png.width,480);assert.equal(png.height,320);assert(!seen.has(r.frameId));seen.add(r.frameId);const file=`${c.mode}-${c.name}-${r.phase}-${r.view}${r.repeat?'-repeat':''}.png`;
   r.png={file,sha256:sha256(bytes),pixelSha256:sha256(png.data),bytes:bytes.length,width:png.width,height:png.height};await writeFile(join(out,file),bytes);const key=r.phase+'-'+r.view;
   if(r.repeat)check(images.get(key)===r.png.pixelSha256,`${c.mode}/${c.name}/${key} A/A exact`);else images.set(key,r.png.pixelSha256);
  }
  for(const view of ['composite']){check(images.get('none-before-'+view)===images.get('none-after-'+view),`${c.mode}/${c.name}/${view} rollback exact`);if(c.mode==='transmittance')check((images.get('none-before-'+view)===images.get('zero-'+view))===!rollback,`${c.mode}/${c.name}/${view} no-light equals zero-intensity light`);}
  report.cases.push(c);
 }
 check(report.cases.length===6,'six material cases received');
}catch(e){report.errors.push(e.stack||String(e));}
finally{report.cleanup=await page?.evaluate(()=>emptyLightProbe.dispose()).catch(e=>({error:e.message}));await browser?.close();if(report.cleanup)check(report.cleanup.rendererDisposed&&report.cleanup.deviceDestroyed&&report.cleanup.ownedLoopReleased,'explicit cleanup');report.sourceAfter=await fingerprint();check(report.sourceBefore.value===report.sourceAfter.value,'frozen source');report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass';await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({status:report.status,cases:report.cases.length,pngs:report.cases.reduce((n,c)=>n+c.records.length,0),errors:report.errors}));if(report.status!=='pass')process.exitCode=1;
