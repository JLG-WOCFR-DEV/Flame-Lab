import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import { acquireCampaignLock } from '../refonte/flame-server-guard.mjs';
import { rustTarget } from './paths.mjs';
const dir = 'artifacts/refonte/C43/native';
await mkdir(dir,{recursive:true});
let release;
while (!release) { try { release=await acquireCampaignLock('C43 composed native GPU'); } catch(e) { console.log(e.message); await new Promise(r=>setTimeout(r,5000)); } }
try {
  await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['scripts/rust/cargo.mjs','test','--release','-p','flame-core','--test','engine_scene','--','--ignored','--nocapture','--test-threads=1'],{
      stdio:'inherit',env:{...process.env,FLAME_GPU_LOCK_HELD:'1',FLAME_RUST_TARGET:rustTarget},
    }); child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(Error(`GPU exit ${code}`)));
  });
  const data=JSON.parse(await readFile(`${dir}/measurements.json`));
  const union = ranges => { let end=0n,total=0n; for(const [a,b] of ranges.toSorted((a,b)=>a[0]<b[0]?-1:1)) {
    if(a===0n||b<a)throw Error('Invalid timestamp'); if(b>end){total+=b-(a>end?a:end);end=b;}
  }return Number(total)*data.timestampPeriodNs/1e6; };
  let last=0n;
  const totals=Array.from({length:data.frames},(_,f)=>{
    const ranges=data.sections.map((_,s)=>data.ticks.slice(f*data.timestampStride+s*2,f*data.timestampStride+s*2+2).map(BigInt));
    ranges.push(data.sceneTicks.slice(f*2,f*2+2).map(BigInt));
    const start=ranges.reduce((v,r)=>r[0]<v?r[0]:v,ranges[0][0]);
    if(start<last)throw Error('Inter-frame overlap');last=ranges.reduce((v,r)=>r[1]>v?r[1]:v,0n);
    return union(ranges);
  }).toSorted((a,b)=>a-b);
  const median=(totals[299]+totals[300])/2;
  const result={at:new Date().toISOString(),cpu:os.cpus()[0]?.model,os:os.release(),sharedMachine:true,method:'union including scene, 120 warmup / 600 frames, one in flight',medianMs:median,p95Ms:totals[569],c41BaselineMs:9.078875,c41DeltaPercent:(median/9.078875-1)*100,s1BaselineMs:8.932499,s1DeltaPercent:(median/8.932499-1)*100};
  await writeFile(`${dir}/summary.json`,JSON.stringify(result,null,2));console.log(result);
} finally { release(); }
