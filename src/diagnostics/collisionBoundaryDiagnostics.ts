import type {
  VolumeCollisionBoundaryDiagnostics,
  VolumeCollisionRebuildSample,
  VolumeCollisionRebuildStressReport,
  VolumeFieldTextureSnapshot,
  VolumeSmokeInspectionRegion,
} from '../types';
import { float16BitsToFloat32 } from '../volume/fieldMigration.ts';
import { createSmokeDistributionAccumulator } from './smokeDistribution.ts';

export interface CollisionBoundaryDiagnosticsInput {
  velocity: VolumeFieldTextureSnapshot;
  dye: VolumeFieldTextureSnapshot;
  divergence: VolumeFieldTextureSnapshot;
  solidField: Uint8Array;
  solidGeometry: Uint8Array;
  collisionGrid: readonly [number, number, number];
  domainWorldSize: readonly [number, number, number];
  domainWorldMinimum?: readonly [number, number, number];
  smokeInspectionRegion?: VolumeSmokeInspectionRegion;
  capturedAtSimulationTime: number;
  collisionRevision: number;
  maximumSampleCount?: number;
  penetrationVelocityThreshold?: number;
}

const DEFAULT_MAXIMUM_SAMPLE_COUNT = 750_000;
const DEFAULT_PENETRATION_THRESHOLD = 1e-3;
const EPSILON = 1e-12;

interface HalfFloatTextureAccessor {
  readonly grid: readonly [number, number, number];
  read: (x: number, y: number, z: number, component: number) => number;
}

interface SampledSolid {
  fraction: number;
  boundary: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  normalValidity: number;
}

function assertPositiveGrid(
  grid: readonly [number, number, number],
  label: string,
): void {
  if (!grid.every((value) => Number.isInteger(value) && value > 0)) {
    throw new Error(`${label} doit contenir trois dimensions entières positives.`);
  }
}

function createHalfFloatAccessor(
  snapshot: VolumeFieldTextureSnapshot,
  label: string,
): HalfFloatTextureAccessor {
  assertPositiveGrid(snapshot.grid, `${label}.grid`);
  const [width, height, depth] = snapshot.grid;
  const componentsPerRow = snapshot.bytesPerRow / 2;
  if (!Number.isInteger(componentsPerRow) || snapshot.bytesPerRow % 256 !== 0) {
    throw new Error(`${label} possède un bytesPerRow invalide.`);
  }
  const minimumComponentsPerRow = width * 4;
  if (componentsPerRow < minimumComponentsPerRow) {
    throw new Error(`${label} possède un bytesPerRow trop petit.`);
  }
  const expectedBytes = snapshot.bytesPerRow * height * depth;
  if (snapshot.data.byteLength !== expectedBytes) {
    throw new Error(`${label} est tronqué : ${snapshot.data.byteLength} octets, ${expectedBytes} attendus.`);
  }
  const source = new Uint16Array(snapshot.data);
  const layerStride = componentsPerRow * height;
  return {
    grid: snapshot.grid,
    read(x, y, z, component) {
      const offset = z * layerStride + y * componentsPerRow + x * 4 + component;
      return float16BitsToFloat32(source[offset]);
    },
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function sampleRgba8Trilinear(
  field: Uint8Array,
  grid: readonly [number, number, number],
  u: number,
  v: number,
  w: number,
): [number, number, number, number] {
  const [width, height, depth] = grid;
  const x = clamp(u, 0, 1) * width - 0.5;
  const y = clamp(v, 0, 1) * height - 0.5;
  const z = clamp(w, 0, 1) * depth - 0.5;
  const x0 = clamp(Math.floor(x), 0, width - 1);
  const y0 = clamp(Math.floor(y), 0, height - 1);
  const z0 = clamp(Math.floor(z), 0, depth - 1);
  const x1 = clamp(x0 + 1, 0, width - 1);
  const y1 = clamp(y0 + 1, 0, height - 1);
  const z1 = clamp(z0 + 1, 0, depth - 1);
  const tx = clamp(x - Math.floor(x), 0, 1);
  const ty = clamp(y - Math.floor(y), 0, 1);
  const tz = clamp(z - Math.floor(z), 0, 1);
  const result = [0, 0, 0, 0];
  const index = (ix: number, iy: number, iz: number) => (
    (ix + iy * width + iz * width * height) * 4
  );

  for (let component = 0; component < 4; component += 1) {
    const c000 = field[index(x0, y0, z0) + component] / 255;
    const c100 = field[index(x1, y0, z0) + component] / 255;
    const c010 = field[index(x0, y1, z0) + component] / 255;
    const c110 = field[index(x1, y1, z0) + component] / 255;
    const c001 = field[index(x0, y0, z1) + component] / 255;
    const c101 = field[index(x1, y0, z1) + component] / 255;
    const c011 = field[index(x0, y1, z1) + component] / 255;
    const c111 = field[index(x1, y1, z1) + component] / 255;
    const c00 = c000 + (c100 - c000) * tx;
    const c10 = c010 + (c110 - c010) * tx;
    const c01 = c001 + (c101 - c001) * tx;
    const c11 = c011 + (c111 - c011) * tx;
    const c0 = c00 + (c10 - c00) * ty;
    const c1 = c01 + (c11 - c01) * ty;
    result[component] = c0 + (c1 - c0) * tz;
  }

  return result as [number, number, number, number];
}

function sampleSolid(
  solidField: Uint8Array,
  solidGeometry: Uint8Array,
  collisionGrid: readonly [number, number, number],
  u: number,
  v: number,
  w: number,
): SampledSolid {
  const field = sampleRgba8Trilinear(solidField, collisionGrid, u, v, w);
  const geometry = sampleRgba8Trilinear(solidGeometry, collisionGrid, u, v, w);
  let normalX = geometry[0] * 2 - 1;
  let normalY = geometry[1] * 2 - 1;
  let normalZ = geometry[2] * 2 - 1;
  const length = Math.hypot(normalX, normalY, normalZ);
  const normalValidity = geometry[3];
  if (!(length > 1e-6) || normalValidity <= 1 / 255) {
    normalX = 0;
    normalY = 0;
    normalZ = 0;
  } else {
    normalX /= length;
    normalY /= length;
    normalZ /= length;
  }
  return {
    fraction: clamp(field[3], 0, 1),
    boundary: clamp(field[1], 0, 1),
    normalX,
    normalY,
    normalZ,
    normalValidity,
  };
}

function selectSamplingStride(
  grid: readonly [number, number, number],
  maximumSampleCount: number,
): [number, number, number] {
  const [width, height, depth] = grid;
  const voxelCount = width * height * depth;
  const maximum = Math.max(1, Math.floor(maximumSampleCount));
  if (voxelCount <= maximum) return [1, 1, 1];
  const uniform = Math.max(1, Math.ceil((voxelCount / maximum) ** (1 / 3)));
  let strideX = uniform;
  let strideY = uniform;
  let strideZ = uniform;
  const sampledCount = () => (
    Math.ceil(width / strideX) * Math.ceil(height / strideY) * Math.ceil(depth / strideZ)
  );
  while (sampledCount() > maximum) {
    const counts = [
      Math.ceil(width / strideX),
      Math.ceil(height / strideY),
      Math.ceil(depth / strideZ),
    ];
    const axis = counts.indexOf(Math.max(...counts));
    if (axis === 0) strideX += 1;
    else if (axis === 1) strideY += 1;
    else strideZ += 1;
  }
  return [strideX, strideY, strideZ];
}

function finiteOrZero(value: number, onNonFinite: () => void): number {
  if (Number.isFinite(value)) return value;
  onNonFinite();
  return 0;
}

function safeRatio(numerator: number, denominator: number): number {
  return Math.abs(denominator) > EPSILON ? numerator / denominator : 0;
}

/**
 * User-triggered CPU diagnostic. It samples the same RGBA16F fluid fields and
 * RGBA8 SDF fields used by the runtime, but it does not claim cut-cell accuracy.
 */
export function computeCollisionBoundaryDiagnostics(
  input: CollisionBoundaryDiagnosticsInput,
): VolumeCollisionBoundaryDiagnostics {
  const started = performance.now();
  const velocity = createHalfFloatAccessor(input.velocity, 'velocity');
  const dye = createHalfFloatAccessor(input.dye, 'dye');
  const divergence = createHalfFloatAccessor(input.divergence, 'divergence');
  const simulationGrid = velocity.grid;
  assertPositiveGrid(input.collisionGrid, 'collisionGrid');
  if (
    dye.grid.some((value, axis) => value !== simulationGrid[axis])
    || divergence.grid.some((value, axis) => value !== simulationGrid[axis])
  ) {
    throw new Error('Les champs velocity, dye et divergence doivent partager la même grille.');
  }
  const collisionVoxelCount = input.collisionGrid[0] * input.collisionGrid[1] * input.collisionGrid[2];
  if (input.solidField.length !== collisionVoxelCount * 4) {
    throw new Error('Le champ solide RGBA8 possède une longueur incohérente.');
  }
  if (input.solidGeometry.length !== collisionVoxelCount * 4) {
    throw new Error('Le champ de normales RGBA8 possède une longueur incohérente.');
  }
  if (!input.domainWorldSize.every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error('domainWorldSize doit contenir trois valeurs positives.');
  }

  const [width, height, depth] = simulationGrid;
  const [worldWidth, worldHeight, worldDepth] = input.domainWorldSize;
  const cellSizeX = worldWidth / width;
  const cellSizeY = worldHeight / height;
  const cellSizeZ = worldDepth / depth;
  const cellVolume = cellSizeX * cellSizeY * cellSizeZ;
  if (input.smokeInspectionRegion && !input.domainWorldMinimum) {
    throw new Error('La région de fumée exige le minimum monde du domaine.');
  }
  const smokeDistribution = input.domainWorldMinimum
    ? createSmokeDistributionAccumulator(simulationGrid, input.domainWorldMinimum, input.domainWorldSize, input.smokeInspectionRegion)
    : null;
  const sampleStride = selectSamplingStride(
    simulationGrid,
    input.maximumSampleCount ?? DEFAULT_MAXIMUM_SAMPLE_COUNT,
  );
  const penetrationThreshold = Math.max(
    0,
    Number.isFinite(input.penetrationVelocityThreshold)
      ? Number(input.penetrationVelocityThreshold)
      : DEFAULT_PENETRATION_THRESHOLD,
  );

  let sampledCellCount = 0;
  let interfaceSampleCount = 0;
  let interfaceAreaEstimate = 0;
  let inwardNormalFluxEstimate = 0;
  let outwardNormalFluxEstimate = 0;
  let signedNormalFluxEstimate = 0;
  let inwardNormalVelocityWeighted = 0;
  let normalVelocitySquaredWeighted = 0;
  let maximumInwardNormalVelocity = 0;
  let penetrationSampleCount = 0;
  let integratedSmokeDensity = 0;
  let integratedSmokeDensityInsideSolid = 0;
  let integratedTemperatureInsideSolid = 0;
  let velocityInsideSolidSquared = 0;
  let velocityInsideSolidWeight = 0;
  let divergenceFluidAbsolute = 0;
  let divergenceFluidSquared = 0;
  let divergenceFluidWeight = 0;
  let divergenceFluidLInf = 0;
  let divergenceInterfaceAbsolute = 0;
  let divergenceInterfaceSquared = 0;
  let divergenceInterfaceWeight = 0;
  let divergenceInterfaceLInf = 0;
  let nonFiniteVelocityComponentCount = 0;
  let nonFiniteDyeComponentCount = 0;
  let nonFiniteDivergenceSampleCount = 0;

  for (let z = 0; z < depth; z += sampleStride[2]) {
    const blockDepth = Math.min(sampleStride[2], depth - z);
    for (let y = 0; y < height; y += sampleStride[1]) {
      const blockHeight = Math.min(sampleStride[1], height - y);
      for (let x = 0; x < width; x += sampleStride[0]) {
        const blockWidth = Math.min(sampleStride[0], width - x);
        const blockVolume = cellVolume * blockWidth * blockHeight * blockDepth;
        const u = (x + 0.5 * blockWidth) / width;
        const v = (y + 0.5 * blockHeight) / height;
        const w = (z + 0.5 * blockDepth) / depth;
        const solid = sampleSolid(
          input.solidField,
          input.solidGeometry,
          input.collisionGrid,
          u,
          v,
          w,
        );
        const solidFraction = solid.fraction;
        const fluidFraction = 1 - solidFraction;
        const interfaceShape = Math.max(0, 1 - Math.abs(solidFraction - 0.5) * 2);
        const interfaceWeight = Math.max(solid.boundary, interfaceShape)
          * solid.normalValidity;

        let velocityX = finiteOrZero(
          velocity.read(x, y, z, 0),
          () => { nonFiniteVelocityComponentCount += 1; },
        );
        let velocityY = finiteOrZero(
          velocity.read(x, y, z, 1),
          () => { nonFiniteVelocityComponentCount += 1; },
        );
        let velocityZ = finiteOrZero(
          velocity.read(x, y, z, 2),
          () => { nonFiniteVelocityComponentCount += 1; },
        );
        const density = Math.max(0, finiteOrZero(
          dye.read(x, y, z, 0),
          () => { nonFiniteDyeComponentCount += 1; },
        ));
        const temperature = Math.max(0, finiteOrZero(
          dye.read(x, y, z, 1),
          () => { nonFiniteDyeComponentCount += 1; },
        ));
        // Read age as well so NaNs in any dye component are reported.
        finiteOrZero(
          dye.read(x, y, z, 2),
          () => { nonFiniteDyeComponentCount += 1; },
        );
        const divergenceValue = finiteOrZero(
          divergence.read(x, y, z, 0),
          () => { nonFiniteDivergenceSampleCount += 1; },
        );

        // Avoid propagating signed zero or subnormal artifacts into summaries.
        if (Math.abs(velocityX) < EPSILON) velocityX = 0;
        if (Math.abs(velocityY) < EPSILON) velocityY = 0;
        if (Math.abs(velocityZ) < EPSILON) velocityZ = 0;

        sampledCellCount += 1;
        integratedSmokeDensity += density * blockVolume;
        smokeDistribution?.addBlock(x, y, z, blockWidth, blockHeight, blockDepth, density);
        integratedSmokeDensityInsideSolid += density * solidFraction * blockVolume;
        integratedTemperatureInsideSolid += temperature * solidFraction * blockVolume;
        const velocityMagnitudeSquared = velocityX * velocityX
          + velocityY * velocityY
          + velocityZ * velocityZ;
        velocityInsideSolidSquared += velocityMagnitudeSquared * solidFraction * blockVolume;
        velocityInsideSolidWeight += solidFraction * blockVolume;

        if (fluidFraction > EPSILON) {
          const fluidWeight = fluidFraction * blockVolume;
          const absoluteDivergence = Math.abs(divergenceValue);
          divergenceFluidAbsolute += absoluteDivergence * fluidWeight;
          divergenceFluidSquared += divergenceValue * divergenceValue * fluidWeight;
          divergenceFluidWeight += fluidWeight;
          divergenceFluidLInf = Math.max(divergenceFluidLInf, absoluteDivergence);
        }

        if (interfaceWeight <= EPSILON) continue;
        const normalLength = Math.hypot(solid.normalX, solid.normalY, solid.normalZ);
        if (!(normalLength > 0.5)) continue;
        interfaceSampleCount += 1;
        const blockSizeX = cellSizeX * blockWidth;
        const blockSizeY = cellSizeY * blockHeight;
        const blockSizeZ = cellSizeZ * blockDepth;
        const projectedArea = (
          Math.abs(solid.normalX) * blockSizeY * blockSizeZ
          + Math.abs(solid.normalY) * blockSizeX * blockSizeZ
          + Math.abs(solid.normalZ) * blockSizeX * blockSizeY
        );
        const weightedArea = projectedArea * interfaceWeight;
        const normalVelocity = velocityX * solid.normalX
          + velocityY * solid.normalY
          + velocityZ * solid.normalZ;
        const inwardVelocity = Math.max(0, -normalVelocity);
        const outwardVelocity = Math.max(0, normalVelocity);
        interfaceAreaEstimate += weightedArea;
        inwardNormalFluxEstimate += inwardVelocity * weightedArea;
        outwardNormalFluxEstimate += outwardVelocity * weightedArea;
        signedNormalFluxEstimate += normalVelocity * weightedArea;
        inwardNormalVelocityWeighted += inwardVelocity * weightedArea;
        normalVelocitySquaredWeighted += normalVelocity * normalVelocity * weightedArea;
        maximumInwardNormalVelocity = Math.max(maximumInwardNormalVelocity, inwardVelocity);
        if (inwardVelocity > penetrationThreshold) penetrationSampleCount += 1;

        const absoluteDivergence = Math.abs(divergenceValue);
        const divergenceWeight = interfaceWeight * blockVolume;
        divergenceInterfaceAbsolute += absoluteDivergence * divergenceWeight;
        divergenceInterfaceSquared += divergenceValue * divergenceValue * divergenceWeight;
        divergenceInterfaceWeight += divergenceWeight;
        divergenceInterfaceLInf = Math.max(divergenceInterfaceLInf, absoluteDivergence);
      }
    }
  }

  const warnings: string[] = [];
  if (interfaceSampleCount === 0) {
    warnings.push('Aucun échantillon d’interface valide : le flux normal ne peut pas être estimé.');
  }
  if (integratedSmokeDensityInsideSolid > 0) {
    warnings.push('Une quantité non nulle de fumée est échantillonnée dans la fraction solide.');
  }
  if (
    nonFiniteVelocityComponentCount > 0
    || nonFiniteDyeComponentCount > 0
    || nonFiniteDivergenceSampleCount > 0
  ) {
    warnings.push('Des valeurs non finies ont été détectées et remplacées par zéro dans le diagnostic.');
  }
  if (sampleStride.some((value) => value > 1)) {
    warnings.push(
      `Diagnostic sous-échantillonné avec un pas ${sampleStride.join('×')} pour limiter le coût CPU.`,
    );
  }

  return {
    schemaVersion: smokeDistribution ? 2 : 1,
    generatedAt: new Date().toISOString(),
    capturedAtSimulationTime: input.capturedAtSimulationTime,
    collisionRevision: input.collisionRevision,
    simulationGrid: [...simulationGrid],
    collisionGrid: [...input.collisionGrid],
    domainWorldSize: [...input.domainWorldSize],
    sampleStride,
    sampledCellCount,
    interfaceSampleCount,
    interfaceAreaEstimate,
    inwardNormalFluxEstimate,
    outwardNormalFluxEstimate,
    netNormalFluxEstimate: signedNormalFluxEstimate,
    meanInwardNormalVelocity: safeRatio(
      inwardNormalVelocityWeighted,
      interfaceAreaEstimate,
    ),
    rmsNormalVelocity: Math.sqrt(Math.max(0, safeRatio(
      normalVelocitySquaredWeighted,
      interfaceAreaEstimate,
    ))),
    maximumInwardNormalVelocity,
    penetrationVelocityThreshold: penetrationThreshold,
    penetrationSampleCount,
    penetrationSampleRatio: safeRatio(penetrationSampleCount, interfaceSampleCount),
    integratedSmokeDensity,
    ...(smokeDistribution ? { smokeDistribution: smokeDistribution.finish(integratedSmokeDensity) } : {}),
    integratedSmokeDensityInsideSolid,
    smokeInsideSolidRatio: safeRatio(
      integratedSmokeDensityInsideSolid,
      integratedSmokeDensity,
    ),
    integratedTemperatureInsideSolid,
    velocityInsideSolidRms: Math.sqrt(Math.max(0, safeRatio(
      velocityInsideSolidSquared,
      velocityInsideSolidWeight,
    ))),
    divergenceFluidL1: safeRatio(divergenceFluidAbsolute, divergenceFluidWeight),
    divergenceFluidL2: Math.sqrt(Math.max(0, safeRatio(
      divergenceFluidSquared,
      divergenceFluidWeight,
    ))),
    divergenceFluidLInf,
    divergenceInterfaceL1: safeRatio(
      divergenceInterfaceAbsolute,
      divergenceInterfaceWeight,
    ),
    divergenceInterfaceL2: Math.sqrt(Math.max(0, safeRatio(
      divergenceInterfaceSquared,
      divergenceInterfaceWeight,
    ))),
    divergenceInterfaceLInf,
    nonFiniteVelocityComponentCount,
    nonFiniteDyeComponentCount,
    nonFiniteDivergenceSampleCount,
    elapsedMilliseconds: performance.now() - started,
    warnings,
  };
}

function percentile(values: readonly number[], ratio: number): number {
  if (values.length === 0) return 0;
  const ordered = values.toSorted((left, right) => left - right);
  const index = Math.min(
    ordered.length - 1,
    Math.max(0, Math.ceil(clamp(ratio, 0, 1) * ordered.length) - 1),
  );
  return ordered[index];
}

export function summarizeCollisionRebuildSamples({
  requestedIterations,
  coldCache,
  revisionStart,
  totalElapsedMilliseconds,
  samples,
  warnings = [],
}: {
  requestedIterations: number;
  coldCache: boolean;
  revisionStart: number;
  totalElapsedMilliseconds: number;
  samples: VolumeCollisionRebuildSample[];
  warnings?: string[];
}): VolumeCollisionRebuildStressReport {
  const totals = samples.map((sample) => sample.totalMilliseconds);
  const extractions = samples.map((sample) => sample.extractionMilliseconds);
  const voxelizations = samples.map((sample) => sample.voxelizationMilliseconds);
  const cacheRestores = samples.map((sample) => sample.cacheRestoreMilliseconds);
  const cacheHits = samples.filter((sample) => sample.cacheHit).length;
  return {
    requestedIterations: Math.max(0, Math.round(requestedIterations)),
    completedIterations: samples.length,
    coldCache,
    cacheHits,
    cacheMisses: samples.length - cacheHits,
    revisionStart,
    revisionEnd: samples.at(-1)?.collisionRevision ?? revisionStart,
    totalElapsedMilliseconds,
    totalMillisecondsMinimum: totals.length > 0 ? Math.min(...totals) : 0,
    totalMillisecondsP50: percentile(totals, 0.5),
    totalMillisecondsP95: percentile(totals, 0.95),
    totalMillisecondsMaximum: totals.length > 0 ? Math.max(...totals) : 0,
    extractionMillisecondsP50: percentile(extractions, 0.5),
    voxelizationMillisecondsP50: percentile(voxelizations, 0.5),
    cacheRestoreMillisecondsP50: percentile(cacheRestores, 0.5),
    samples: samples.map((sample) => ({ ...sample })),
    warnings: [...warnings],
  };
}
