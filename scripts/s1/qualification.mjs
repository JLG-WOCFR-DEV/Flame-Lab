/** Protocol fixed in journal before measurements. Never discard slow valid runs. */
import {chromium} from 'playwright';
import {mkdir,readFile,writeFile,mkdtemp,rm,readdir} from 'node:fs/promises';
import {createHash,randomInt} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {acquireCampaignLock} from '../refonte/flame-server-guard.mjs';
const out=process.env.S1_OUT??'artifacts/refonte/C38/qualification';
const smoke=process.env.S1_SMOKE==='1', rounds=smoke?1:10;
const save=async(name,data)=>writeFile(path.join(out,name),typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data,null,2)+'\n');
await mkdir(path.join(out,'shaders'),{recursive:true});
if((await readdir(out)).some(s=>/^\d+-cold-tsl.json$/.test(s)))throw new Error('Existing campaign; use a new S1_OUT');
const release=await acquireCampaignLock('C38 qualification ABBA froid/chaud/GPU');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sample=()=>({at:new Date().toISOString(),loadavg:os.loadavg(),freeMemory:os.freemem(),cpus:os.cpus().map(c=>c.times)});
const cpuUsage=(a,b)=>{let idle=0,total=0;for(let i=0;i<a.cpus.length;i++)for(const key of Object.keys(a.cpus[i])){const d=b.cpus[i][key]-a.cpus[i][key];total+=d;if(key==='idle')idle+=d;}return 1-idle/total;};
const nonces=new Set();const nonce=()=>{let n;do{n=randomInt(4096,2000001);}while(nonces.has(n));nonces.add(n);return n;};
const schedule=Array.from({length:rounds},(_,pair)=>{
 const cold=pair%2?['wasm','tsl']:['tsl','wasm'], ns={tsl:nonce(),wasm:nonce()};
 return [...cold.map(engine=>({pair,condition:'cold',engine,nonce:ns[engine]})),...cold.toReversed().map(engine=>({pair,condition:'warm',engine,nonce:ns[engine]}))];
}).flat();
let context;
const fingerprints={};
const sources=execFileSync('git',['ls-files','src/core','scripts/s1','crates','Cargo.lock','Cargo.toml','package.json'],{encoding:'utf8'}).trim().split('\n');
for(const file of [...new Set([...sources,'scripts/s1/instrument.mjs','scripts/s1/nonce.mjs','scripts/s1/qualification.mjs','artifacts/refonte/C38/target/wasm-pkg/flame_wasm.js','artifacts/refonte/C38/target/wasm-pkg/flame_wasm_bg.wasm','node_modules/three/package.json'])])fingerprints[file]=hash(await readFile(file));
async function launch(engine,n){
 const profile=await mkdtemp(path.join(os.tmpdir(),'flame-c38-qualification-'));
 context=await chromium.launchPersistentContext(profile,{channel:'chrome',headless:false,viewport:{width:1280,height:900},deviceScaleFactor:1,args:['--enable-unsafe-webgpu','--disable-background-timer-throttling','--disable-renderer-backgrounding','--window-size=1280,1000']});
 const page=context.pages()[0],errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 const processLine=execFileSync('ps',['-axo','pid=,command='],{encoding:'utf8'}).split('\n').find(l=>l.includes(`--user-data-dir=${profile}`)&&!l.includes('--type='));
 const chrome=context.browser().version();
 await page.goto(`${process.env.S1_URL??'http://localhost:5338'}/s1.html?engine=${engine}${n===null?'':`&nonce=${n}`}`);await page.bringToFront();
 await page.waitForFunction(()=>window.__S1__||window.__S1_ERRORS__?.length,{},{timeout:180000});
 const initialized=await page.evaluate(()=>({ready:!!window.__S1__,errors:window.__S1_ERRORS__}));if(!initialized.ready)throw new Error(JSON.stringify(initialized));
 return {page,errors,chrome,profile,pid:Number(processLine?.trim().split(/\s+/)[0]),async close(){await page.evaluate(()=>window.__S1__.dispose());await context.close();context=null;await rm(profile,{recursive:true,force:true});}};
}
try{
 await save('protocol.json',{at:new Date().toISOString(),smoke,schedule,frames:smoke?2:600,warmup:smoke?1:120,viewport:[1280,900],lock:47391,acceptance:'median paired wasm minus TSL <= 0 independently for cold AND warm; GPU median paired <= 0',fingerprints});
 await save('machine.json',{at:new Date().toISOString(),node:process.version,os:execFileSync('sw_vers',[],{encoding:'utf8'}),hardware:execFileSync('system_profiler',['SPHardwareDataType','SPDisplaysDataType'],{encoding:'utf8'}).replace(/^.*(?:Serial Number|Hardware UUID|Provisioning UDID).*$/gm,'[identifiant matériel omis]'),three:JSON.parse(await readFile('node_modules/three/package.json','utf8')).version,load:sample()});
 const cold=new Map();
 for(const run of schedule){
  const before=sample(),loadSamples=[];const sampler=setInterval(()=>loadSamples.push(sample()),1000);sampler.unref();console.log(`${run.pair+1}/${rounds} ${run.condition} ${run.engine} nonce=${run.nonce}`);
  const browser=await launch(run.engine,run.nonce),{page}=browser;
  const startup=await page.evaluate(async()=>({startupMs:window.__S1__.startupMs,readyMs:window.__S1__.readyMs,instrumentation:await window.__S1__.instrumentation(),hidden:document.hidden,viewport:[innerWidth,innerHeight],info:window.__S1__.info}));
  for(const shader of startup.instrumentation.shaders){await save(`shaders/${shader.hash}.wgsl`,shader.code);await save(`shaders/${shader.originalHash}.original.wgsl`,shader.original);delete shader.code;delete shader.original;}
  const key=`${run.pair}-${run.engine}`;
  if(run.condition==='cold')cold.set(key,startup.instrumentation);
  else if(['shaderSetHash','pipelineSetHash'].some(k=>cold.get(key)[k]!==startup.instrumentation[k]))throw new Error('Cold/warm code or pipeline changed: '+key);
  if(startup.instrumentation.shaders.some(s=>!s.stages.length))throw new Error('Shader missing a live nonce guard');
  const gpu=run.condition==='warm'?await page.evaluate(({warmup,frames})=>window.__S1__.campaign(warmup,frames),{warmup:smoke?1:120,frames:smoke?2:600}):null;
  const errors=[...browser.errors,...await page.evaluate(()=>window.__S1_ERRORS__)],after=sample();
  const data={...run,...startup,gpu,errors,before,after,cpuBusyFraction:cpuUsage(before,after),loadSamples,chrome:browser.chrome,profile:browser.profile,pid:browser.pid};
  clearInterval(sampler);await save(`${run.pair}-${run.condition}-${run.engine}.json`,data);
  if(errors.length||startup.hidden||gpu?.hidden)throw new Error('Invalid run: '+JSON.stringify({errors,hidden:startup.hidden,gpuHidden:gpu?.hidden}));
  await browser.close();console.log(`  startup ${startup.startupMs.toFixed(1)} ms; ready ${startup.readyMs.toFixed(1)} ms; CPU ${(100*data.cpuBusyFraction).toFixed(1)}%`);
 }
 // Separate image window, continuous fixed-step trajectory, no timing samples.
 if(process.env.S1_IMAGES!=='0'){
  const times=smoke?[2]:[2,8,15];
  for(const engine of ['tsl','wasm']){
   const browser=await launch(engine,nonce());let from=0;
   for(const seconds of times){
    const png=await browser.page.evaluate(({from,seconds})=>window.__S1__.advance(from,seconds),{from,seconds});from=seconds;
    await save(`${engine}-${seconds}s.png`,Buffer.from(png.split(',')[1],'base64'));
    if(engine==='tsl')await save(`tsl-scalars-${seconds}s.bin`,Buffer.from(await browser.page.evaluate(()=>window.__S1__.field()),'base64'));
   }
   if(engine==='wasm')for(const seconds of times){const bytes=await readFile(path.join(out,`tsl-scalars-${seconds}s.bin`));const png=await browser.page.evaluate(({base64,seconds})=>window.__S1__.restore(base64,seconds),{base64:bytes.toString('base64'),seconds});await save(`wasm-tsl-fields-${seconds}s.png`,Buffer.from(png.split(',')[1],'base64'));}
   const errors=[...browser.errors,...await browser.page.evaluate(()=>window.__S1_ERRORS__)];if(errors.length)throw new Error(JSON.stringify(errors));await browser.close();
  }
 }
 // Reproducible injection check: fixed fields, no nonce versus different nonce.
 if(smoke){
  for(const n of [null,nonce()]){const b=await launch('tsl',n);const png=await b.page.evaluate(()=>window.__S1__.image(2));await save(`nonce-tsl-${n===null?'none':'other'}.png`,Buffer.from(png.split(',')[1],'base64'));await b.close();}
  for(const n of [null,nonce()]){const b=await launch('wasm',n),bytes=await readFile(path.join(out,'tsl-scalars-2s.bin'));const png=await b.page.evaluate(base64=>window.__S1__.restore(base64,2),bytes.toString('base64'));await save(`nonce-check-${n===null?'none':'other'}.png`,Buffer.from(png.split(',')[1],'base64'));await b.close();}
 }
 for(const [file,expected] of Object.entries(fingerprints))if(hash(await readFile(file))!==expected)throw new Error('Binary/source modified during campaign: '+file);
 await save('complete.json',{at:new Date().toISOString(),runs:schedule.length,images:process.env.S1_IMAGES!=='0'});
}catch(e){await save('failure.json',{at:new Date().toISOString(),error:String(e.stack??e)});throw e;}
finally{await context?.close();release();}
