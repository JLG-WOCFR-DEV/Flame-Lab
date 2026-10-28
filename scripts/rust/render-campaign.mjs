/** Reproducible C41 images and native timestamps; 47391 covers the entire campaign. */
import {spawn,execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';import os from 'node:os';
import {acquireCampaignLock} from '../refonte/flame-server-guard.mjs';
import {rustTarget} from './paths.mjs';
const root='artifacts/refonte/C41',binary=rustTarget+'/release/flame-bench';await mkdir(root,{recursive:true});
const child=(command,args)=>new Promise((resolve,reject)=>{const p=spawn(command,args,{stdio:'inherit',env:{...process.env,FLAME_GPU_LOCK_HELD:'1'}});p.once('error',reject);p.once('exit',code=>code===0?resolve():reject(Error(command+' exit '+code)));});
const save=(path,data)=>writeFile(path,typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data,null,2)+'\n');
let release,browser;for(let i=0;!release;i++){try{release=await acquireCampaignLock('C41 full render images/native');}catch(error){if(i>=1800)throw error;if(i%60===0)console.log(error.message);await new Promise(r=>setTimeout(r,1000));}}
try{
await child(process.execPath,['scripts/rust/cargo.mjs','build','-p','flame-bench','--release']);
await save(root+'/machine.json',{at:new Date().toISOString(),platform:os.platform(),release:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model,memory:os.totalmem(),load:os.loadavg(),node:process.version,binarySha256:createHash('sha256').update(await readFile(binary)).digest('hex'),three:JSON.parse(await readFile('node_modules/three/package.json')).version,lock:47391,sharedMachine:true});
for(const mode of ['images','native','post'])if(process.argv.includes('--'+mode)){
 await mkdir(root+'/'+mode,{recursive:true});await save(root+'/'+mode+'/machine.json',await readFile(root+'/machine.json'));
}
const recipes=(process.env.C41_RECIPES??'bois,bougie,torche,brasier,lance,fumee').split(',');
if(process.argv.includes('--images')){
 const {chromium}=await import('playwright');browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--disable-background-timer-throttling','--disable-renderer-backgrounding','--window-size=1280,1000']});
 await save(root+'/browser.json',{chrome:browser.version(),viewport:[1280,900],dpr:1,base:'http://127.0.0.1:5341',holdFrames:32,simulationTime:8,scene:'constant linearized 0x0b0b0e; analytic solid mask retained'});
 const summary=[];
 for(const recipe of recipes){const dir=root+'/images/'+recipe;await mkdir(dir,{recursive:true});
  const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto('http://127.0.0.1:5341/c41.html?recipe='+recipe);await page.bringToFront();await page.waitForFunction(()=>window.__C41__||window.__C41_ERRORS__?.length,{}, {timeout:180000});
  const init=await page.evaluate(()=>({info:window.__C41__?.info,errors:window.__C41_ERRORS__}));if(!init.info||init.errors.length)throw Error(JSON.stringify(init));
  console.log(recipe+': TS snapshot at 8s');const result=await page.evaluate(()=>window.__C41__.snapshot());
  await save(dir+'/tsl.png',Buffer.from(result.image.split(',')[1],'base64'));await save(dir+'/scalars.rgba16',Buffer.from(result.scalars,'base64'));
  for(const key of ['raw','resolved','bloom'])await save(dir+'/tsl-'+key+'.rgba16',Buffer.from(result[key],'base64'));
  await save(dir+'/tsl-config.json',{...init.info,hidden:result.hidden,errors:[...errors,...result.errors],simulationTime:result.simulationTime,holdFrames:result.holdFrames});
  if(result.hidden||errors.length||result.errors.length)throw Error('Invalid visible/error-free capture '+recipe);
  await page.evaluate(()=>window.__C41__.dispose());await context.close();
  await child(binary,['--recipe',recipe,'--tier','M','--restore-fields',dir+'/scalars.rgba16','--out',dir]);
  await child(rustTarget+'/release/image-diff',[dir+'/tsl.png',dir+'/rust.png',dir+'/diff.json']);const diff=JSON.parse(await readFile(dir+'/diff.json'));summary.push({recipe,...diff});await save(root+'/images/summary.json',summary);
 }
 await browser.close();browser=undefined;
}
if(process.argv.includes('--native')){
 const median=a=>{const s=a.toSorted((a,b)=>a-b);return(s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2;};
 const union=ranges=>{let end=0n,total=0n;for(const[a,b]of ranges.toSorted((a,b)=>a[0]<b[0]?-1:1)){if(a===0n||b<a)throw Error('Invalid timestamp');if(b>end){total+=b-(a>end?a:end);end=b;}}return Number(total);};
 const rows=[];for(const recipe of recipes){const dir=root+'/native/'+recipe;
  await child(binary,['--recipe',recipe,'--tier','M','--warmup','120','--frames','600','--single-in-flight','--no-image','--out',dir]);const data=JSON.parse(await readFile(dir+'/measurements.json'));let previousEnd=0n,overlaps=0;
  const grouped=Array.from({length:data.frames},(_,f)=>{const ranges=data.sections.map((_,s)=>data.ticks.slice(f*data.timestampStride+s*2,f*data.timestampStride+s*2+2).map(BigInt));const start=ranges.reduce((v,r)=>r[0]<v?r[0]:v,ranges[0][0]),end=ranges.reduce((v,r)=>r[1]>v?r[1]:v,0n);if(start<previousEnd)overlaps++;previousEnd=end;return [ranges.slice(0,1),ranges.slice(1,4),ranges.slice(4,5),ranges.slice(5,6),ranges.slice(6,18),ranges.slice(18),ranges].map(r=>union(r)*data.timestampPeriodNs/1e6);});
  if(overlaps)throw Error('Inter-frame overlaps: '+overlaps);const summary={recipe,sections:['simulation','light-with-occupancy','raymarch','temporal','bloom-union','composite','total-union'],medianMs:[0,1,2,3,4,5,6].map(i=>median(grouped.map(r=>r[i]))),rawSections:data.sections,rawSectionMedianMs:data.sections.map((_,i)=>median(data.rowsMs.map(r=>r[i]))),p95TotalMs:grouped.map(r=>r[6]).toSorted((a,b)=>a-b)[569],overlaps,warmup:120,frames:600};rows.push(summary);console.log(JSON.stringify(summary));await save(root+'/native/summary.json',{baselineBoisMs:8.932499,boisDeltaPercent:rows.find(r=>r.recipe==='bois')?(rows.find(r=>r.recipe==='bois').medianMs[6]/8.932499-1)*100:null,rows});
 }
}
if(process.argv.includes('--post')){
 const rows=[];
 for(const recipe of recipes){const dir=root+'/post/'+recipe;
  await child(binary,['--recipe',recipe,'--tier','M','--warmup','120','--frames','600','--profile-post','--out',dir]);
  const data=JSON.parse(await readFile(dir+'/post-costs.json'));
  rows.push({recipe,effects:data.effects.map(({effect,medianMs,p95Ms})=>({effect,medianMs,p95Ms}))});
  await save(root+'/post/summary.json',{method:'isolated warmed GPU passes, timestamp union, single submission in flight',rows});
 }
}
}catch(error){await save(root+'/campaign-failure.json',{at:new Date().toISOString(),error:String(error.stack??error)});throw error;}finally{await browser?.close();release();}
