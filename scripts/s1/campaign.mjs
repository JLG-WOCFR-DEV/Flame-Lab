/** Paired visible Chrome campaign; a single exclusive lock covers every round. */
import { chromium } from 'playwright';
import { mkdir,writeFile,readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { acquireCampaignLock } from '../refonte/flame-server-guard.mjs';
const root=new URL('../../',import.meta.url),out=new URL(process.env.S1_OUT??'artifacts/refonte/C38/web/',root);
await mkdir(out,{recursive:true});
const release=await acquireCampaignLock('C38 S1 TSL/wasm appariés');
const rounds=Number(process.env.S1_ROUNDS??3),frames=Number(process.env.S1_FRAMES??600),warmup=Number(process.env.S1_WARMUP??120);
const engines=process.env.S1_ENGINE?[process.env.S1_ENGINE]:['tsl','wasm'];
const base=process.env.S1_URL??'http://localhost:5338';
let browser;
const save=(name,data)=>writeFile(new URL(name,out),typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data,null,2)+'\n');
try{
 browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--disable-background-timer-throttling','--disable-renderer-backgrounding','--window-size=1280,1000']});
 await save('machine.json',{at:new Date().toISOString(),chrome:browser.version(),os:execFileSync('sw_vers',[],{encoding:'utf8'}),hardware:execFileSync('system_profiler',['SPHardwareDataType','SPDisplaysDataType'],{encoding:'utf8'}).replace(/^.*(?:Serial Number|Hardware UUID|Provisioning UDID).*$/gm,'[identifiant matériel omis]'),three:JSON.parse(await readFile(new URL('node_modules/three/package.json',root),'utf8')).version,rounds,warmup,frames,base,lock:47391,viewport:[1280,900],dpr:1,optionalEffects:'bloom/temporal off; empty opaque scene on both',portly:JSON.parse(execFileSync('portly',['status','--json'],{encoding:'utf8',timeout:10000}))});
 for(let round=0;round<rounds;round++) for(const engine of engines){
  const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});const page=await context.newPage();const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text());}});
  console.log(`C38 round ${round+1}/${rounds} ${engine}: initializing`);
  await page.goto(`${base}/s1.html?engine=${engine}${process.env.S1_SHADERS?"&shaders=1":""}`);await page.bringToFront();
  await page.waitForFunction(()=>window.__S1__||window.__S1_ERRORS__?.length,{},{timeout:180000});
  const init=await page.evaluate(()=>({ready:!!window.__S1__,errors:window.__S1_ERRORS__}));
  if(!init.ready)throw new Error(JSON.stringify(init));
  if(process.env.S1_SHADERS&&engine==='tsl')await save('tsl-shaders.json',await page.evaluate(()=>window.__S1_SHADERS__));
  const result=await page.evaluate(({warmup,frames})=>window.__S1__.campaign(warmup,frames),{warmup,frames});
  result.errors=[...errors,...await page.evaluate(()=>window.__S1_ERRORS__)];
  await save(`${round}-${engine}.json`,result);
  if(result.hidden||result.errors.length)throw new Error(`Invalid visible/error-free campaign: ${JSON.stringify(result.errors)}`);
  console.log(`${engine}: startup=${result.startupMs.toFixed(1)} ms; ${result.frames} samples`);
  if(round===0&&process.env.S1_IMAGES!=='0'){
   const image=await page.evaluate(()=>window.__S1__.image());await save(`${engine}-8s.png`,Buffer.from(image.split(',')[1],'base64'));
   if(engine==='tsl'){await save('tsl-scalars-8s.bin',Buffer.from(await page.evaluate(()=>window.__S1__.field()),'base64'));}
   else if(engines.includes('tsl')){const fields=await readFile(new URL('tsl-scalars-8s.bin',out));const fixed=await page.evaluate(b=>window.__S1__.restore(b),fields.toString('base64'));await save('wasm-tsl-fields-8s.png',Buffer.from(fixed.split(',')[1],'base64'));}
  }
  await page.evaluate(()=>window.__S1__.dispose());await context.close();
 }
}catch(e){await save('failure.json',{at:new Date().toISOString(),error:String(e.stack??e)});throw e;}
finally{await browser?.close();release();}
