import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { acquireCampaignLock } from '../refonte/flame-server-guard.mjs';
const run=(script,engine,out)=>new Promise((resolve,reject)=>{
  const child=spawn('npm',['run',script],{stdio:'inherit',env:{...process.env,
    APP_URL:'http://127.0.0.1:5343/',APP_ARTIFACT_DIR:out,C43_ENGINE:engine,
    NODE_OPTIONS:[process.env.NODE_OPTIONS,'--import=./scripts/rust/engine-test-setup.mjs'].filter(Boolean).join(' '),
  }});child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(Error(`${script}/${engine} exit ${code}`)));
});
for(const engine of (process.env.C43_ENGINE?[process.env.C43_ENGINE]:['tsl','wasm'])) {
  for(const script of ['app:browser','app:studio','app:a11y']) {
    const out=`artifacts/refonte/C43/app/${engine}/${script.slice(4)}`;await mkdir(out,{recursive:true});
    // a11y already owns acquireCampaignLock internally; never nest the lock.
    let release;
    if(script!=='app:a11y')while(!release){try{release=await acquireCampaignLock(`C43 ${script}/${engine}`);}catch(e){console.log(e.message);await new Promise(r=>setTimeout(r,5000));}}
    try{await run(script,engine,out);}finally{release?.();}
  }
}
