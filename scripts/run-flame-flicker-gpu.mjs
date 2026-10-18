import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';
const mode=process.argv.includes('--shadow')?'shadow':'bake';
const out=resolve(process.env.FLAME_QA_OUTPUT??`artifacts/plan-codex-2026-10-16/2.6/${mode}`);await mkdir(out,{recursive:true});
const report={mode,errors:[],sharedMachine:true};let browser;
async function receive(value,prefix){if(!value||typeof value!=='object')return;for(const[key,item]of Object.entries(value)){
  if(typeof item==='string'&&['beforeImage','afterImage','archive','gzip'].includes(key)){
    const file=prefix+'-'+key+({archive:'.zip',gzip:'.raw.gz'}[key]??'.png'),bytes=Buffer.from(item,'base64');
    await writeFile(join(out,file),bytes);value[key]={file,bytes:bytes.length};
  }else if(item&&typeof item==='object')await receive(item,prefix+'-'+key);
}}
try{
  browser=await chromium.launch({channel:'chrome',headless:false});
  const page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});page.setDefaultTimeout(180000);
  page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,1800));});
  const quality=mode==='shadow'?'balanced':'safe';report.quality=quality;
  await page.goto(`http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=${quality}`);
  await page.waitForFunction(()=>window.flameCampaign,null,{timeout:120000});
  report.resultData=await page.evaluate(async mode=>{const c=window.flameCampaign;
    try{const probes=await import('/scripts/fixtures/flame-flicker-probes.mjs');
      return await (mode==='shadow'?probes.probeFlickerShadow(c):probes.probeFlickerBake(c));
    }finally{c.engine.dispose();await c.engine.waitForPendingGpuTiming(5000);c.runtime.device.destroy();}
  },mode);
  await receive(report.resultData,mode);assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({mode,result:report.result,failure:report.failure}));
