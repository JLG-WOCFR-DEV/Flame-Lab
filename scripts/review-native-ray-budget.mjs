import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
const arg=k=>{const i=process.argv.indexOf('--'+k);assert(i>=0);return process.argv[i+1]};
const folder=resolve(arg('folder')),expected={buildId:arg('expected-build'),sourceSha256:arg('expected-source'),outputsSha256:arg('expected-outputs')},pilot=process.argv.includes('--pilot');
const receipts=[],bytes=async p=>{const b=await readFile(p);receipts.push({path:relative(process.cwd(),p),bytes:b.length,sha256:sha256(b)});return b};
const json=async p=>JSON.parse(await bytes(p));const r=await json(join(folder,'report.json'));
assert.equal(r.method,'native-jet-held-ray-and-scale-budget-v1');assert.equal(r.status,'pass-receipts');assert.deepEqual(r.errors,[]);
for(const[k,v]of Object.entries(expected)){assert.match(v,/^[a-f0-9]{64}$/);assert.equal(r[k],v)}
for(const p of r.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
assert.deepEqual(r.qualities,pilot?['safe']:['safe','balanced']);assert.deepEqual(r.modes,pilot?['current']:['current','emission-linear','lifetime']);assert.deepEqual(r.targets,pilot?[3]:[3,6]);
assert.equal(r.scope.rawGpuPayloadsRetained,false);assert.equal(r.scope.scaleAlsoChangesDomainEdgeSoftness,true);assert.equal(r.scope.performanceBaseline,false);
let png=0,pairs=0,rollbacks=0;const cells=[];
for(const c of r.cases){
 const dir=join(folder,c.quality);assert.equal(c.status,'pass-receipts');assert.deepEqual(await json(join(dir,'report.json')),c);
 assert.equal(c.attestation.identity.buildId,expected.buildId);assert.equal(c.attestation.identity.sourceSha256,expected.sourceSha256);assert.equal(c.attestation.outputsSha256,expected.outputsSha256);assert.deepEqual(c.attestation.renderer,c.attestation.identity);
 assert.deepEqual(c.series.map(s=>[s.mode,s.target]),r.modes.flatMap(m=>r.targets.map(t=>[m,t])));const defaults={raySteps:c.source.controls.raySteps,renderScale:c.source.controls.renderScale};
 const expectedVariants=[{id:'default',...defaults},{id:'rays-80',...defaults,raySteps:80},{id:'rays-128',...defaults,raySteps:128},
  {id:'scale-075',...defaults,renderScale:.75},{id:'scale-1',...defaults,renderScale:1},{id:'reference-128-full',raySteps:128,renderScale:1},{id:'return',...defaults}];
 assert.deepEqual(c.variants,expectedVariants);const series=[];
 for(const s of c.series){
  assert(s.warm.simulationTime>=s.target&&s.warm.simulationTime<s.target+.6);assert.deepEqual(s.cameraAfter,s.camera);assert.equal(s.shots.length,7);
  const decoded=[];const comparisons=[];
  for(const [i,shot]of s.shots.entries()){
   const v=expectedVariants[i];assert.equal(shot.id,v.id);assert.deepEqual(shot.budget,v);
   const raw=await json(join(dir,shot.label+'-receipt.json'));const {id,budget,expectedDomainEdgeSoftness,...received}=shot;assert.deepEqual(raw,received);
   assert.equal(expectedDomainEdgeSoftness,Math.max(.025,Math.min(.055,.065-.04*v.renderScale)));
   assert.equal(shot.before.simulationTime,s.warm.simulationTime);assert.equal(shot.after.simulationTime,s.warm.simulationTime);
   assert.deepEqual(shot.before.controls,{...s.warm.controls,raySteps:v.raySteps,renderScale:v.renderScale});assert.deepEqual(shot.after.controls,shot.before.controls);
   assert.deepEqual(shot.before.emitters,s.warm.emitters);assert.deepEqual(shot.after.emitters,s.warm.emitters);
   assert.deepEqual(shot.budgetMetrics,{raySteps:v.raySteps,effectiveRaySteps:v.raySteps,renderScale:v.renderScale,effectiveRenderScale:v.renderScale});
   assert.equal(shot.health.adapter.isFallback,false);assert.equal(shot.health.deviceLost,false);assert.equal(shot.optics.active,s.mode==='lifetime');assert.deepEqual(shot.canvas,c.canvas);
   assert.equal(shot.pair.mode,'aa');assert.equal(shot.pair.pixels.identical,true);assert.equal(shot.pair.pixels.maxAbs,0);const a=[];
   for(const [side,meta]of shot.images.entries()){
    assert.match(meta.file,/^[a-zA-Z0-9_.-]+\.png$/);const data=await bytes(join(dir,meta.file));assert.equal(data.length,meta.bytes);assert.equal(sha256(data),meta.sha256);assert.equal(meta.sha256,side?shot.pair.hashB:shot.pair.hashA);
    const p=utilsBundle.PNG.sync.read(data);assert.deepEqual([p.width,p.height],c.canvas.slice(0,2));assert.equal(sha256(p.data),meta.pixelSha256);a.push(p.data);png++;
   }assert.equal(a.length,2);assert.deepEqual(a[0],a[1]);decoded.push(a[0]);pairs++;
   if(i) {let sum=0,max=0,changed=0;for(let p=0;p<a[0].length;p++){const delta=Math.abs(a[0][p]-decoded[0][p]);sum+=delta;max=Math.max(max,delta);if(delta)changed++}comparisons.push({id:v.id,changedCodes:changed,maxCodeDelta:max,meanAbsCodeDelta:sum/a[0].length});}
  }
  assert.deepEqual(decoded[0],decoded.at(-1));rollbacks++;
  series.push({mode:s.mode,target:s.target,actualTime:s.warm.simulationTime,comparisons});
 }
 cells.push({quality:c.quality,canvas:c.canvas,series});
}
assert.equal(png,pilot?14:168);assert.equal(pairs,pilot?7:84);assert.equal(rollbacks,pilot?1:12);
const review={method:'received-native-ray-budget-review-v1',status:'pass-receipts-only',...expected,readerSha256:sha256(await readFile('scripts/review-native-ray-budget.mjs')),
 pilot,png,pairs,rollbacks,cells,receipts,rawGpuStateParity:false,visualApproval:false,performanceBaseline:false,defaultPromotion:false,windowsNvidia:false};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,png,pairs,rollbacks,cells}));
