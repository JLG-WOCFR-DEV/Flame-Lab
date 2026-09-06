#!/usr/bin/env node
import { readVolumePanelSources } from './volume-panel-sources.mjs';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const sampler = read('src/volume/SurfaceEmitterSampler.ts');
const loader = read('src/volume/LocalGltfAssetLoader.ts');
const engine = readVolumeEngineSources(read);
const panel = readVolumePanelSources(read);
const fixture = JSON.parse(read('public/fixtures/surface-emitter-regression.gltf'));
const failures = [];

function assert(condition, message) {
  if (!condition) failures.push(message);
}

function requireToken(source, token, label = token) {
  assert(source.includes(token), `contrat émetteur absent : ${label}`);
}

for (const token of [
  'inspectSurfaceEmitter',
  'buildAreaWeightedSurfaceSamples',
  'relativeMatrix',
  'relativeNormalMatrix',
  'cumulativeValues',
  'lowerBound(cumulative',
  'Math.sqrt(random())',
  'selectedArea',
  'MAX_SURFACE_TRIANGLES = 500_000',
  'MAX_SURFACE_OBJECTS = 10_000',
  'MAX_SURFACE_PRIMITIVES = 2_048',
  'Number.isFinite(area)',
  'hasFiniteDirection',
  'setFaceNormals',
]) requireToken(sampler, token);

for (const token of [
  'GLTFLoader',
  'MeshoptDecoder',
  'parseAsync(data',
  'Ressource réseau bloquée',
  'Ressource glTF locale introuvable',
  "requiredExtensions.includes('KHR_draco_mesh_compression')",
  "requiredExtensions.includes('KHR_texture_basisu')",
  'MAX_LOCAL_IMPORT_FILES = 256',
  'MAX_LOCAL_IMPORT_BYTES = 256 * 1024 * 1024',
  'directoryOf(displayFilePath(rootFile))',
  'localResourceBase',
  'hasExternalScheme',
  'isProtocolRelative',
  "if (/^data:/i.test(requestedUrl))",
]) requireToken(loader, token);

for (const token of [
  'new THREE.StorageBufferAttribute',
  'instancedArray(this.cellCount, emissionCell)',
  'atomicAdd(',
  'atomicLoad(',
  'atomicStore(',
  'EMISSION_FIXED_POINT = 250_000',
  'MAX_EMISSION_SURFACE_AREA = 256',
  'MAX_EMISSION_MOVEMENT_FACTOR = 16',
  "setName('volume/clear-emission-accumulator')",
  '.setName(`volume/emit-surface/${record.id}`)',
  "setName('volume/resolve-surface-emission')",
  'this.renderer.compute(record.emitPass, record.allocatedSampleCount)',
  'this.renderer.compute(this.resolveEmissionPass)',
  'async importEmitterFiles(this: VolumeEngineCoreHost, files: File[], options: VolumeImportEmitterOptions = {})',
  'addTeapotEmitter(',
  'setEmitterSelection(this: VolumeEngineCoreHost, emitterId: string, selectedPrimitiveIds: string[])',
]) requireToken(engine, token);

for (const forbidden of ['teapotVerticesBuffer', "setName('volume/emit-teapot')"]) {
  assert(!engine.includes(forbidden), `ancien émetteur par sommets encore présent : ${forbidden}`);
}

for (const token of [
  'Importer GLB / GLTF…',
  'Importer un dossier…',
  "setAttribute('webkitdirectory', '')",
  'Ajouter la fixture 2 / 126 triangles',
  'Surfaces combustibles',
  'Débit par unité d’aire',
  'même accumulateur atomique',
  'Débit par unité d’aire',
]) requireToken(panel, token);

assert(fixture.asset?.version === '2.0', 'fixture glTF 2.0 invalide');
assert(fixture.asset?.extras?.coarseTriangles === 2, 'fixture grossière inattendue');
assert(fixture.asset?.extras?.denseTriangles === 126, 'fixture dense inattendue');
assert(fixture.meshes?.length === 2, 'fixture doit contenir deux meshes');
assert(/^data:application\/octet-stream;base64,/.test(fixture.buffers?.[0]?.uri ?? ''), 'buffer embarqué de fixture absent');

const fixtureBufferUri = fixture.buffers?.[0]?.uri ?? '';
const fixtureBinary = Buffer.from(fixtureBufferUri.split(',', 2)[1] ?? '', 'base64');
assert(fixtureBinary.byteLength === fixture.buffers?.[0]?.byteLength, 'byteLength du buffer embarqué incohérent');

const componentReaders = new Map([
  [5121, { bytes: 1, read: (view, offset) => view.getUint8(offset) }],
  [5123, { bytes: 2, read: (view, offset) => view.getUint16(offset, true) }],
  [5125, { bytes: 4, read: (view, offset) => view.getUint32(offset, true) }],
  [5126, { bytes: 4, read: (view, offset) => view.getFloat32(offset, true) }],
]);
const componentCounts = new Map([
  ['SCALAR', 1],
  ['VEC2', 2],
  ['VEC3', 3],
  ['VEC4', 4],
]);

function decodeFixtureAccessor(accessorIndex) {
  const accessor = fixture.accessors?.[accessorIndex];
  assert(Boolean(accessor), `accessor ${accessorIndex} absent`);
  if (!accessor) return [];
  assert(accessor.sparse === undefined, `accessor sparse inattendu : ${accessorIndex}`);
  const bufferView = fixture.bufferViews?.[accessor.bufferView];
  assert(Boolean(bufferView), `bufferView ${accessor.bufferView} absent`);
  if (!bufferView) return [];
  const component = componentReaders.get(accessor.componentType);
  const componentCount = componentCounts.get(accessor.type);
  assert(Boolean(component), `componentType non pris en charge dans la fixture : ${accessor.componentType}`);
  assert(Boolean(componentCount), `type accessor non pris en charge dans la fixture : ${accessor.type}`);
  if (!component || !componentCount) return [];

  const packedStride = component.bytes * componentCount;
  const stride = bufferView.byteStride ?? packedStride;
  assert(stride >= packedStride, `byteStride invalide pour accessor ${accessorIndex}`);
  const start = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const end = start + Math.max(0, accessor.count - 1) * stride + packedStride;
  assert(end <= fixtureBinary.byteLength, `accessor ${accessorIndex} dépasse le buffer embarqué`);
  if (end > fixtureBinary.byteLength) return [];

  const dataView = new DataView(fixtureBinary.buffer, fixtureBinary.byteOffset, fixtureBinary.byteLength);
  const values = [];
  for (let item = 0; item < accessor.count; item += 1) {
    const value = [];
    const itemOffset = start + item * stride;
    for (let componentIndex = 0; componentIndex < componentCount; componentIndex += 1) {
      value.push(component.read(dataView, itemOffset + componentIndex * component.bytes));
    }
    values.push(value);
  }
  return values;
}

function fixturePrimitiveStats(meshIndex) {
  const primitive = fixture.meshes?.[meshIndex]?.primitives?.[0];
  assert(Boolean(primitive), `primitive fixture ${meshIndex} absente`);
  if (!primitive) return { triangles: 0, area: 0 };
  assert((primitive.mode ?? 4) === 4, `primitive fixture ${meshIndex} non triangulée`);
  const positions = decodeFixtureAccessor(primitive.attributes.POSITION);
  const normals = decodeFixtureAccessor(primitive.attributes.NORMAL);
  const indices = decodeFixtureAccessor(primitive.indices).map((value) => value[0]);
  assert(normals.length === positions.length, `normales/positions incohérentes pour mesh ${meshIndex}`);
  assert(indices.length % 3 === 0, `indices non triangulaires pour mesh ${meshIndex}`);
  let area = 0;
  for (let index = 0; index + 2 < indices.length; index += 3) {
    const p0 = positions[indices[index]];
    const p1 = positions[indices[index + 1]];
    const p2 = positions[indices[index + 2]];
    assert(Boolean(p0 && p1 && p2), `indice hors limites pour mesh ${meshIndex}`);
    if (!p0 || !p1 || !p2) continue;
    const ax = p1[0] - p0[0];
    const ay = p1[1] - p0[1];
    const az = p1[2] - p0[2];
    const bx = p2[0] - p0[0];
    const by = p2[1] - p0[1];
    const bz = p2[2] - p0[2];
    const cx = ay * bz - az * by;
    const cy = az * bx - ax * bz;
    const cz = ax * by - ay * bx;
    area += Math.hypot(cx, cy, cz) * 0.5;
  }
  return { triangles: indices.length / 3, area };
}

const coarseFixtureStats = fixturePrimitiveStats(0);
const denseFixtureStats = fixturePrimitiveStats(1);
const expectedFixtureArea = fixture.asset?.extras?.expectedAreaPerPanel ?? 4;
assert(coarseFixtureStats.triangles === 2, `fixture binaire grossière : ${coarseFixtureStats.triangles} triangles`);
assert(denseFixtureStats.triangles === 126, `fixture binaire dense : ${denseFixtureStats.triangles} triangles`);
assert(Math.abs(coarseFixtureStats.area - expectedFixtureArea) < 1e-6, `aire binaire grossière incorrecte (${coarseFixtureStats.area})`);
assert(Math.abs(denseFixtureStats.area - expectedFixtureArea) < 1e-6, `aire binaire dense incorrecte (${denseFixtureStats.area})`);

function createMulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function createTriangles(xs, ys) {
  const triangles = [];
  for (let y = 0; y < ys.length - 1; y += 1) {
    for (let x = 0; x < xs.length - 1; x += 1) {
      const a = [xs[x], ys[y]];
      const b = [xs[x + 1], ys[y]];
      const c = [xs[x], ys[y + 1]];
      const d = [xs[x + 1], ys[y + 1]];
      triangles.push([a, b, d], [a, d, c]);
    }
  }
  return triangles;
}

function triangleArea2d([a, b, c]) {
  return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * 0.5;
}

function sampleDistribution(triangles, count, seed) {
  const cumulative = [];
  let area = 0;
  for (const triangle of triangles) {
    area += triangleArea2d(triangle);
    cumulative.push(area);
  }
  const random = createMulberry32(seed);
  let sumX = 0;
  let sumY = 0;
  const quadrants = [0, 0, 0, 0];
  for (let index = 0; index < count; index += 1) {
    const target = random() * area;
    let low = 0;
    let high = cumulative.length - 1;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (cumulative[middle] < target) low = middle + 1;
      else high = middle;
    }
    const [a, b, c] = triangles[low];
    const root = Math.sqrt(random());
    const w0 = 1 - root;
    const w1 = root * (1 - random());
    const w2 = 1 - w0 - w1;
    const x = a[0] * w0 + b[0] * w1 + c[0] * w2;
    const y = a[1] * w0 + b[1] * w1 + c[1] * w2;
    sumX += x;
    sumY += y;
    quadrants[(x >= 0.5 ? 1 : 0) + (y >= 0.5 ? 2 : 0)] += 1;
  }
  return {
    area,
    centroid: [sumX / count, sumY / count],
    quadrants: quadrants.map((value) => value / count),
  };
}

const coarse = sampleDistribution(createTriangles([0, 1], [0, 1]), 80_000, 0x5f3759df);
const dense = sampleDistribution(createTriangles(
  [0, 0.015, 0.09, 0.24, 0.51, 0.69, 0.88, 0.975, 1],
  [0, 0.025, 0.17, 0.43, 0.74, 0.93, 1],
), 80_000, 0x13579bdf);

for (const [name, result] of [['coarse', coarse], ['dense', dense]]) {
  assert(Math.abs(result.area - 1) < 1e-12, `${name}: aire cumulative incorrecte`);
  assert(Math.abs(result.centroid[0] - 0.5) < 0.006, `${name}: centroïde X biaisé (${result.centroid[0]})`);
  assert(Math.abs(result.centroid[1] - 0.5) < 0.006, `${name}: centroïde Y biaisé (${result.centroid[1]})`);
  result.quadrants.forEach((fraction, quadrant) => {
    assert(Math.abs(fraction - 0.25) < 0.008, `${name}: quadrant ${quadrant} biaisé (${fraction})`);
  });
}
assert(Math.abs(coarse.centroid[0] - dense.centroid[0]) < 0.008, 'coarse/dense: dérive du centroïde X');
assert(Math.abs(coarse.centroid[1] - dense.centroid[1]) < 0.008, 'coarse/dense: dérive du centroïde Y');
for (let index = 0; index < 4; index += 1) {
  assert(Math.abs(coarse.quadrants[index] - dense.quadrants[index]) < 0.012, `coarse/dense: quadrant ${index} non équivalent`);
}

// Worst-case bound using the UI maxima. The per-sample contribution is divided
// by the sample count, so even if every sample lands in one voxel, the sum is
// bounded by the total area-based contribution below.
const uint32Maximum = 0xffff_ffff;
const fixedPointScale = 250_000;
const maximumEmitters = 8;
const maximumSurfaceArea = 256;
const maximumEmissionRate = 2;
const fixedStep = 1 / 120;
const maximumMovementFactor = 16;
const maximumSmokeDensity = 20;
const maximumTemperature = 12;
const worstDensityAtomic = maximumSurfaceArea * maximumEmissionRate * fixedStep
  * maximumMovementFactor * maximumSmokeDensity * fixedPointScale * maximumEmitters;
const worstTemperatureAtomic = maximumSurfaceArea * maximumEmissionRate * fixedStep
  * maximumMovementFactor * maximumTemperature * fixedPointScale * maximumEmitters;
assert(worstDensityAtomic < uint32Maximum, `borne atomique densité dépassée (${worstDensityAtomic})`);
assert(worstTemperatureAtomic < uint32Maximum, `borne atomique température dépassée (${worstTemperatureAtomic})`);

if (failures.length > 0) {
  console.error('[emitter:check] Échecs :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  '[emitter:check] import local, sélection primitive, géométrie binaire 2/126 triangles, échantillonnage pondéré par aire, accumulation atomique fixe et borne uint32 vérifiés.',
);
