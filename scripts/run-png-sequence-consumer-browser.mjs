#!/usr/bin/env node
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {verifyCurrentDesktopBuild} from './build-provenance/preflight.mjs';
const root=process.cwd(),build=await verifyCurrentDesktopBuild(root),out=process.argv.includes('--out')?resolve(process.argv[process.argv.indexOf('--out')+1]):resolve('artifacts/png-sequence-qualification-2026-10-10',build.identity.buildId.slice(0,16)),bytes=await readFile(join(out,'report.json')),native=JSON.parse(bytes);assert.equal(native.result,'PASS');assert.equal(native.buildId,build.identity.buildId);
const hash=b=>createHash('sha256').update(b).digest('hex'),report={method:'received-png-sequence-playback-consumer-v1',buildId:build.identity.buildId,nativeReportSha256:hash(bytes),errors:[],checks:[]};let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage({viewport:{width:1280,height:900}});page.on('pageerror',e=>report.errors.push(e.message));await page.goto(pathToFileURL(join(out,'consumer.html')).href);await page.waitForFunction(()=>document.querySelector('#frame').textContent.startsWith('Image'));
 await page.evaluate(()=>{window.sequencePlaybackTicks=[];new MutationObserver(()=>window.sequencePlaybackTicks.push({time:performance.now(),label:document.querySelector('#frame').textContent})).observe(document.querySelector('#frame'),{childList:true});});
 const labels=new Set();for(let i=0;i<12;i++){labels.add(await page.locator('#frame').textContent());await page.waitForTimeout(150);}assert(labels.size>=3);report.labels=[...labels];report.playbackTicks=await page.evaluate(()=>window.sequencePlaybackTicks);assert(report.playbackTicks.length>=3);report.cadenceMs={expected:1000/native.manifest.fps,observed:report.playbackTicks.slice(1).map((tick,i)=>tick.time-report.playbackTicks[i].time),tolerance:100};assert(report.cadenceMs.observed.every(ms=>Math.abs(ms-report.cadenceMs.expected)<=report.cadenceMs.tolerance));
 await page.locator('#pause').click();const frozen=await page.locator('#frame').textContent();await page.waitForTimeout(600);assert.equal(await page.locator('#frame').textContent(),frozen);
 const light=await page.locator('#animation').screenshot({path:join(out,'consumer-light.png')});await page.locator('#plate').click();const dark=await page.locator('#animation').screenshot({path:join(out,'consumer-dark.png')});assert.notEqual(hash(light),hash(dark));report.screenshots=[{file:'consumer-light.png',sha256:hash(light)},{file:'consumer-dark.png',sha256:hash(dark)}];
 await page.locator('#pause').click();await page.waitForTimeout(600);assert.notEqual(await page.locator('#frame').textContent(),frozen);assert.deepEqual(report.errors,[]);report.checks.push('PNG files extracted from actual native ZIP decode and animate at JSON cadence; pause/resume and light/dark composition verified');
 // Inspect the final received frame on both plates without changing its PNG.
 await page.locator('#pause').click();const last=native.manifest.frames.at(-1);
 await page.evaluate(async file=>{const image=new Image();image.src='received-sequence/'+file;await image.decode();const canvas=document.querySelector('#animation'),context=canvas.getContext('2d');context.clearRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0);},last.fileName);
 const finalDark=await page.locator('#animation').screenshot({path:join(out,'consumer-final-dark.png')});await page.locator('#plate').click();const finalLight=await page.locator('#animation').screenshot({path:join(out,'consumer-final-light.png')});assert.notEqual(hash(finalDark),hash(finalLight));report.finalFrame={index:last.index,simulationTime:last.simulationTime,screenshots:[{file:'consumer-final-dark.png',sha256:hash(finalDark)},{file:'consumer-final-light.png',sha256:hash(finalLight)}]};
 const after=await verifyCurrentDesktopBuild(root);assert.equal(after.identity.buildId,build.identity.buildId);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack||String(error);}
finally{await browser?.close();await writeFile(join(out,'consumer-report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report));process.exitCode=report.result==='PASS'?0:1;
