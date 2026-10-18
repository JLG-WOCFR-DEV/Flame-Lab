/** First-party torch and candle references, made only from Three primitives. */
import * as THREE from 'three';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
const output = new URL('../public/scene-library/', import.meta.url);await mkdir(output,{recursive:true});
const assets={};
function part(name, geometry, position, color, fuel=false, rotation=[0,0,0]) {
  geometry.rotateX(rotation[0]);geometry.rotateY(rotation[1]);geometry.rotateZ(rotation[2]);geometry.translate(...position);
  return {name,geometry,color,fuel};
}
const scenes={torche:[
  part('Support',new THREE.CylinderGeometry(.16,.19,.06,12),[0,.03,0],'#393631'),
  part('Manche',new THREE.CylinderGeometry(.055,.07,.85,12),[0,.475,0],'#68472b'),
  part('Tete',new THREE.CylinderGeometry(.1,.085,.18,12),[0,.94,0],'#39312a'),
  part('Meche',new THREE.CircleGeometry(.08,24),[0,1.035,0],'#25201c',true,[-Math.PI/2,0,0]),
],bougie:[
  part('Socle',new THREE.CylinderGeometry(.30,.32,.05,18),[0,.025,0],'#443d31'),
  part('Cire',new THREE.CylinderGeometry(.21,.23,.60,24),[0,.35,0],'#f0dfb2'),
  part('MecheSombre',new THREE.CylinderGeometry(.014,.019,.09,10),[0,.695,0],'#181511'),
  part('Meche',new THREE.CircleGeometry(.014,24),[0,.741,0],'#181511',true,[-Math.PI/2,0,0]),
]};
for (const [id, parts] of Object.entries(scenes)) {
  const version = 1;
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
await writeFile(new URL('../src/workbench/torchReferenceAsset.ts',import.meta.url),
  `// Generated by scripts/generate-torch-reference.mjs. First-party primitives.\nexport const TORCH_REFERENCE_ASSET = ${JSON.stringify(assets.torche,null,2)} as const;\n`);
await writeFile(new URL('../src/workbench/candleReferenceAsset.ts',import.meta.url),
  `// Generated by scripts/generate-torch-reference.mjs. First-party primitives.\nexport const CANDLE_REFERENCE_ASSET = ${JSON.stringify(assets.bougie,null,2)} as const;\n`);
console.log('Torch and candle references: deterministic first-party glTF generated.');
