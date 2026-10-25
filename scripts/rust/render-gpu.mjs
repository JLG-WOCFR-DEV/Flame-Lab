/** C41 GPU work, under the shared campaign lock; callers never bypass it. */
import {spawn} from 'node:child_process';
import {acquireCampaignLock} from '../refonte/flame-server-guard.mjs';
const run=args=>new Promise((resolve,reject)=>{const p=spawn(process.execPath,['scripts/rust/cargo.mjs',...args],{stdio:'inherit',env:{...process.env,FLAME_GPU_LOCK_HELD:'1'}});p.once('error',reject);p.once('exit',code=>code===0?resolve():reject(Error('GPU child exit '+code)));});
let release;for(let i=0;!release;i++){try{release=await acquireCampaignLock('C41 render GPU');}catch(error){if(i>=1800)throw error;if(i%60===0)console.log(error.message);await new Promise(r=>setTimeout(r,1000));}}
try{await run(['test','-p','flame-core','--test','render_gpu','--','--ignored','--nocapture']);}finally{release();}
