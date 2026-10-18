import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256, assertRendererBuildIdentity } from './build-provenance/identity.mjs';
const base='artifacts/bounded-warp-native-matrix-2026-10-14',folder=join(base,'matrix-r1'),bytes=await readFile(join(folder,'report.json')),report=JSON.parse(bytes);
assert.equal(report.status,'received-review-pending');assert.deepEqual(report.errors,[]);
const active=JSON.parse(await readFile(base+'/operations/active-prototype.json'));
assert.equal(report.sourceSha256,active.after.value);assert.equal(report.buildId,active.identity.buildId);assert.equal(report.outputsSha256,active.outputsSha256);
const previous='artifacts/bounded-warp-native-2026-10-14',snapshot=JSON.parse(await readFile(previous+'/operations/prototype-r3-snapshot.json'));
for(const p of report.protocol){const archived=snapshot.files.find(f=>f.path===p.path),b=await readFile(archived?join(previous,'prototype-r3-snapshot',p.path):p.path);assert.equal(sha256(b),p.sha256);}
const descriptors=[];for(const quality of ['safe','balanced'])for(const recipe of ['torche','animated-jet'])for(const scheme of ['semi-lagrangian','maccormack'])for(const f1 of [false,true])descriptors.push({quality,recipe,scheme,f1,id:[quality,recipe,scheme,f1?'life':'off'].join('-')});
assert.deepEqual(report.cases.map(c=>c.id),descriptors.map(c=>c.id));
const names=['velocityA','velocityB','dyeA','dyeB','flameA','flameB','flameSource'];
let pngCount=0,aaPairs=0,returnPairs=0,fieldPairs=0,normalizedFiniteValuesRead=0;const cases=[];
for(const [i,r]of report.cases.entries()){
 const d=descriptors[i];for(const k of ['id','quality','recipe','scheme','f1'])assert.equal(r[k],d[k]);
 assert.equal(r.status,'received-review-pending');assert.deepEqual(r.errors,[]);assert.deepEqual(r.protocol,report.protocol);
 assert.deepEqual(JSON.parse(await readFile(join(folder,r.id,'report.json'))),r);
 assertRendererBuildIdentity(active.identity,r.rendererIdentity);assertRendererBuildIdentity(active.identity,r.attestation.renderer);assert.equal(r.attestation.outputsSha256,active.outputsSha256);
 assert.equal(r.options.model.enabled,r.f1);assert.equal(r.options.optics.enabled,r.f1);
 const grid=r.quality==='safe'?[64,64,128]:[80,80,160],fieldValues=grid.reduce((a,b)=>a*b,1)*19;
 function probe(s,enabled){assert.equal(s.schemaVersion,3);assert.equal(s.method,'four-cell-render-warp-native-probe-v3');assert.equal(s.ready,true);assert.equal(s.enabled,enabled);assert.equal(s.limitCells,4);
  assert.deepEqual(s.grid,grid);assert.equal(s.selectedSamplerInstalled,true);assert.equal(s.otherNodesPreserved,true);assert.equal(s.legacySamplerRestored,!enabled);
  assert.equal(s.legacyCacheKeyRestored,!enabled);assert.equal(s.snapshotBusy,false);assert.equal(s.activeReadbackBuffers,0);}
 assert.deepEqual(r.shape.canvas,[879,779,879,779]);assert.equal(r.shape.dpr,1);
 probe(r.initialProbe,false);assert.equal(r.initialProbe.simulatedSeconds,0);assert.deepEqual(r.phases.map(p=>p.target),[3,6]);const phases=[];
 for(const p of r.phases){probe(p.beforeProbe,false);probe(p.afterProbe,false);assert(p.beforeProbe.simulatedSeconds>=p.target&&p.beforeProbe.simulatedSeconds<p.target+.6);
  assert.deepEqual(p.records.map(x=>x.mode),['original','bounded','return']);assert.deepEqual(p.cameraBefore,p.cameraAfter);assert.deepEqual(p.savedAfter.controls,p.document.controls);
  assert.equal(p.document.controls.advectionScheme,r.scheme);assert.equal(p.document.controls.emissionReconstruction,false);assert.equal(p.document.controls.paused,true);
  for(const f of [p.fieldsBefore,p.fieldsAfter]){assert.equal(f.method,'seven-canonical-fields-normalized-float32-sha256-v1');assert.deepEqual(f.grid,grid);
   assert.equal(f.simulatedSeconds,p.beforeProbe.simulatedSeconds);assert.equal(f.finiteValues,fieldValues);assert.equal(f.destroyedReadbackBuffers,7);assert.deepEqual(Object.keys(f.fields),names);for(const h of Object.values(f.fields))assert.match(h,/^[a-f0-9]{64}$/);normalizedFiniteValuesRead+=f.finiteValues;}
  assert.deepEqual(p.fieldsBefore,p.fieldsAfter);fieldPairs+=7;
  for(const take of p.records){probe(take.probe,take.mode==='bounded');assert.equal(take.probe.simulatedSeconds,p.beforeProbe.simulatedSeconds);assert.deepEqual(take.shape,r.shape);assert.equal(take.optics.active,r.f1);
   assert.equal(take.pair.pixels.identical,true);assert.equal(take.shots.length,2);
   for(const m of take.shots){const b=await readFile(join(folder,r.id,m.file)),png=utilsBundle.PNG.sync.read(b);assert.equal(b.length,m.bytes);assert.equal(sha256(b),m.sha256);assert.equal(sha256(png.data),m.pixelSha256);
    assert.deepEqual([png.width,png.height],[879,779]);pngCount++;}
   assert.equal(take.shots[0].pixelSha256,take.shots[1].pixelSha256);aaPairs++;
  }
  assert.equal(p.records[0].shots[0].pixelSha256,p.records[2].shots[0].pixelSha256);returnPairs++;
  const differs=p.records[0].shots[0].pixelSha256!==p.records[1].shots[0].pixelSha256;assert.equal(differs,p.boundedPixelsDiffer);
  phases.push({target:p.target,actualSeconds:p.beforeProbe.simulatedSeconds,boundedPixelsDiffer:differs,fieldPairs:7});
 }
 probe(r.resumeBefore,true);probe(r.resumeAfter,true);probe(r.finalProbe,false);assert(r.resumeAfter.simulatedSeconds>r.resumeBefore.simulatedSeconds);assert.equal(r.finalHealth.deviceLost,false);
 cases.push({...d,phases,resumeAdvanceSeconds:r.resumeAfter.simulatedSeconds-r.resumeBefore.simulatedSeconds});
}
assert.deepEqual([pngCount,aaPairs,returnPairs,fieldPairs],[192,96,32,224]);assert.equal(normalizedFiniteValuesRead,941359104);
const review={method:'native-four-cell-render-warp-matrix-receipt-review-v1',status:'pass-scoped-native-held-matrix-and-resume-receipts',buildId:report.buildId,sourceSha256:report.sourceSha256,outputsSha256:report.outputsSha256,
 reportSha256:sha256(bytes),readerSha256:sha256(await readFile(import.meta.filename)),counts:{cohorts:16,phases:32,pngCount,aaPairs,returnPairs,fieldPairs,normalizedFiniteValuesRead},cases,
 scope:{...report.scope,wholeGpuStateQualified:false,lookApproved:false}};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,counts:review.counts,cases}));
