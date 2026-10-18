import assert from 'node:assert/strict';import {mkdir,readFile,writeFile}from'node:fs/promises';import{resolve,join}from'node:path';import{chromium}from'playwright';
const out=resolve('artifacts/plan-codex-2026-10-16/4.1/references'),source=JSON.parse(await readFile('artifacts/plan-codex-2026-10-16/2.1/before/report.json','utf8'));
await mkdir(out,{recursive:true});const report={method:'fixed-reference-active-jet-v1',viewport:[1280,900],dpr:1,quality:'safe',scenes:[],errors:[]};let browser;
try{browser=await chromium.launch({channel:'chrome',headless:false});for(const scene of source.scenes)for(const enhanced of[false,true]){
 const page=await browser.newPage({viewport:{width:1280,height:1125},deviceScaleFactor:1});page.on('pageerror',e=>report.errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,1400));});
 await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe');await page.waitForFunction(()=>window.flameCampaign,null,{timeout:120000});
 const ref=scene.captures[0],input={url:'/artifacts/plan-codex-2026-10-16/2.1/before/'+ref.bundle,camera:ref.camera,enhanced};
 const captures=await page.evaluate(async input=>{const c=window.flameCampaign;try{return await(await import('/scripts/fixtures/flamethrower-reference-probes.mjs')).captureFlamethrowerReference(c,input);}finally{c.engine.dispose();await c.engine.waitForPendingGpuTiming(5000);c.runtime.device.destroy();}},input);
 for(const c of captures){assert([3,6].includes(c.time));const file=`${scene.scene}-${enhanced?'after':'before'}-${c.time}s.png`;await writeFile(join(out,file),Buffer.from(c.png,'base64'));delete c.png;c.file=file;}
 report.scenes.push({scene:scene.scene,enhanced,captures});await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');await page.close();
 }assert.deepEqual(report.errors,[]);report.result='PASS';}catch(e){report.result='FAIL';report.failure=e.stack??String(e);process.exitCode=1;}finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}console.log(JSON.stringify({result:report.result,failure:report.failure}));
