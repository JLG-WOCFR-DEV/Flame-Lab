import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const out=resolve('output/playwright/flame-recipe-calibration/roadmap-2026-10-10-r1');
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1050}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5199/output/playwright/flame-recipe-calibration/roadmap-2026-10-10-r1/review.html');
 let pairs=0;
 for(const scene of ['nappe','bois','piece'])for(const quality of ['safe','balanced'])for(const time of ['0','1','3','6','8','12']){
  await page.selectOption('#scene',scene);await page.selectOption('#quality',quality);await page.selectOption('#time',time);
  const loaded=await page.evaluate(async()=>{const images=[...document.querySelectorAll('img')];await Promise.all(images.map(i=>i.decode()));return images.map(i=>[i.naturalWidth,i.naturalHeight]);});
  assert.deepEqual(loaded,[[1280,640],[1280,640],[1280,640]]);pairs++;
 }
 await page.selectOption('#scene','nappe');await page.selectOption('#quality','safe');await page.selectOption('#time','3');
 await page.screenshot({path:resolve(out,'review.png')});
 assert.deepEqual(errors,[]);
 await writeFile(resolve(out,'reader-report.json'),JSON.stringify({result:'PASS',pairs,images:108,errors,scope:'received PNG reader only; no GPU proof'},null,2)+'\n');
 console.log('PASS: 36 triplets, 108 PNG decoded, no page errors');
}finally{await browser.close();}
