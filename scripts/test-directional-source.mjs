import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {createDirectionalSource,parseDirectionalSource,directionalSourceDirection,directionalSourceWeight,DIRECTIONAL_SWEEP_METHOD} from '../src/volume/directionalSource.ts';
const source={...createDirectionalSource(),directionLocal:[1,0,0],sweep:{method:DIRECTIONAL_SWEEP_METHOD,axisLocal:[0,1,0],amplitudeRadians:Math.PI/4,periodSeconds:4,startsAt:1}};
const near=(a,b,e=1e-10)=>assert(Math.abs(a-b)<e,`${a} != ${b}`);
assert.deepEqual(directionalSourceDirection(source,0),[1,0,0]);assert.deepEqual(directionalSourceDirection(source,1),[1,0,0]);
let d=directionalSourceDirection(source,2);near(d[0],Math.SQRT1_2);near(d[2],-Math.SQRT1_2);d=directionalSourceDirection(source,4);near(d[2],Math.SQRT1_2);near(directionalSourceDirection(source,5)[0],1);
for(let i=0;i<200;i++)near(Math.hypot(...directionalSourceDirection(source,i/13)),1);
assert.deepEqual(directionalSourceDirection(source,2),directionalSourceDirection(source,2),'render cadence cannot alter sweep');assert.throws(()=>directionalSourceDirection(source,NaN));
assert.equal(directionalSourceWeight(source,[.2,0,0],[0,0,0],[1,0,0]),1);assert.equal(directionalSourceWeight(source,[3,0,0],[0,0,0],[1,0,0]),0);assert.equal(directionalSourceWeight(source,[0,source.radius,0],[0,0,0],[1,0,0]),0);
const copy=parseDirectionalSource(source);copy.originLocal[0]=10;copy.sweep.axisLocal[0]=1;assert.equal(source.originLocal[0],0);assert.equal(source.sweep.axisLocal[0],0);
for(const bad of [{...source,speed:21},{...source,radius:NaN},{...source,directionLocal:[0,0,0]},{...source,method:'future'},{...source,extra:1},{...source,sweep:undefined},{...source,sweep:{...source.sweep,axisLocal:[2,0,0]}},{...source,sweep:{...source.sweep,periodSeconds:0}}])assert.throws(()=>parseDirectionalSource(bad),/Source directionnelle invalide/);
const vite=await createServer({root:process.cwd(),logLevel:'silent',server:{middlewareMode:true}});
try{
 const {DEFAULT_VOLUME_CONTROLS:defaults}=await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
 const {createVolumeSceneDocument,sanitizeVolumeSceneDocument}=await vite.ssrLoadModule('/src/scene/sceneDocument.ts');
 const {createEmitterSettingsFromControls,sanitizeEmitterSettings}=await vite.ssrLoadModule('/src/volume/multiEmitter.ts');
 const {emitterSourcePresentation}=await vite.ssrLoadModule('/src/workbench/emitterSourcePresentation.ts');
 assert.equal(emitterSourcePresentation({settings:{directionalSource:source},lifecycle:'off'}).action,'Activer la source VFX');assert.equal(emitterSourcePresentation({settings:{directionalSource:source},lifecycle:'burning'}).label,'Source active');
 const {VolumeSceneHistory}=await vite.ssrLoadModule('/src/scene/sceneHistory.ts');
 const {encodeVolumeSceneBundle,decodeVolumeSceneBundle,loadVolumeSceneAutosave,saveVolumeSceneAutosave,clearVolumeSceneAutosave}=await vite.ssrLoadModule('/src/scene/scenePersistence.ts');
 const {createAuthoredFlowForce}=await vite.ssrLoadModule('/src/volume/authoredFlowForces.ts');
 const {volumeEmitterSceneOps}=await vite.ssrLoadModule('/src/volume/engine/volumeEmitterSceneOps.ts');
 const {MeshStandardMaterial}=await import('three/webgpu');
 const model=volumeEmitterSceneOps.createPrimitiveModel.call({createEmitterSurfaceMaterial:()=>new MeshStandardMaterial(),attachEmitterWireframe(){}},'sphere','recipe');
 const sphereIds=new Set(model.catalog.primitives.map(p=>p.info.id));
 model.root.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
 const {SOURCE_RECIPES,createSourceRecipeSnapshot}=await vite.ssrLoadModule('/src/workbench/sourceRecipes.ts');
 for(const recipe of SOURCE_RECIPES){const snapshot=createSourceRecipeSnapshot(recipe.id,defaults,'safe','test'),clean=sanitizeVolumeSceneDocument(snapshot.document,defaults);assert.equal(snapshot.assets.length,0);assert(clean.emitters[0].selectedPrimitiveIds.every(id=>sphereIds.has(id)));assert.equal(clean.emitters[0].selectedPrimitiveIds.length,1);assert.equal(clean.schemaVersion,11);assert.equal(clean.controls.paused,true);assert.equal(clean.emitters[0].settings.directionalSource.method,'directional-emitter-source-v1');if(recipe.id==='blown-smoke'){assert.equal(clean.emitters[0].settings.temperature,0);assert.equal(clean.controls.buoyancy,0);}assert.equal(clean.controls.flowForces.length,['vortex','impulse'].includes(recipe.id)?1:0);snapshot.document.emitters[0].settings.directionalSource.originLocal[0]=99;assert.equal(createSourceRecipeSnapshot(recipe.id,defaults,'safe','test').document.emitters[0].settings.directionalSource.originLocal[0],0);}
 const controls={...defaults,flowForces:[createAuthoredFlowForce('wind','wind')]};
 const settings={...createEmitterSettingsFromControls(defaults),directionalSource:source};
 const scene={emitters:[{id:'jet',slot:0,assetId:null,name:'Jet',model:{source:'sphere',selectedPrimitiveIds:[]},settings,lifecycle:'burning',envelope:1,transform:{position:[0,2,0],quaternion:[0,0,0,1],scale:[1,1,1]},timelineIgniteTriggered:false,timelineExtinguishTriggered:false}],timelineTime:2,timelineClearTriggered:false};
 const doc=createVolumeSceneDocument({appVersion:'test',controls,quality:'safe',fieldMigrationMode:'reset',emitterScene:scene});assert.equal(doc.schemaVersion,11);assert.deepEqual(doc.emitters[0].settings.directionalSource,source);
 for(let v=1;v<=7;v++){const old=sanitizeVolumeSceneDocument({...doc,schemaVersion:v},defaults);assert.equal(old.emitters[0].settings.directionalSource,undefined);assert.equal(old.controls.flowForces.length,v>=7?1:0);}
 const history=new VolumeSceneHistory();history.push(doc,{label:'source'});doc.emitters[0].settings.directionalSource.originLocal[0]=42;assert.equal(history.peekUndo().emitters[0].settings.directionalSource.originLocal[0],0);
 const storage=new Map();globalThis.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};storage.set('flame-lab:volume-scene:v7',JSON.stringify({...history.peekUndo(),schemaVersion:7}));const migrated=loadVolumeSceneAutosave(defaults);assert.equal(migrated.schemaVersion,11);assert.equal(migrated.emitters[0].settings.directionalSource,undefined);assert.equal(migrated.controls.flowForces.length,1);saveVolumeSceneAutosave(history.peekUndo());assert(storage.has('flame-lab:volume-scene:v11'));assert(!storage.has('flame-lab:volume-scene:v7'));assert.deepEqual(loadVolumeSceneAutosave(defaults).emitters[0].settings.directionalSource,source);clearVolumeSceneAutosave();assert.equal(storage.size,0);
 const original=history.peekUndo(),bytes=await encodeVolumeSceneBundle({document:original,assets:[]}),decoded=await decodeVolumeSceneBundle(bytes,defaults);assert.deepEqual(decoded.document.emitters[0].settings.directionalSource,source);
 const raw=new Uint8Array(await bytes.arrayBuffer()),view=new DataView(raw.buffer),n=view.getUint32(12,true),header=JSON.parse(new TextDecoder().decode(raw.subarray(16,16+n)));header.scene.emitters[0].settings.directionalSource.method='future';const encoded=new TextEncoder().encode(JSON.stringify(header)),corrupt=new Uint8Array(16+encoded.length+raw.length-16-n);corrupt.set(raw.subarray(0,16));new DataView(corrupt.buffer).setUint32(12,encoded.length,true);corrupt.set(encoded,16);corrupt.set(raw.subarray(16+n),16+encoded.length);await assert.rejects(()=>decodeVolumeSceneBundle(new Blob([corrupt]),defaults),/Source directionnelle invalide/);
 assert.throws(()=>sanitizeEmitterSettings({...settings,floorFilmSource:{method:'finite-floor-film-source-v1',centerXZ:[0,0],radiiXZ:[1,1],fuelAmount:1,ignitionOffset:[0,0],ignitionRadius:.2}}));
 console.log('[directional-source] local sweep/support, strict inputs, immutable history, scene1-7 migration preserving force7, bundle2 roundtrip/corruption PASS; CPU only');
// Prescribed source looks remain serializable and independent of the previous recipe.
const coldLook=createSourceRecipeSnapshot('blown-smoke',defaults,'safe','test');
assert.equal(coldLook.document.controls.pointLightIntensity,0);assert.equal(coldLook.document.controls.fireIntensity,0);assert.equal(coldLook.document.controls.keyLightIntensity,320);
const jetLook=createSourceRecipeSnapshot('animated-jet',coldLook.document.controls,'safe','test');
assert.equal(jetLook.document.controls.fireIntensity,26);assert.equal(jetLook.document.controls.glowSpread,3.5);assert.equal(jetLook.document.controls.pointLightIntensity,6.4);
assert.equal(jetLook.document.controls.flickerAmount,1);assert.equal(coldLook.document.controls.flickerAmount,0);
const authoredOld=sanitizeVolumeSceneDocument({...jetLook.document,controls:{...jetLook.document.controls,flickerAmount:undefined,fireIntensity:35,glowSpread:4.05,pointLightIntensity:5}},defaults);
assert.equal(authoredOld.controls.flickerAmount,0);
assert.equal(authoredOld.controls.fireIntensity,35);assert.equal(authoredOld.controls.glowSpread,4.05);assert.equal(authoredOld.controls.pointLightIntensity,5);
console.log('[directional-source] Calibrated cold proxy-off and hot proxy recovery; existing authored look values preserved.');

}finally{await vite.close()}

