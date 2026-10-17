import assert from 'node:assert/strict';import{createServer}from'vite';
const vite=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true}});
try{
 const [{createChallengeSnapshot},{DEFAULT_VOLUME_CONTROLS},{sanitizeVolumeSceneDocument},{volumeEmitterSceneOps},THREE]=await Promise.all([vite.ssrLoadModule('/src/challenges/challengeScenes.ts'),vite.ssrLoadModule('/src/components/volumeControlConfig.ts'),vite.ssrLoadModule('/src/scene/sceneDocument.ts'),vite.ssrLoadModule('/src/volume/engine/volumeEmitterSceneOps.ts'),import('three/webgpu')]);
 const host={createEmitterSurfaceMaterial:()=>new THREE.MeshStandardMaterial(),attachEmitterWireframe:()=>null};
 for(const id of['three-logs','water-ten','crate-teapot']){
  const snapshot=createChallengeSnapshot(id,DEFAULT_VOLUME_CONTROLS,'safe','qa'),doc=sanitizeVolumeSceneDocument(snapshot.document,DEFAULT_VOLUME_CONTROLS);assert.deepEqual(snapshot.assets,[]);assert.equal(doc.schemaVersion,11);assert.equal(doc.simulationTime,0);assert.equal(doc.controls.paused,true);assert.equal(doc.controls.timelineEnabled,false);assert(doc.emitters.length<=3);assert.equal(doc.emitters.length,id==='crate-teapot'?2:3);
  for(const source of doc.emitters){
   const model=source.source==='teapot'?volumeEmitterSceneOps.createTeapotModel.call(host,source.name):volumeEmitterSceneOps.createPrimitiveModel.call(host,source.source,source.name);
   assert(source.selectedPrimitiveIds.every(key=>model.catalog.primitives.some(p=>p.info.id===key)),`Missing primitive ${source.source}: ${JSON.stringify(model.catalog.primitives.map(p=>p.info.id))}`);
   assert.equal(source.material.presetId,'wood-v1');assert.equal(source.settings.woodVfxSource.method,'finite-material-vfx-source-v1');assert.equal(source.settings.timelineEnabled,false);
   model.root.traverse(o=>{o.geometry?.dispose();if(o.material&&!Array.isArray(o.material))o.material.dispose();});
  }
 }
 console.log('[challenge-scenes] PASS three independent built-in logs, water warm-up author scene, crate/protected teapot, actual geometry/catalog IDs and document11 normalization; CPU only.');
}finally{await vite.close();}
