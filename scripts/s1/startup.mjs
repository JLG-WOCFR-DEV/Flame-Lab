/** Separate startup pairs: a new Chrome process/profile for every engine. */
import {chromium} from 'playwright';
import {writeFile} from 'node:fs/promises';
import {acquireCampaignLock} from '../refonte/flame-server-guard.mjs';
const release=await acquireCampaignLock('C38 S1 démarrage nouveaux processus');
const runs=[];let browser;
try{
 for(let round=0;round<3;round++)for(const engine of ['tsl','wasm']){
  browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--disable-background-timer-throttling','--disable-renderer-backgrounding','--window-size=1280,1000']});
  const page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(`${process.env.S1_URL??'http://localhost:5338'}/s1.html?engine=${engine}`);await page.bringToFront();
  await page.waitForFunction(()=>window.__S1__||window.__S1_ERRORS__?.length,{},{timeout:180000});
  const result=await page.evaluate(()=>({startupMs:window.__S1__?.startupMs,readyMs:window.__S1__?.readyMs,hidden:document.hidden,errors:window.__S1_ERRORS__}));
  result.errors.push(...errors);if(result.errors.length||result.hidden||!result.startupMs)throw new Error(JSON.stringify(result));
  runs.push({round,engine,chrome:browser.version(),at:new Date().toISOString(),...result});
  await page.evaluate(()=>window.__S1__.dispose());await browser.close();browser=null;
  await writeFile('artifacts/refonte/C38/startup-fresh.json',JSON.stringify({method:'New Chrome process and temporary profile for each engine; OS/driver caches not purged; device request through first completed step/render',runs},null,2));
  console.log(round,engine,result.startupMs,result.readyMs);
 }
}finally{await browser?.close();release();}
