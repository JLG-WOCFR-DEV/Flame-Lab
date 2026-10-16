import assert from 'node:assert/strict';import {mkdir,readFile,writeFile} from 'node:fs/promises';import{resolve,join}from'node:path';import{chromium}from'playwright';import{execFileSync}from'node:child_process';
const root=resolve('artifacts/plan-codex-2026-10-16/3.1-ancrage'),variant=process.env.FLAME_QA_VARIANT??'local',out=join(root,variant);await mkdir(out,{recursive:true});
const report={variant,errors:[]};let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:false});const page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});
 page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,1800));});
 if(variant==='before'){
  const old=execFileSync('git',['show','8651432:src/volume/VolumeFireEngine.ts'],{encoding:'utf8'}).replace(/from (['"])(\.{1,2}\/[^'"]+)\1/g,(_,q,s)=>`from ${q}${new URL(s,'http://localhost/src/volume/VolumeFireEngine.ts').pathname}${q}`);
  await writeFile(join(root,'VolumeFireEngine-before.ts'),old);
  await page.route('**/scripts/fixtures/flame-field-gpu.html*',async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text()).replace("'/src/volume/VolumeFireEngine.ts'","'/artifacts/plan-codex-2026-10-16/3.1-ancrage/VolumeFireEngine-before.ts'")});});
 }
 await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe');await page.waitForFunction(()=>window.flameCampaign,null,{timeout:120000});
 report.data=await page.evaluate(async variant=>{const c=window.flameCampaign;try{const probe=await import('/scripts/fixtures/surface-seed-probes.mjs');if(variant==='bake')return {bake:await probe.probeWickBake(c)};return {numerical:await probe.probeSurfaceSeedShape(c),wick:await probe.probeWickFields(c,variant==='local')};}finally{c.engine.dispose();await c.engine.waitForPendingGpuTiming(5000);c.runtime.device.destroy();}},variant);
 async function receive(value,prefix='bake'){if(!value||typeof value!=='object')return;for(const[key,item]of Object.entries(value)){if(typeof item==='string'&&['beforeImage','afterImage','archive','gzip'].includes(key)){const file=prefix+'-'+key+({archive:'.zip',gzip:'.raw.gz'}[key]??'.png');const bytes=Buffer.from(item,'base64');await writeFile(join(out,file),bytes);value[key]={file,bytes:bytes.length};}else if(item&&typeof item==='object')await receive(item,prefix+'-'+key);}}
 await receive(report.data);assert.deepEqual(report.errors,[]);
 if(variant==='legacy'){const before=JSON.parse(await readFile(join(root,'before/report.json'),'utf8'));assert.deepEqual(report.data.wick.records.map(x=>x.hashes),before.data.wick.records.map(x=>x.hashes));report.legacyFieldsExact=true;}
 if(variant==='local'){
  const first=report.data.wick.records[0],w=report.data.wick,limit=w.source.center[1]-w.size[1]/w.grid[1];
  for(let y=0;y<w.grid[1];y++)if(w.bottom+(y+.5)*w.size[1]/w.grid[1]<limit)assert.equal(first.rows[y].maxTemperature,0,'no direct dose below the wick support');
  assert(first.rows.some(r=>r.maxTemperature>0));
 }
 report.result='PASS';
}catch(e){report.result='FAIL';report.failure=e.stack??String(e);process.exitCode=1;}finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}console.log(JSON.stringify({result:report.result,variant,failure:report.failure}));
