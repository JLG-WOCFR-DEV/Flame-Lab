#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {fingerprintRuntimeSource,sha256} from './build-provenance/identity.mjs';
const arg=(k,d)=>{const i=process.argv.indexOf('--'+k);return i<0?d:process.argv[i+1];},out=resolve(arg('out','output/playwright/alpha-coverage-2026-10-12/red-r1'));
await mkdir(resolve(out,'..'),{recursive:true});await mkdir(out,{recursive:false});
const report={method:'opaque-dark-geometry-real-bake-alpha-reproduction-v1',startedAt:new Date().toISOString(),sourceBefore:await fingerprintRuntimeSource(process.cwd()),errors:[]};let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});const page=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1});page.setDefaultTimeout(180000);page.on('pageerror',e=>report.errors.push(e.message));
 await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe');await page.waitForFunction(()=>window.flameCampaign,null,{timeout:90000});
 const options={legacyAlpha:process.argv.includes('--legacy-alpha'),asymmetric:process.argv.includes('--asymmetric'),empty:process.argv.includes('--empty'),unlitSmoke:process.argv.includes('--unlit-smoke'),legacyComposite:process.argv.includes('--legacy-composite'),opacity:Number(arg('opacity','1'))};
 const result=await page.evaluate(async options=> (await import('/scripts/fixtures/alpha-coverage-probes.mjs')).opaqueBlackBake(options),options);
 report.environment=result.environment;report.cleanup=result.cleanup;assert.equal(report.environment.adapterIsFallback,false);
 const archive=Buffer.from(result.archive,'base64');await writeFile(join(out,'received.zip'),archive);await writeFile(join(out,'beauty.png'),Buffer.from(result.beauty,'base64'));report.archiveSha256=sha256(archive);report.metadata=result.metadata;
 const z=spawnSync('python3',['-c',"import sys,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n assert z.testzip() is None\n open(sys.argv[2],'wb').write(z.read('frames/flame_0001.png'))",join(out,'received.zip'),join(out,'received.png')],{encoding:'utf8'});assert.equal(z.status,0,z.stderr);
 const bytes=await readFile(join(out,'received.png')),png=utilsBundle.PNG.sync.read(bytes),[x,y]=result.point,offset=(y*png.width+x)*4;
 report.pixels={center:[...png.data.subarray(offset,offset+4)],corner:[...png.data.subarray(0,4)],width:png.width,height:png.height};report.pngSha256=sha256(bytes);
 const expected=options.empty||options.legacyAlpha?0:Math.round(options.opacity*255);report.expectedAlpha=expected;report.options=options;report.point=result.point;report.stillOptions=result.stillOptions;report.atlasMetadata=result.atlasMetadata;
 const smoke=options.unlitSmoke&&!options.legacyAlpha;
 if(smoke){assert(report.pixels.center[3]>0&&report.pixels.center[3]<255,'Unlit smoke lost optical alpha');assert.deepEqual(report.pixels.center.slice(0,3),[0,0,0]);report.expectedAlpha='finite nonzero optical coverage';}else assert(Math.abs(report.pixels.center[3]-expected)<=1,'Dark mesh coverage differs: '+report.pixels.center[3]+' expected '+expected);assert.equal(report.pixels.corner[3],0,'Empty background is opaque');
 for(const key of ['atlas','still']){const bytes=Buffer.from(result[key],'base64');await writeFile(join(out,key+'.png'),bytes);const p=utilsBundle.PNG.sync.read(bytes);if(smoke)assert(p.data[offset+3]>0&&p.data[offset+3]<255,key+' unlit smoke lost alpha');else assert(Math.abs(p.data[offset+3]-expected)<=1,key+' alpha differs');}
 if(options.asymmetric){const opposite=((png.height-1-y)*png.width+x)*4;assert.equal(png.data[opposite+3],0,'Coverage was vertically flipped');}
 report.status='pass';
}catch(error){report.status='fail';report.failure=error.stack||String(error);}finally{await browser?.close();report.sourceAfter=await fingerprintRuntimeSource(process.cwd());assert.equal(report.sourceAfter.value,report.sourceBefore.value);report.completedAt=new Date().toISOString();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({status:report.status,pixels:report.pixels,failure:report.failure,out}));if(report.status!=='pass')process.exitCode=2;
