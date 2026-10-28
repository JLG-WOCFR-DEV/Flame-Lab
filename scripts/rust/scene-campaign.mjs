/** Serial, visible TS references and native scene-only timings under port 47391. */
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import os from 'node:os';
import { acquireCampaignLock } from '../refonte/flame-server-guard.mjs';
import { sceneTarget } from './paths.mjs';
const root='artifacts/refonte/C42',url=process.env.SCENE_URL??'http://127.0.0.1:5342';
let release;
for(let attempt=0;!release;attempt++){try{release=await acquireCampaignLock('C42 scene parity');}catch(e){if(attempt>=1800)throw e;if(attempt%30===0)console.log(e.message);await new Promise(r=>setTimeout(r,1000));}}
const child=(bin,args)=>new Promise((resolve,reject)=>{const p=spawn(bin,args,{stdio:'inherit',env:{...process.env,FLAME_GPU_LOCK_HELD:'1'}});p.once('error',reject);p.once('exit',code=>code===0?resolve():reject(Error(`${bin}: ${code}`)));});
let browser;
try {
  await mkdir(root,{recursive:true});
  const cases=['bougie','bois','torche','brasier','lance','fumee'].map(recipe=>({recipe,name:recipe})).concat([{recipe:'bois',decor:'piece',name:'piece-gltf'},{recipe:'bougie',decor:'bougie',name:'bougie-gltf'}]);
  if(!process.argv.includes('--web-only')) {
    await child(process.execPath,['scripts/rust/scene-cargo.mjs','build','-p','flame-bench','--bin','scene-bench','--release','--locked']);
    for(const c of cases)await child(`${sceneTarget}/release/scene-bench`,['--recipe',c.recipe,'--out',`${root}/native/${c.name}`,...(c.decor?['--gltf',c.decor]:[])]);
  }
  if(!process.argv.includes('--native-only')) {
    browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
    const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});const page=await context.newPage();const errors=[];
    page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    const metadata=[];
    for(const c of cases) {
      const start=errors.length;await page.goto(`${url}/scene.html?preset=${c.recipe}${c.decor?`&gltf=${c.decor}`:''}`);await page.bringToFront();
      await page.waitForFunction(()=>window.__C42__?.ready,{},{timeout:120000});
      const data=await page.evaluate(async()=>({png:await window.__C42__.capture(),three:window.__C42__.three,camera:window.__C42__.camera,fire:window.__C42__.fire,visible:!document.hidden}));
      if(errors.length>start)throw Error(errors.slice(start).join('\n'));if(!data.visible)throw Error('C42 hidden capture');
      await mkdir(`${root}/ts/${c.name}`,{recursive:true});await writeFile(`${root}/ts/${c.name}/scene.png`,Buffer.from(data.png.split(',')[1],'base64'));
      delete data.png;metadata.push({...c,...data});await page.evaluate(()=>window.__C42__.dispose());
    }
    await writeFile(`${root}/ts/reference.json`,JSON.stringify({schema:1,browser:browser.version(),metadata,errors},null,2)+'\n');
  }
  await writeFile(`${root}/machine.json`,JSON.stringify({at:new Date().toISOString(),cpu:os.cpus()[0]?.model,platform:os.platform(),release:os.release(),arch:os.arch(),memory:os.totalmem(),node:process.version,sharedMachine:true},null,2)+'\n');
}finally{await browser?.close();release();}
