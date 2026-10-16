import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
const arg=k=>{const i=process.argv.indexOf('--'+k);assert(i>=0);return process.argv[i+1]};
const folder=resolve(arg('folder')),expected={buildId:arg('expected-build'),sourceSha256:arg('expected-source'),outputsSha256:arg('expected-outputs')},pilot=process.argv.includes('--pilot');
const receipts=[],bytes=async p=>{const b=await readFile(p);receipts.push({path:relative(process.cwd(),p),bytes:b.length,sha256:sha256(b)});return b};
const json=async p=>JSON.parse(await bytes(p));const r=await json(join(folder,'report.json'));
assert.equal(r.method,'native-held-palette-and-emission-response-v1');assert.equal(r.status,'pass-receipts');assert.deepEqual(r.errors,[]);assert.equal(r.pilot,pilot);
for(const[k,v]of Object.entries(expected)){assert.match(v,/^[a-f0-9]{64}$/);assert.equal(r[k],v)}for(const p of r.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
const optical=enabled=>({enabled,opacity:.1125,brightness:32,reconstruction:'linear',depthMode:'historical'});
const warmRamp={fireColorMode:'ramp',fireStartColor:'#fff4dd',fireMidColor:'#ffcc55',fireEndColor:'#b8230e'};
const clearRamp={fireColorMode:'ramp',fireStartColor:'#fffbe3',fireMidColor:'#fff0b3',fireEndColor:'#ffb347'};
const variants=[{id:'source',patch:{}},{id:'blackbody-upper',patch:{fireColorMode:'blackbody',blackbodyTemperatureK:4500}},
 {id:'ramp-stock',patch:{fireColorMode:'ramp'}},{id:'ramp-warm',patch:warmRamp},{id:'ramp-clear',patch:clearRamp},{id:'response',patch:{glowSpread:2.5}},
 {id:'blackbody-response',patch:{fireColorMode:'blackbody',blackbodyTemperatureK:4500,glowSpread:2.5}},
 {id:'warm-response',patch:{...warmRamp,glowSpread:2.5}},{id:'clear-response',patch:{...clearRamp,glowSpread:2.5}},{id:'source-return',patch:{}}];
assert.deepEqual(r.variants,variants);assert.deepEqual(r.paletteKeys,['fireColorMode','blackbodyTemperatureK','fireStartColor','fireMidColor','fireEndColor','glowSpread']);
assert.deepEqual(r.model,{enabled:true,lifespanSeconds:1,smokePerSecond:0,heatTarget:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0,activeBox:false});
assert.equal(r.scope.rawGpuPayloadsRetained,false);assert.equal(r.scope.authoringMaximumKelvin,4500);
assert.deepEqual(r.cases.map(c=>c.quality+'-'+c.recipe),pilot?['safe-animated-jet']:['safe-torche','safe-animated-jet','balanced-torche','balanced-animated-jet','safe-fumee-froide']);
const diff=(a,b)=>{let sum=0,max=0,changed=0;for(let i=0;i<a.length;i++){const d=Math.abs(a[i]-b[i]);sum+=d;max=Math.max(max,d);if(d)changed++}return{changedCodes:changed,maxCodeDelta:max,meanAbsCodeDelta:sum/a.length}};
let png=0,pairs=0,rollbacks=0;const cells=[];
for(const c of r.cases){
 const dir=join(folder,c.quality+'-'+c.recipe);assert.equal(c.status,'pass-receipts');assert.deepEqual(await json(join(dir,'report.json')),c);
 assert.equal(c.attestation.identity.buildId,expected.buildId);assert.equal(c.attestation.identity.sourceSha256,expected.sourceSha256);assert.equal(c.attestation.outputsSha256,expected.outputsSha256);assert.deepEqual(c.attestation.renderer,c.attestation.identity);
 const cold=c.recipe==='fumee-froide',targets=pilot||cold?[3]:[3,6];assert.deepEqual(c.targets,targets);assert.deepEqual(c.series.map(s=>s.target),targets);
 const budget={raySteps:128,effectiveRaySteps:128,renderScale:c.quality==='safe'?.42:.7,effectiveRenderScale:c.quality==='safe'?.42:.7};
 assert.equal(c.source.controls.raySteps,128);assert.equal(c.source.controls.renderScale,budget.renderScale);assert.equal(c.source.controls.qualityPolicy,'fixed');assert.deepEqual(c.canvas,[879,779,879,779]);
 assert.deepEqual(c.basePalette,Object.fromEntries(r.paletteKeys.map(k=>[k,c.source.controls[k]])));if(cold){assert.equal(c.source.controls.fireIntensity,0);assert.equal(c.source.controls.temperature,.22)}
 const series=[];
 for(const s of c.series){
  assert(s.warm.simulationTime>=s.target&&s.warm.simulationTime<s.target+.6);assert.deepEqual(s.cameraAfter,s.camera);assert.deepEqual(s.contexts.map(c=>c.mode),['current','compensated']);const contexts=[];let classic;
  const receive=async(shot,controls,mode)=>{
   assert.deepEqual(await json(join(dir,shot.label+'-receipt.json')),shot);
   assert.equal(shot.before.simulationTime,s.warm.simulationTime);assert.equal(shot.after.simulationTime,s.warm.simulationTime);
   assert.deepEqual(shot.before.controls,controls);assert.deepEqual(shot.after.controls,controls);assert.deepEqual(shot.before.emitters,s.warm.emitters);assert.deepEqual(shot.after.emitters,s.warm.emitters);
   assert.deepEqual(shot.budgetMetrics,budget);assert.equal(shot.health.adapter.isFallback,false);assert.equal(shot.health.deviceLost,false);
   assert.equal(shot.optics.active,mode==='compensated');assert.equal(shot.optics.fieldAvailable,true);assert.deepEqual(shot.optics.options,optical(mode==='compensated'));assert.deepEqual(shot.canvas,c.canvas);
   assert.equal(shot.pair.mode,'aa');assert.equal(shot.pair.pixels.identical,true);assert.equal(shot.pair.pixels.maxAbs,0);const a=[];
   for(const[side,meta]of shot.images.entries()){
    assert.match(meta.file,/^[a-zA-Z0-9_.-]+\.png$/);const data=await bytes(join(dir,meta.file));assert.equal(data.length,meta.bytes);assert.equal(sha256(data),meta.sha256);assert.equal(meta.sha256,side?shot.pair.hashB:shot.pair.hashA);
    const p=utilsBundle.PNG.sync.read(data);assert.deepEqual([p.width,p.height],c.canvas.slice(0,2));assert.equal(sha256(p.data),meta.pixelSha256);a.push(p.data);png++;
   }assert.equal(a.length,2);assert.deepEqual(a[0],a[1]);pairs++;return a[0];
  };
  for(const context of s.contexts){assert.equal(context.shots.length,10);const decoded=[];const comparisons=[];
   for(const[i,shot]of context.shots.entries()){
    const v=variants[i];assert.equal(shot.id,v.id);assert.deepEqual(shot.patch,v.patch);const{id,patch,...raw}=shot;
    const d=await receive(raw,{...s.warm.controls,...v.patch},context.mode);decoded.push(d);
    if(i)comparisons.push({id:v.id,...diff(decoded[0],d)});
    if(cold)assert.deepEqual(decoded[0],d,'Palette changed fireIntensity=0 smoke');
    if(c.source.controls.fireColorMode==='blackbody'&&c.source.controls.blackbodyTemperatureK===4500&&v.id==='blackbody-upper')assert.deepEqual(decoded[0],d,'Identical upper blackbody controls changed pixels');
   }
   assert.deepEqual(decoded[0],decoded.at(-1));rollbacks++;if(context.mode==='current')classic=decoded[0];
   if(!cold)assert(comparisons.find(v=>v.id==='warm-response').changedCodes>0);
   contexts.push({mode:context.mode,comparisons,smokePaletteVariantsPixelIdentical:cold});
  }
  const returned=await receive(s.crossContextReturn,s.warm.controls,'current');assert.deepEqual(returned,classic);rollbacks++;
  series.push({target:s.target,actualTime:s.warm.simulationTime,contexts});
 }
 cells.push({quality:c.quality,recipe:c.recipe,canvas:c.canvas,series});
}
assert.equal(png,pilot?42:378);assert.equal(pairs,pilot?21:189);assert.equal(rollbacks,pilot?3:27);
const review={method:'received-native-palette-response-review-v1',status:'pass-receipts-only',...expected,readerSha256:sha256(await readFile('scripts/review-native-palette-response.mjs')),
 pilot,png,pairs,rollbacks,cells,receipts,rawGpuStateParity:false,visualApproval:false,performanceBaseline:false,defaultPromotion:false,windowsNvidia:false};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,png,pairs,rollbacks,cells}));
