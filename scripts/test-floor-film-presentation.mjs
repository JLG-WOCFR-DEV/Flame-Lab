import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { createFloorStainModel } from '../src/interactions/floorStainModel.ts';
import { seedFloorFilmSource, igniteFloorFilmSource } from '../src/interactions/floorFilmSource.ts';
import { advanceFloorStain } from '../src/interactions/floorStainFront.ts';
import { packFloorFilmSurfaceState, packFloorFilmInitialFootprint, FLOOR_FILM_SURFACE_METHOD, FLOOR_FILM_SURFACE_PACKING } from '../src/interactions/floorFilmAppearance.ts';

const source = { method: 'finite-floor-film-source-v1', centerXZ: [0, 0], radiiXZ: [1.35, 1.35],
  fuelAmount: 1, ignitionOffset: [-.7, 0], ignitionRadius: .24 };
const domain = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
const snapshots = [];
for (const packing of ['amount', 'albedo']) {
  const model = createFloorStainModel(128, packing);
  seedFloorFilmSource(model, source, domain);
  const initial = new Float32Array(model.fuel.length), rgba = new Uint8Array(model.rgba.length);
  packFloorFilmInitialFootprint(model, [source], domain, initial);
  const first = Math.round((-.945 + 5) / 10 * 127) + 64 * 128;
  const far = Math.round((.65 + 5) / 10 * 127) + 64 * 128;
  packFloorFilmSurfaceState(model, initial, rgba);
  assert.deepEqual([...rgba.slice(first*4,first*4+4)], [255,0,0,255], 'cold state carries full fuel without heat or water');
  assert.deepEqual([...rgba.slice(0,4)], [0,0,0,0], 'state texture cannot cover an unauthored cell');
  const before = model.fuel.slice();
  igniteFloorFilmSource(model, source, domain);
  assert.deepEqual(model.fuel, before, 'presentation and local heat do not spend paused stock');
  packFloorFilmSurfaceState(model, initial, rgba);
  assert.deepEqual([...rgba.slice(first*4,first*4+4)], [255,255,0,255], 'local heat affects only its state channel');
  assert.equal(rgba[far*4+1],0);
  for (let i=0;i<12*120;i++) advanceFloorStain(model, 1/120, domain);
  const fields = [model.fuel.slice(), model.heat.slice(), model.water.slice()];
  packFloorFilmSurfaceState(model, initial, rgba);
  assert.ok(rgba[first*4] < 8, 'spent fuel is encoded near zero for matte residue');
  assert.equal(rgba[first*4+3],255, 'spent footprint remains present in the optical state');
  snapshots.push({packing,residue:[...rgba.slice(first*4,first*4+4)]});
  for (const [i, field] of [model.fuel, model.heat, model.water].entries()) assert.deepEqual(field, fields[i]);
  model.water[first]=.5;
  const wetFields=[model.fuel.slice(),model.heat.slice(),model.water.slice()];
  packFloorFilmSurfaceState(model, initial, rgba);
  assert.equal(rgba[first*4+2],230, 'water is independently quantized from its actual Float32 field');
  assert.ok(rgba[first*4]<8, 'water never replenishes the encoded stock');
  for (const [i, field] of [model.fuel, model.heat, model.water].entries()) assert.deepEqual(field,wetFields[i]);
}
assert.deepEqual(snapshots[0].residue, snapshots[1].residue, 'presentation reads raw CPU channels on both profiles');

// Optical coverage follows the authored feather/dose, independent of fuel left.
const thin = createFloorStainModel(256);
const thinSource={...source,fuelAmount:.25};
seedFloorFilmSource(thin,thinSource,domain);
const thinInitial=new Float32Array(thin.fuel.length), thinRgba=new Uint8Array(thin.rgba.length);
packFloorFilmInitialFootprint(thin,[thinSource],domain,thinInitial);
const thinCenter=128+128*256;
thin.fuel[thinCenter]*=.5;
thin.heat[thinCenter]=.525;
thin.water[thinCenter]=.5;
const untouched=[thin.fuel.slice(),thin.heat.slice(),thin.water.slice(),thin.rgba.slice()];
packFloorFilmSurfaceState(thin,thinInitial,thinRgba);
assert.deepEqual([...thinRgba.slice(thinCenter*4,thinCenter*4+4)],[32,32,57,64]);
for(const [i,field] of [thin.fuel,thin.heat,thin.water,thin.rgba].entries()) assert.deepEqual(field,untouched[i]);
assert.ok(thinRgba.some((value,i)=>i%4===3 && value>0 && value<64),'author edge retains partial coverage');
// Interpolate a cold feather texel with empty space: decoded fuel must stay full.
thin.fuel.set(thinInitial); thin.heat.fill(0); thin.water.fill(0);
packFloorFilmSurfaceState(thin,thinInitial,thinRgba);
const feather=thinRgba.findIndex((value,i)=>i%4===3 && value>0 && value<64)-3;
assert.ok(feather>=0);
for(const weight of [.1,.5,.9]) {
  const encodedFuel=thinRgba[feather]*weight/255;
  const encodedCoverage=thinRgba[feather+3]*weight/255;
  assert.equal(encodedFuel/encodedCoverage,1,'transparent filtering cannot invent matte residue at a full-stock edge');
}

const vite = await createServer({ root: new URL('..', import.meta.url).pathname,
  appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { syncFloorFilmPresentation } = await vite.ssrLoadModule('/src/volume/floorFilmPresentation.ts');
  const { inspectSurfaceEmitter, buildAreaWeightedSurfaceSamples } = await vite.ssrLoadModule('/src/volume/SurfaceEmitterSampler.ts');
  const root = new THREE.Group(), geometry = new THREE.BoxGeometry(2, .1, 2);
  // One original material is shared by source and decor groups, and another instance.
  const original = new THREE.MeshStandardMaterial({ color: '#282015' });
  const mesh = new THREE.Mesh(geometry, original), neighbor = new THREE.Mesh(geometry, original);
  root.add(mesh); const catalog = inspectSurfaceEmitter(root, { source: 'imported', name: 'generic', fileNames: [] });
  const selected = catalog.primitives[0].info.id;
  const record = { root, catalog, settings: { floorFilmSource: source }, selectedPrimitiveIds: [selected] };
  const host = { interactiveMaterialsEnabled: true, emitters: new Map([['arbitrary-id',record]]),
    scene: new THREE.Scene(), domainBottomY: 0,
    floorStain: createFloorStainModel(128), uVolumeCenter: uniform(new THREE.Vector3(0,4,0)),
    uVolumeWorldSize: uniform(new THREE.Vector3(10,8,10)), domainMinimum: {x:-5,z:-5}, domainMaximum:{x:5,z:5} };
  seedFloorFilmSource(host.floorStain, source, domain);
  const beforeSamples = buildAreaWeightedSurfaceSamples(catalog, [selected], 128, 42);
  syncFloorFilmPresentation(host);
  assert.notEqual(mesh.geometry, geometry);
  assert.equal(neighbor.geometry, geometry, 'shared geometry on another instance is untouched');
  assert.ok(Array.isArray(mesh.material));
  assert.equal(mesh.material[0], original);
  for (let group=1;group<mesh.geometry.groups.length;group++) assert.equal(mesh.geometry.groups[group].materialIndex, 0, 'decor groups keep their original material');
  assert.equal(mesh.material[mesh.geometry.groups[0].materialIndex].isMeshStandardNodeMaterial, true);
  const presentation = host.floorFilmPresentation;
  const overlay = presentation.overlay;
  assert.equal(overlay.material.isMeshPhysicalNodeMaterial,true);
  assert.equal(overlay.material.metalness,0, 'fuel stays a dielectric');
  assert.ok(overlay.material.roughnessNode);
  assert.ok(overlay.material.normalNode, 'meniscus is a shading normal, never geometry displacement');
  assert.equal(overlay.material.positionNode,null);
  assert.ok(overlay.material.envNode, 'analytic reflection is scoped to the film material');
  assert.equal(host.scene.environment,null, 'no added environment, light or render target in the scene');
  let destroyedOverlayGeometry=0, destroyedOverlayMaterial=0;
  overlay.geometry.addEventListener('dispose',()=>destroyedOverlayGeometry++);
  overlay.material.addEventListener('dispose',()=>destroyedOverlayMaterial++);
  assert.equal(overlay.parent, host.scene);
  assert.equal(overlay.geometry.index.count / 3, 2, 'one two-triangle plate, independent of source count');
  assert.deepEqual(overlay.scale.toArray(), [10,10,1]);
  const originalPlate = overlay.matrixWorld.clone();
  const texture = presentation.texture;
  assert.equal(texture.name,FLOOR_FILM_SURFACE_PACKING);
  assert.equal(texture.colorSpace,THREE.NoColorSpace, 'optical state must not be sRGB decoded');
  const displayMaterial = mesh.material[1];
  const { volumeEmitterSceneOps } = await vite.ssrLoadModule('/src/volume/engine/volumeEmitterSceneOps.ts');
  volumeEmitterSceneOps.syncEmitterPresentation.call(host);
  assert.equal(displayMaterial.opacity, 0, 'general object visibility must not resurrect the hidden source disk');
  assert.equal(displayMaterial.depthWrite, false);
  assert.equal(displayMaterial.colorWrite, false);
  const displayGeometry = mesh.geometry;
  let destroyedMaterials=0, destroyedGeometry=0, destroyedTexture=0;
  displayMaterial.addEventListener('dispose',()=>destroyedMaterials++);
  displayGeometry.addEventListener('dispose',()=>destroyedGeometry++);
  texture.addEventListener('dispose',()=>destroyedTexture++);
  const afterSamples = buildAreaWeightedSurfaceSamples(catalog, [selected], 128, 42);
  assert.deepEqual(afterSamples.positions,beforeSamples.positions, 'appearance cannot change the emission catalog or sampling');
  syncFloorFilmPresentation(host);
  assert.equal(host.floorFilmPresentation, presentation, 'stable author intent reuses texture and bindings');
  assert.equal(mesh.material[1], displayMaterial);
  root.position.set(2,0,1); root.rotation.y=.5; root.scale.set(2,1,1); root.updateMatrixWorld(true);
  syncFloorFilmPresentation(host);
  assert.ok(overlay.matrixWorld.elements.every((value,i) => Math.abs(value-originalPlate.elements[i]) < 1e-12), 'decor transform cannot warp or move the world footprint');
  record.settings.floorFilmSource = { ...source, radiiXZ: [2,.7] };
  syncFloorFilmPresentation(host);
  assert.equal(presentation.overlay, overlay, 'size changes reuse the plate and shared texture');
  assert.ok(overlay.matrixWorld.elements.every((value,i) => Math.abs(value-originalPlate.elements[i]) < 1e-12));
  record.selectedPrimitiveIds = [];
  syncFloorFilmPresentation(host);
  assert.equal(mesh.material, original); assert.equal(mesh.geometry,geometry);
  assert.equal(destroyedMaterials,1); assert.equal(destroyedGeometry,1);
  record.selectedPrimitiveIds=[selected]; syncFloorFilmPresentation(host);
  host.interactiveMaterialsEnabled=false; syncFloorFilmPresentation(host);
  assert.equal(overlay.parent,null);
  assert.equal(destroyedOverlayGeometry,1); assert.equal(destroyedOverlayMaterial,1);
  assert.equal(mesh.material,original); assert.equal(mesh.geometry,geometry);
  assert.equal(host.floorFilmPresentation,null); assert.equal(destroyedTexture,1);
  host.interactiveMaterialsEnabled=true; syncFloorFilmPresentation(host);
  host.floorFilmPresentation.releaseRoot(root);
  assert.equal(mesh.material,original, 'restore originals before tree disposal');
  host.emitters.clear(); syncFloorFilmPresentation(host);
  assert.equal(host.floorFilmPresentation,null);
  geometry.dispose(); original.dispose();
} finally { await vite.close(); }
console.log(JSON.stringify({ result:'PASS', method:FLOOR_FILM_SURFACE_METHOD, packing:FLOOR_FILM_SURFACE_PACKING, snapshots,
  claim:'CPU state causality and actual Three material lifecycle; shader compilation, roughness and reflection proof are browser-only' }));
