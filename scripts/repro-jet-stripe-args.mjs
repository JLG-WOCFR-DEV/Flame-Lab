import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
const mode=process.argv[2];if(!['bad','explicit'].includes(mode))throw Error('Expected bad/explicit');
const browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
const page=await browser.newPage(),errors=[];page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('pageerror',e=>errors.push(e.message));
let cleanup;
try{await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe&small=1');await page.waitForFunction(()=>window.flameCampaign);
 await page.evaluate(async mode=>{const m=await import('/scripts/fixtures/jet-stripe-args-repro.mjs');await m.reproduceStripeArguments(window.flameCampaign,mode);},mode);
}catch(e){errors.push(e.message);}finally{
 cleanup=await page.evaluate(async()=>{const c=window.flameCampaign;c.engine.dispose();await c.engine.waitForPendingGpuTiming(5000);c.runtime.device.destroy();return{disposed:c.engine.disposed,timestampDrained:!c.engine.gpuTimingResolvePromise};}).catch(e=>({error:e.message}));await browser.close();
}
const expected=errors.some(e=>e.includes("Cannot read properties of undefined (reading 'x')")&&e.includes('volumeRenderOps.ts:304'));
const report={method:'real-material-single-frame-tsl-argument-repro-v2',mode,errors,cleanup,status:errors.length?(expected?'red-expected-tsl-argument':'unexpected-error'):'green',productionModified:false};
const out='artifacts/jet-stripe-diagnostic-2026-10-14/operations';await mkdir(out,{recursive:true});await writeFile(out+'/argument-'+mode+'.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));if(errors.length)process.exitCode=expected?1:2;
