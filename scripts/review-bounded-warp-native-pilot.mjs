import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256, assertRendererBuildIdentity } from './build-provenance/identity.mjs';
const base='artifacts/bounded-warp-native-2026-10-14',folder=join(base,'native-pilot-r2'),bytes=await readFile(join(folder,'report.json')),r=JSON.parse(bytes);
assert.equal(r.status,'received-review-pending');assert.deepEqual(r.errors,[]);
const snapshot=JSON.parse(await readFile(join(base,'operations/prototype-r3-snapshot.json')));
assert.equal(r.sourceSha256,snapshot.source.value);assert.equal(r.outputsSha256,snapshot.outputs.value);assert.equal(r.buildId,snapshot.identity.buildId);
assertRendererBuildIdentity(snapshot.identity,r.rendererIdentity);assertRendererBuildIdentity(snapshot.identity,r.attestation.renderer);
assert.equal(r.attestation.outputsSha256,snapshot.outputs.value);
for(const p of r.protocol){
 const archived=snapshot.files.find(f=>f.path===p.path);
 const b=await readFile(archived?join(base,'prototype-r3-snapshot',p.path):p.path);assert.equal(sha256(b),p.sha256);
}
assert.equal(r.quality,'safe');assert.equal(r.recipe,'animated-jet');assert.equal(r.scheme,'maccormack');assert.equal(r.f1,true);
assert.deepEqual(r.shape.canvas,[879,779,879,779]);assert.equal(r.shape.dpr,1);assert.deepEqual(r.phases.map(p=>p.target),[3,6]);
const fieldNames=['velocityA','velocityB','dyeA','dyeB','flameA','flameB','flameSource'];const grid=[64,64,128],fieldValues=grid.reduce((a,b)=>a*b,1)*19;
function probe(s,enabled){assert.equal(s.schemaVersion,3);assert.equal(s.method,'four-cell-render-warp-native-probe-v3');assert.equal(s.ready,true);assert.equal(s.enabled,enabled);assert.equal(s.limitCells,4);
 assert.deepEqual(s.grid,grid);assert.equal(s.selectedSamplerInstalled,true);assert.equal(s.otherNodesPreserved,true);assert.equal(s.legacySamplerRestored,!enabled);
 assert.equal(s.legacyCacheKeyRestored,!enabled);assert.equal(s.snapshotBusy,false);assert.equal(s.activeReadbackBuffers,0);}
probe(r.initialProbe,false);assert.equal(r.initialProbe.simulatedSeconds,0);
let pngCount=0,aaPairs=0,returnPairs=0,fieldPairs=0;const phases=[];
for(const p of r.phases){probe(p.beforeProbe,false);probe(p.afterProbe,false);assert(p.beforeProbe.simulatedSeconds>=p.target&&p.beforeProbe.simulatedSeconds<p.target+.6);
 assert.deepEqual(p.records.map(x=>x.mode),['original','bounded','return']);assert.deepEqual(p.cameraBefore,p.cameraAfter);assert.deepEqual(p.savedAfter.controls,p.document.controls);
 for(const f of [p.fieldsBefore,p.fieldsAfter]){assert.equal(f.method,'seven-canonical-fields-normalized-float32-sha256-v1');assert.deepEqual(f.grid,grid);
  assert.equal(f.simulatedSeconds,p.beforeProbe.simulatedSeconds);assert.equal(f.finiteValues,fieldValues);assert.equal(f.destroyedReadbackBuffers,7);assert.deepEqual(Object.keys(f.fields),fieldNames);for(const h of Object.values(f.fields))assert.match(h,/^[a-f0-9]{64}$/);}
 assert.deepEqual(p.fieldsBefore,p.fieldsAfter);fieldPairs+=fieldNames.length;
 for(const take of p.records){probe(take.probe,take.mode==='bounded');assert.equal(take.probe.simulatedSeconds,p.beforeProbe.simulatedSeconds);assert.deepEqual(take.shape,r.shape);assert.equal(take.optics.active,true);
  assert.equal(take.pair.pixels.identical,true);assert.equal(take.shots.length,2);
  for(const m of take.shots){const b=await readFile(join(folder,m.file)),png=utilsBundle.PNG.sync.read(b);assert.equal(b.length,m.bytes);assert.equal(sha256(b),m.sha256);assert.equal(sha256(png.data),m.pixelSha256);
   assert.deepEqual([png.width,png.height],[879,779]);pngCount++;}
  assert.equal(take.shots[0].pixelSha256,take.shots[1].pixelSha256);aaPairs++;
 }
 assert.equal(p.records[0].shots[0].pixelSha256,p.records[2].shots[0].pixelSha256);returnPairs++;
 const differs=p.records[0].shots[0].pixelSha256!==p.records[1].shots[0].pixelSha256;assert.equal(differs,p.boundedPixelsDiffer);
 phases.push({target:p.target,actualSeconds:p.beforeProbe.simulatedSeconds,boundedPixelsDiffer:differs,fieldPairs:7});
}
probe(r.resumeBefore,true);probe(r.resumeAfter,true);probe(r.finalProbe,false);
assert(r.resumeAfter.simulatedSeconds>r.resumeBefore.simulatedSeconds);assert.equal(r.finalHealth.deviceLost,false);
const review={method:'native-four-cell-render-warp-pilot-receipt-review-v1',status:'pass-scoped-native-held-and-resume-receipts',buildId:r.buildId,sourceSha256:r.sourceSha256,outputsSha256:r.outputsSha256,
 reportSha256:sha256(bytes),readerSha256:sha256(await readFile(import.meta.filename)),counts:{phases:2,pngCount,aaPairs,returnPairs,fieldPairs,normalizedFiniteValuesRead:fieldValues*4},phases,
 resumeAdvanceSeconds:r.resumeAfter.simulatedSeconds-r.resumeBefore.simulatedSeconds,scope:{...r.scope,wholeGpuStateQualified:false,lookApproved:false}};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');
console.log(JSON.stringify({status:review.status,counts:review.counts,phases,resumeAdvanceSeconds:review.resumeAdvanceSeconds}));
