// Feed both binaries to the same unchanged wasm-bindgen JS and exercise the real facade.
import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { tolerateLockProbes } from '../recipes/lock.mjs';
import { prepareRecipeCapture } from '../recipes/clock.mjs';
import { VIEWPORT,HIDE_UI,benchUrl } from '../recipes/config.mjs';
const root='artifacts/refonte/C138', port=Number(process.argv[2]);
assert.ok(Number.isInteger(port)&&port>=5200);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const binding=await readFile(join(root,'wasm-base/flame_wasm.js'));
assert.ok(binding.equals(await readFile('target/flame/wasm-pkg/flame_wasm.js')));
tolerateLockProbes();
let release,browser;
while(!release){
  try{release=await acquireCampaignLock('C138 façade wasm');}
  catch(e){if(!e.message.startsWith('Campagne GPU déjà active'))throw e;await new Promise(r=>setTimeout(r,5000));}
}
try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
  const result=[];
  for(const [arm,directory] of [['base',join(root,'wasm-base')],['candidate','target/flame/wasm-pkg']]){
    const binary=await readFile(join(directory,'flame_wasm_bg.wasm'));
    const page=await browser.newPage({viewport:VIEWPORT,deviceScaleFactor:1});
    try{
      let loaded=0;
      await page.route(/\/flame_wasm_bg\.wasm(?:\?|$)/,async route=>{
        const response=await route.fetch();
        if(response.headers()['content-type']?.includes('application/wasm')){loaded++;await route.fulfill({response,body:binary});}
        else await route.fulfill({response});
      });
      await page.goto(benchUrl(port,'bois','wasm'));
      await page.waitForFunction(()=>window.__FLAME_CORE__?.isRunning,{},{timeout:240000});
      await page.addStyleTag({content:HIDE_UI});
      await prepareRecipeCapture(page,'bois',null,1);
      const background=hash(await page.screenshot());
      await page.evaluate(()=>window.__RECIPES__.advance(0.5));
      const engine=await page.evaluate(()=>window.__FLAME_CORE__.engineId);
      assert.equal(engine,'wasm');assert.equal(loaded,1);
      result.push({arm,engine,binary:hash(binary),binding:hash(binding),background,image:hash(await page.screenshot())});
    }finally{await page.close();}
  }
  await writeFile(join(root,'wasm.json'),JSON.stringify(result,null,2)+'\n');
  for(const k of ['background','image'])assert.equal(result[0][k],result[1][k],k);
  console.log(result);
}finally{await browser?.close();release();}
