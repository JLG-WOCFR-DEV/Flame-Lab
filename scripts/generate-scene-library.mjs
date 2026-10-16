/** First-party, deterministic glTF scenery. No downloaded models or textures. */
import * as THREE from 'three';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

const output = new URL('../public/scene-library/', import.meta.url);
await mkdir(output, { recursive: true });
const assets = {};

function box(w, h, d) { return new THREE.BoxGeometry(w, h, d); }
function part(name, geometry, position, color, fuel = false, rotation = [0, 0, 0]) {
  geometry.rotateX(rotation[0]); geometry.rotateY(rotation[1]); geometry.rotateZ(rotation[2]);
  geometry.translate(...position);
  return { name, geometry, color, fuel };
}
const stone = '#393631';
const wood = '#68472b';
const scenes = {
  nappe: [
    part('Dalle', box(5.8, 0.12, 4.4), [0, 0.06, 0], stone),
    part('Nappe', new THREE.CircleGeometry(1.35, 64), [0, 0.125, 0], '#282015', true, [-Math.PI / 2, 0, 0]),
    part('Bidon', new THREE.CylinderGeometry(0.2, 0.2, 0.5, 16), [2.05, 0.37, -0.9], '#886447'),
  ],
  bois: [
    part('Socle', box(4.8, 0.12, 3.8), [0, 0.06, 0], stone),
    ...[-0.55, 0.55].map((z, i) => part(`Buche_${i + 1}`, new THREE.CylinderGeometry(0.22, 0.25, 2.2, 16, 8), [0, 0.37, z], wood, true, [0, 0, Math.PI / 2])),
    ...[-0.52, 0.52].map((x, i) => part(`Buche_${i + 3}`, new THREE.CylinderGeometry(0.21, 0.24, 1.9, 16, 8), [x, 0.79, 0], '#795239', true, [Math.PI / 2, 0, 0])),
  ],
  piece: [
    part('Sol', box(6, 0.12, 4.4), [0, 0.06, 0], '#585047'),
    part('Mur_arriere', box(6, 3, 0.16), [0, 1.62, -2.2], '#8a8274'),
    part('Mur_gauche', box(0.16, 3, 4.4), [-3, 1.62, 0], '#716a60'),
    part('Mur_droit_bas', box(0.16, 0.9, 4.4), [3, 0.57, 0], '#716a60'),
    part('Fenetre_droite_avant', box(0.16, 2.1, 1.1), [3, 2.07, 1.65], '#716a60'),
    part('Fenetre_droite_arriere', box(0.16, 2.1, 1.1), [3, 2.07, -1.65], '#716a60'),
    part('Fenetre_linteau', box(0.16, 0.5, 2.2), [3, 2.87, 0], '#716a60'),
    part('Assise', box(2.1, 0.42, 0.86), [-0.55, 0.46, -0.9], '#574432', true),
    part('Dossier', box(2.1, 0.65, 0.2), [-0.55, 0.92, -1.29], '#67513b', true),
    part('Table', box(1.2, 0.12, 0.7), [0.4, 0.57, 0.3], wood, true),
    ...[-0.42, 0.42].flatMap((x, i) => [-0.23, 0.23].map((z, j) => part(`Pied_${i}_${j}`, box(0.08, 0.4, 0.08), [0.4 + x, 0.31, 0.3 + z], wood, true))),
  ],
};

// Keep v1 byte-for-byte for existing bundles/history. v2 adds a static envelope;
// the ceiling and facade use glTF alpha=0 solely for the editorial cutaway.
// They remain ordinary geometry in the collision catalog (source=all).
scenes.piece.push(
  { ...part('Plafond_coupe', box(6.16, 0.16, 4.56), [0, 3.2, 0], '#8a8274'), cutaway: true },
  { ...part('Facade_coupe_gauche', box(3.9, 3, 0.16), [-1.05, 1.62, 2.2], '#8a8274'), cutaway: true },
  { ...part('Facade_coupe_droite', box(0.9, 3, 0.16), [2.55, 1.62, 2.2], '#8a8274'), cutaway: true },
  { ...part('Porte_linteau_coupe', box(1.2, 0.8, 0.16), [1.5, 2.72, 2.2], '#8a8274'), cutaway: true },
);

for (const [id, parts] of Object.entries(scenes)) {
  const version = id === 'piece' ? 2 : 1;
  const rootName = `Scene_${id}_v${version}`;
  const views = [], accessors = [], chunks = [], meshes = [], nodes = [], materials = [];
  let byteLength = 0;
  function attribute(array, componentType, type, bounds = false) {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    views.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.length });
    chunks.push(bytes); byteLength += bytes.length;
    const padding = (4 - byteLength % 4) % 4;
    if (padding) { chunks.push(Buffer.alloc(padding)); byteLength += padding; }
    const width = type === 'SCALAR' ? 1 : 3;
    const accessor = { bufferView: views.length - 1, componentType, count: array.length / width, type };
    if (bounds) {
      accessor.min = [0, 1, 2].map((axis) => Math.min(...array.filter((_, i) => i % 3 === axis)));
      accessor.max = [0, 1, 2].map((axis) => Math.max(...array.filter((_, i) => i % 3 === axis)));
    }
    accessors.push(accessor); return accessors.length - 1;
  }
  let triangles = 0;
  const bounds = new THREE.Box3();
  for (const [index, p] of parts.entries()) {
    p.geometry.computeBoundingBox(); bounds.union(p.geometry.boundingBox);
    const pos = attribute(p.geometry.attributes.position.array, 5126, 'VEC3', true);
    const normal = attribute(p.geometry.attributes.normal.array, 5126, 'VEC3');
    const colors = new Float32Array(p.geometry.attributes.position.count * 3);
    const baseColor = new THREE.Color(p.color);
    for (let vertex = 0; vertex < p.geometry.attributes.position.count; vertex++) {
      const pos = p.geometry.attributes.position;
      const x = pos.getX(vertex), y = pos.getY(vertex), z = pos.getZ(vertex);
      const log = p.name.startsWith('Buche');
      const longitudinal = index < 3 ? x : z;
      const transverse = index < 3 ? z : x;
      const grain = log ? 0.64 + 0.22 * Math.sin(transverse * 42 + y * 26 + Math.sin(longitudinal * 5))
        + 0.12 * Math.cos(longitudinal * 21 + transverse * 9) : 1;
      colors.set([baseColor.r * grain, baseColor.g * grain, baseColor.b * grain], vertex * 3);
    }
    const colorId = attribute(colors, 5126, 'VEC3');
    const indices = p.geometry.index.array;
    const indicesId = attribute(indices, indices instanceof Uint16Array ? 5123 : 5125, 'SCALAR');
    triangles += indices.length / 3;
    materials.push({ name: p.name, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, p.cutaway ? 0 : 1], metallicFactor: id === 'nappe' && p.fuel ? 0.18 : 0, roughnessFactor: id === 'nappe' && p.fuel ? 0.35 : 0.9 }, doubleSided: true,
      ...(p.cutaway ? { alphaMode: 'BLEND' } : {}) });
    meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: pos, NORMAL: normal, COLOR_0: colorId }, indices: indicesId, material: index }] });
    nodes.push({ name: p.name, mesh: index });
    p.geometry.dispose();
  }
  const gltf = { asset: { version: '2.0', generator: 'Flame Lab first-party scene-library-v1' }, scene: 0,
    scenes: [{ name: rootName, nodes: nodes.map((_, i) => i) }], nodes, meshes, materials, accessors,
    bufferViews: views, buffers: [{ byteLength, uri: `data:application/octet-stream;base64,${Buffer.concat(chunks).toString('base64')}` }] };
  const bytes = Buffer.from(JSON.stringify(gltf));
  const fileName = `${id}-v${version}.gltf`;
  await writeFile(new URL(fileName, output), bytes);
  const size = bounds.getSize(new THREE.Vector3());
  assets[id] = { fileName, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, triangles,
    largestDimension: Math.max(size.x, size.y, size.z),
    selectedPrimitiveIds: parts.flatMap((p, i) => p.fuel ? [`0-ImportedEmitter-${fileName}/0-${rootName}/${i}-${p.name}/group-0/material-0`] : []) };
}
await writeFile(new URL('../src/workbench/sceneLibraryAssets.ts', import.meta.url),
  `// Generated by scripts/generate-scene-library.mjs. First-party scenery.\nexport const SCENE_LIBRARY_ASSETS = ${JSON.stringify(assets, null, 2)} as const;\n`);
console.log('Scene library: three deterministic first-party glTF assets generated.');
