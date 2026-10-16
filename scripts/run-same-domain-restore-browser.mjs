import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {chromium} from 'playwright';
import {fingerprintRuntimeSource,sha256} from './build-provenance/identity.mjs';
const out=resolve('artifacts/look-domain-state-2026-10-13/same-domain-restore');await mkdir(out);
const source=(await fingerprintRuntimeSource(process.cwd())).value;
assert.equal(source,'15977361b8175ed883bd9abe226d0d4656bbe84ac284cd922d7fdeb5ff82adb7');
const report={method:'same-metric-cold-logical-restore-gpu-v1',sourceSha256:source,startedAt:new Date().toISOString(),
  protocolSha256:sha256(await readFile('scripts/run-same-domain-restore-browser.mjs')),errors:[],nativeBuildAttested:false,perFrameReadback:false};
let browser;
try{
  browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
  const page=await browser.newPage({viewport:{width:1280,height:900}});page.on('pageerror',e=>report.errors.push(e.message));
  await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe');await page.waitForFunction(()=>window.flameCampaign);
  report.observation=await page.evaluate(async()=>{
    const c=window.flameCampaign,e=c.engine,{syncFloorStainRgba}=await import('/src/interactions/floorStainModel.ts');
    const frames=n=>new Promise(resolve=>{const tick=()=>--n?requestAnimationFrame(tick):resolve();requestAnimationFrame(tick);});
    e.start(()=>c.controls,()=>{});await frames(8);
    c.seed(e.pressureA,[.625,.25,.125,0]);c.seed(e.pressureB,[.3125,.125,.0625,0]);c.seed(e.curlNoise,[.125,.25,.375,1]);
    e.floorStain.water[17]=.25;e.floorStain.fuel[18]=.5;e.floorStain.heat[19]=.125;e.floorStain.heatScratch[20]=.0625;
    e.floorStain.dirty=true;syncFloorStainRgba(e.floorStain);e.floorStainTexture.needsUpdate=true;
    const encode=a=>{const b=new Uint8Array(a.buffer,a.byteOffset,a.byteLength);let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(s);};
    const observe=async()=>{const fields={},floor={};for(const k of ['pressureA','pressureB','curlNoise'])fields[k]=encode(await c.read(e[k]));for(const k of ['water','fuel','heat','heatScratch','rgba'])floor[k]=encode(e.floorStain[k]);return{fields,floor,time:e.simulationTime,metric:e.domainMetricKey,pressureDirty:e.domainPressureDirty,curlDirty:e.curlNoiseDirty};};
    const before=await observe(),snapshot=await e.exportSceneSessionSnapshot({includeFields:false});
    await e.restoreSceneSessionSnapshot(snapshot,{restoreFields:false,announce:false});await frames(8);await c.runtime.device.queue.onSubmittedWorkDone();
    const after=await observe();await e.renderer.setAnimationLoop(null);e.dispose();c.runtime.device.destroy();
    return{before,after,grid:c.grid,environment:c.runtime.capabilities,errors:[...c.errors],disposed:e.disposed,deviceDestroyed:true};
  });
  const x=report.observation;assert.equal(x.environment.adapterIsFallback,false);assert.deepEqual(x.errors,[]);
  for(const phase of ['before','after'])for(const group of ['fields','floor'])for(const[k,v]of Object.entries(x[phase][group])){
    const raw=Buffer.from(v,'base64'),file=phase+'-'+group+'-'+k+'.raw.gz',compressed=gzipSync(raw);await writeFile(join(out,file),compressed);
    x[phase][group][k]={file,bytes:raw.length,sha256:sha256(raw),gzipSha256:sha256(compressed)};
    if(group==='fields'&&k.startsWith('pressure'))assert.equal(raw.every(v=>v===0),phase==='after');
    if(group==='floor'&&k==='heatScratch'&&phase==='after')assert(raw.every(v=>v===0));
  }
  for(const k of ['water','fuel','heat','rgba'])assert.equal(x.before.floor[k].sha256,x.after.floor[k].sha256);
  assert.equal(x.before.fields.curlNoise.sha256,x.after.fields.curlNoise.sha256);assert.equal(x.before.metric,x.after.metric);assert.equal(x.before.time,x.after.time);
  assert.equal(x.after.pressureDirty,false);assert.equal(x.after.curlDirty,false);assert.equal(x.disposed,true);
}catch(error){report.errors.push(error.stack||error.message);}
finally{await browser?.close();assert.equal((await fingerprintRuntimeSource(process.cwd())).value,source);report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass';await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({status:report.status,errors:report.errors}));if(report.errors.length)process.exitCode=1;
