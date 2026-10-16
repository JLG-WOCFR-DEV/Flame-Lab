import assert from'node:assert/strict';import{mkdir,writeFile}from'node:fs/promises';import{resolve,join}from'node:path';import{chromium}from'playwright';
const out=resolve(process.env.FLAME_QA_OUTPUT??'artifacts/plan-codex-2026-10-16/3.2/first-look');await mkdir(out,{recursive:true});const report={errors:[]};let browser;
try{browser=await chromium.launch({channel:'chrome',headless:false});const page=await browser.newPage({viewport:{width:1280,height:1125},deviceScaleFactor:1});
 page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,1800));});
 await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe');await page.waitForFunction(()=>window.flameCampaign,null,{timeout:120000});
 report.data=await page.evaluate(async input=>{const c=window.flameCampaign;try{return await(await import('/scripts/fixtures/candle-look-probes.mjs')).probeCandleLook(c,input.gain,input.options);}finally{c.engine.dispose();await c.engine.waitForPendingGpuTiming(5000);c.runtime.device.destroy();}},{gain:Number(process.env.FLAME_QA_RADIANCE_SCALE??1),options:JSON.parse(process.env.FLAME_QA_CANDLE_OPTIONS??'{}')});
 for(const capture of report.data.captures){const file=`candle-${capture.step}-proposed.png`;await writeFile(join(out,file),Buffer.from(capture.png,'base64'));capture.png=file;}
 await writeFile(join(out,'bougie-candidate.flame-scene'),Buffer.from(report.data.bundle,'base64'));report.data.bundle='bougie-candidate.flame-scene';assert.deepEqual(report.errors,[]);
 if(process.env.FLAME_QA_EXPECT_VISIBLE==='1')for(const c of report.data.captures){assert(c.proxy.yellowPixels>=20,'A yellow flame must be visible above the wick');assert(c.proxy.aspect>=1.5,'The visible core must be taller than it is wide');}
 report.result='PASS';
}catch(e){report.result='FAIL';report.failure=e.stack??String(e);process.exitCode=1;}finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}console.log(JSON.stringify({result:report.result,failure:report.failure}));
