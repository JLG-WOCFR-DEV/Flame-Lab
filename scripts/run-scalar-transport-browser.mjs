import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {chromium} from 'playwright';
import {sha256,canonicalJson,fingerprintRuntimeSource} from './build-provenance/identity.mjs';
const root=process.cwd(),base=resolve('artifacts/scalar-transport-diagnostic-2026-10-13'),out=join(base,'campaign-r1');await mkdir(out,{recursive:false});
const fixtureFiles=(await readdir(join(root,'scripts/fixtures'))).filter(p=>/\.(mjs|html)$/.test(p)).sort().map(p=>'scripts/fixtures/'+p);
const protocolPaths=['scripts/run-scalar-transport-browser.mjs','scripts/reference/scalar-transport-oracle.mjs',...fixtureFiles];
async function fingerprint(){const runtime=await fingerprintRuntimeSource(root),files=[];for(const path of protocolPaths)files.push({path,sha256:sha256(await readFile(path))});return {runtime,files,value:sha256(canonicalJson({runtime,files}))};}
const report={method:'existing-scalar-passes-grid-unit-constant-flow-v1',startedAt:new Date().toISOString(),sourceBefore:await fingerprint(),cases:[],restorations:[],cleanup:[],errors:[],warnings:[],scope:{nativeUi:false,physicalQualification:false,wholeGpuState:false,performanceBaseline:false,normalSpeedVisualApproval:false,runtimeModified:false,windowsNvidia:false}};
assert.equal(report.sourceBefore.runtime.value,'633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f');
let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});report.browser=browser.version();
 for(const quality of ['safe','balanced']){
  const context=await browser.newContext({viewport:{width:1000,height:800}}),page=await context.newPage();
  page.setDefaultTimeout(180000);page.on('pageerror',e=>report.errors.push(e.stack||e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());if(m.type()==='warning')report.warnings.push(m.text());});
  try{
   await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality='+quality);await page.waitForFunction(()=>window.flameCampaign,null,{timeout:90000});
   const env=await page.evaluate(()=>window.flameCampaign.runtime.capabilities);assert.equal(env.adapterIsFallback,false);report.environment??=env;
   await page.evaluate(async()=>window.scalarStudy=await import('/scripts/fixtures/scalar-transport-probes.mjs'));
   const prepared=await page.evaluate(()=>window.scalarStudy.prepareScalarTransport(window.flameCampaign));report.prepared??=[];report.prepared.push(prepared);
   for(const axis of [0,1,2])for(const courant of [0,.25,.5,1])for(const scheme of ['semi-lagrangian','maccormack']){
    console.log('[scalar-transport]',quality,axis,courant,scheme);const result=await page.evaluate(p=>window.scalarStudy.scalarTransportCase(window.flameCampaign,p),{axis,courant,scheme});
    const key=quality+'-'+axis+'-'+courant+'-'+scheme;
    for(const s of result.snapshots)for(const [field,values] of Object.entries(s.fields)){const bytes=Buffer.from(values.data,'base64');assert.equal(bytes.length,values.gzipBytes);assert.equal(sha256(bytes),values.gzipSha256);const file=key+'-'+s.step+'-'+field+'.f32.gz';await writeFile(join(out,file),bytes);delete values.data;values.file=file;}
    report.cases.push({quality,...result});await writeFile(join(out,'progress.json'),JSON.stringify({...report,status:'running'},null,2)+'\n');
   }
  }finally{
   report.restorations.push(await page.evaluate(()=>window.flameCampaign?.scalarTransport?window.scalarStudy.restoreScalarTransport(window.flameCampaign):null).catch(e=>({error:e.stack||e.message})));
   report.cleanup.push(await page.evaluate(()=>{const c=window.flameCampaign;c.engine.dispose();c.runtime.device.destroy();return {disposed:c.engine.disposed,deviceDestroyed:true};}).catch(e=>({error:e.message})));await context.close();
  }
 }
}catch(e){report.errors.push(e.stack||String(e));}
finally{await browser?.close();report.sourceAfter=await fingerprint();if(report.sourceAfter.value!==report.sourceBefore.value)report.errors.push('Source or protocol changed');if(report.restorations.some(r=>r?.error))report.errors.push('Restoration failed');report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass-scoped-operator-receipts-review-pending';await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log('[scalar-transport]',report.status,report.cases.length,report.errors);if(report.errors.length)process.exitCode=1;
