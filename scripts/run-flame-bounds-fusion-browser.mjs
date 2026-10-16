#!/usr/bin/env node
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { chromium } from 'playwright';
import { canonicalJson,fingerprintRuntimeSource,sha256 } from './build-provenance/identity.mjs';
import { FLAME_BOUNDS_FUSION_CAMPAIGN,FLAME_BOUNDS_FUSION_THRESHOLDS,evaluateBoundsFusionReport } from './lib/flame-bounds-fusion-report.mjs';
const root=resolve(import.meta.dirname,'..');
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i<0?fallback:process.argv[i+1];};
const base=new URL(arg('url','http://127.0.0.1:5199'));
if(!['localhost','127.0.0.1'].includes(base.hostname))throw new Error('local server required');
const out=resolve(arg('out','output/playwright/flame-bounds-fusion/'+new Date().toISOString().replaceAll(':','-')));
const paths=['scripts/run-flame-bounds-fusion-browser.mjs','scripts/lib/flame-bounds-fusion-report.mjs','scripts/fixtures/flame-field-gpu.html','scripts/fixtures/flame-bounds-fusion-probes.mjs','scripts/fixtures/flame-shape-campaign.mjs'];
async function fingerprint(){const runtime=await fingerprintRuntimeSource(root),files=[];for(const path of paths)files.push({path,sha256:sha256(await readFile(join(root,path)))});return {value:sha256(canonicalJson({runtime,files})),runtime,files};}
await mkdir(out,{recursive:true});
const report={schemaVersion:1,method:FLAME_BOUNDS_FUSION_CAMPAIGN,thresholds:FLAME_BOUNDS_FUSION_THRESHOLDS,startedAt:new Date().toISOString(),sourceBefore:await fingerprint(),sourceAfter:null,phases:[],errors:[],
  interpretation:{timing:'CPU encoding plus queue completion wall time of dye advection and flame transport, with all bounds preparation',fullFramePerformanceMeasured:false,perFrameReadback:false,windowsNvidiaGateSatisfied:false,defaultsChanged:false}};
let browser,context;
const phases=[['coverage-edge','?edge=1','probes'],['coverage-safe','?quality=safe','probes'],['shapes-safe','?quality=safe','shapes'],['shapes-balanced','?quality=balanced','shapes'],['cost-safe','?quality=safe','cost']];
try {
  browser=await chromium.launch({channel:'chrome',headless:process.argv.includes('--headless'),args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
  report.browser={version:browser.version(),headless:process.argv.includes('--headless')};
  for(const [name,query,action] of phases) {
    if(arg('phase','all')!=='all'&&arg('phase','all')!==name)continue;
    console.log('[r4a] '+name);context=await browser.newContext({viewport:{width:1280,height:800}});const page=await context.newPage();
    const phase={name,errors:[],console:[],cleanup:null,navigations:[],reloads:[]};report.phases.push(phase);
    page.on('pageerror',e=>phase.errors.push(e.message));page.on('crash',()=>phase.errors.push('crash'));
    page.on('framenavigated',frame=>{if(frame===page.mainFrame())phase.navigations.push(frame.url());});
    page.on('websocket',socket=>socket.on('framereceived',event=>{if(String(event.payload).includes('full-reload'))phase.reloads.push(String(event.payload));}));
    page.on('console',m=>{if(phase.console.length<80)phase.console.push({type:m.type(),text:m.text().slice(0,900)});if(m.type()==='error')phase.errors.push(m.text().slice(0,900));});
    try {
      await page.goto(new URL('scripts/fixtures/flame-field-gpu.html'+query,base).href,{waitUntil:'domcontentloaded',timeout:60000});
      await page.waitForFunction(()=>Boolean(window.flameCampaign),null,{timeout:90000});
      phase.environment=await page.evaluate(()=>({userAgent:navigator.userAgent,capabilities:window.flameCampaign.runtime.capabilities}));
      if(phase.environment.capabilities.adapterIsFallback!==false)throw new Error('adapter unconfirmed');
      phase.report=await page.evaluate(async action=>await window.flameBoundsFusion[action](),action);
      phase.errors.push(...await page.evaluate(()=>window.flameCampaign.errors));
      if(phase.reloads.length||phase.navigations.length!==1)throw new Error('fixture reloaded');
      if(phase.report.cases?.[0]?.states)for(const c of phase.report.cases)for(const s of c.states){const png=Buffer.from(s.canvas.split(',')[1],'base64');const file=name+'-'+c.kind+'-'+c.scheme+'-'+s.routing+'.png';await writeFile(join(out,file),png);s.image={file,sha256:sha256(png),bytes:png.length};delete s.canvas;}
    } finally {
      try {phase.cleanup=await page.evaluate(async()=>{const c=window.flameCampaign;if(!c)throw new Error('no initialized engine');c.engine.setFlameBoundsFusion(false);const rollback=c.engine.setFlameOptions({enabled:false,activeBox:false});await c.runtime.device.queue.onSubmittedWorkDone();c.engine.dispose();c.runtime.device.destroy();return {disposed:c.engine.disposed===true,rollback:rollback.enabled===false&&rollback.activeBox===false};});}
      catch(e){phase.errors.push('cleanup: '+e.message);}
      await context.close();context=null;await writeFile(join(out,name+'.json'),JSON.stringify(phase,null,2)+'\n');
    }
    if(phase.errors.length)throw new Error('phase failed: '+name);
  }
} catch(e){report.errors.push(e.message);}
finally {
  if(context)await context.close();if(browser)await browser.close();report.sourceAfter=await fingerprint();report.completedAt=new Date().toISOString();report.outcome=evaluateBoundsFusionReport(report);
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
console.log('[r4a] '+JSON.stringify(report.outcome));console.log('[r4a] '+join(out,'report.json'));
process.exitCode=report.outcome.status==='pass'?0:report.outcome.status==='no-go'?2:1;
