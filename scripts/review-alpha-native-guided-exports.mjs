/** Independent receipt reader; identities are required rather than inferred from a report. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {decodeSceneConfiguration} from '../src/scene/sceneConfiguration.ts';
import {sha256} from './build-provenance/identity.mjs';
import {VOLUME_QUALITY_PROFILES} from '../src/volume/quality.ts';
import {VOLUME_SCENE_SCHEMA_VERSION} from '../src/scene/sceneDocument.ts';
import {SCENE_LIBRARY_ASSETS} from '../src/workbench/sceneLibraryAssets.ts';
import {sceneLibraryEmitterId} from '../src/workbench/sceneLibrary.ts';
const arg=name=>{const i=process.argv.indexOf('--'+name);assert(i>=0,'Missing --'+name);return process.argv[i+1];};
const buildId=arg('build-id'),runtime=arg('runtime-sha'),outputs=arg('outputs-sha');
const guidedScene=arg('guided-scene');assert(Object.hasOwn(SCENE_LIBRARY_ASSETS,guidedScene));const asset=SCENE_LIBRARY_ASSETS[guidedScene];
const quality=process.argv.includes('--quality')?arg('quality'):'safe',profileDefaults=process.argv.includes('--profile-defaults');
assert(Object.hasOwn(VOLUME_QUALITY_PROFILES,quality));const profile=VOLUME_QUALITY_PROFILES[quality];
for(const id of [buildId,runtime,outputs])assert.match(id,/^[a-f0-9]{64}$/);
const out=resolve(process.argv[2]),selfBefore=sha256(await readFile(new URL(import.meta.url))),reportBytes=await readFile(join(out,'report.json')),r=JSON.parse(reportBytes);
assert.equal(r.method,'native-alpha-guided-png-sequence-long-bake-receipt-v1');assert.equal(r.result,'PASS');assert.deepEqual(r.errors,[]);
assert.equal(r.buildId,buildId);assert.equal(r.sourceSha256,runtime);assert.equal(r.attestation.identity.buildId,buildId);assert.equal(r.attestation.identity.sourceSha256,runtime);assert.equal(r.attestation.outputsSha256,outputs);assert.deepEqual(r.attestation.renderer,r.attestation.identity);
assert.equal(r.manifest.alphaMethod,'scene-coverage-transmittance-max-emission-v1');assert.equal(r.guidedScene,guidedScene);assert.deepEqual(r.guidedAsset,asset);assert.equal(r.frameCount,64);assert.equal(r.fps,2);assert.equal(r.before.quality,quality);assert.deepEqual(r.before.grid,[...profile.grid]);
if(profileDefaults){assert.equal(r.profileDefaults,true);assert.equal(r.quality,quality);assert.equal(r.before.raySteps,profile.defaultRaySteps);assert.equal(r.before.renderScale,profile.defaultRenderScale);assert.equal(r.before.pressureIterations,profile.defaultPressureIterations);assert.equal(r.runnerSha256,sha256(await readFile(new URL('./run-alpha-guided-export-qa-electron.mjs',import.meta.url))));}assert.equal(r.before.adapter.isFallback,false);assert.equal(r.before.deviceLost,false);
const receipts=[];
for(const d of r.downloads){assert.equal(d.state,'completed');assert(/^[a-zA-Z0-9_.-]+$/.test(d.fileName));const b=await readFile(join(out,d.fileName));assert.equal(b.length,d.bytes);assert(b.length>0);receipts.push({file:d.fileName,bytes:b.length,sha256:sha256(b)});}
assert.equal(receipts.length,9);assert.equal(new Set(receipts.map(d=>d.file)).size,9);
const zipped=spawnSync('python3',['-c',`import sys,json,zipfile,base64
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 m=json.loads(z.read('sequence.json'))
 assert z.namelist()==['sequence.json','README.txt']+[f['fileName'] for f in m['frames']]
 assert all(i.compress_type==zipfile.ZIP_STORED for i in z.infolist())
 print(json.dumps({'manifest':m,'frames':[base64.b64encode(z.read(f['fileName'])).decode() for f in m['frames']]}))`,join(out,r.archive.fileName)],{encoding:'utf8',maxBuffer:256*1024*1024});
assert.equal(zipped.status,0,zipped.stderr);const z=JSON.parse(zipped.stdout),m=z.manifest;assert.deepEqual(m,r.manifest);
assert.equal(sha256(await readFile(join(out,r.archive.fileName))),r.archive.sha256);
assert.equal(m.frameCount,64);assert.equal(m.fps,2);assert.equal(m.durationSeconds,32);assert.equal(m.frames.length,64);assert.equal(r.frames.length,64);
const frames=[];
for(let i=0;i<64;i++){
 const meta=m.frames[i],record=r.frames[i],bytes=Buffer.from(z.frames[i],'base64'),png=utilsBundle.PNG.sync.read(bytes);
 assert.equal(meta.fileName,`frames/flame_${String(i+1).padStart(4,'0')}.png`);assert.equal(meta.simulationStep,i*60);assert.equal(meta.simulationTime,i/2);assert.deepEqual([png.width,png.height],m.frameSize);
 assert.equal(sha256(bytes),record.sha256);assert.equal(sha256(png.data),record.rgbaSha256);assert.deepEqual(await readFile(join(out,'received-sequence',meta.fileName)),bytes);
 let nonzero=0,partial=0,transparent=0;for(let k=3;k<png.data.length;k+=4){if(png.data[k]===0)transparent++;else{nonzero++;if(png.data[k]<255)partial++;}}
 for(const [k,v] of Object.entries({nonzero,partial,transparent}))assert.equal(record[k],v);
 if(i>0)assert(nonzero>0&&transparent>0);frames.push({file:meta.fileName,rgbaSha256:sha256(png.data),nonzero,partial,transparent});
}
assert(new Set(frames.map(f=>f.rgbaSha256)).size>2);
assert(frames.some(f=>f.partial>0),'No intermediate alpha anywhere in the live sequence');
const stills=receipts.filter(d=>d.file.startsWith('flame-lab-capture-hq-'));assert.equal(stills.length,3);
const images=await Promise.all(stills.map(async d=>utilsBundle.PNG.sync.read(await readFile(join(out,d.file)))));assert.deepEqual(images[0].data,images[1].data);assert.deepEqual(images[0].data,images[2].data);assert.equal(sha256(images[0].data),r.restoredImage.rgbaSha256);assert.equal(r.restoredImage.pixelDifference,0);
assert.deepEqual(r.cancellations.map(c=>c.method),['button','escape']);for(const c of r.cancellations){assert.equal(c.partialDownloads,0);assert(Math.abs(c.restored.simulatedSeconds-r.before.simulatedSeconds)<.05);}assert.match(r.encodingFailure,/encoder une image/);assert(Math.abs(r.afterFailure.simulatedSeconds-r.before.simulatedSeconds)<.05);
const config=await readFile(join(out,'flame-lab.config.json')),bundle=await readFile(join(out,'scene.flame-scene'));assert.equal(sha256(config),r.configuration.jsonSha256);assert.equal(sha256(bundle),r.configuration.bundleSha256);
const provenance=JSON.parse(m.controlsFingerprint).bakeSource,decoded=await decodeSceneConfiguration(new Blob([config]),new Blob([bundle]),provenance.document.controls);
assert.equal(decoded.snapshot.document.schemaVersion,VOLUME_SCENE_SCHEMA_VERSION);assert.equal(decoded.snapshot.document.quality,quality);if(profileDefaults){assert.equal(decoded.snapshot.document.controls.raySteps,profile.defaultRaySteps);assert.equal(decoded.snapshot.document.controls.renderScale,profile.defaultRenderScale);assert.equal(decoded.snapshot.document.controls.pressureIterations,profile.defaultPressureIterations);}assert.equal(decoded.snapshot.document.controls.emissionReconstruction,false);assert.equal(decoded.snapshot.document.simulationTime,0);assert.equal(decoded.snapshot.document.controls.paused,true);assert.equal(decoded.snapshot.fields,undefined);assert.equal(decoded.configuration.look.flame.enabled,false);assert.deepEqual(decoded.snapshot.document.emitters[0].settings,r.beforeEmitterScene.emitters[0].settings);assert.deepEqual(decoded.snapshot.document.emitters[0].settings,provenance.document.emitters[0].settings);assert.equal(decoded.snapshot.document.emitters[0].id,sceneLibraryEmitterId(guidedScene));assert.equal(decoded.snapshot.document.emitters.length,1);
assert.deepEqual(decoded.snapshot.document.emitters[0].selectedPrimitiveIds,asset.selectedPrimitiveIds);
assert.equal(decoded.snapshot.assets.length,1);assert.equal(decoded.snapshot.assets[0].files.length,1);const receivedAsset=decoded.snapshot.assets[0].files[0];assert.equal(receivedAsset.name,asset.fileName);assert.equal(receivedAsset.size,asset.bytes);assert.equal(sha256(new Uint8Array(await receivedAsset.arrayBuffer())),asset.sha256);
assert.equal(decoded.configuration.look.optics.enabled,false);assert.equal(decoded.configuration.look.postEmissionFusion,false);assert.equal(decoded.configuration.look.sceneLights,false);
for(const health of [r.before,r.afterSuccess,r.afterFailure,r.afterConfiguration]){assert.equal(health.deviceLost,false);assert.equal(health.quality,quality);assert.deepEqual(health.grid,[...profile.grid]);assert.equal(health.collisionEnabled,guidedScene==='piece');if(guidedScene==='piece')assert.equal(health.collisionStatus,'ready');}
for(const scene of [r.beforeEmitterScene,r.afterSuccessEmitterScene,r.afterFailureEmitterScene,r.afterConfigurationEmitterScene]){assert.equal(scene.emitters.length,1);assert.equal(scene.emitters[0].id,sceneLibraryEmitterId(guidedScene));assert.deepEqual(scene.emitters[0].settings,r.beforeEmitterScene.emitters[0].settings);assert.deepEqual(scene.emitters[0].model.fileNames,[asset.fileName]);assert(Math.abs(scene.timelineTime-r.beforeEmitterScene.timelineTime)<.05);}
assert.equal(Boolean(decoded.snapshot.document.emitters[0].settings.floorFilmSource),guidedScene==='nappe');assert.equal(Boolean(decoded.snapshot.document.emitters[0].settings.woodVfxSource),guidedScene==='bois');
if(guidedScene==='piece'){assert.deepEqual(r.collisionReadiness.map(o=>o.phase),['after-success-still','after-encoding-failure','after-configuration']);for(const o of r.collisionReadiness){assert(o.ready);assert.equal(o.minObservationMs,600);assert(o.samples.at(-1).elapsedMs>=600&&o.samples.at(-1).elapsedMs<6000);assert(o.samples.slice(-3).every(h=>h.collisionStatus==='ready'));for(const h of o.samples){assert(h.collisionEnabled);assert.equal(h.deviceLost,false);assert(Math.abs(h.simulatedSeconds-r.before.simulatedSeconds)<.05);}}}
const consumerBytes=await readFile(join(out,'consumer-report.json')),consumer=JSON.parse(consumerBytes);assert.equal(consumer.result,'PASS');assert.equal(consumer.buildId,buildId);assert.equal(consumer.nativeReportSha256,sha256(reportBytes));assert.deepEqual(consumer.errors,[]);assert(consumer.cadenceMs.observed.every(v=>Math.abs(v-500)<=100));
for(const d of [...consumer.screenshots,...consumer.finalFrame.screenshots]){const b=await readFile(join(out,d.file));assert.equal(sha256(b),d.sha256);utilsBundle.PNG.sync.read(b);}
assert.equal(sha256(await readFile(new URL(import.meta.url))),selfBefore);
const review={method:'independent-native-alpha-guided-export-receipt-review-v1',result:'pass',buildId,runtimeSourceSha256:runtime,outputsSha256:outputs,readerSha256:selfBefore,nativeReportSha256:sha256(reportBytes),consumerReportSha256:sha256(consumerBytes),guidedScene,assetVerified:true,sequenceSeconds:32,quality,profileDefaults,requestedControls:r.requestedControls,receipts,frames,restoredStillPixelsExact:true,sceneSchema:VOLUME_SCENE_SCHEMA_VERSION,configurationSchema:1,bundleVersion:2,scope:{experimentalFlame:false,portableCheckpoint:false,fiveNativeProfiles:false,performanceBaseline:false,windowsNvidia:false}};
await writeFile(join(out,'received-review.json'),JSON.stringify(review,null,2)+'\n');console.log('[native-guided-exports-review] PASS',guidedScene,receipts.length,'downloads',frames.length,'PNG');
