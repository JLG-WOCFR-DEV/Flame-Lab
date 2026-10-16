import * as THREE from 'three/webgpu';
import type {
  VolumeEmitterModelInfo,
  VolumeEmitterPrimitiveInfo,
  VolumeEmitterSource,
} from '../types';

const TRIANGLE_EPSILON = 1e-10;
export const MAX_SURFACE_TRIANGLES = 500_000;
export const MAX_SURFACE_OBJECTS = 10_000;
export const MAX_SURFACE_PRIMITIVES = 2_048;

interface PrimitiveSource {
  info: VolumeEmitterPrimitiveInfo;
  mesh: THREE.Mesh;
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  normal: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null;
  index: THREE.BufferAttribute | null;
  start: number;
  count: number;
  relativeMatrix: THREE.Matrix4;
  relativeNormalMatrix: THREE.Matrix3;
}

export interface SurfaceEmitterCatalog {
  source: VolumeEmitterSource;
  name: string;
  fileNames: string[];
  root: THREE.Object3D;
  primitives: PrimitiveSource[];
  primitiveInfo: VolumeEmitterPrimitiveInfo[];
  unsupportedObjectCount: number;
  warnings: string[];
}


export interface SurfaceTriangleSoup {
  positions: Float32Array;
  triangleCount: number;
  selectedPrimitiveIds: string[];
  skippedDegenerateTriangles: number;
  boundsMinimum: readonly [number, number, number];
  boundsMaximum: readonly [number, number, number];
}

export interface SurfaceSampleSet {
  positions: Float32Array;
  normals: Float32Array;
  sampleCount: number;
  selectedPrimitiveIds: string[];
  selectedArea: number;
  selectedTriangles: number;
  /** Exact root-relative bounds of selected valid triangles, computed at repack. */
  boundsMinimum: readonly [number, number, number];
  boundsMaximum: readonly [number, number, number];
}

interface PrimitiveRange {
  start: number;
  count: number;
  materialIndex: number;
  groupIndex: number;
}

function sanitizeSegment(value: string): string {
  const normalized = value.trim().replaceAll(/[^a-zA-Z0-9._-]+/g, '-');
  return normalized || 'unnamed';
}

function getObjectPath(root: THREE.Object3D, object: THREE.Object3D): string {
  const segments: string[] = [];
  let current: THREE.Object3D | null = object;
  while (current && current !== root) {
    const parent: THREE.Object3D | null = current.parent;
    const siblingIndex = parent ? parent.children.indexOf(current) : 0;
    segments.push(`${siblingIndex}-${sanitizeSegment(current.name || current.type)}`);
    current = parent;
  }
  return segments.reverse().join('/');
}

function getMaterialName(mesh: THREE.Mesh, materialIndex: number): string {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const material = materials[materialIndex] ?? materials[0];
  return material?.name?.trim() || `${material?.type ?? 'Material'} ${materialIndex}`;
}

function getPrimitiveRanges(geometry: THREE.BufferGeometry): PrimitiveRange[] {
  const elementCount = geometry.index?.count ?? geometry.attributes.position?.count ?? 0;
  const drawStart = Math.max(0, geometry.drawRange.start || 0);
  const requestedDrawCount = Number.isFinite(geometry.drawRange.count)
    ? geometry.drawRange.count
    : elementCount - drawStart;
  const drawEnd = Math.min(elementCount, drawStart + Math.max(0, requestedDrawCount));
  const groups = geometry.groups.length > 0
    ? geometry.groups.map((group: { start: number; count: number; materialIndex?: number }, groupIndex: number) => ({ ...group, groupIndex }))
    : [{ start: drawStart, count: drawEnd - drawStart, materialIndex: 0, groupIndex: 0 }];

  const ranges: PrimitiveRange[] = [];
  for (const group of groups) {
    const start = Math.max(drawStart, group.start);
    const end = Math.min(drawEnd, group.start + group.count);
    const count = Math.floor(Math.max(0, end - start) / 3) * 3;
    if (count < 3) continue;
    ranges.push({
      start,
      count,
      materialIndex: group.materialIndex ?? 0,
      groupIndex: group.groupIndex,
    });
  }
  return ranges;
}

function readVertexIndex(source: PrimitiveSource, elementOffset: number): number {
  return source.index ? source.index.getX(elementOffset) : elementOffset;
}

function readTrianglePositions(
  source: PrimitiveSource,
  triangleOffset: number,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  transform: THREE.Matrix4,
): void {
  const element = source.start + triangleOffset * 3;
  const i0 = readVertexIndex(source, element);
  const i1 = readVertexIndex(source, element + 1);
  const i2 = readVertexIndex(source, element + 2);
  p0.fromBufferAttribute(source.position, i0).applyMatrix4(transform);
  p1.fromBufferAttribute(source.position, i1).applyMatrix4(transform);
  p2.fromBufferAttribute(source.position, i2).applyMatrix4(transform);
}

function triangleArea(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3): number {
  const ax = p1.x - p0.x;
  const ay = p1.y - p0.y;
  const az = p1.z - p0.z;
  const bx = p2.x - p0.x;
  const by = p2.y - p0.y;
  const bz = p2.z - p0.z;
  const cx = ay * bz - az * by;
  const cy = az * bx - ax * bz;
  const cz = ax * by - ay * bx;
  const area = Math.sqrt(cx * cx + cy * cy + cz * cz) * 0.5;
  return Number.isFinite(area) ? area : 0;
}

function hasFiniteDirection(vector: THREE.Vector3): boolean {
  return Number.isFinite(vector.x)
    && Number.isFinite(vector.y)
    && Number.isFinite(vector.z)
    && (vector.x * vector.x + vector.y * vector.y + vector.z * vector.z) > TRIANGLE_EPSILON;
}

function setFaceNormals(
  n0: THREE.Vector3,
  n1: THREE.Vector3,
  n2: THREE.Vector3,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
): void {
  const ax = p1.x - p0.x;
  const ay = p1.y - p0.y;
  const az = p1.z - p0.z;
  const bx = p2.x - p0.x;
  const by = p2.y - p0.y;
  const bz = p2.z - p0.z;
  n0.set(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
  if (!hasFiniteDirection(n0)) n0.set(0, 1, 0);
  else n0.normalize();
  n1.copy(n0);
  n2.copy(n0);
}

function inspectPrimitiveArea(source: PrimitiveSource): { area: number; triangles: number } {
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  let area = 0;
  let triangles = 0;
  const triangleCount = Math.floor(source.count / 3);
  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    readTrianglePositions(source, triangle, p0, p1, p2, source.relativeMatrix);
    const currentArea = triangleArea(p0, p1, p2);
    if (currentArea <= TRIANGLE_EPSILON) continue;
    area += currentArea;
    triangles += 1;
  }
  return { area, triangles };
}

function unsupportedPrimitive(
  id: string,
  meshName: string,
  reason: string,
): VolumeEmitterPrimitiveInfo {
  return {
    id,
    label: meshName,
    meshName,
    materialName: '—',
    materialIndex: 0,
    groupIndex: 0,
    triangleCount: 0,
    area: 0,
    supported: false,
    reason,
  };
}

export function inspectSurfaceEmitter(
  root: THREE.Object3D,
  options: {
    source: VolumeEmitterSource;
    name: string;
    fileNames?: string[];
  },
): SurfaceEmitterCatalog {
  root.updateMatrixWorld(true);
  const rootInverse = root.matrixWorld.clone().invert();
  const primitives: PrimitiveSource[] = [];
  const primitiveInfo: VolumeEmitterPrimitiveInfo[] = [];
  const warnings: string[] = [];
  let unsupportedObjectCount = 0;
  let inspectedTriangles = 0;
  let inspectedObjects = 0;
  const appendPrimitiveInfo = (info: VolumeEmitterPrimitiveInfo): void => {
    if (primitiveInfo.length >= MAX_SURFACE_PRIMITIVES) {
      throw new Error(
        `Modèle trop fragmenté pour cette version : plus de ${MAX_SURFACE_PRIMITIVES.toLocaleString('fr-FR')} primitives.`,
      );
    }
    primitiveInfo.push(info);
  };

  root.traverse((object: THREE.Object3D) => {
    inspectedObjects += 1;
    if (inspectedObjects > MAX_SURFACE_OBJECTS) {
      throw new Error(
        `Scène trop complexe pour cette version : plus de ${MAX_SURFACE_OBJECTS.toLocaleString('fr-FR')} objets.`,
      );
    }
    if (!('isMesh' in object) || object.isMesh !== true) return;
    const mesh = object as THREE.Mesh;
    const meshName = mesh.name?.trim() || mesh.type;
    const path = getObjectPath(root, mesh);

    if ('isSkinnedMesh' in mesh && mesh.isSkinnedMesh) {
      unsupportedObjectCount += 1;
      appendPrimitiveInfo(unsupportedPrimitive(
        `${path}/unsupported-skinned`,
        meshName,
        'SkinnedMesh non pris en charge dans cette version : émission sur la pose statique à ajouter.',
      ));
      return;
    }
    if ('isInstancedMesh' in mesh && mesh.isInstancedMesh) {
      unsupportedObjectCount += 1;
      appendPrimitiveInfo(unsupportedPrimitive(
        `${path}/unsupported-instanced`,
        meshName,
        'InstancedMesh non pris en charge : convertir ou fusionner les instances.',
      ));
      return;
    }

    const geometry = mesh.geometry;
    const position = geometry?.attributes?.position;
    if (!geometry || !position || position.itemSize < 3) {
      unsupportedObjectCount += 1;
      appendPrimitiveInfo(unsupportedPrimitive(
        `${path}/unsupported-no-position`,
        meshName,
        'Primitive sans attribut position exploitable.',
      ));
      return;
    }

    mesh.updateMatrixWorld(true);
    const relativeMatrix = rootInverse.clone().multiply(mesh.matrixWorld);
    const relativeNormalMatrix = new THREE.Matrix3().getNormalMatrix(relativeMatrix);
    const normal = geometry.attributes.normal ?? null;
    const ranges = getPrimitiveRanges(geometry);

    for (const range of ranges) {
      const materialName = getMaterialName(mesh, range.materialIndex);
      const id = `${path}/group-${range.groupIndex}/material-${range.materialIndex}`;
      const source: PrimitiveSource = {
        info: {
          id,
          label: `${meshName} › ${materialName}`,
          meshName,
          materialName,
          materialIndex: range.materialIndex,
          groupIndex: range.groupIndex,
          triangleCount: 0,
          area: 0,
          supported: true,
        },
        mesh,
        position,
        normal,
        index: geometry.index,
        start: range.start,
        count: range.count,
        relativeMatrix,
        relativeNormalMatrix,
      };
      const candidateTriangles = Math.floor(range.count / 3);
      inspectedTriangles += candidateTriangles;
      if (inspectedTriangles > MAX_SURFACE_TRIANGLES) {
        throw new Error(
          `Modèle trop dense pour le prétraitement actuel : plus de ${MAX_SURFACE_TRIANGLES.toLocaleString('fr-FR')} triangles.`,
        );
      }
      const stats = inspectPrimitiveArea(source);
      source.info.area = stats.area;
      source.info.triangleCount = stats.triangles;
      if (stats.triangles === 0 || stats.area <= TRIANGLE_EPSILON) {
        source.info.supported = false;
        source.info.reason = 'Primitive vide ou composée uniquement de triangles dégénérés.';
        unsupportedObjectCount += 1;
      } else {
        primitives.push(source);
      }
      appendPrimitiveInfo(source.info);
    }
  });

  if (primitives.length === 0) {
    warnings.push('Aucune primitive triangulée compatible n’a été trouvée.');
  }
  if (unsupportedObjectCount > 0) {
    warnings.push(`${unsupportedObjectCount} primitive(s) ou objet(s) non compatibles ont été ignorés.`);
  }

  return {
    source: options.source,
    name: options.name,
    fileNames: [...(options.fileNames ?? [])],
    root,
    primitives,
    primitiveInfo,
    unsupportedObjectCount,
    warnings,
  };
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function lowerBound(cumulative: Float64Array, target: number): number {
  let low = 0;
  let high = cumulative.length - 1;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (cumulative[middle] < target) low = middle + 1;
    else high = middle;
  }
  return low;
}

function readTriangleNormals(
  source: PrimitiveSource,
  triangleOffset: number,
  n0: THREE.Vector3,
  n1: THREE.Vector3,
  n2: THREE.Vector3,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
): void {
  if (!source.normal) {
    setFaceNormals(n0, n1, n2, p0, p1, p2);
    return;
  }
  const element = source.start + triangleOffset * 3;
  const i0 = readVertexIndex(source, element);
  const i1 = readVertexIndex(source, element + 1);
  const i2 = readVertexIndex(source, element + 2);
  n0.fromBufferAttribute(source.normal, i0).applyMatrix3(source.relativeNormalMatrix);
  n1.fromBufferAttribute(source.normal, i1).applyMatrix3(source.relativeNormalMatrix);
  n2.fromBufferAttribute(source.normal, i2).applyMatrix3(source.relativeNormalMatrix);
  if (!hasFiniteDirection(n0) || !hasFiniteDirection(n1) || !hasFiniteDirection(n2)) {
    setFaceNormals(n0, n1, n2, p0, p1, p2);
    return;
  }
  n0.normalize();
  n1.normalize();
  n2.normalize();
}

export function buildAreaWeightedSurfaceSamples(
  catalog: SurfaceEmitterCatalog,
  selectedPrimitiveIds: readonly string[],
  sampleCapacity: number,
  seed: number,
): SurfaceSampleSet {
  const selectedSet = new Set(selectedPrimitiveIds);
  const selectedPrimitives = catalog.primitives.filter((primitive) => selectedSet.has(primitive.info.id));
  const selectedIds = selectedPrimitives.map((primitive) => primitive.info.id);
  const positions = new Float32Array(Math.max(1, sampleCapacity) * 4);
  const normals = new Float32Array(Math.max(1, sampleCapacity) * 4);

  const primitiveIndices: number[] = [];
  const triangleOffsets: number[] = [];
  const cumulativeValues: number[] = [];
  const worldP0 = new THREE.Vector3();
  const worldP1 = new THREE.Vector3();
  const worldP2 = new THREE.Vector3();
  const bounds = new THREE.Box3();
  let selectedArea = 0;

  selectedPrimitives.forEach((primitive, primitiveIndex) => {
    const triangleCount = Math.floor(primitive.count / 3);
    for (let triangle = 0; triangle < triangleCount; triangle += 1) {
      readTrianglePositions(primitive, triangle, worldP0, worldP1, worldP2, primitive.relativeMatrix);
      const area = triangleArea(worldP0, worldP1, worldP2);
      if (area <= TRIANGLE_EPSILON) continue;
      bounds.expandByPoint(worldP0).expandByPoint(worldP1).expandByPoint(worldP2);
      selectedArea += area;
      primitiveIndices.push(primitiveIndex);
      triangleOffsets.push(triangle);
      cumulativeValues.push(selectedArea);
    }
  });

  const selectedTriangles = cumulativeValues.length;
  if (selectedTriangles === 0 || selectedArea <= TRIANGLE_EPSILON || sampleCapacity <= 0) {
    return {
      positions,
      normals,
      sampleCount: 0,
      selectedPrimitiveIds: selectedIds,
      selectedArea: 0,
      selectedTriangles: 0,
      boundsMinimum: [0, 0, 0],
      boundsMaximum: [0, 0, 0],
    };
  }

  const cumulative = Float64Array.from(cumulativeValues);
  const random = createMulberry32(seed);
  const localP0 = new THREE.Vector3();
  const localP1 = new THREE.Vector3();
  const localP2 = new THREE.Vector3();
  const n0 = new THREE.Vector3();
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();

  for (let sampleIndex = 0; sampleIndex < sampleCapacity; sampleIndex += 1) {
    const triangleRecord = lowerBound(cumulative, random() * selectedArea);
    const primitiveIndex = primitiveIndices[triangleRecord];
    const triangleOffset = triangleOffsets[triangleRecord];
    const primitive = selectedPrimitives[primitiveIndex];

    readTrianglePositions(
      primitive,
      triangleOffset,
      localP0,
      localP1,
      localP2,
      primitive.relativeMatrix,
    );
    readTriangleNormals(primitive, triangleOffset, n0, n1, n2, localP0, localP1, localP2);

    const squareRoot = Math.sqrt(random());
    const barycentric0 = 1 - squareRoot;
    const barycentric1 = squareRoot * (1 - random());
    const barycentric2 = 1 - barycentric0 - barycentric1;

    point.set(0, 0, 0)
      .addScaledVector(localP0, barycentric0)
      .addScaledVector(localP1, barycentric1)
      .addScaledVector(localP2, barycentric2);
    normal.set(0, 0, 0)
      .addScaledVector(n0, barycentric0)
      .addScaledVector(n1, barycentric1)
      .addScaledVector(n2, barycentric2);
    if (!hasFiniteDirection(normal)) {
      setFaceNormals(normal, n0, n1, localP0, localP1, localP2);
    } else {
      normal.normalize();
    }

    const offset = sampleIndex * 4;
    positions[offset] = point.x;
    positions[offset + 1] = point.y;
    positions[offset + 2] = point.z;
    positions[offset + 3] = primitiveIndex;
    normals[offset] = normal.x;
    normals[offset + 1] = normal.y;
    normals[offset + 2] = normal.z;
    normals[offset + 3] = 1;
  }

  return {
    positions,
    normals,
    sampleCount: sampleCapacity,
    selectedPrimitiveIds: selectedIds,
    selectedArea,
    selectedTriangles,
    boundsMinimum: [bounds.min.x, bounds.min.y, bounds.min.z],
    boundsMaximum: [bounds.max.x, bounds.max.y, bounds.max.z],
  };
}

export function createEmitterModelInfo(
  catalog: SurfaceEmitterCatalog,
  samples: SurfaceSampleSet,
  sampleCapacity: number,
): VolumeEmitterModelInfo {
  catalog.root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(catalog.root);
  const boundsSize = bounds.isEmpty()
    ? new THREE.Vector3()
    : bounds.getSize(new THREE.Vector3());
  const boundsCenter = bounds.isEmpty()
    ? new THREE.Vector3()
    : bounds.getCenter(new THREE.Vector3());
  const totalArea = catalog.primitiveInfo
    .filter((primitive) => primitive.supported)
    .reduce((sum, primitive) => sum + primitive.area, 0);
  const totalTriangles = catalog.primitiveInfo
    .filter((primitive) => primitive.supported)
    .reduce((sum, primitive) => sum + primitive.triangleCount, 0);
  return {
    source: catalog.source,
    name: catalog.name,
    fileNames: [...catalog.fileNames],
    primitives: catalog.primitiveInfo.map((primitive) => ({ ...primitive })),
    selectedPrimitiveIds: [...samples.selectedPrimitiveIds],
    totalArea,
    selectedArea: samples.selectedArea,
    totalTriangles,
    selectedTriangles: samples.selectedTriangles,
    sampleCapacity,
    sampleCount: samples.sampleCount,
    unsupportedObjectCount: catalog.unsupportedObjectCount,
    warnings: [...catalog.warnings],
    boundsSize: [boundsSize.x, boundsSize.y, boundsSize.z],
    boundsCenter: [boundsCenter.x, boundsCenter.y, boundsCenter.z],
  };
}


/**
 * Builds a deterministic world-space triangle soup for collision voxelisation.
 * The primitive matrices stored by the catalog are root-relative; the current
 * root world matrix is applied at extraction time so rigid transforms are
 * reflected without reparsing the glTF asset.
 */
export function buildSelectedSurfaceTriangleSoup(
  catalog: SurfaceEmitterCatalog,
  selectedPrimitiveIds: readonly string[],
  rootWorldMatrix: THREE.Matrix4,
  maximumTriangles = 250_000,
): SurfaceTriangleSoup {
  const selectedSet = new Set(selectedPrimitiveIds);
  const selectedPrimitives = catalog.primitives.filter((primitive) => (
    selectedSet.has(primitive.info.id)
  ));
  const requestedTriangles = selectedPrimitives.reduce(
    (sum, primitive) => sum + Math.floor(primitive.count / 3),
    0,
  );
  if (requestedTriangles > maximumTriangles) {
    throw new Error(
      `Sélection trop dense pour la voxelisation : ${requestedTriangles.toLocaleString('fr-FR')} triangles, `
      + `limite ${maximumTriangles.toLocaleString('fr-FR')}.`,
    );
  }

  const positions = new Float32Array(Math.max(0, requestedTriangles) * 9);
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const worldMatrix = new THREE.Matrix4();
  const minimum = new THREE.Vector3(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
  const maximum = new THREE.Vector3(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY);
  let triangleCount = 0;
  let skippedDegenerateTriangles = 0;

  for (const primitive of selectedPrimitives) {
    worldMatrix.copy(rootWorldMatrix).multiply(primitive.relativeMatrix);
    const primitiveTriangleCount = Math.floor(primitive.count / 3);
    for (let triangle = 0; triangle < primitiveTriangleCount; triangle += 1) {
      readTrianglePositions(primitive, triangle, p0, p1, p2, worldMatrix);
      const area = triangleArea(p0, p1, p2);
      const finite = [p0, p1, p2].every((point) => (
        Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z)
      ));
      if (!finite || area <= TRIANGLE_EPSILON) {
        skippedDegenerateTriangles += 1;
        continue;
      }
      const offset = triangleCount * 9;
      positions[offset] = p0.x;
      positions[offset + 1] = p0.y;
      positions[offset + 2] = p0.z;
      positions[offset + 3] = p1.x;
      positions[offset + 4] = p1.y;
      positions[offset + 5] = p1.z;
      positions[offset + 6] = p2.x;
      positions[offset + 7] = p2.y;
      positions[offset + 8] = p2.z;
      minimum.min(p0).min(p1).min(p2);
      maximum.max(p0).max(p1).max(p2);
      triangleCount += 1;
    }
  }

  const hasBounds = triangleCount > 0;
  return {
    positions: positions.slice(0, triangleCount * 9),
    triangleCount,
    selectedPrimitiveIds: selectedPrimitives.map((primitive) => primitive.info.id),
    skippedDegenerateTriangles,
    boundsMinimum: hasBounds ? [minimum.x, minimum.y, minimum.z] : [0, 0, 0],
    boundsMaximum: hasBounds ? [maximum.x, maximum.y, maximum.z] : [0, 0, 0],
  };
}

export interface SurfaceTriangleSoupAsyncOptions {
  signal?: AbortSignal;
  yieldEveryTriangles?: number;
  onProgress?: (completedTriangles: number, requestedTriangles: number) => void;
}

async function yieldSurfaceExtraction(): Promise<void> {
  const schedulerValue = (globalThis as typeof globalThis & {
    scheduler?: { yield?: () => Promise<void> };
  }).scheduler;
  if (typeof schedulerValue?.yield === 'function') {
    await schedulerValue.yield();
    return;
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function throwIfSurfaceExtractionAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Extraction du triangle soup annulée.', 'AbortError');
  }
}

/**
 * Async counterpart of buildSelectedSurfaceTriangleSoup. It preserves the
 * exact deterministic triangle order while periodically yielding to the main
 * event loop so large imported assets do not monopolise a single long task.
 */
export async function buildSelectedSurfaceTriangleSoupAsync(
  catalog: SurfaceEmitterCatalog,
  selectedPrimitiveIds: readonly string[],
  rootWorldMatrix: THREE.Matrix4,
  maximumTriangles = 250_000,
  options: SurfaceTriangleSoupAsyncOptions = {},
): Promise<SurfaceTriangleSoup> {
  throwIfSurfaceExtractionAborted(options.signal);
  const selectedSet = new Set(selectedPrimitiveIds);
  const selectedPrimitives = catalog.primitives.filter((primitive) => (
    selectedSet.has(primitive.info.id)
  ));
  const requestedTriangles = selectedPrimitives.reduce(
    (sum, primitive) => sum + Math.floor(primitive.count / 3),
    0,
  );
  if (requestedTriangles > maximumTriangles) {
    throw new Error(
      `Sélection trop dense pour la voxelisation : ${requestedTriangles.toLocaleString('fr-FR')} triangles, `
      + `limite ${maximumTriangles.toLocaleString('fr-FR')}.`,
    );
  }

  const yieldEveryTriangles = Math.max(
    256,
    Math.min(32_768, Math.round(options.yieldEveryTriangles ?? 4_096)),
  );
  const positions = new Float32Array(Math.max(0, requestedTriangles) * 9);
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const worldMatrix = new THREE.Matrix4();
  const minimum = new THREE.Vector3(
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
  );
  const maximum = new THREE.Vector3(
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  );
  let triangleCount = 0;
  let completedTriangles = 0;
  let skippedDegenerateTriangles = 0;
  let trianglesSinceYield = 0;

  for (const primitive of selectedPrimitives) {
    throwIfSurfaceExtractionAborted(options.signal);
    worldMatrix.copy(rootWorldMatrix).multiply(primitive.relativeMatrix);
    const primitiveTriangleCount = Math.floor(primitive.count / 3);
    for (let triangle = 0; triangle < primitiveTriangleCount; triangle += 1) {
      readTrianglePositions(primitive, triangle, p0, p1, p2, worldMatrix);
      const area = triangleArea(p0, p1, p2);
      const finite = [p0, p1, p2].every((point) => (
        Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z)
      ));
      completedTriangles += 1;
      trianglesSinceYield += 1;
      if (!finite || area <= TRIANGLE_EPSILON) {
        skippedDegenerateTriangles += 1;
      } else {
        const offset = triangleCount * 9;
        positions[offset] = p0.x;
        positions[offset + 1] = p0.y;
        positions[offset + 2] = p0.z;
        positions[offset + 3] = p1.x;
        positions[offset + 4] = p1.y;
        positions[offset + 5] = p1.z;
        positions[offset + 6] = p2.x;
        positions[offset + 7] = p2.y;
        positions[offset + 8] = p2.z;
        minimum.min(p0).min(p1).min(p2);
        maximum.max(p0).max(p1).max(p2);
        triangleCount += 1;
      }

      if (trianglesSinceYield >= yieldEveryTriangles) {
        options.onProgress?.(completedTriangles, requestedTriangles);
        trianglesSinceYield = 0;
        await yieldSurfaceExtraction();
        throwIfSurfaceExtractionAborted(options.signal);
      }
    }
  }

  options.onProgress?.(requestedTriangles, requestedTriangles);
  const hasBounds = triangleCount > 0;
  return {
    positions: positions.slice(0, triangleCount * 9),
    triangleCount,
    selectedPrimitiveIds: selectedPrimitives.map((primitive) => primitive.info.id),
    skippedDegenerateTriangles,
    boundsMinimum: hasBounds ? [minimum.x, minimum.y, minimum.z] : [0, 0, 0],
    boundsMaximum: hasBounds ? [maximum.x, maximum.y, maximum.z] : [0, 0, 0],
  };
}
