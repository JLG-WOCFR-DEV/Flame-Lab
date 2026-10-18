import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'vite';
const vite=await createServer({root:process.cwd(),logLevel:'silent',server:{middlewareMode:true}});
try {
 const {DEFAULT_VOLUME_CONTROLS:defaults}=await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
 const {createSourceRecipeSnapshot}=await vite.ssrLoadModule('/src/workbench/sourceRecipes.ts');
 const {createBakeSourceProvenance:create,readBakeSourceProvenance:read,MAX_BAKE_FINGERPRINT_BYTES}=await vite.ssrLoadModule('/src/volume/bakeSourceProvenance.ts');
 const scene=createSourceRecipeSnapshot('animated-jet',defaults,'safe','test').document;scene.controls.paused=false;
 const source=create(scene);assert.equal(source.schemaVersion,1);assert.equal(source.document.schemaVersion,11);assert(!Object.hasOwn(source.document,'savedAt'));
 const text=JSON.stringify({...defaults,bakeSource:source}),copy=read(text,defaults);assert.deepEqual(copy,source);
 scene.savedAt='2050-01-01T00:00:00.000Z';assert.deepEqual(create(scene),source,'wall-clock timestamps cannot change source provenance');
 scene.emitters[0].settings.directionalSource.directionLocal=[0,1,0];const changed=create(scene);assert.notEqual(JSON.stringify(changed),JSON.stringify(source),'same global controls, different local source must be distinguishable');
 changed.document.emitters[0].settings.directionalSource.sweep.axisLocal[0]=1;assert.equal(scene.emitters[0].settings.directionalSource.sweep.axisLocal[0],0,'provenance clones source vectors');
 assert.equal(read(JSON.stringify(defaults),defaults),null,'legacy fingerprints remain readable without inventing sources');
 const legacy=structuredClone(source);legacy.document.schemaVersion=8;delete legacy.document.controls.emissionReconstruction;
 const migrated=read(JSON.stringify({...defaults,bakeSource:legacy}),defaults);
 assert.equal(migrated.document.schemaVersion,11);assert.equal(migrated.document.controls.emissionReconstruction,false);
 assert.deepEqual(migrated.document.emitters,source.document.emitters,'published v8 source directions remain readable');
 for(const corrupt of [p=>p.schemaVersion=2,p=>p.method='future',p=>p.extra=1,p=>p.document.schemaVersion=12,p=>p.document.simulationTime=.5,p=>p.document.controls.paused=true,p=>p.document.controls.simulationSpeed=2,p=>p.document.fieldMigrationMode='stretch',p=>p.document.emitters[0].settings.directionalSource.method='future']){
  const bad=structuredClone(source);corrupt(bad);assert.throws(()=>read(JSON.stringify({...defaults,bakeSource:bad}),defaults));
 }
 for(const bad of ['{','[]','null',JSON.stringify({bakeSource:null}),' '.repeat(MAX_BAKE_FINGERPRINT_BYTES+1)])assert.throws(()=>read(bad,defaults));
 const engine=await readFile('src/volume/VolumeFireEngine.ts','utf8'),reset=engine.indexOf('this.reset({ rewindTimeline: true });'),capture=engine.indexOf("const bakeSource = createBakeSourceProvenance(this.createSceneDocument('reset'))"),step=engine.indexOf('for (const frame of frames)');assert(reset<capture&&capture<step,'source provenance is captured after cold reset and before simulated steps');assert.match(engine,/controlsFingerprint: JSON.stringify\(\{ \.\.\.savedControls, bakeSource,/);
 console.log('[bake-source-provenance] source10 roundtrip, stable clocks, distinct directions, immutable vectors, legacy reader and corruption/size guards PASS; CPU only');
} finally {await vite.close();}
