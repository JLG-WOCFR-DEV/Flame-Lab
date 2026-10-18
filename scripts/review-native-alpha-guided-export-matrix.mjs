/** Independent guided-scene export coverage; runtime performance and physics are separate. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256,canonicalJson} from './build-provenance/identity.mjs';
import {VOLUME_QUALITY_PROFILES} from '../src/volume/quality.ts';
import {VOLUME_SCENE_SCHEMA_VERSION} from '../src/scene/sceneDocument.ts';
import {decodeSceneConfiguration} from '../src/scene/sceneConfiguration.ts';
import {SCENE_LIBRARY_ASSETS} from '../src/workbench/sceneLibraryAssets.ts';
import {sceneLibraryEmitterId} from '../src/workbench/sceneLibrary.ts';

const arg=name=>{const i=process.argv.indexOf('--'+name);assert(i>=0,'Missing --'+name);return process.argv[i+1];};
const expected={buildId:arg('build-id'),runtimeSourceSha256:arg('runtime-sha'),outputsSha256:arg('outputs-sha')};
for(const v of Object.values(expected))assert.match(v,/^[a-f0-9]{64}$/);
const dir=resolve(process.argv[2]),selfBefore=sha256(await readFile(new URL(import.meta.url))),reportBytes=await readFile(join(dir,'report.json')),r=JSON.parse(reportBytes);
const qualities=['low','safe','balanced','reference','high'],guidedScenes=['nappe','bois','piece'];
const helperPaths=['scripts/run-native-alpha-guided-export-matrix.mjs','scripts/run-alpha-guided-export-qa-electron.mjs','scripts/run-png-sequence-consumer-browser.mjs','scripts/review-alpha-native-guided-exports.mjs'];
function validateMatrix(m){
  assert.equal(m.method,'serial-native-alpha-guided-export-profile-matrix-v1');assert.equal(m.alphaMethod,'scene-coverage-transmittance-max-emission-v1');assert.equal(m.status,'pass');assert.deepEqual(m.errors,[]);
  for(const [k,v]of Object.entries(expected))assert.equal(m[k],v);
  assert.deepEqual(m.sourceBefore,m.sourceAfter);assert.deepEqual(m.sourceBefore.files.map(f=>f.path),helperPaths);
  assert.equal(m.sourceBefore.sha256,sha256(canonicalJson(m.sourceBefore.files)));
  assert.deepEqual(m.requested,{qualities,guidedScenes,profileDefaults:true,frameCount:64,sequenceSeconds:32});assert.equal(m.cases.length,15);assert.equal(typeof m.reuseSafeReceipts,'boolean');for(const c of m.cases)assert.equal(Boolean(c.reusedReceipt),m.reuseSafeReceipts&&c.quality==='safe');
  const seen=new Set();for(const c of m.cases){
    assert(qualities.includes(c.quality)&&guidedScenes.includes(c.guidedScene));const key=c.quality+'-'+c.guidedScene;assert(!seen.has(key));seen.add(key);
    assert.equal(c.path,'cases/'+key);assert.equal(c.downloads,9);assert.equal(c.sequenceFrames,64);assert.deepEqual(c.grid,[...VOLUME_QUALITY_PROFILES[c.quality].grid]);
    for(const k of ['nativeReportSha256','consumerReportSha256','receiptReviewSha256'])assert.match(c[k],/^[a-f0-9]{64}$/);
  }
  for(const k of ['performanceBaseline','experimentalCache','windowsNvidia','portableCheckpoint','physicalQualification'])assert.equal(m.scope[k],false);
}
validateMatrix(r);const helpers=new Map(r.sourceBefore.files.map(f=>[f.path,f.sha256]));
for(const [path,hash]of helpers)assert.equal(sha256(await readFile(resolve(path))),hash);
const cases=[],receipts=[];
for(const c of r.cases){
  const path=join(dir,c.path),bytes=await readFile(join(path,'report.json')),n=JSON.parse(bytes),reviewBytes=await readFile(join(path,'received-review.json')),v=JSON.parse(reviewBytes),consumerBytes=await readFile(join(path,'consumer-report.json')),consumer=JSON.parse(consumerBytes),profile=VOLUME_QUALITY_PROFILES[c.quality],asset=SCENE_LIBRARY_ASSETS[c.guidedScene];
  assert.equal(sha256(bytes),c.nativeReportSha256);assert.equal(sha256(reviewBytes),c.receiptReviewSha256);assert.equal(sha256(consumerBytes),c.consumerReportSha256);
  assert.equal(n.method,'native-alpha-guided-png-sequence-long-bake-receipt-v1');assert.equal(n.manifest.alphaMethod,'scene-coverage-transmittance-max-emission-v1');assert.equal(n.atlas.alphaMethod,'scene-coverage-transmittance-max-emission-v1');assert.equal(n.result,'PASS');assert.deepEqual(n.errors,[]);assert.equal(n.quality,c.quality);assert.equal(n.guidedScene,c.guidedScene);assert.deepEqual(n.guidedAsset,asset);assert.equal(n.frameCount,64);assert.equal(n.fps,2);assert.equal(n.profileDefaults,true);
  assert.equal(n.buildId,expected.buildId);assert.equal(n.sourceSha256,expected.runtimeSourceSha256);assert.equal(n.attestation.outputsSha256,expected.outputsSha256);assert.equal(n.attestation.identity.buildId,expected.buildId);assert.equal(n.attestation.identity.sourceSha256,expected.runtimeSourceSha256);assert.deepEqual(n.attestation.renderer,n.attestation.identity);
  assert.equal(n.runnerSha256,helpers.get('scripts/run-alpha-guided-export-qa-electron.mjs'));assert.equal(n.before.adapter.isFallback,false);
  for(const health of [n.before,n.afterSuccess,n.afterFailure,n.afterConfiguration]){
    assert.equal(health.quality,c.quality);assert.equal(health.deviceLost,false);assert.deepEqual(health.grid,[...profile.grid]);assert.equal(health.collisionEnabled,c.guidedScene==='piece');if(c.guidedScene==='piece')assert.equal(health.collisionStatus,'ready');
  }
  for(const scene of [n.beforeEmitterScene,n.afterSuccessEmitterScene,n.afterFailureEmitterScene,n.afterConfigurationEmitterScene]){
    assert.equal(scene.emitters.length,1);assert.equal(scene.emitters[0].id,sceneLibraryEmitterId(c.guidedScene));assert.deepEqual(scene.emitters[0].settings,n.beforeEmitterScene.emitters[0].settings);assert.deepEqual(scene.emitters[0].model.fileNames,[asset.fileName]);assert(Math.abs(scene.timelineTime-n.beforeEmitterScene.timelineTime)<.05);
  }
  assert.equal(n.before.raySteps,profile.defaultRaySteps);assert.equal(n.before.renderScale,profile.defaultRenderScale);assert.equal(n.before.pressureIterations,profile.defaultPressureIterations);
  assert.deepEqual(n.manifest.effectiveQuality,{raySteps:profile.defaultRaySteps,renderScale:profile.defaultRenderScale,grid:[...profile.grid]});
  assert.equal(v.result,'pass');assert.equal(v.nativeReportSha256,c.nativeReportSha256);assert.equal(v.consumerReportSha256,c.consumerReportSha256);assert.equal(v.readerSha256,helpers.get('scripts/review-alpha-native-guided-exports.mjs'));assert.equal(v.quality,c.quality);assert.equal(v.guidedScene,c.guidedScene);assert.equal(v.profileDefaults,true);assert.equal(v.receipts.length,9);assert.equal(v.frames.length,64);assert.equal(v.restoredStillPixelsExact,true);assert.equal(v.assetVerified,true);assert.equal(v.sequenceSeconds,32);
  for(const f of v.receipts){assert(/^[a-zA-Z0-9_.-]+$/.test(f.file));const data=await readFile(join(path,f.file));assert.equal(data.length,f.bytes);assert.equal(sha256(data),f.sha256);receipts.push({path:c.path+'/'+f.file,...f});}
  assert.equal(consumer.result,'PASS');assert.equal(consumer.nativeReportSha256,c.nativeReportSha256);assert.deepEqual(consumer.errors,[]);assert(consumer.cadenceMs.observed.length>=2);assert(consumer.cadenceMs.observed.every(ms=>Math.abs(ms-500)<=100));
  for(const f of [...consumer.screenshots,...consumer.finalFrame.screenshots]){const b=await readFile(join(path,f.file));assert.equal(sha256(b),f.sha256);utilsBundle.PNG.sync.read(b);}
  const zip=spawnSync('python3',['-c',`import json,sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 m=json.loads(z.read('sequence.json'))
 assert z.namelist()==['sequence.json','README.txt']+[f['fileName'] for f in m['frames']]
 assert len(m['frames'])==64
 print(json.dumps(m))`,join(path,n.archive.fileName)],{encoding:'utf8',maxBuffer:2*1024*1024});
  assert.equal(zip.status,0,zip.stderr);assert.deepEqual(JSON.parse(zip.stdout),n.manifest);assert.equal(sha256(await readFile(join(path,n.archive.fileName))),n.archive.sha256);assert.equal(n.manifest.durationSeconds,32);
  for(let i=0;i<64;i++){
    const f=n.frames[i],data=await readFile(join(path,'received-sequence',f.fileName));assert.equal(sha256(data),f.sha256);assert.equal(n.manifest.frames[i].simulationTime,i/2);assert.equal(n.manifest.frames[i].simulationStep,i*60);
    const png=utilsBundle.PNG.sync.read(data);assert.equal(sha256(png.data),f.rgbaSha256);assert.equal(v.frames[i].rgbaSha256,f.rgbaSha256);assert.deepEqual([png.width,png.height],n.manifest.frameSize);
  }
  if(c.guidedScene==='piece'){assert.deepEqual(n.collisionReadiness.map(o=>o.phase),['after-success-still','after-encoding-failure','after-configuration']);for(const o of n.collisionReadiness){assert(o.ready);assert.equal(o.minObservationMs,600);assert(o.samples.at(-1).elapsedMs>=600&&o.samples.at(-1).elapsedMs<6000);assert(o.samples.slice(-3).every(h=>h.collisionStatus==='ready'));for(const h of o.samples){assert(h.collisionEnabled);assert.equal(h.deviceLost,false);assert(Math.abs(h.simulatedSeconds-n.before.simulatedSeconds)<.05);}}}
  if(c.reusedReceipt){
    assert.equal(c.quality,'safe');assert(c.reusedReceipt?.receivedBeforeThisCampaign);const original=resolve(c.reusedReceipt.path);assert.equal(original,resolve('artifacts/native-alpha-guided-exports-2026-10-12/safe-r2',c.guidedScene));const originalBytes=await readFile(join(original,'report.json'));assert.equal(sha256(originalBytes),c.nativeReportSha256);assert.equal(sha256(originalBytes),c.reusedReceipt.nativeReportSha256);
    for(const f of v.receipts)assert.deepEqual(await readFile(join(original,f.file)),await readFile(join(path,f.file)));
  }else assert.equal(c.reusedReceipt,null);
  const stills=v.receipts.filter(f=>f.file.startsWith('flame-lab-capture-hq-'));assert.equal(stills.length,3);
  const rgba=await Promise.all(stills.map(async f=>utilsBundle.PNG.sync.read(await readFile(join(path,f.file))).data));assert.deepEqual(rgba[0],rgba[1]);assert.deepEqual(rgba[0],rgba[2]);
  assert.deepEqual(n.cancellations.map(c=>c.method),['button','escape']);for(const cancellation of n.cancellations){assert.equal(cancellation.partialDownloads,0);assert(Math.abs(cancellation.restored.simulatedSeconds-n.before.simulatedSeconds)<.05);}assert.match(n.encodingFailure,/encoder une image/);
  const controls=JSON.parse(n.manifest.controlsFingerprint).bakeSource.document.controls,json=await readFile(join(path,'flame-lab.config.json')),bundle=await readFile(join(path,'scene.flame-scene')),decoded=await decodeSceneConfiguration(new Blob([json]),new Blob([bundle]),controls);
  assert.equal(decoded.snapshot.document.schemaVersion,VOLUME_SCENE_SCHEMA_VERSION);assert.equal(decoded.snapshot.document.controls.emissionReconstruction,false);assert.equal(decoded.snapshot.document.quality,c.quality);assert.equal(decoded.snapshot.document.simulationTime,0);assert(decoded.snapshot.document.controls.paused);assert.equal(decoded.snapshot.fields,undefined);
  assert.equal(decoded.configuration.look.flame.enabled,false);assert.equal(decoded.configuration.look.optics.enabled,false);assert.equal(decoded.configuration.look.postEmissionFusion,false);assert.equal(decoded.configuration.look.sceneLights,false);
  assert.equal(decoded.snapshot.document.emitters.length,1);assert.equal(decoded.snapshot.document.emitters[0].id,sceneLibraryEmitterId(c.guidedScene));assert.deepEqual(decoded.snapshot.document.emitters[0].settings,n.beforeEmitterScene.emitters[0].settings);assert.deepEqual(decoded.snapshot.document.emitters[0].selectedPrimitiveIds,asset.selectedPrimitiveIds);
  assert.equal(decoded.snapshot.assets.length,1);assert.equal(decoded.snapshot.assets[0].files.length,1);const f=decoded.snapshot.assets[0].files[0];assert.equal(f.name,asset.fileName);assert.equal(f.size,asset.bytes);assert.equal(sha256(new Uint8Array(await f.arrayBuffer())),asset.sha256);
  cases.push({quality:c.quality,guidedScene:c.guidedScene,path:c.path,grid:c.grid,raySteps:n.before.raySteps,renderScale:n.before.renderScale,pressureIterations:n.before.pressureIterations,longBakeWallMs:n.longBakeWallMs,warnings:n.warnings.length,downloads:9,sequenceFrames:64,sequenceSeconds:32,assetVerified:true,restoredPixelsExact:true});
}
const corruptions=[m=>m.status='fail',m=>m.errors.push('GPU error'),m=>m.runtimeSourceSha256='0'.repeat(64),m=>m.sourceAfter.sha256='0'.repeat(64),m=>m.cases.pop(),m=>m.cases[0].quality='safe',m=>m.cases[0].guidedScene='other',m=>m.cases[0].downloads=8,m=>m.cases[0].sequenceFrames=63,m=>m.cases[0].grid=[1,1,1],m=>m.requested.sequenceSeconds=12,m=>m.scope.performanceBaseline=true,m=>m.reuseSafeReceipts=!m.reuseSafeReceipts];
for(const change of corruptions){const bad=structuredClone(r);change(bad);assert.throws(()=>validateMatrix(bad));}
assert.equal(sha256(await readFile(new URL(import.meta.url))),selfBefore);
const review={method:'independent-native-alpha-guided-export-profile-matrix-review-v1',result:'pass',...expected,readerSha256:selfBefore,reportSha256:sha256(reportBytes),cases,receipts,completedCases:15,guidedScenes:3,nativeExportProfiles:5,nativeCompletedDownloads:135,reusedNativeCases:r.cases.filter(c=>c.reusedReceipt).length,newNativeCases:r.cases.filter(c=>!c.reusedReceipt).length,newNativeDownloads:r.cases.filter(c=>!c.reusedReceipt).length*9,newNativeSequenceFrames:r.cases.filter(c=>!c.reusedReceipt).length*64,nativeSequenceFrames:960,sourceConfigurationPairs:15,sequenceSeconds:32,guidedAssetsVerified:15,corruptionGuards:corruptions.length,allFiveExportProfilesQualified:true,allNativeRuntimeFeaturesQualified:false,experimentalCacheExportsQualified:false,performanceBaseline:false,physicalQualification:false,windowsNvidia:false};
await writeFile(join(dir,'review.json'),JSON.stringify(review,null,2)+'\n');console.log('[native-guided-matrix-review] PASS 15 cases, 135 downloads, 960 received PNG, thirteen corruption guards');
