/** First-party candle-rendered optical cursor. Explicit bake, never normal-frame readback. */
import assert from 'node:assert/strict';import{mkdir,readFile,writeFile}from'node:fs/promises';import{resolve,join}from'node:path';import{createHash}from'node:crypto';import{chromium}from'playwright';
const out=resolve('artifacts/plan-codex-2026-10-16/4.2/atlas'),publicDir=resolve('public/interaction-vfx');await mkdir(out,{recursive:true});await mkdir(publicDir,{recursive:true});
const report={method:'first-party-match-atlas-shoot-v1',errors:[]};let browser,page;
try{
 browser=await chromium.launch({channel:'chrome',headless:false});page=await browser.newPage({viewport:{width:320,height:400},deviceScaleFactor:1});page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,1500));});
 await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe');await page.waitForFunction(()=>window.flameCampaign,null,{timeout:120000});
 await page.locator('canvas').evaluate(canvas=>{canvas.style.width='256px';canvas.style.height='256px';});await page.waitForFunction(()=>window.flameCampaign.engine.canvas.width===256&&window.flameCampaign.engine.canvas.height===256);
 const result=await page.evaluate(async()=>{const c=window.flameCampaign;try{return await(await import('/scripts/fixtures/match-atlas-probes.mjs')).captureMatchAtlas(c);}finally{c.engine.dispose();await c.engine.waitForPendingGpuTiming(5000);c.runtime.device.destroy();}});
 const bytes=Buffer.from(result.atlas,'base64');delete result.atlas;assert(bytes.length<5*1024*1024);assert.equal(result.sidecar.frames.length,16);assert.deepEqual(result.sidecar.frameSize,[256,256]);assert.deepEqual(result.sidecar.atlasSize,[1024,1024]);assert.equal(result.sidecar.recipeControls.showEmitterMeshes,false);assert.equal(result.sidecar.recipeControls.showEmitterWireframe,false);
 result.sidecar.sha256=createHash('sha256').update(bytes).digest('hex');result.sidecar.sourceSha256={};for(const p of['src/workbench/candleRecipe.ts','src/volume/engine/volumeRenderOps.ts','scripts/fixtures/match-atlas-probes.mjs'])result.sidecar.sourceSha256[p]=createHash('sha256').update(await readFile(p)).digest('hex');
 await writeFile(join(out,'match-candle-v1.png'),bytes);await writeFile(join(out,'sidecar.json'),JSON.stringify(result.sidecar,null,2)+'\n');
 // Publish only the generated first-party cursor asset, not a Bougie library card.
 await writeFile(join(publicDir,'match-candle-v1.png'),bytes);await writeFile(join(publicDir,'match-candle-v1.json'),JSON.stringify(result.sidecar,null,2)+'\n');
 report.sidecar=result.sidecar;report.bytes=bytes.length;assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,bytes:report.bytes,failure:report.failure}));
