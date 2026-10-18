import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three/webgpu';
import { loadLocalGltfFiles } from '../src/volume/LocalGltfAssetLoader.ts';
import { inspectSurfaceEmitter, buildAreaWeightedSurfaceSamples } from '../src/volume/SurfaceEmitterSampler.ts';
import { volumeInteractionOps } from '../src/volume/engine/volumeInteractionOps.ts';
import { SCENE_LIBRARY_ASSETS } from '../src/workbench/sceneLibraryAssets.ts';
import { INTERACTION_PREVIEW_SEGMENTS, projectInteractionFootprint, interactionTargetCaption } from '../src/interactions/interactionPreview.ts';
import { createInteractionStroke, retargetInteractionStroke } from '../src/interactions/interactionStroke.ts';

globalThis.ProgressEvent ??= class { constructor(type, options) { Object.assign(this, { type }, options); } };
const rect = { left: 47, top: 31, width: 800, height: 600 };

function makeHost(root, catalog, selectedPrimitiveIds) {
  root.updateMatrixWorld(true);
  const samples = buildAreaWeightedSurfaceSamples(catalog, selectedPrimitiveIds, 128, 42);
  const bounds = new THREE.Box3(new THREE.Vector3(...samples.boundsMinimum), new THREE.Vector3(...samples.boundsMaximum)).applyMatrix4(root.matrixWorld);
  const record = { id: 'source', root, catalog, selectedPrimitiveIds,
    emissionWorldBounds: bounds, emissionWorldCenter: bounds.getCenter(new THREE.Vector3()), emissionWorldSize: bounds.getSize(new THREE.Vector3()) };
  return {
    canvas: { getBoundingClientRect: () => rect }, camera: new THREE.PerspectiveCamera(50, rect.width / rect.height, 0.1, 100),
    emitters: new Map([['source', record]]), emitterOrder: ['source'], simulationTime: 0,
    interactionPointerNdc: new THREE.Vector2(), interactionRaycaster: new THREE.Raycaster(),
    interactionPickTargets: [], interactionPickIntersections: [], interactionPickSeen: new Set(), interactionPickOwnerByObject: new Map(),
    interactionPickNormal: new THREE.Vector3(), interactionPickDirection: new THREE.Vector3(),
    interactionPickUp: new THREE.Vector3(0, 1, 0), interactionPickBox: new THREE.Box3(), interactionPickPlane: new THREE.Plane(),
    interactionPickPoint: new THREE.Vector3(), interactionPickBoxPoint: new THREE.Vector3(),
    domainMinimum: new THREE.Vector3(-10, -5, -10), domainMaximum: new THREE.Vector3(10, 15, 10), domainBottomY: -5,
  };
}

function pickFromAbove(host, point) {
  host.camera.position.copy(point).add(new THREE.Vector3(0, 4, 0));
  host.camera.up.set(0, 0, -1);
  host.camera.lookAt(point);
  host.camera.updateMatrixWorld(true);
  return volumeInteractionOps.pickInteractionTarget.call(host, rect.left + rect.width / 2, rect.top + rect.height / 2);
}

for (const [id, meta] of Object.entries(SCENE_LIBRARY_ASSETS)) {
  const bytes = await readFile(new URL(`../public/scene-library/${meta.fileName}`, import.meta.url));
  const loaded = await loadLocalGltfFiles([new File([bytes], meta.fileName)]);
  const root = new THREE.Group(); root.add(loaded.root); root.updateMatrixWorld(true);
  const catalog = inspectSurfaceEmitter(root, { source: 'imported', name: id, fileNames: loaded.fileNames });
  const host = makeHost(root, catalog, [...meta.selectedPrimitiveIds]);
  const selectionPoint = volumeInteractionOps.getInteractionSelectionPoint.call(host, 'source', 0.45);
  const sourceBounds = host.emitters.get('source').emissionWorldBounds;
  assert.ok(selectionPoint[1] > sourceBounds.max.y && selectionPoint[1] < sourceBounds.max.y + 0.1,
    'keyboard application targets selected source bounds, not the higher walls or scenery');
  assert.equal(volumeInteractionOps.getInteractionSelectionPoint.call(host, 'missing', 0.45), null);
  for (const primitive of catalog.primitives) {
    const material = primitive.mesh.material;
    if (!Array.isArray(material) && material.transparent && material.opacity === 0) continue;
    const bounds = new THREE.Box3().setFromObject(primitive.mesh);
    const point = bounds.getCenter(new THREE.Vector3()); point.y = bounds.max.y;
    // Corner of the slab avoids the source placed above its center.
    if (/Dalle|Socle|Sol/.test(primitive.info.meshName)) {
      point.x = bounds.max.x - 0.03; point.z = bounds.max.z - 0.03;
    }
    const hit = pickFromAbove(host, point);
    assert.ok(hit, `${id}/${primitive.info.meshName}: a visible surface must be hit`);
    if (!meta.selectedPrimitiveIds.includes(primitive.info.id)) {
      assert.equal(hit.emitterId, undefined, `${id}/${primitive.info.meshName}: scenery must not ignite the whole source`);
      assert.match(interactionTargetCaption(hit, 'ignition'), /^Décor/);
    } else {
      assert.equal(hit.emitterId, 'source', `${id}/${primitive.info.meshName}: selected source remains actionable`);
      assert.match(interactionTargetCaption(hit, 'ignition'), /^Source VFX entière/);
    }
  }
}

// Material groups share one Mesh; selecting one face must not select every face.
const groupedRoot = new THREE.Group();
const geometry = new THREE.BoxGeometry(2, 2, 2);
const mesh = new THREE.Mesh(geometry, Array.from({ length: 6 }, () => new THREE.MeshBasicMaterial()));
mesh.name = 'Mixed'; groupedRoot.add(mesh); groupedRoot.updateMatrixWorld(true);
const groupedCatalog = inspectSurfaceEmitter(groupedRoot, { source: 'imported', name: 'Mixed', fileNames: [] });
const selectedFace = groupedCatalog.primitives.find((primitive) => primitive.info.groupIndex === 0);
const groupedHost = makeHost(groupedRoot, groupedCatalog, [selectedFace.info.id]);
assert.equal(pickFromAbove(groupedHost, new THREE.Vector3(0, 1, 0)).emitterId, undefined,
  'an unselected material group on a selected Mesh remains scenery');
groupedHost.emitters.get('source').selectedPrimitiveIds = [];
assert.equal(volumeInteractionOps.getInteractionSelectionPoint.call(groupedHost, 'source', 0.45), null,
  'empty source selection cannot silently fall back to the decor bounds');

const camera = new THREE.PerspectiveCamera(50, rect.width / rect.height, 0.1, 100);
camera.position.set(0, 0, 6); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
const hit = { point: [0, 0, 0], normal: [0, 0, 1], direction: [0, 0, -1], origin: [0, 0, 6], simulationTime: 0,
  surface: 'emitter', emitterId: 'source', targetLabel: 'Bûche' };
const small = projectInteractionFootprint(camera, hit, 0.25, rect);
const large = projectInteractionFootprint(camera, hit, 0.5, rect);
assert.equal(small.outline.length, INTERACTION_PREVIEW_SEGMENTS);
assert.deepEqual(small.center, [rect.left + rect.width / 2, rect.top + rect.height / 2]);
const extent = (projection, axis) => Math.max(...projection.outline.map((point) => point[axis])) - Math.min(...projection.outline.map((point) => point[axis]));
assert.ok(Math.abs(extent(large, 0) / extent(small, 0) - 2) < 1e-8, 'doubling world radius doubles a frontal footprint');
camera.position.z = 12; camera.updateMatrixWorld(true);
const far = projectInteractionFootprint(camera, hit, 0.5, rect);
assert.ok(Math.abs(extent(large, 0) / extent(far, 0) - 2) < 1e-8, 'camera distance changes projected radius');
camera.position.set(0, 4, 6); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
const floor = projectInteractionFootprint(camera, { ...hit, normal: [0, 1, 0], surface: 'floor' }, 0.5, rect);
assert.ok(extent(floor, 1) < extent(floor, 0) * 0.7, 'floor footprint is foreshortened by the actual view');
assert.ok(floor.outline.flat().every(Number.isFinite));
assert.equal(projectInteractionFootprint(camera, { ...hit, point: [NaN, 0, 0] }, 0.5, rect), null);
assert.equal(projectInteractionFootprint(camera, { ...hit, normal: [0, 0, 0] }, 0.5, rect), null);
assert.equal(projectInteractionFootprint(camera, hit, 0.5, { ...rect, width: 0 }), null);
assert.equal(projectInteractionFootprint(camera, { ...hit, point: [0, 8, 12] }, 0.5, rect), null, 'point behind camera has no misleading ring');
camera.position.set(0, 0, 0.11); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
assert.equal(projectInteractionFootprint(camera, { ...hit, normal: [0, 1, 0] }, 0.5, rect), null, 'a footprint crossing the near plane is hidden');

const stroke = createInteractionStroke({ id: 'crossing', kind: 'ignition', startedAtSimulationTime: 0,
  point: [0, 0, 0], radius: 0.45, amountPerSecond: 1, targetEmitterId: 'source' });
const decorHit = { ...hit, emitterId: undefined, targetLabel: 'Dalle' };
assert.equal(retargetInteractionStroke(stroke, decorHit).targetEmitterId, undefined,
  'a held stroke leaving a source must not keep igniting it');
assert.equal(retargetInteractionStroke(retargetInteractionStroke(stroke, decorHit), hit).targetEmitterId, 'source',
  'a held stroke entering a source uses its new target');
assert.equal(retargetInteractionStroke(stroke, decorHit).targetLabel, undefined, 'hover metadata never enters the serialized stroke');

console.log('Interaction targets: actual glTF ray hits, material groups, keyboard source bounds, current live target and bounded world projection PASS.');
