import { spawn } from 'node:child_process';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { tolerateLockProbes } from '../recipes/lock.mjs';
tolerateLockProbes();
let release;
while (!release) {
  try { release = await acquireCampaignLock('C138 Metal hors fenêtre'); }
  catch (error) {
    if (!error.message.startsWith('Campagne GPU déjà active')) throw error;
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
}
try {
  const child=spawn('cargo',['+stable','test','--locked','-p','flame-core','--test','decor_light_gpu','--','--ignored','--nocapture','--test-threads=1'],
    {stdio:'inherit',env:{...process.env,CARGO_TARGET_DIR:'target/flame/native',FLAME_GPU_LOCK_HELD:'1'}});
  process.exitCode=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>resolve(code??1));});
} finally {release();}
