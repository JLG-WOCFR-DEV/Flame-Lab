/** Phase-2 guard: unchanged Bois M full S1 renderer, one image in flight. */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { acquireCampaignLock } from '../refonte/flame-server-guard.mjs';
import { sceneTarget } from './paths.mjs';
let release;
for(let n=0;!release;n++){try{release=await acquireCampaignLock('C42 Bois M guard');}catch(e){if(n>=1800)throw e;if(n%30===0)console.log(e.message);await new Promise(r=>setTimeout(r,1000));}}
const child=(bin,args)=>new Promise((resolve,reject)=>{const p=spawn(bin,args,{stdio:'inherit',env:{...process.env,FLAME_GPU_LOCK_HELD:'1'}});p.once('error',reject);p.once('exit',c=>c===0?resolve():reject(Error(`Guard ${c}`)));});
try{
 await child(process.execPath,['scripts/rust/scene-cargo.mjs','build','-p','flame-bench','--bin','flame-bench','--release','--locked']);
 await child(`${sceneTarget}/release/flame-bench`,['--recipe','bois','--tier','M','--warmup','120','--frames','600','--single-in-flight','--no-image','--out','artifacts/refonte/C42/guard']);
 const d=JSON.parse(readFileSync('artifacts/refonte/C42/guard/measurements.json'));
 const totals=Array.from({length:d.frames},(_,f)=>{const ranges=Array.from({length:6},(_,s)=>d.ticks.slice(f*32+s*2,f*32+s*2+2).map(BigInt)).sort((a,b)=>a[0]<b[0]?-1:1);let end=0n,total=0n;
  for(const[a,b]of ranges){if(a===0n||b<a)throw Error('Timestamp invalide');if(b>end){total+=b-(a>end?a:end);end=b;}}return Number(total)*d.timestampPeriodNs/1e6;
 }).sort((a,b)=>a-b);
 const medianMs=(totals[299]+totals[300])/2,baselineMs=8.932499,deltaPercent=(medianMs/baselineMs-1)*100;
 const report={schema:1,baselineMs,medianMs,deltaPercent,withinUpperThreePercent:medianMs<=baselineMs*1.03,sceneConnected:false};
 writeFileSync('artifacts/refonte/C42/guard/summary.json',JSON.stringify(report,null,2)+'\n');console.log(report);
 if(!report.withinUpperThreePercent)process.exitCode=1;
}finally{release();}
