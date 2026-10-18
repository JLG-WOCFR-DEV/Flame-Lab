import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
const arg=k=>{const i=process.argv.indexOf('--'+k);assert(i>=0);return process.argv[i+1]};
const folder=resolve(arg('folder')),expected={buildId:arg('expected-build'),sourceSha256:arg('expected-source'),outputsSha256:arg('expected-outputs')},pilot=process.argv.includes('--pilot');
const receipts=[],bytes=async p=>{const b=await readFile(p);receipts.push({path:relative(process.cwd(),p),bytes:b.length,sha256:sha256(b)});return b};
const json=async p=>JSON.parse(await bytes(p));const initial=await json(join(folder,'report.json'));
let r=initial;const caseFolders=new Map();const followIndex=process.argv.indexOf('--continuation');
if(followIndex>=0){
 assert.equal(pilot,false);assert.equal(initial.status,'fail');assert.equal(initial.errors.length,1);
 assert.deepEqual(initial.cases.map(c=>c.status),['pass-receipts','pass-receipts','pass-receipts','pass-receipts','pass-receipts','fail']);
 const failed=initial.cases.at(-1);assert.equal(failed.series.length,0);assert.equal(failed.failure,initial.errors[0]);assert.match(failed.failure,/settings.temperature===0/);
 assert.deepEqual(await json(join(folder,'safe-fumee-zero-heat/report.json')),failed);
 assert.equal(sha256(await bytes(join(folder,'../operations/protocol-campaign-r1.mjs'))),initial.protocol[0].sha256);
 const followFolder=resolve(process.argv[followIndex+1]),follow=await json(join(followFolder,'report.json'));
 assert.equal(follow.status,'pass-receipts');assert.deepEqual(follow.errors,[]);assert.deepEqual(follow.cases.map(c=>c.quality+'-'+c.recipe),['safe-fumee-zero-heat']);
 for(const k of ['method','buildId','sourceSha256','outputsSha256'])assert.equal(follow[k],initial[k]);assert.deepEqual(follow.variants,initial.variants);assert.deepEqual(follow.model,initial.model);assert.deepEqual(follow.scope,initial.scope);
 for(const p of follow.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
 for(const p of initial.protocol.slice(1))assert.equal(sha256(await readFile(p.path)),p.sha256);
 for(const c of initial.cases.slice(0,5))caseFolders.set(c.quality+'-'+c.recipe,join(folder,c.quality+'-'+c.recipe));
 for(const c of follow.cases)caseFolders.set(c.quality+'-'+c.recipe,join(followFolder,c.quality+'-'+c.recipe));
 r={...follow,cases:[...initial.cases.slice(0,5),...follow.cases],partialPriorCampaignFailureRetained:true};
}else for(const c of r.cases)caseFolders.set(c.quality+'-'+c.recipe,join(folder,c.quality+'-'+c.recipe));
assert.equal(r.method,'native-compensated-opacity-held-calibration-v1');assert.equal(r.status,'pass-receipts');assert.deepEqual(r.errors,[]);assert.equal(r.pilot,pilot);
for(const[k,v]of Object.entries(expected)){assert.match(v,/^[a-f0-9]{64}$/);assert.equal(r[k],v)}for(const p of r.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
const optical=(enabled,opacity=.9,brightness=4)=>({enabled,opacity,brightness,reconstruction:'linear',depthMode:'historical'});
const variants=[['current',optical(false)],['lifetime',optical(true)],['half-opacity',optical(true,.45,4)],
 ['half-compensated',optical(true,.45,8)],['quarter-compensated',optical(true,.225,16)],['eighth-compensated',optical(true,.1125,32)],
 ['brightness-1',optical(true,.9,1)],['brightness-2',optical(true,.9,2)],['brightness-8',optical(true,.9,8)],
 ['no-radiance',optical(true,.9,0)],['no-flame-extinction',optical(true,0,0)],['lifetime-return',optical(true)],['current-return',optical(false)]]
 .map(([id,options])=>({id,options,emissionCoefficient:options.opacity*options.brightness}));
assert.deepEqual(r.variants,variants);assert.deepEqual(r.model,{enabled:true,lifespanSeconds:1,smokePerSecond:0,heatTarget:0,heatStrengthPerSecond:0,expansionPerSecond:0,shreddingPerSecond:0,activeBox:false});
assert.equal(r.scope.rawGpuPayloadsRetained,false);assert.equal(r.scope.opacityAndEmissionCoupled,true);assert.equal(r.scope.compensatedEmissionCoefficient,3.6);
const specs=pilot?['safe-animated-jet']:['safe-torche','safe-animated-jet','balanced-torche','balanced-animated-jet','safe-fumee-froide','safe-fumee-zero-heat'];
assert.deepEqual(r.cases.map(c=>c.quality+'-'+c.recipe),specs);
const diff=(a,b)=>{let sum=0,max=0,changed=0;for(let i=0;i<a.length;i++){const d=Math.abs(a[i]-b[i]);sum+=d;max=Math.max(max,d);if(d)changed++}return{changedCodes:changed,maxCodeDelta:max,meanAbsCodeDelta:sum/a.length}};
let png=0,pairs=0,rollbacks=0;const cells=[];
for(const c of r.cases){
 const dir=caseFolders.get(c.quality+'-'+c.recipe);assert.equal(c.status,'pass-receipts');assert.deepEqual(await json(join(dir,'report.json')),c);
 assert.equal(c.attestation.identity.buildId,expected.buildId);assert.equal(c.attestation.identity.sourceSha256,expected.sourceSha256);assert.equal(c.attestation.outputsSha256,expected.outputsSha256);assert.deepEqual(c.attestation.renderer,c.attestation.identity);
 const cold=c.recipe.startsWith('fumee-'),targets=pilot||cold?[3]:[3,6];assert.deepEqual(c.targets,targets);assert.deepEqual(c.series.map(s=>s.target),targets);
 const budget={raySteps:128,effectiveRaySteps:128,renderScale:c.quality==='safe'?.42:.7,effectiveRenderScale:c.quality==='safe'?.42:.7};
 assert.equal(c.source.controls.raySteps,128);assert.equal(c.source.controls.renderScale,budget.renderScale);assert.equal(c.source.controls.qualityPolicy,'fixed');assert.deepEqual(c.canvas,[879,779,879,779]);
 if(cold){assert.equal(c.source.controls.fireIntensity,0);assert.equal(c.source.controls.temperature,c.recipe==='fumee-zero-heat'?0:.22);if(c.recipe==='fumee-zero-heat')assert(c.source.emitters.every(e=>e.settings.temperature===0))}
 const series=[];
 for(const s of c.series){
  assert(s.warm.simulationTime>=s.target&&s.warm.simulationTime<s.target+.6);assert.deepEqual(s.cameraAfter,s.camera);assert.equal(s.shots.length,13);const decoded=new Map();
  for(const[i,shot]of s.shots.entries()){
   const v=variants[i];assert.equal(shot.id,v.id);assert.deepEqual(shot.options,v.options);assert.equal(shot.emissionCoefficient,v.emissionCoefficient);
   const raw=await json(join(dir,shot.label+'-receipt.json'));const{id,options,emissionCoefficient,...received}=shot;assert.deepEqual(raw,received);
   assert.equal(shot.before.simulationTime,s.warm.simulationTime);assert.equal(shot.after.simulationTime,s.warm.simulationTime);
   assert.deepEqual(shot.before.controls,s.warm.controls);assert.deepEqual(shot.after.controls,s.warm.controls);assert.deepEqual(shot.before.emitters,s.warm.emitters);assert.deepEqual(shot.after.emitters,s.warm.emitters);
   assert.deepEqual(shot.budgetMetrics,budget);assert.equal(shot.health.adapter.isFallback,false);assert.equal(shot.health.deviceLost,false);
   assert.equal(shot.optics.active,v.options.enabled);assert.equal(shot.optics.fieldAvailable,true);assert.deepEqual(shot.optics.options,v.options);assert.deepEqual(shot.canvas,c.canvas);
   assert.equal(shot.pair.mode,'aa');assert.equal(shot.pair.pixels.identical,true);assert.equal(shot.pair.pixels.maxAbs,0);const a=[];
   for(const[side,meta]of shot.images.entries()){
    assert.match(meta.file,/^[a-zA-Z0-9_.-]+\.png$/);const data=await bytes(join(dir,meta.file));assert.equal(data.length,meta.bytes);assert.equal(sha256(data),meta.sha256);assert.equal(meta.sha256,side?shot.pair.hashB:shot.pair.hashA);
    const p=utilsBundle.PNG.sync.read(data);assert.deepEqual([p.width,p.height],c.canvas.slice(0,2));assert.equal(sha256(p.data),meta.pixelSha256);a.push(p.data);png++;
   }assert.equal(a.length,2);assert.deepEqual(a[0],a[1]);decoded.set(v.id,a[0]);pairs++;
  }
  for(const[a,b]of[['current','current-return'],['lifetime','lifetime-return']]){assert.deepEqual(decoded.get(a),decoded.get(b));rollbacks++}
  const absorptionOnly=diff(decoded.get('no-radiance'),decoded.get('no-flame-extinction'));
  const brightnessOnly=diff(decoded.get('brightness-1'),decoded.get('brightness-8'));
  const compensated=variants.filter(v=>v.id.endsWith('-compensated')).map(v=>({id:v.id,...diff(decoded.get('lifetime'),decoded.get(v.id))}));
  if(!cold){assert(brightnessOnly.changedCodes>0);assert(absorptionOnly.changedCodes>0)}
  if(c.recipe==='fumee-zero-heat')for(const v of variants.filter(v=>v.options.enabled))assert.deepEqual(decoded.get('lifetime'),decoded.get(v.id),'Zero-heat lifetime option changed pixels');
  if(cold)for(const id of ['brightness-1','brightness-2','brightness-8','no-radiance'])assert.deepEqual(decoded.get('lifetime'),decoded.get(id),'Smoke radiance depends on brightness at fireIntensity=0');
  series.push({target:s.target,actualTime:s.warm.simulationTime,absorptionOnly,brightnessOnly,compensated,
   zeroHeatLifetimeVariantsPixelIdentical:c.recipe==='fumee-zero-heat',smokeBrightnessVariantsPixelIdentical:cold});
 }
 cells.push({quality:c.quality,recipe:c.recipe,canvas:c.canvas,series});
}
assert.equal(png,pilot?26:260);assert.equal(pairs,pilot?13:130);assert.equal(rollbacks,pilot?2:20);
const review={method:'received-native-compensated-optics-review-v1',status:'pass-receipts-only',...expected,readerSha256:sha256(await readFile('scripts/review-native-optical-calibration.mjs')),
 pilot,png,pairs,rollbacks,cells,receipts,partialPriorCampaignFailureRetained:r.partialPriorCampaignFailureRetained??false,rawGpuStateParity:false,visualApproval:false,performanceBaseline:false,defaultPromotion:false,windowsNvidia:false};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,png,pairs,rollbacks,cells}));
