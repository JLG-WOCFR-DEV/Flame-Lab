import type { VolumeFieldTextureSnapshot } from '../types';
import { float16BitsToFloat32 } from './fieldMigration.ts';
import {
  RIGID_COLLISION_APERTURE_METHOD,
  RIGID_COLLISION_MOTION_METHOD,
  mapCurrentWorldPointToReference,
  rigidWallVelocityAtPoint,
  transformReferenceNormalToCurrent,
  type RigidCollisionPose,
  type Vector3Tuple,
} from './rigidCollisionMotion.ts';

export const RIGID_MOTION_BOUNDARY_DIAGNOSTIC_METHOD =
  'warped-reference-sdf-relative-moving-wall-flux-v1' as const;
export const RIGID_MOTION_BOUNDARY_DIAGNOSTIC_SCHEMA_VERSION = 1 as const;

export interface RigidMotionBoundaryDiagnosticInput {
  applicationVersion: string;
  quality: string;
  generatedAt?: string;
  velocity: VolumeFieldTextureSnapshot;
  dye: VolumeFieldTextureSnapshot;
  divergence: VolumeFieldTextureSnapshot;
  solidField: Uint8Array;
  solidGeometry: Uint8Array;
  collisionGrid: readonly [number, number, number];
  domainWorldSize: readonly [number, number, number];
  domainCenter: readonly [number, number, number];
  capturedAtSimulationTime: number;
  collisionRevision: number;
  referenceCollisionRevision: number;
  emitterId: string;
  referencePose: RigidCollisionPose;
  currentPose: RigidCollisionPose;
  linearVelocity: Vector3Tuple;
  angularVelocity: Vector3Tuple;
  wallCoupling: number;
  slip: number;
  linearVelocityClamped: boolean;
  angularVelocityClamped: boolean;
  maximumSampleCount?: number;
  penetrationVelocityThreshold?: number;
}

export interface RigidMotionFluxSummary {
  inwardFluxEstimate: number;
  outwardFluxEstimate: number;
  netFluxEstimate: number;
  meanInwardNormalVelocity: number;
  rmsNormalVelocity: number;
  maximumInwardNormalVelocity: number;
  penetrationSampleCount: number;
  penetrationSampleRatio: number;
}

export interface VolumeRigidMotionBoundaryDiagnosticReport {
  schemaVersion: typeof RIGID_MOTION_BOUNDARY_DIAGNOSTIC_SCHEMA_VERSION;
  generatedAt: string;
  applicationVersion: string;
  method: typeof RIGID_MOTION_BOUNDARY_DIAGNOSTIC_METHOD;
  motionMethod: typeof RIGID_COLLISION_MOTION_METHOD;
  apertureMethod: typeof RIGID_COLLISION_APERTURE_METHOD;
  quality: string;
  capturedAtSimulationTime: number;
  collisionRevision: number;
  referenceCollisionRevision: number;
  emitterId: string;
  simulationGrid: readonly [number, number, number];
  collisionGrid: readonly [number, number, number];
  domainWorldSize: readonly [number, number, number];
  domainCenter: readonly [number, number, number];
  sampleStride: readonly [number, number, number];
  sampledCellCount: number;
  referenceDomainMissSampleCount: number;
  interfaceSampleCount: number;
  interfaceAreaEstimate: number;
  penetrationVelocityThreshold: number;
  motion: {
    referencePose: RigidCollisionPose;
    currentPose: RigidCollisionPose;
    linearVelocity: readonly [number, number, number];
    angularVelocity: readonly [number, number, number];
    linearSpeed: number;
    angularSpeed: number;
    wallCoupling: number;
    slip: number;
    linearVelocityClamped: boolean;
    angularVelocityClamped: boolean;
  };
  absoluteFluid: RigidMotionFluxSummary;
  relativeToWall: RigidMotionFluxSummary;
  wall: {
    meanNormalVelocity: number;
    rmsNormalVelocity: number;
    maximumSpeed: number;
    rmsSpeed: number;
    inwardFluxEstimate: number;
    outwardFluxEstimate: number;
    netFluxEstimate: number;
  };
  interior: {
    integratedSmokeDensity: number;
    integratedSmokeDensityInsideSolid: number;
    smokeInsideSolidRatio: number;
    integratedTemperatureInsideSolid: number;
    fluidVelocityInsideSolidRms: number;
    relativeVelocityInsideSolidRms: number;
    wallVelocityInsideSolidRms: number;
  };
  divergence: {
    fluidL1: number;
    fluidL2: number;
    fluidLInf: number;
    interfaceL1: number;
    interfaceL2: number;
    interfaceLInf: number;
  };
  nonFinite: {
    velocityComponentCount: number;
    dyeComponentCount: number;
    divergenceSampleCount: number;
    transformedNormalCount: number;
  };
  elapsedMilliseconds: number;
  warnings: string[];
  interpretation: {
    userTriggered: true;
    perFrameReadback: false;
    interfaceIsWarpedReferenceSdf: true;
    wallVelocityIncludesConfiguredCoupling: true;
    relativeFluxUsesFluidMinusWallVelocity: true;
    fluxIsSampledAreaEstimate: true;
    relativePenetrationUsesWallSpeedFloor: true;
    exactMovingCutCellGeometry: false;
    twoWayRigidBodyCoupling: false;
    physicalCombustion: false;
  };
}

const DEFAULT_MAXIMUM_SAMPLE_COUNT = 750_000;
const DEFAULT_PENETRATION_THRESHOLD = 1e-3;
/** Relative residual below this fraction of wall speed is treated as numerical noise. */
const RELATIVE_PENETRATION_WALL_SPEED_FRACTION = 0.05;
const EPSILON = 1e-12;

interface HalfFloatTextureAccessor {
  readonly grid: readonly [number, number, number];
  read: (x: number, y: number, z: number, component: number) => number;
}

interface SampledReferenceSolid {
  fraction: number;
  boundary: number;
  referenceNormal: [number, number, number];
  normalValidity: number;
  insideDomain: boolean;
}

interface FluxAccumulator {
  inwardFlux: number;
  outwardFlux: number;
  netFlux: number;
  inwardVelocityWeighted: number;
  normalVelocitySquaredWeighted: number;
  maximumInwardVelocity: number;
  penetrationCount: number;
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function safeRatio(numerator: number, denominator: number): number {
  return Math.abs(denominator) > EPSILON ? numerator / denominator : 0;
}

function vectorLength(vector: Vector3Tuple): number {
  return Math.hypot(vector[0], vector[1], vector[2]);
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
  if (componentsPerRow < width * 4) {
    throw new Error(`${label} possède un bytesPerRow trop petit.`);
  }
  const expectedBytes = snapshot.bytesPerRow * height * depth;
  if (!(snapshot.data instanceof ArrayBuffer) || snapshot.data.byteLength !== expectedBytes) {
    throw new Error(`${label} est tronqué ou surdimensionné.`);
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

function sampleHalfFloatTrilinear(
  accessor: HalfFloatTextureAccessor,
  u: number,
  v: number,
  w: number,
  component: number,
): number {
  const [width, height, depth] = accessor.grid;
  const x = clamp(u, 0, 1) * width - 0.5;
  const y = clamp(v, 0, 1) * height - 0.5;
  const z = clamp(w, 0, 1) * depth - 0.5;
  const floorX = Math.floor(x);
  const floorY = Math.floor(y);
  const floorZ = Math.floor(z);
  const x0 = clamp(floorX, 0, width - 1);
  const y0 = clamp(floorY, 0, height - 1);
  const z0 = clamp(floorZ, 0, depth - 1);
  const x1 = clamp(floorX + 1, 0, width - 1);
  const y1 = clamp(floorY + 1, 0, height - 1);
  const z1 = clamp(floorZ + 1, 0, depth - 1);
  const tx = clamp(x - floorX, 0, 1);
  const ty = clamp(y - floorY, 0, 1);
  const tz = clamp(z - floorZ, 0, 1);
  const c000 = accessor.read(x0, y0, z0, component);
  const c100 = accessor.read(x1, y0, z0, component);
  const c010 = accessor.read(x0, y1, z0, component);
  const c110 = accessor.read(x1, y1, z0, component);
  const c001 = accessor.read(x0, y0, z1, component);
  const c101 = accessor.read(x1, y0, z1, component);
  const c011 = accessor.read(x0, y1, z1, component);
  const c111 = accessor.read(x1, y1, z1, component);
  const c00 = c000 + (c100 - c000) * tx;
  const c10 = c010 + (c110 - c010) * tx;
  const c01 = c001 + (c101 - c001) * tx;
  const c11 = c011 + (c111 - c011) * tx;
  const c0 = c00 + (c10 - c00) * ty;
  const c1 = c01 + (c11 - c01) * ty;
  return c0 + (c1 - c0) * tz;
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
  const floorX = Math.floor(x);
  const floorY = Math.floor(y);
  const floorZ = Math.floor(z);
  const x0 = clamp(floorX, 0, width - 1);
  const y0 = clamp(floorY, 0, height - 1);
  const z0 = clamp(floorZ, 0, depth - 1);
  const x1 = clamp(floorX + 1, 0, width - 1);
  const y1 = clamp(floorY + 1, 0, height - 1);
  const z1 = clamp(floorZ + 1, 0, depth - 1);
  const tx = clamp(x - floorX, 0, 1);
  const ty = clamp(y - floorY, 0, 1);
  const tz = clamp(z - floorZ, 0, 1);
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

function sampleReferenceSolid(
  solidField: Uint8Array,
  solidGeometry: Uint8Array,
  collisionGrid: readonly [number, number, number],
  referenceUvw: Vector3Tuple,
): SampledReferenceSolid {
  const insideDomain = referenceUvw.every((value) => value >= 0 && value <= 1);
  if (!insideDomain) {
    return {
      fraction: 0,
      boundary: 0,
      referenceNormal: [0, 0, 0],
      normalValidity: 0,
      insideDomain: false,
    };
  }
  const field = sampleRgba8Trilinear(
    solidField,
    collisionGrid,
    referenceUvw[0],
    referenceUvw[1],
    referenceUvw[2],
  );
  const geometry = sampleRgba8Trilinear(
    solidGeometry,
    collisionGrid,
    referenceUvw[0],
    referenceUvw[1],
    referenceUvw[2],
  );
  let normalX = geometry[0] * 2 - 1;
  let normalY = geometry[1] * 2 - 1;
  let normalZ = geometry[2] * 2 - 1;
  const normalLength = Math.hypot(normalX, normalY, normalZ);
  const normalValidity = clamp(geometry[3], 0, 1);
  if (!(normalLength > 1e-6) || normalValidity <= 1 / 255) {
    normalX = 0;
    normalY = 0;
    normalZ = 0;
  } else {
    normalX /= normalLength;
    normalY /= normalLength;
    normalZ /= normalLength;
  }
  return {
    fraction: clamp(field[3], 0, 1),
    boundary: clamp(field[1], 0, 1),
    referenceNormal: [normalX, normalY, normalZ],
    normalValidity,
    insideDomain: true,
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

function createFluxAccumulator(): FluxAccumulator {
  return {
    inwardFlux: 0,
    outwardFlux: 0,
    netFlux: 0,
    inwardVelocityWeighted: 0,
    normalVelocitySquaredWeighted: 0,
    maximumInwardVelocity: 0,
    penetrationCount: 0,
  };
}

function addFluxSample(
  accumulator: FluxAccumulator,
  normalVelocity: number,
  weightedArea: number,
  threshold: number,
): void {
  const inward = Math.max(0, -normalVelocity);
  const outward = Math.max(0, normalVelocity);
  accumulator.inwardFlux += inward * weightedArea;
  accumulator.outwardFlux += outward * weightedArea;
  accumulator.netFlux += normalVelocity * weightedArea;
  accumulator.inwardVelocityWeighted += inward * weightedArea;
  accumulator.normalVelocitySquaredWeighted += normalVelocity * normalVelocity * weightedArea;
  accumulator.maximumInwardVelocity = Math.max(accumulator.maximumInwardVelocity, inward);
  if (inward > threshold) accumulator.penetrationCount += 1;
}

function finalizeFluxSummary(
  accumulator: FluxAccumulator,
  interfaceArea: number,
  interfaceSampleCount: number,
): RigidMotionFluxSummary {
  return {
    inwardFluxEstimate: accumulator.inwardFlux,
    outwardFluxEstimate: accumulator.outwardFlux,
    netFluxEstimate: accumulator.netFlux,
    meanInwardNormalVelocity: safeRatio(
      accumulator.inwardVelocityWeighted,
      interfaceArea,
    ),
    rmsNormalVelocity: Math.sqrt(Math.max(0, safeRatio(
      accumulator.normalVelocitySquaredWeighted,
      interfaceArea,
    ))),
    maximumInwardNormalVelocity: accumulator.maximumInwardVelocity,
    penetrationSampleCount: accumulator.penetrationCount,
    penetrationSampleRatio: safeRatio(
      accumulator.penetrationCount,
      interfaceSampleCount,
    ),
  };
}

function clonePose(pose: RigidCollisionPose): RigidCollisionPose {
  return {
    position: [...pose.position],
    quaternion: [...pose.quaternion],
    uniformScale: pose.uniformScale,
    center: [...pose.center],
  };
}

/**
 * User-triggered moving-wall diagnostic. The reference RGBA8 collision field is
 * sampled through the same rigid inverse map used by the TSL runtime. Fluxes
 * are reported both in the laboratory frame and relative to the coupled wall.
 */
export function computeRigidMotionBoundaryDiagnostic(
  input: RigidMotionBoundaryDiagnosticInput,
): VolumeRigidMotionBoundaryDiagnosticReport {
  const startedAt = performance.now();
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
  const collisionVoxelCount = input.collisionGrid[0]
    * input.collisionGrid[1]
    * input.collisionGrid[2];
  if (input.solidField.length !== collisionVoxelCount * 4) {
    throw new Error('Le champ solide RGBA8 possède une longueur incohérente.');
  }
  if (input.solidGeometry.length !== collisionVoxelCount * 4) {
    throw new Error('Le champ de normales RGBA8 possède une longueur incohérente.');
  }
  if (!input.domainWorldSize.every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error('domainWorldSize doit contenir trois valeurs positives.');
  }
  if (!input.domainCenter.every(Number.isFinite)) {
    throw new Error('domainCenter doit contenir trois valeurs finies.');
  }

  const [width, height, depth] = simulationGrid;
  const [worldWidth, worldHeight, worldDepth] = input.domainWorldSize;
  const [centerX, centerY, centerZ] = input.domainCenter;
  const cellSizeX = worldWidth / width;
  const cellSizeY = worldHeight / height;
  const cellSizeZ = worldDepth / depth;
  const cellVolume = cellSizeX * cellSizeY * cellSizeZ;
  const sampleStride = selectSamplingStride(
    simulationGrid,
    input.maximumSampleCount ?? DEFAULT_MAXIMUM_SAMPLE_COUNT,
  );
  const penetrationThreshold = Math.max(
    0,
    finite(input.penetrationVelocityThreshold, DEFAULT_PENETRATION_THRESHOLD),
  );
  const wallCoupling = clamp(finite(input.wallCoupling, 1), 0, 1);
  const slip = clamp(finite(input.slip, 1), 0, 1);
  const linearVelocity = input.linearVelocity.map((component) => finite(component)) as [number, number, number];
  const angularVelocity = input.angularVelocity.map((component) => finite(component)) as [number, number, number];

  const absoluteFlux = createFluxAccumulator();
  const relativeFlux = createFluxAccumulator();
  let sampledCellCount = 0;
  let referenceDomainMissSampleCount = 0;
  let interfaceSampleCount = 0;
  let interfaceAreaEstimate = 0;
  let wallNormalVelocityWeighted = 0;
  let wallNormalVelocitySquaredWeighted = 0;
  let wallSpeedSquaredWeighted = 0;
  let wallMaximumSpeed = 0;
  let wallInwardFlux = 0;
  let wallOutwardFlux = 0;
  let wallNetFlux = 0;
  let integratedSmokeDensity = 0;
  let integratedSmokeDensityInsideSolid = 0;
  let integratedTemperatureInsideSolid = 0;
  let fluidVelocityInsideSolidSquared = 0;
  let relativeVelocityInsideSolidSquared = 0;
  let wallVelocityInsideSolidSquared = 0;
  let solidVolumeWeight = 0;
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
  let nonFiniteTransformedNormalCount = 0;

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
        const worldPoint = [
          centerX + (u - 0.5) * worldWidth,
          centerY + (v - 0.5) * worldHeight,
          centerZ + (w - 0.5) * worldDepth,
        ] as [number, number, number];
        const referenceWorldPoint = mapCurrentWorldPointToReference(
          worldPoint,
          input.currentPose,
          input.referencePose,
        );
        const referenceUvw = [
          (referenceWorldPoint[0] - centerX) / worldWidth + 0.5,
          (referenceWorldPoint[1] - centerY) / worldHeight + 0.5,
          (referenceWorldPoint[2] - centerZ) / worldDepth + 0.5,
        ] as [number, number, number];
        const solid = sampleReferenceSolid(
          input.solidField,
          input.solidGeometry,
          input.collisionGrid,
          referenceUvw,
        );
        if (!solid.insideDomain) referenceDomainMissSampleCount += 1;
        const solidFraction = solid.fraction;
        const fluidFraction = 1 - solidFraction;
        const interfaceShape = Math.max(0, 1 - Math.abs(solidFraction - 0.5) * 2);
        const interfaceWeight = Math.max(solid.boundary, interfaceShape)
          * solid.normalValidity;

        const velocityX = finiteOrZero(
          sampleHalfFloatTrilinear(velocity, u, v, w, 0),
          () => { nonFiniteVelocityComponentCount += 1; },
        );
        const velocityY = finiteOrZero(
          sampleHalfFloatTrilinear(velocity, u, v, w, 1),
          () => { nonFiniteVelocityComponentCount += 1; },
        );
        const velocityZ = finiteOrZero(
          sampleHalfFloatTrilinear(velocity, u, v, w, 2),
          () => { nonFiniteVelocityComponentCount += 1; },
        );
        const density = Math.max(0, finiteOrZero(
          sampleHalfFloatTrilinear(dye, u, v, w, 0),
          () => { nonFiniteDyeComponentCount += 1; },
        ));
        const temperature = Math.max(0, finiteOrZero(
          sampleHalfFloatTrilinear(dye, u, v, w, 1),
          () => { nonFiniteDyeComponentCount += 1; },
        ));
        finiteOrZero(
          sampleHalfFloatTrilinear(dye, u, v, w, 2),
          () => { nonFiniteDyeComponentCount += 1; },
        );
        const divergenceValue = finiteOrZero(
          sampleHalfFloatTrilinear(divergence, u, v, w, 0),
          () => { nonFiniteDivergenceSampleCount += 1; },
        );
        const uncoupledWallVelocity = rigidWallVelocityAtPoint(
          linearVelocity,
          angularVelocity,
          input.currentPose.center,
          worldPoint,
        );
        const wallVelocity = uncoupledWallVelocity.map(
          (component) => component * wallCoupling,
        ) as [number, number, number];
        const relativeVelocity = [
          velocityX - wallVelocity[0],
          velocityY - wallVelocity[1],
          velocityZ - wallVelocity[2],
        ] as [number, number, number];
        const fluidVelocitySquared = velocityX * velocityX
          + velocityY * velocityY
          + velocityZ * velocityZ;
        const relativeVelocitySquared = relativeVelocity[0] * relativeVelocity[0]
          + relativeVelocity[1] * relativeVelocity[1]
          + relativeVelocity[2] * relativeVelocity[2];
        const wallVelocitySquared = wallVelocity[0] * wallVelocity[0]
          + wallVelocity[1] * wallVelocity[1]
          + wallVelocity[2] * wallVelocity[2];

        sampledCellCount += 1;
        integratedSmokeDensity += density * blockVolume;
        integratedSmokeDensityInsideSolid += density * solidFraction * blockVolume;
        integratedTemperatureInsideSolid += temperature * solidFraction * blockVolume;
        fluidVelocityInsideSolidSquared += fluidVelocitySquared * solidFraction * blockVolume;
        relativeVelocityInsideSolidSquared += relativeVelocitySquared * solidFraction * blockVolume;
        wallVelocityInsideSolidSquared += wallVelocitySquared * solidFraction * blockVolume;
        solidVolumeWeight += solidFraction * blockVolume;

        if (fluidFraction > EPSILON) {
          const fluidWeight = fluidFraction * blockVolume;
          const absoluteDivergence = Math.abs(divergenceValue);
          divergenceFluidAbsolute += absoluteDivergence * fluidWeight;
          divergenceFluidSquared += divergenceValue * divergenceValue * fluidWeight;
          divergenceFluidWeight += fluidWeight;
          divergenceFluidLInf = Math.max(divergenceFluidLInf, absoluteDivergence);
        }

        if (interfaceWeight <= EPSILON) continue;
        const currentNormal = transformReferenceNormalToCurrent(
          solid.referenceNormal,
          input.referencePose,
          input.currentPose,
        );
        const normalLength = vectorLength(currentNormal);
        if (!currentNormal.every(Number.isFinite)) {
          nonFiniteTransformedNormalCount += 1;
          continue;
        }
        if (!(normalLength > 0.5)) continue;

        interfaceSampleCount += 1;
        const blockSizeX = cellSizeX * blockWidth;
        const blockSizeY = cellSizeY * blockHeight;
        const blockSizeZ = cellSizeZ * blockDepth;
        const projectedArea = (
          Math.abs(currentNormal[0]) * blockSizeY * blockSizeZ
          + Math.abs(currentNormal[1]) * blockSizeX * blockSizeZ
          + Math.abs(currentNormal[2]) * blockSizeX * blockSizeY
        );
        const weightedArea = projectedArea * interfaceWeight;
        const absoluteNormalVelocity = velocityX * currentNormal[0]
          + velocityY * currentNormal[1]
          + velocityZ * currentNormal[2];
        const relativeNormalVelocity = relativeVelocity[0] * currentNormal[0]
          + relativeVelocity[1] * currentNormal[1]
          + relativeVelocity[2] * currentNormal[2];
        const wallNormalVelocity = wallVelocity[0] * currentNormal[0]
          + wallVelocity[1] * currentNormal[1]
          + wallVelocity[2] * currentNormal[2];
        const wallSpeed = Math.sqrt(wallVelocitySquared);

        interfaceAreaEstimate += weightedArea;
        addFluxSample(absoluteFlux, absoluteNormalVelocity, weightedArea, penetrationThreshold);
        // Count relative penetration only above the larger of the absolute floor
        // and a fraction of the local wall speed. A fixed 1e-3 threshold classified
        // ~35% of interface samples as "penetrating" while the mean residual was
        // only ~0.015 m/s (Jacobi/free-slip noise under a translating solid).
        const relativePenetrationThreshold = Math.max(
          penetrationThreshold,
          RELATIVE_PENETRATION_WALL_SPEED_FRACTION * Math.max(
            wallSpeed,
            vectorLength(linearVelocity) * wallCoupling,
          ),
        );
        addFluxSample(
          relativeFlux,
          relativeNormalVelocity,
          weightedArea,
          relativePenetrationThreshold,
        );
        wallNormalVelocityWeighted += wallNormalVelocity * weightedArea;
        wallNormalVelocitySquaredWeighted += wallNormalVelocity * wallNormalVelocity * weightedArea;
        wallSpeedSquaredWeighted += wallVelocitySquared * weightedArea;
        wallMaximumSpeed = Math.max(wallMaximumSpeed, wallSpeed);
        wallInwardFlux += Math.max(0, -wallNormalVelocity) * weightedArea;
        wallOutwardFlux += Math.max(0, wallNormalVelocity) * weightedArea;
        wallNetFlux += wallNormalVelocity * weightedArea;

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
    warnings.push('Aucun échantillon d’interface mobile valide : le flux relatif ne peut pas être estimé.');
  }
  if (vectorLength(linearVelocity) < 1e-6 && vectorLength(angularVelocity) < 1e-6) {
    warnings.push('La vitesse de paroi capturée est presque nulle ; le rapport équivaut pratiquement à une mesure statique.');
  }
  if (referenceDomainMissSampleCount > 0) {
    warnings.push(
      `${referenceDomainMissSampleCount.toLocaleString('fr-FR')} échantillon(s) courant(s) se projettent hors du domaine de référence et sont traités comme fluide(s).`,
    );
  }
  if (integratedSmokeDensityInsideSolid > 0) {
    warnings.push('Une quantité non nulle de fumée est échantillonnée dans le solide mobile warpé.');
  }
  if (
    nonFiniteVelocityComponentCount > 0
    || nonFiniteDyeComponentCount > 0
    || nonFiniteDivergenceSampleCount > 0
    || nonFiniteTransformedNormalCount > 0
  ) {
    warnings.push('Des valeurs non finies ont été détectées et exclues ou remplacées par zéro.');
  }
  if (sampleStride.some((value) => value > 1)) {
    warnings.push(`Diagnostic sous-échantillonné avec un pas ${sampleStride.join('×')} pour limiter le coût CPU.`);
  }
  if (wallCoupling < 1) {
    warnings.push(`Le flux relatif utilise le couplage de paroi configuré à ${(wallCoupling * 100).toFixed(0)} %, pas la vitesse rigide complète.`);
  }

  return {
    schemaVersion: RIGID_MOTION_BOUNDARY_DIAGNOSTIC_SCHEMA_VERSION,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    applicationVersion: input.applicationVersion,
    method: RIGID_MOTION_BOUNDARY_DIAGNOSTIC_METHOD,
    motionMethod: RIGID_COLLISION_MOTION_METHOD,
    apertureMethod: RIGID_COLLISION_APERTURE_METHOD,
    quality: input.quality,
    capturedAtSimulationTime: input.capturedAtSimulationTime,
    collisionRevision: input.collisionRevision,
    referenceCollisionRevision: input.referenceCollisionRevision,
    emitterId: input.emitterId,
    simulationGrid: [...simulationGrid],
    collisionGrid: [...input.collisionGrid],
    domainWorldSize: [...input.domainWorldSize],
    domainCenter: [...input.domainCenter],
    sampleStride,
    sampledCellCount,
    referenceDomainMissSampleCount,
    interfaceSampleCount,
    interfaceAreaEstimate,
    penetrationVelocityThreshold: penetrationThreshold,
    motion: {
      referencePose: clonePose(input.referencePose),
      currentPose: clonePose(input.currentPose),
      linearVelocity: [...linearVelocity],
      angularVelocity: [...angularVelocity],
      linearSpeed: vectorLength(linearVelocity),
      angularSpeed: vectorLength(angularVelocity),
      wallCoupling,
      slip,
      linearVelocityClamped: Boolean(input.linearVelocityClamped),
      angularVelocityClamped: Boolean(input.angularVelocityClamped),
    },
    absoluteFluid: finalizeFluxSummary(
      absoluteFlux,
      interfaceAreaEstimate,
      interfaceSampleCount,
    ),
    relativeToWall: finalizeFluxSummary(
      relativeFlux,
      interfaceAreaEstimate,
      interfaceSampleCount,
    ),
    wall: {
      meanNormalVelocity: safeRatio(wallNormalVelocityWeighted, interfaceAreaEstimate),
      rmsNormalVelocity: Math.sqrt(Math.max(0, safeRatio(
        wallNormalVelocitySquaredWeighted,
        interfaceAreaEstimate,
      ))),
      maximumSpeed: wallMaximumSpeed,
      rmsSpeed: Math.sqrt(Math.max(0, safeRatio(
        wallSpeedSquaredWeighted,
        interfaceAreaEstimate,
      ))),
      inwardFluxEstimate: wallInwardFlux,
      outwardFluxEstimate: wallOutwardFlux,
      netFluxEstimate: wallNetFlux,
    },
    interior: {
      integratedSmokeDensity,
      integratedSmokeDensityInsideSolid,
      smokeInsideSolidRatio: safeRatio(
        integratedSmokeDensityInsideSolid,
        integratedSmokeDensity,
      ),
      integratedTemperatureInsideSolid,
      fluidVelocityInsideSolidRms: Math.sqrt(Math.max(0, safeRatio(
        fluidVelocityInsideSolidSquared,
        solidVolumeWeight,
      ))),
      relativeVelocityInsideSolidRms: Math.sqrt(Math.max(0, safeRatio(
        relativeVelocityInsideSolidSquared,
        solidVolumeWeight,
      ))),
      wallVelocityInsideSolidRms: Math.sqrt(Math.max(0, safeRatio(
        wallVelocityInsideSolidSquared,
        solidVolumeWeight,
      ))),
    },
    divergence: {
      fluidL1: safeRatio(divergenceFluidAbsolute, divergenceFluidWeight),
      fluidL2: Math.sqrt(Math.max(0, safeRatio(
        divergenceFluidSquared,
        divergenceFluidWeight,
      ))),
      fluidLInf: divergenceFluidLInf,
      interfaceL1: safeRatio(divergenceInterfaceAbsolute, divergenceInterfaceWeight),
      interfaceL2: Math.sqrt(Math.max(0, safeRatio(
        divergenceInterfaceSquared,
        divergenceInterfaceWeight,
      ))),
      interfaceLInf: divergenceInterfaceLInf,
    },
    nonFinite: {
      velocityComponentCount: nonFiniteVelocityComponentCount,
      dyeComponentCount: nonFiniteDyeComponentCount,
      divergenceSampleCount: nonFiniteDivergenceSampleCount,
      transformedNormalCount: nonFiniteTransformedNormalCount,
    },
    elapsedMilliseconds: performance.now() - startedAt,
    warnings,
    interpretation: {
      userTriggered: true,
      perFrameReadback: false,
      interfaceIsWarpedReferenceSdf: true,
      wallVelocityIncludesConfiguredCoupling: true,
      relativeFluxUsesFluidMinusWallVelocity: true,
      fluxIsSampledAreaEstimate: true,
      relativePenetrationUsesWallSpeedFloor: true,
      exactMovingCutCellGeometry: false,
      twoWayRigidBodyCoupling: false,
      physicalCombustion: false,
    },
  };
}
