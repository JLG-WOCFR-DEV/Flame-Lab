import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createSceneConfiguration,decodeSceneConfiguration,parseSceneConfiguration,restartConfigurationSnapshot,MAX_CONFIGURATION_BYTES} from '../src/scene/sceneConfiguration.ts';
import {validateSharedFlameReport} from './shared-flame-report.mjs';
import {sanitizeVolumeSceneDocument} from '../src/scene/sceneDocument.ts';
import {encodeVolumeSceneBundle} from '../src/scene/scenePersistence.ts';
import {sha256Hex} from '../src/scene/checksum.ts';
const prior=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/bake-checkpoint-report.json.gz',import.meta.url))));
const reference=prior.cases.find(c=>c.kind==='torch'&&c.quality==='safe'),controls=reference.before.cpu.controls;
const document=sanitizeVolumeSceneDocument({...reference.before.cpu.document,savedAt:'2026-10-10T00:00:00.000Z'},controls);
const camera=reference.before.cpu.camera;
const look={flame:{enabled:true,activeBox:false,lifespanSeconds:1,shreddingPerSecond:.1,smokePerSecond:.2,heatTarget:6,heatStrengthPerSecond:2,expansionPerSecond:.01},
 optics:{enabled:true,opacity:.4,brightness:1,reconstruction:'linear',depthMode:'historical'},postEmissionFusion:false,sceneLights:false};
const snapshot={document,assets:[],cameraPose:camera,fields:{invalid:'must not transfer'},woodVfx:[{invalid:'must not transfer'}],visualFloorStain:{invalid:'must not transfer'}};
const before=structuredClone(snapshot),artifact=await createSceneConfiguration(snapshot,look),decoded=await decodeSceneConfiguration(artifact.json,artifact.bundle,controls);
assert.deepEqual(snapshot,before);assert.equal(decoded.snapshot.document.simulationTime,0);assert.equal(decoded.snapshot.document.controls.paused,true);assert.equal(decoded.snapshot.fields,undefined);assert.equal(decoded.snapshot.woodVfx,undefined);assert.equal(decoded.snapshot.visualFloorStain,undefined);assert.deepEqual(decoded.configuration.look,look);assert.deepEqual(decoded.configuration.camera,camera);
const second=await createSceneConfiguration(snapshot,look),secondDecoded=await decodeSceneConfiguration(second.json,second.bundle,controls);
// Bundle createdAt is a wall-clock export timestamp; recipe migration is deterministic.
assert.deepEqual(secondDecoded.snapshot.document,decoded.snapshot.document);
assert.deepEqual({...second.configuration,bundle:null},{...artifact.configuration,bundle:null});
const timeline=structuredClone(snapshot);timeline.document.emitters[0].settings.timelineEnabled=true;const reset=restartConfigurationSnapshot(timeline);assert.equal(reset.document.emitters[0].lifecycle,'off');assert.equal(reset.document.emitters[0].envelope,0);assert.equal(reset.document.emitters[0].timelineIgniteTriggered,false);
const corruptions=[c=>c.schemaVersion=2,c=>c.runtimeContract='future',c=>c.sourcePolicy='resume',c=>c.extra=1,c=>c.look.flame.enabled=1,c=>c.look.flame.heatTarget=13,c=>c.look.optics.reconstruction='cubic',c=>c.look.optics.opacity=-1,c=>c.look.sceneLights='false',c=>c.camera.position=[1,2],c=>c.camera.fov=Infinity,c=>c.bundle.fileName='../scene.flame-scene',c=>c.bundle.bytes=-1,c=>c.bundle.sha256='x',c=>c.appVersion=''];
for(const mutate of corruptions){const c=structuredClone(artifact.configuration);mutate(c);assert.throws(()=>parseSceneConfiguration(c));}
await assert.rejects(()=>decodeSceneConfiguration(new Blob([' '.repeat(MAX_CONFIGURATION_BYTES+1)]),artifact.bundle,controls),/volumineuse/);
const wrong=new Uint8Array(await artifact.bundle.arrayBuffer());wrong[wrong.length-1]^=1;await assert.rejects(()=>decodeSceneConfiguration(artifact.json,new Blob([wrong]),controls),/corrompu/);
const held={schemaVersion:1,id:'held',kind:'flamethrower',startedAtSimulationTime:15,radius:.2,amountPerSecond:2,seed:3,points:[{x:0,y:1,z:0}],direction:{x:0,y:1,z:0},streamLength:3,sustain:true};
const jet=await createSceneConfiguration(snapshot,look,held);assert.equal(jet.configuration.heldInteraction.startedAtSimulationTime,0);assert.equal(held.startedAtSimulationTime,15);await decodeSceneConfiguration(jet.json,jet.bundle,controls);
const enhanced=await createSceneConfiguration(snapshot,look,{...held,flamethrowerEnvelope:'smooth-flamethrower-v1',cameraShake:true});
const enhancedRead=await decodeSceneConfiguration(enhanced.json,enhanced.bundle,controls);
const water=await createSceneConfiguration(snapshot,look,{...held,kind:'water',waterResponse:'visual-water-steam-v1'});
const waterRead=await decodeSceneConfiguration(water.json,water.bundle,controls);
assert.equal(waterRead.configuration.heldInteraction.waterResponse,'visual-water-steam-v1');
for(const patch of[{waterResponse:'future'},{kind:'ignition'}]){const c=structuredClone(water.configuration);Object.assign(c.heldInteraction,patch);assert.throws(()=>parseSceneConfiguration(c));}
assert.equal(enhancedRead.configuration.heldInteraction.flamethrowerEnvelope,'smooth-flamethrower-v1');assert.equal(enhancedRead.configuration.heldInteraction.cameraShake,true);
for(const patch of [{flamethrowerEnvelope:'future'},{cameraShake:1},{kind:'water',flamethrowerEnvelope:'smooth-flamethrower-v1'}]){
 const c=structuredClone(enhanced.configuration);Object.assign(c.heldInteraction,patch);assert.throws(()=>parseSceneConfiguration(c));
}
const orphan=await createSceneConfiguration(snapshot,look,{...held,targetEmitterId:'absent'});await assert.rejects(()=>decodeSceneConfiguration(orphan.json,orphan.bundle,controls),/absent/);
const assetDoc=structuredClone(document);assetDoc.emitters[0].source='gltf';assetDoc.emitters[0].assetId='configuration-fixture';
const bytes=readFileSync(new URL('../public/fixtures/surface-emitter-regression.gltf',import.meta.url));
const assets=await createSceneConfiguration({document:assetDoc,cameraPose:camera,assets:[{id:'configuration-fixture',files:[new File([bytes],'fixture.gltf',{type:'model/gltf+json',lastModified:0})]}]},look);
const assetImport=await decodeSceneConfiguration(assets.json,assets.bundle,controls);assert.equal(assetImport.snapshot.assets.length,1);assert.equal(await sha256Hex(assetImport.snapshot.assets[0].files[0]),await sha256Hex(new Blob([bytes])));
const data=new Uint8Array(await assets.bundle.arrayBuffer());data[data.length-1]^=1;const badBundle=new Blob([data]),badConfig={...assets.configuration,bundle:{...assets.configuration.bundle,sha256:await sha256Hex(badBundle)}};await assert.rejects(()=>decodeSceneConfiguration(new Blob([JSON.stringify(badConfig)]),badBundle,controls),/checksum|SHA|intégrité|corrompu/i);
for(const mutate of [s=>s.document.emitters[0].timelineIgniteTriggered=true,s=>s.document.emitters[0].envelope=.4,s=>s.document.appVersion='future-app']){
 const state=restartConfigurationSnapshot(snapshot);mutate(state);const bundle=await encodeVolumeSceneBundle(state,{includeFields:false}),configuration={...artifact.configuration,bundle:{...artifact.configuration.bundle,bytes:bundle.size,sha256:await sha256Hex(bundle)}};
 await assert.rejects(()=>decodeSceneConfiguration(new Blob([JSON.stringify(configuration)]),bundle,controls),/transitoire/);
}
console.log(`[scene-configuration] PASS recipe restart/immutable deterministic pair/assets/held jet and ${corruptions.length} schema corruptions, oversize, outer and chunk checksum, missing source reference, three transient/source inconsistencies; CPU only.`);

const frozenIntegrationBytes=gunzipSync(readFileSync(new URL('./fixtures/shared-flame-report.json.gz',import.meta.url)));
assert.equal(await sha256Hex(new Blob([frozenIntegrationBytes])),'a12e18ae52415403e56d7b72f7a021705bc122e8f9414d9f8c426415f992a6e5');
assert.equal(validateSharedFlameReport(JSON.parse(frozenIntegrationBytes)).caseCount,25);
console.log('[scene-configuration] Frozen 25-case integration report SHA and semantic/lifecycle guards PASS; historical GPU evidence, no GPU launched by this CPU check.');

await import('./test-directional-integration-evidence.mjs');
