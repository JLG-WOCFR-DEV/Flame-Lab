#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {chromium} from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {canonicalJson,fingerprintRuntimeSource,sha256} from './build-provenance/identity.mjs';
import {GUIDED_KINDS,GUIDED_QUALITIES,GUIDED_CHECKPOINTS} from './lib/flame-guided-campaign.mjs';
import {RECIPE_CALIBRATION_METHOD,RECIPE_VARIANTS,RECIPE_LIMITS,recipeCandidateOptions,evaluateRecipeCandidate} from './lib/flame-recipe-calibration.mjs';
const GUIDED_METHOD=RECIPE_CALIBRATION_METHOD,GUIDED_VARIANTS=RECIPE_VARIANTS;
const root=process.cwd();
function arg(key,fallback){const i=process.argv.indexOf('--'+key);return i<0?fallback:process.argv[i+1];}
const base=new URL(arg('url','http://127.0.0.1:5199'));assert(['localhost','127.0.0.1','[::1]'].includes(base.hostname));
const out=resolve(arg('out','output/playwright/flame-recipe-calibration/'+new Date().toISOString().replaceAll(':','-')));
await mkdir(out,{recursive:true});
async function fingerprint(){
 const runtime=await fingerprintRuntimeSource(root),files=[];
 const paths=['scripts/run-flame-recipe-calibration-browser.mjs','scripts/lib/flame-recipe-calibration.mjs',
  ... (await readdir(join(root,'scripts/fixtures'))).filter(p=>p.startsWith('flame-')&&(p.endsWith('.mjs')||p.endsWith('.html'))).map(p=>'scripts/fixtures/'+p)];
 for(const path of paths)files.push({path,sha256:sha256(await readFile(join(root,path)))});
 return {value:sha256(canonicalJson({runtime,files})),runtime,files};
}
const report={method:GUIDED_METHOD,limits:RECIPE_LIMITS,startedAt:new Date().toISOString(),sourceBefore:await fingerprint(),cases:[],errors:[],
 interpretation:{developmentSourcesOnly:true,desktopBuildAttested:false,windowsNvidiaGateSatisfied:false,perFrameReadback:false,
 timing:'CPU encoding and GPU queue completion wall time; excludes capture/render; not GPU active time or app FPS',
 sourceCut:'emissionEnabled=false at six simulated seconds; not physical extinction',
 optics:'experimental lifetime optics, quadratic reconstruction and camera-forward depth disabled',
 rawFields:'decoded little-endian Float32, gzip; SHA-256 of uncompressed and compressed bytes',randomSeed:20261010}};
let browser,context;
try{
 browser=await chromium.launch({channel:'chrome',headless:process.argv.includes('--headless'),args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist','--disable-features=TranslateUI']});
 report.browser=browser.version();
 for(const quality of GUIDED_QUALITIES)for(const kind of GUIDED_KINDS){
  console.log('[guided]',quality,kind);
  context=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1});
  const page=await context.newPage(),item={kind,quality,records:[],errors:[]};report.cases.push(item);
  await page.addInitScript(()=>{window.setGuidedSeed=seed=>{let state=seed>>>0;Math.random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};};window.setGuidedSeed(20261010);});
  page.on('pageerror',e=>item.errors.push(e.message));page.on('crash',()=>item.errors.push('Renderer crash'));
  page.on('console',m=>{if(m.type()==='error')item.errors.push(m.text().slice(0,1200));});
  try{
   await page.goto(new URL('scripts/fixtures/flame-field-gpu.html?quality='+quality,base).href,{waitUntil:'domcontentloaded',timeout:60000});
   await page.waitForFunction(()=>!!window.flameCampaign,null,{timeout:90000});
   await page.evaluate(async()=>{window.guidedProbes=await import('/scripts/fixtures/flame-recipe-calibration-probes.mjs');await window.guidedProbes.saveGuidedSession(window.flameCampaign);});
   item.environment=await page.evaluate(()=>({userAgent:navigator.userAgent,capabilities:window.flameCampaign.runtime.capabilities,grid:window.flameCampaign.grid}));
   item.grid=item.environment.grid;assert.equal(item.environment.capabilities.adapterIsFallback,false);
   for(const variant of GUIDED_VARIANTS){
    await page.evaluate(async({kind,variant})=>{window.setGuidedSeed(20261010);await window.guidedProbes.prepareRecipeCalibration(window.flameCampaign,kind,variant);await window.guidedProbes.advanceGuided(window.flameCampaign,12);window.setGuidedSeed(20261010);await window.guidedProbes.prepareRecipeCalibration(window.flameCampaign,kind,variant);},{kind,variant});
    for(const step of GUIDED_CHECKPOINTS){
     console.log('[guided]',quality,kind,variant,step);
     const record=await page.evaluate(async step=>{await window.guidedProbes.advanceGuided(window.flameCampaign,step);return window.guidedProbes.captureGuided(window.flameCampaign);},step);
     const prefix=[quality,kind,variant,step].join('-');record.fields={};
     for(const field of ['dye','flame']){
      const bytes=Buffer.from(record.raw[field],'base64'),archive=gzipSync(bytes),file=prefix+'-'+field+'.f32.gz';
      assert.equal(bytes.length,item.grid.reduce((a,b)=>a*b,1)*4*(field==='dye'?4:1));
      await writeFile(join(out,file),archive);record.fields[field]={file,bytes:bytes.length,sha256:sha256(bytes),archiveBytes:archive.length,archiveSha256:sha256(archive)};
     }
     delete record.raw;
     const bytes=Buffer.from(record.png,'base64'),file=prefix+'.png';delete record.png;
     const {width,height,data}=utilsBundle.PNG.sync.read(bytes);await writeFile(join(out,file),bytes);
     let sum=0,nonblack=0,white=0;for(let i=0;i<data.length;i+=4){sum+=(data[i]+data[i+1]+data[i+2])/3;if(data[i]+data[i+1]+data[i+2]>15)nonblack++;if(data[i]>235&&data[i+1]>235&&data[i+2]>235)white++;}
     record.image={file,sha256:sha256(bytes),rgbaSha256:sha256(data),width,height,mean:sum/(width*height),nonblackFraction:nonblack/(width*height),whiteFraction:white/(width*height)};
     item.records.push(record);await writeFile(join(out,quality+'-'+kind+'.json'),JSON.stringify(item,null,2)+'\n');
     assert.equal(record.stats.invalid,0);if(item.errors.length)throw new Error(item.errors.join(';'));
    }
   }
   item.errors.push(...await page.evaluate(()=>window.flameCampaign.errors));
  }finally{
   try{item.cleanup=await page.evaluate(async()=>{
    const c=window.flameCampaign;if(!c)throw new Error('No fixture');
    let restoration;try{restoration=await window.guidedProbes.restoreGuidedSession(c);}
    finally{try{c.engine.dispose();}finally{c.runtime.device.destroy();}}
    return {restoration,disposed:c.engine.disposed===true,rollback:!c.engine.flameOptions.enabled};
   });}catch(e){item.errors.push('Cleanup: '+e.message);}
   await context.close();context=null;
   await writeFile(join(out,quality+'-'+kind+'.json'),JSON.stringify(item,null,2)+'\n');
  }
  if(item.errors.length)throw new Error('Failed '+quality+'/'+kind);
 }
}catch(e){report.errors.push(e.message);}
finally{
 try{if(context)await context.close();if(browser)await browser.close();}catch(e){report.errors.push(e.message);}
 report.sourceAfter=await fingerprint();report.completedAt=new Date().toISOString();report.outcome=evaluateCalibrationEvidence(report);
 if(report.outcome.status==='pass')report.decisions=report.cases.flatMap(item=>RECIPE_VARIANTS.filter(v=>v!=='off').map(v=>evaluateRecipeCandidate(item,v)));
 await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
console.log('[guided]',JSON.stringify(report.outcome));console.log(join(out,'report.json'));
process.exitCode=report.outcome.status==='pass'?0:1;

function evaluateCalibrationEvidence(r){
 try{
  assert.equal(r.sourceBefore.value,r.sourceAfter.value);assert.deepEqual(r.errors,[]);assert.equal(r.cases.length,6);
  for(const quality of GUIDED_QUALITIES)for(const kind of GUIDED_KINDS){
   const items=r.cases.filter(c=>c.quality===quality&&c.kind===kind);assert.equal(items.length,1);const item=items[0];
   assert.equal(item.environment.capabilities.adapterIsFallback,false);assert.deepEqual(item.errors,[]);
   assert.equal(item.cleanup.restoration.sceneRestored,true);assert.equal(item.cleanup.restoration.fieldsRestored,true);
   assert.equal(item.cleanup.disposed,true);assert.equal(item.cleanup.rollback,true);assert.equal(item.records.length,18);
   for(const variant of RECIPE_VARIANTS){
    const records=item.records.filter(c=>c.variant===variant);assert.deepEqual(records.map(c=>c.step),GUIDED_CHECKPOINTS);
    for(const c of records){
     assert(Math.abs(c.simulationTime-c.step/120)<1e-9);assert.equal(c.emitting,c.step<720);
     assert.equal(c.stats.invalid,0);assert(c.stats.densityMin>=0&&c.stats.temperatureMin>=0&&c.stats.flameMin>=0&&c.stats.flameMax<=1);
     assert.deepEqual(c.options,recipeCandidateOptions(kind,variant));assert.deepEqual(c.camera,item.records[0].camera);assert.deepEqual(c.domain,item.records[0].domain);
     assert.deepEqual(c.recipe,item.records[0].recipe);assert.equal(c.recipe.controls.qualityPolicy,'fixed');
     if(kind==='piece')assert.equal(c.collision.status,'ready');
     if(kind==='nappe'&&c.step===0)assert.equal(c.scene.emitters[0].floorFilmStockFraction,1);
     if(kind==='bois'&&c.step===0)assert.equal(c.scene.emitters[0].woodVfxStockFraction,1);
     assert.equal(c.image.width,1280);assert.equal(c.image.height,640);assert.match(c.image.sha256,/^[a-f0-9]{64}$/);
     assert.equal(c.renderControls.raySteps,quality==='safe'?40:56);assert.equal(c.renderControls.renderScale,quality==='safe'?.42:.7);
     if(variant==='off')assert.equal(c.stats.flameMax,0);
    }
    if(variant!=='off')assert(records.some(c=>c.step>0&&c.step<=720&&c.stats.flameMax>0));
   }
  }
  return {status:'pass',numericalEvidence:'pass',visualReview:'required',defaultPromotion:false,fullFramePerformance:'unmeasured'};
 }catch(error){return {status:'fail',reason:error.message};}
}
