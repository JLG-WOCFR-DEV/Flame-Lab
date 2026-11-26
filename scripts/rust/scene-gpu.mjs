import { spawn } from 'node:child_process';
import { acquireCampaignLock } from '../refonte/flame-server-guard.mjs';
let release;
for(let n=0;!release;n++){try{release=await acquireCampaignLock('C42 scene GPU tests');}catch(e){if(n>=1800)throw e;if(n%30===0)console.log(e.message);await new Promise(r=>setTimeout(r,1000));}}
try{await new Promise((resolve,reject)=>{const p=spawn(process.execPath,['scripts/rust/scene-cargo.mjs','test','-p','flame-core','--test','scene_gpu','--locked','--','--ignored','--nocapture'],{stdio:'inherit',env:{...process.env,FLAME_GPU_LOCK_HELD:'1'}});p.once('error',reject);p.once('exit',c=>c===0?resolve():reject(Error(`Scene GPU: ${c}`)));});}finally{release();}
