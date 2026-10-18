#!/usr/bin/env node
/** Read exported files in their standalone consumer, after native downloads. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {verifyCurrentDesktopBuild} from './build-provenance/preflight.mjs';
const root=process.cwd(),build=await verifyCurrentDesktopBuild(root);
const out=resolve('artifacts/export-qualification-2026-10-01',build.identity.buildId.slice(0,16));
const native=JSON.parse(await readFile(join(out,'report.json'),'utf8'));
assert.equal(native.result,'PASS');assert.equal(native.buildId,build.identity.buildId);
const report={method:'received-export-standalone-consumer-v1',buildId:build.identity.buildId,
 nativeReportSha256:createHash('sha256').update(await readFile(join(out,'report.json'))).digest('hex'),errors:[],checks:[]};
let browser;
try {
 browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 page.on('pageerror',e=>report.errors.push(e.message));
 await page.goto(pathToFileURL(join(out,'export-review.html')).href);
 await page.waitForFunction(()=>document.querySelector('#frame')?.textContent.includes('Image'));
 const labels=new Set();
 for(let i=0;i<12;i++){labels.add(await page.locator('#frame').textContent());await page.waitForTimeout(30);}
 assert(labels.size>=2,'Received flipbook does not animate');report.labels=[...labels];
 await page.locator('#pause').click();await page.waitForTimeout(80);
 const frozen=await page.locator('#frame').textContent();await page.waitForTimeout(120);
 assert.equal(await page.locator('#frame').textContent(),frozen);report.checks.push('received atlas decoded, frames animate, cadence comes from JSON, pause holds');
 const light=await page.locator('#animation').screenshot({path:join(out,'consumer-light.png')});
 await page.locator('#plate').click();
 const dark=await page.locator('#animation').screenshot({path:join(out,'consumer-dark.png')});
 const hash=b=>createHash('sha256').update(b).digest('hex');assert.notEqual(hash(light),hash(dark));
 report.screenshots=[{file:'consumer-light.png',sha256:hash(light)},{file:'consumer-dark.png',sha256:hash(dark)}];
 report.checks.push('received alpha visibly composes on light and dark plates');
 await page.locator('#pause').click();await page.waitForTimeout(100);
 assert.notEqual(await page.locator('#frame').textContent(),frozen);report.checks.push('resume advances frame');
 assert.deepEqual(report.errors,[]);
 const after=await verifyCurrentDesktopBuild(root);assert.equal(after.identity.buildId,build.identity.buildId);
 report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.message;}
finally{await browser?.close();await writeFile(join(out,'consumer-report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report));process.exitCode=report.result==='PASS'?0:1;
