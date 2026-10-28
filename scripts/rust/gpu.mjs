/** Native GPU work uses the same exclusive 47391 lock inside each executable.
 * No browser/server, no capture; all readbacks happen at explicit bench boundaries.
 */
import { spawn } from 'node:child_process';
import { acquireCampaignLock } from '../refonte/flame-server-guard.mjs';
import { rustTarget } from './paths.mjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
const child = (command,args) => new Promise((resolve,reject) => {
  const processChild=spawn(command,args,{stdio:'inherit',env:{...process.env,FLAME_GPU_LOCK_HELD:'1'}});
  processChild.once('error',reject);processChild.once('exit',code=>code===0?resolve():reject(new Error(`GPU child exited ${code}`)));
});
const run = args => child(process.execPath,['scripts/rust/cargo.mjs',...args]);
// Acquire before compiling so a second campaign cannot start during the build.
let release;
for(let attempt=0;!release;attempt++) {
  try { release=await acquireCampaignLock('C41 Rust parity/native'); }
  catch(error) { if(attempt>=1800)throw error;if(attempt%60===0)console.log(error.message);await new Promise(resolve=>setTimeout(resolve,1000)); }
}
try {
if (!process.argv.includes('--bench')) {
  // C40's unchanged test still names its historical output. Preserve that proof
  // byte-for-byte and archive this run in C41 without modifying solver tests.
  const historical='artifacts/refonte/C40/gpu-parity.json';
  const previous=existsSync(historical)?readFileSync(historical):null;
  try {
    await run(['test','-p','flame-core','--test','gpu_parity','--release','--locked','--','--ignored','--nocapture']);
    mkdirSync('artifacts/refonte/C41',{recursive:true});
    writeFileSync('artifacts/refonte/C41/simulation-gpu-parity.json',readFileSync(historical));
  } finally {
    if(previous)writeFileSync(historical,previous);else if(existsSync(historical))unlinkSync(historical);
  }
}
if (process.argv.includes('--bench') || process.argv.includes('--all')) {
  await run(['build','-p','flame-bench','--release','--locked']);
  const root='artifacts/refonte/C41/regression-native';mkdirSync(root,{recursive:true});
  const binary=`${rustTarget}/release/flame-bench`;
  const machine={at:new Date().toISOString(),platform:os.platform(),release:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model,memory:os.totalmem(),load:os.loadavg(),binarySha256:createHash('sha256').update(readFileSync(binary)).digest('hex'),node:process.version};
  writeFileSync(`${root}/machine.json`,JSON.stringify(machine,null,2)+'\n');
  const rows=[];
  const median=a=>{const s=a.toSorted((a,b)=>a-b);return (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2;};
  const union=ranges=>{let end=0n,total=0n;for(const[a,b]of ranges.toSorted((a,b)=>a[0]<b[0]?-1:1)){if(a===0n||b<a)throw new Error('Timestamp invalide');if(b>end){total+=b-(a>end?a:end);end=b;}}return Number(total);};
  for(const recipe of ['bois','bougie','torche','brasier','lance','fumee']) {
    const args=['--recipe',recipe,'--tier','M','--warmup','120','--frames','600','--single-in-flight','--no-image','--out',`${root}/${recipe}`];
    await child(binary,args);
    const data=JSON.parse(readFileSync(`${root}/${recipe}/measurements.json`,'utf8'));
    let overlaps=0,previousEnd=0n;
    const grouped=Array.from({length:data.frames},(_,f)=>{
      const ranges=Array.from({length:data.sections.length},(_,s)=>data.ticks.slice(f*(data.timestampStride??32)+s*2,f*(data.timestampStride??32)+s*2+2).map(BigInt));
      const start=ranges.reduce((v,r)=>r[0]<v?r[0]:v,ranges[0][0]),end=ranges.reduce((v,r)=>r[1]>v?r[1]:v,0n);
      if(start<previousEnd)overlaps++;previousEnd=end;
      return [ranges.slice(0,1),ranges.slice(1,4),ranges.slice(4),ranges].map(r=>union(r)*data.timestampPeriodNs/1e6);
    });
    if(overlaps)throw new Error(`${recipe}: chevauchement inter-images ${overlaps}`);
    const summary={recipe,tier:'M',dims:data.grid.dims,dispatches:data.dispatchesPerStep,sections:data.sections,sectionMediansMs:data.sections.map((_,i)=>median(data.rowsMs.map(r=>r[i]))),groupedSections:['simulation','light','render','total-union'],medianMs:[0,1,2,3].map(i=>median(grouped.map(r=>r[i]))),p95TotalMs:grouped.map(r=>r[3]).toSorted((a,b)=>a-b)[Math.ceil(data.frames*.95)-1],overlaps,warmup:data.warmup,frames:data.frames};
    rows.push(summary);console.log(JSON.stringify(summary));
    const boisDeltaPercent=(rows[0].medianMs[3]/8.932499-1)*100;
    writeFileSync(`${root}/summary.json`,JSON.stringify({schema:1,baselineBoisMs:8.932499,boisDeltaPercent,withinThreePercent:Math.abs(boisDeltaPercent)<=3,rows},null,2)+'\n');
  }
  if(Math.abs((rows[0].medianMs[3]/8.932499-1)*100)>3)throw new Error('Bois M hors du garde-fou ±3 % S1 ; consulter native/summary.json.');
}

} finally {release();}
