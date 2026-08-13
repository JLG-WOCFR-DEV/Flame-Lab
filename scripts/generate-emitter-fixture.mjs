#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = resolve(root, 'public/fixtures/surface-emitter-regression.gltf');

function align4(value) {
  return (value + 3) & ~3;
}

function createPanel(xValues, yValues) {
  const positions = [];
  const normals = [];
  for (const y of yValues) {
    for (const x of xValues) {
      positions.push(x, y, 0);
      normals.push(0, 0, 1);
    }
  }

  const columns = xValues.length;
  const rows = yValues.length;
  const indices = [];
  for (let row = 0; row < rows - 1; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const a = row * columns + column;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
    vertexCount: positions.length / 3,
    triangleCount: indices.length / 3,
  };
}

const coarse = createPanel([-1, 1], [-1, 1]);
const dense = createPanel(
  [-1, -0.97, -0.82, -0.55, -0.17, 0.08, 0.43, 0.78, 0.94, 1],
  [-1, -0.91, -0.62, -0.11, 0.31, 0.67, 0.9, 1],
);

const chunks = [];
let byteLength = 0;
function append(typedArray, target) {
  const aligned = align4(byteLength);
  if (aligned > byteLength) chunks.push(Buffer.alloc(aligned - byteLength));
  byteLength = aligned;
  const buffer = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
  const view = { buffer: 0, byteOffset: byteLength, byteLength: buffer.byteLength, target };
  chunks.push(buffer);
  byteLength += buffer.byteLength;
  return view;
}

const views = [];
const accessors = [];

function addPanel(panel) {
  const positionView = views.push(append(panel.positions, 34962)) - 1;
  const normalView = views.push(append(panel.normals, 34962)) - 1;
  const indexView = views.push(append(panel.indices, 34963)) - 1;

  const positionAccessor = accessors.push({
    bufferView: positionView,
    componentType: 5126,
    count: panel.vertexCount,
    type: 'VEC3',
    min: [-1, -1, 0],
    max: [1, 1, 0],
  }) - 1;
  const normalAccessor = accessors.push({
    bufferView: normalView,
    componentType: 5126,
    count: panel.vertexCount,
    type: 'VEC3',
  }) - 1;
  const indexAccessor = accessors.push({
    bufferView: indexView,
    componentType: 5123,
    count: panel.indices.length,
    type: 'SCALAR',
    min: [0],
    max: [panel.vertexCount - 1],
  }) - 1;
  return { positionAccessor, normalAccessor, indexAccessor };
}

const coarseAccessors = addPanel(coarse);
const denseAccessors = addPanel(dense);
const alignedLength = align4(byteLength);
if (alignedLength > byteLength) chunks.push(Buffer.alloc(alignedLength - byteLength));
const binary = Buffer.concat(chunks);

const gltf = {
  asset: {
    version: '2.0',
    generator: 'Flame Lab surface-emitter regression fixture',
    extras: {
      purpose: 'Two equal-area panels with radically different tessellation.',
      expectedAreaPerPanel: 4,
      coarseTriangles: coarse.triangleCount,
      denseTriangles: dense.triangleCount,
      validation: 'Area-weighted emission should produce comparable spatial distributions and total rates.',
    },
  },
  scene: 0,
  scenes: [{ name: 'Surface emitter regression', nodes: [0, 1] }],
  nodes: [
    { name: 'Coarse_2_Triangles', mesh: 0, translation: [-1.35, 1, 0] },
    { name: `Dense_${dense.triangleCount}_Triangles`, mesh: 1, translation: [1.35, 1, 0] },
  ],
  meshes: [
    {
      name: 'Coarse equal-area panel',
      primitives: [{
        attributes: { POSITION: coarseAccessors.positionAccessor, NORMAL: coarseAccessors.normalAccessor },
        indices: coarseAccessors.indexAccessor,
        material: 0,
        mode: 4,
      }],
    },
    {
      name: 'Dense equal-area panel',
      primitives: [{
        attributes: { POSITION: denseAccessors.positionAccessor, NORMAL: denseAccessors.normalAccessor },
        indices: denseAccessors.indexAccessor,
        material: 1,
        mode: 4,
      }],
    },
  ],
  materials: [
    {
      name: 'Combustible coarse panel',
      pbrMetallicRoughness: { baseColorFactor: [0.75, 0.18, 0.08, 1], metallicFactor: 0, roughnessFactor: 0.72 },
      doubleSided: true,
    },
    {
      name: 'Combustible dense panel',
      pbrMetallicRoughness: { baseColorFactor: [0.08, 0.34, 0.72, 1], metallicFactor: 0, roughnessFactor: 0.72 },
      doubleSided: true,
    },
  ],
  buffers: [{
    byteLength: binary.byteLength,
    uri: `data:application/octet-stream;base64,${binary.toString('base64')}`,
  }],
  bufferViews: views,
  accessors,
};

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(gltf, null, 2)}\n`, 'utf8');
console.log(`[fixture:generate] ${outputPath} · coarse ${coarse.triangleCount} tri · dense ${dense.triangleCount} tri · ${binary.byteLength} bytes.`);
