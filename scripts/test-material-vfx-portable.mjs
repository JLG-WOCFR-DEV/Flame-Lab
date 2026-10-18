import assert from 'node:assert/strict';
import {createServer} from 'vite';
import * as THREE from 'three/webgpu';
import {createSurfaceMaterialAuthorState} from '../src/interactions/materialPresets.ts';
import {materialVfxProfile,createWoodVfxState,stepWoodVfx,snapshotWoodVfx,restoreWoodVfx} from '../src/interactions/woodVfxSource.ts';
const vite=await createServer({root:new URL('..',import.meta.url).pathname,appType:'custom',logLevel:'silent',server:{middlewareMode:true,hmr:false}});
let host,geometry,base;
try{
 const {VolumeFireEngine}=await vite.ssrLoadModule('/src/volume/VolumeFireEngine.ts');
 const {inspectSurfaceEmitter}=await vite.ssrLoadModule('/src/volume/SurfaceEmitterSampler.ts');
 const {DEFAULT_VOLUME_CONTROLS}=await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
 const {sanitizeVolumeSceneDocument}=await vite.ssrLoadModule('/src/scene/sceneDocument.ts');
 const {encodeVolumeSceneBundle,decodeVolumeSceneBundle}=await vite.ssrLoadModule('/src/scene/scenePersistence.ts');
 const {SceneAssetStore}=await vite.ssrLoadModule('/src/scene/SceneAssetStore.ts');
 const {restartConfigurationSnapshot}=await vite.ssrLoadModule('/src/scene/sceneConfiguration.ts');
 const {createBakeSourceProvenance,readBakeSourceProvenance}=await vite.ssrLoadModule('/src/volume/bakeSourceProvenance.ts');
 const ops=await vite.ssrLoadModule('/src/volume/woodVfxSourceOps.ts');
 const {volumeEmitterSceneOps}=await vite.ssrLoadModule('/src/volume/engine/volumeEmitterSceneOps.ts');
 geometry=new THREE.BoxGeometry(1,1,1);base=volumeEmitterSceneOps.createEmitterSurfaceMaterial.call({});base.color.setHex(0xff0000);
 const mesh=new THREE.Mesh(geometry,base),root=new THREE.Group();root.add(mesh);
 const catalog=inspectSurfaceEmitter(root,{source:"box",name:"Objet test"}),ids=catalog.primitives.map(p=>p.info.id),material=createSurfaceMaterialAuthorState('wood-v1'),source=materialVfxProfile(material,[1,1,1]);
 assert(ids.length>4,'This portable witness exceeds the legacy four-surface limit');
 const state=createWoodVfxState(source,ids,material);for(let i=0;i<240;i++)stepWoodVfx(state,source,true,1/120);
 const record={id:'object',root,catalog,selectedPrimitiveIds:ids,material,settings:{woodVfxSource:source},lifecycle:'burning',woodVfxState:state};
 const info={emitters:[{id:'object',slot:0,assetId:null,model:{source:'box',name:'Objet test',selectedPrimitiveIds:ids},material,
  settings:{...DEFAULT_VOLUME_CONTROLS,surfaceSampleCount:128,woodVfxSource:source,timelineEnabled:false},lifecycle:'burning',envelope:1,
  transform:{position:[0,1,0],quaternion:[0,0,0,1],scale:[1,1,1]},timelineIgniteTriggered:false,timelineExtinguishTriggered:false}],timelineTime:2,timelineClearTriggered:false,selectedEmitterId:'object'};
 host={emitters:new Map([['object',record]]),quality:'safe',controlsSnapshot:{...DEFAULT_VOLUME_CONTROLS},simulationTime:2,interactiveMaterialsEnabled:true,
  getEmitterSceneInfo:()=>info,updateEmitterSpatialMetadata(){},updateAllEmitterUniforms(){},updateEmitterUniforms(){},
  applyEmitterLifecycleRuntime(r,v){volumeEmitterSceneOps.applyEmitterLifecycleRuntime.call(this,r,v);}};
 ops.syncWoodVfxSources(host);const beforeSurface=mesh.material.at(-1).color.toArray();base.color.setHex(0x0000ff);
 const document=VolumeFireEngine.prototype.createSceneDocument.call(host);
 assert.equal(document.schemaVersion,11);assert.deepEqual(document.emitters[0].materialVfxState,snapshotWoodVfx(state),'Actual engine export carries the CPU reserve');
 const bundle=await encodeVolumeSceneBundle({document,assets:[]}),decoded=await decodeVolumeSceneBundle(bundle,DEFAULT_VOLUME_CONTROLS);
 assert.deepEqual(decoded.document.emitters[0].materialVfxState,document.emitters[0].materialVfxState);
 assert.equal(decoded.woodVfx,undefined,'Portable restoration must work without a session-only mirror');
 ops.restoreWoodVfxSources(host,decoded);assert.deepEqual(snapshotWoodVfx(record.woodVfxState),snapshotWoodVfx(state));
 assert.deepEqual(mesh.material.at(-1).color.toArray(),beforeSurface,'Builtin preview polish cannot change restored consumption albedo');
 const copy=restoreWoodVfx(document.emitters[0].materialVfxState,source,ids,material);
 for(let i=0;i<12;i++){ops.advanceWoodVfxSources(host,1/120);stepWoodVfx(copy,source,true,1/120);}
 assert.deepEqual(record.woodVfxState,copy,'Actual restore and subsequent fixed steps preserve reserve/char/heat/gains');
 const values=new Map(),store=new SceneAssetStore();globalThis.localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 values.set('flame-lab:volume-scene:v9',JSON.stringify({...document,schemaVersion:9}));
 assert(store.hasAutosave());assert.equal(store.loadAutosave(DEFAULT_VOLUME_CONTROLS).emitters[0].settings.woodVfxSource,undefined,'Legacy reserved method cannot silently enable consumption');
 assert(store.saveAutosave(document));assert(values.has('flame-lab:volume-scene:v11'));assert(!values.has('flame-lab:volume-scene:v9'));
 assert.deepEqual(store.loadAutosave(DEFAULT_VOLUME_CONTROLS).emitters[0].materialVfxState,document.emitters[0].materialVfxState);
 const recipe=restartConfigurationSnapshot(decoded);assert.equal(recipe.document.simulationTime,0);assert.equal(recipe.document.emitters[0].materialVfxState,undefined,'Configuration restart refills explicitly at time zero');
 recipe.document.controls.paused=false;recipe.document.controls.simulationSpeed=1;
 const coldState=createWoodVfxState(source,ids,material);recipe.document.emitters[0].materialVfxState=snapshotWoodVfx(coldState);
 const provenance=createBakeSourceProvenance(recipe.document);assert.equal(provenance.document.emitters[0].materialVfxState,undefined,'Cold bake provenance never grows a redundant reserve checkpoint');
 assert.deepEqual(readBakeSourceProvenance(JSON.stringify({bakeSource:provenance}),DEFAULT_VOLUME_CONTROLS),provenance);
 recipe.document.emitters[0].materialVfxState=document.emitters[0].materialVfxState;assert.throws(()=>createBakeSourceProvenance(recipe.document),'A warm checkpoint cannot masquerade as a cold recipe');
 for(let schemaVersion=1;schemaVersion<=9;schemaVersion++){
  const old=sanitizeVolumeSceneDocument({...document,schemaVersion},DEFAULT_VOLUME_CONTROLS);
  assert.equal(old.emitters[0].settings.woodVfxSource,undefined);assert.equal(old.emitters[0].materialVfxState,undefined);
 }
 const bytes=new Uint8Array(await bundle.arrayBuffer()),length=new DataView(bytes.buffer).getUint32(12,true),manifest=JSON.parse(new TextDecoder().decode(bytes.subarray(16,16+length)));
 for(const change of[
  s=>s.logs[0].stock=-1,s=>s.logs[0].char=.95,s=>s.logs[0].heat=2,s=>s.primitiveIds.push('extra'),s=>s.sourceKey+='invalid',s=>s.method='future',
 ]){
  const corrupt=structuredClone(manifest);change(corrupt.scene.emitters[0].materialVfxState);
  const encoded=new TextEncoder().encode(JSON.stringify(corrupt)),prefix=bytes.slice(0,16);new DataView(prefix.buffer).setUint32(12,encoded.length,true);
  await assert.rejects(()=>decodeVolumeSceneBundle(new Blob([prefix,encoded,bytes.subarray(16+length)]),DEFAULT_VOLUME_CONTROLS),/Checkpoint/);
 }
 // Standard/unlit GLB author materials use reversible clones, including no-normal geometry.
 ops.syncWoodVfxSources(host);assert.notEqual(mesh.material,base);assert.equal(geometry.attributes.position.count,24);
 host.woodVfxPresentation.dispose();host.woodVfxPresentation=null;
 const unlitGeometry=new THREE.BoxGeometry(1,1,1);unlitGeometry.deleteAttribute('normal');const unlitBase=new THREE.MeshBasicMaterial({color:0x55aaff});
 const unlit=new THREE.Mesh(unlitGeometry,unlitBase);root.clear();root.add(unlit);record.catalog=inspectSurfaceEmitter(root,{source:"box",name:"Objet test"});record.selectedPrimitiveIds=record.catalog.primitives.map(p=>p.info.id);
 record.woodVfxState=createWoodVfxState(source,record.selectedPrimitiveIds,material);ops.syncWoodVfxSources(host);
 const unlitClone=unlit.material.at(-1);assert(unlitClone.isMeshBasicNodeMaterial&&unlitClone.colorNode);assert.deepEqual(unlitClone.color.toArray(),unlitBase.color.toArray());
 let disposed=0;unlitBase.addEventListener('dispose',()=>disposed++);host.woodVfxPresentation.dispose();assert.equal(unlit.material,unlitBase);assert.equal(disposed,0);
 unlitGeometry.dispose();unlitBase.dispose();delete globalThis.localStorage;
 console.log('[material-vfx-portable] PASS: actual engine export, bundle/autosave, V1–V9 neutral migration, corruption, twelve-step continuation and reversible unlit presentation. CPU only; native qualification separate.');
}finally{host?.woodVfxPresentation?.dispose();geometry?.dispose();base?.dispose();delete globalThis.localStorage;await vite.close();}
