export const SMALL_CELL_NEIGHBORHOOD_METHOD =
  'open-face-priority-overlapping-neighborhood-v1' as const;
export const SMALL_CELL_REDISTRIBUTION_METHOD =
  'equal-ownership-weighted-state-redistribution-v1' as const;
export const SMALL_CELL_STUDY_SCHEMA_VERSION = 1 as const;

export interface SmallCellStudyOptions {
  minimumFluidFraction?: number;
  targetNeighborhoodVolume?: number;
  maximumNeighborhoodCells?: number;
  maximumNeighborhoodRadius?: number;
  minimumFaceAperture?: number;
  redistributionStrength?: number;
  maximumCells?: number;
  maximumMemberships?: number;
}

/**
 * Engine routing for `runSmallCellConservationStudy`.
 * `collision` (default): packed RGBA8 at collision resolution.
 * `fluid-resampled`: linear resample onto the fluid grid (matches GPU RHS small-cell counts).
 */
export interface SmallCellStudyRunOptions extends SmallCellStudyOptions {
  grid?: SmallCellStudyGridMode;
}

export interface SmallCellNeighborhoodMetrics {
  cellCount: number;
  fluidCellCount: number;
  coveredCellCount: number;
  regularFluidCellCount: number;
  smallCellCount: number;
  resolvedSmallCellCount: number;
  unresolvedSmallCellCount: number;
  neighborhoodMembershipCount: number;
  averageNeighborhoodSize: number;
  maximumNeighborhoodSize: number;
  averageOverlapCount: number;
  maximumOverlapCount: number;
  minimumFluidFraction: number;
  targetNeighborhoodVolume: number;
  minimumFaceAperture: number;
  maximumNeighborhoodCells: number;
  maximumNeighborhoodRadius: number;
}

export interface SmallCellFieldMetrics {
  weightedMass: number;
  minimum: number;
  maximum: number;
  l1: number;
  l2: number;
  lInf: number;
  smallCellLInf: number;
  openFaceTotalVariation: number;
  nonFiniteCount: number;
}

export const SMALL_CELL_GPU_PREBUILD_FEASIBILITY_METHOD =
  'csr-overlapping-neighborhood-gpu-prebuild-feasibility-v1' as const;

export interface SmallCellGpuPrebuildFeasibility {
  method: typeof SMALL_CELL_GPU_PREBUILD_FEASIBILITY_METHOD;
  /** Recommended GPU storage: CSR over small cells only (not dense 3D). */
  storageLayout: 'csr-small-cells-offsets-members-ownership-v1';
  rebuildPolicy: 'on-collision-revision-change-only';
  notPerFrame: true;
  smallCellCount: number;
  membershipCount: number;
  maximumNeighborhoodSize: number;
  averageNeighborhoodSize: number;
  maximumOverlapCount: number;
  /** Histogram of neighborhood sizes (index = size, value = count of small cells). */
  neighborhoodSizeHistogram: number[];
  oneRingComparison: {
    method: 'cartesian-six-face-one-ring-v1';
    meanOneRingNeighborCount: number;
    meanOverlappingNeighborhoodSize: number;
    meanSizeRatioOverlappingVsOneRing: number | null;
    smallCellsWithLargerOverlappingNeighborhood: number;
  };
  storageBytes: {
    offsetsI32: number;
    membersI32: number;
    ownershipF32: number;
    total: number;
  };
  gpuBudgetHints: {
    recommendedMaxNeighborhoodSize: number;
    exceedsRecommendedMaxNeighborhoodSize: boolean;
    membershipsPerMillionFluidCells: number;
    notes: string[];
  };
  nextGpuSteps: string[];
}

export interface SmallCellConservationStudyReport {
  schemaVersion: typeof SMALL_CELL_STUDY_SCHEMA_VERSION;
  generatedAt: string;
  method: typeof SMALL_CELL_REDISTRIBUTION_METHOD;
  neighborhoodMethod: typeof SMALL_CELL_NEIGHBORHOOD_METHOD;
  dimensions: readonly [number, number, number];
  options: Required<SmallCellStudyOptions>;
  neighborhoods: SmallCellNeighborhoodMetrics;
  gpuPrebuildFeasibility: SmallCellGpuPrebuildFeasibility;
  manufacturedCase: {
    name: 'zero-sum-cut-cell-pressure-rhs-v1';
    rawRhsSum: number;
    input: SmallCellFieldMetrics;
    clamped: SmallCellFieldMetrics;
    redistributed: SmallCellFieldMetrics;
    clampRelativeMassError: number;
    redistributionRelativeMassError: number;
    redistributionPeakRatio: number;
    redistributionVariationRatio: number;
    constantStateMaximumError: number;
    outputWithinInputBounds: boolean;
  };
  elapsedMilliseconds: number;
  warnings: string[];
}

export type SmallCellStudyGridMode = 'collision' | 'fluid-resampled';

export interface VolumeSmallCellStudyReport extends SmallCellConservationStudyReport {
  collisionRevision: number;
  faceApertureRequestedMode: string;
  faceApertureActiveMode: string;
  faceApertureMethod: string;
  sourceUsesGeometricCellVolumes: boolean;
  /** Collision-native packed field, or fluid-grid linear resample of that field. */
  gridMode: SmallCellStudyGridMode;
  sourceDimensions: readonly [number, number, number];
  collisionDimensions: readonly [number, number, number];
  simulationDimensions: readonly [number, number, number] | null;
}

export interface SmallCellNeighborhoodPlan {
  dimensions: readonly [number, number, number];
  fluidFractions: Float64Array;
  overlapCounts: Uint32Array;
  smallCellIndices: Int32Array;
  neighborhoodOffsets: Int32Array;
  neighborhoodMembers: Int32Array;
  resolved: Uint8Array;
  metrics: SmallCellNeighborhoodMetrics;
}

const DEFAULT_OPTIONS: Required<SmallCellStudyOptions> = {
  minimumFluidFraction: 0.1,
  targetNeighborhoodVolume: 0.5,
  maximumNeighborhoodCells: 24,
  maximumNeighborhoodRadius: 2,
  minimumFaceAperture: 1 / 255,
  redistributionStrength: 1,
  maximumCells: 2_000_000,
  maximumMemberships: 8_000_000,
};

const DIRECTIONS = [
  [1, 0, 0, 0],
  [-1, 0, 0, 0],
  [0, 1, 0, 1],
  [0, -1, 0, 1],
  [0, 0, 1, 2],
  [0, 0, -1, 2],
] as const;

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) return minimum;
  return Math.min(maximum, Math.max(minimum, value));
}

function sanitizeDimensions(value: readonly number[]): [number, number, number] {
  if (value.length !== 3) throw new Error('La grille petites cellules doit avoir trois dimensions.');
  const dimensions = value.map((entry) => Math.floor(entry));
  if (dimensions.some((entry) => !Number.isFinite(entry) || entry <= 0)) {
    throw new Error('Les dimensions de la grille petites cellules doivent être des entiers positifs.');
  }
  return dimensions as [number, number, number];
}

export function sanitizeSmallCellStudyOptions(
  options: SmallCellStudyOptions = {},
): Required<SmallCellStudyOptions> {
  const minimumFluidFraction = clamp(
    options.minimumFluidFraction ?? DEFAULT_OPTIONS.minimumFluidFraction,
    0.001,
    0.95,
  );
  return {
    minimumFluidFraction,
    targetNeighborhoodVolume: clamp(
      options.targetNeighborhoodVolume ?? DEFAULT_OPTIONS.targetNeighborhoodVolume,
      minimumFluidFraction,
      8,
    ),
    maximumNeighborhoodCells: Math.round(clamp(
      options.maximumNeighborhoodCells ?? DEFAULT_OPTIONS.maximumNeighborhoodCells,
      2,
      128,
    )),
    maximumNeighborhoodRadius: Math.round(clamp(
      options.maximumNeighborhoodRadius ?? DEFAULT_OPTIONS.maximumNeighborhoodRadius,
      1,
      8,
    )),
    minimumFaceAperture: clamp(
      options.minimumFaceAperture ?? DEFAULT_OPTIONS.minimumFaceAperture,
      0,
      1,
    ),
    redistributionStrength: clamp(
      options.redistributionStrength ?? DEFAULT_OPTIONS.redistributionStrength,
      0,
      1,
    ),
    maximumCells: Math.round(clamp(
      options.maximumCells ?? DEFAULT_OPTIONS.maximumCells,
      1,
      16_777_216,
    )),
    maximumMemberships: Math.round(clamp(
      options.maximumMemberships ?? DEFAULT_OPTIONS.maximumMemberships,
      1,
      64_000_000,
    )),
  };
}

function cellIndex(x: number, y: number, z: number, dimensions: readonly [number, number, number]): number {
  return x + dimensions[0] * (y + dimensions[1] * z);
}

function decodeCellCoordinate(index: number, dimensions: readonly [number, number, number]): [number, number, number] {
  const x = index % dimensions[0];
  const yz = Math.floor(index / dimensions[0]);
  const y = yz % dimensions[1];
  const z = Math.floor(yz / dimensions[1]);
  return [x, y, z];
}

function positiveFaceAperture(packedApertures: Uint8Array, index: number, axis: number): number {
  return packedApertures[index * 4 + axis] / 255;
}

function faceAperture(
  packedApertures: Uint8Array,
  dimensions: readonly [number, number, number],
  index: number,
  directionIndex: number,
): number {
  const [x, y, z] = decodeCellCoordinate(index, dimensions);
  const [dx, dy, dz, axis] = DIRECTIONS[directionIndex];
  if (dx > 0 || dy > 0 || dz > 0) return positiveFaceAperture(packedApertures, index, axis);
  const nx = x + dx;
  const ny = y + dy;
  const nz = z + dz;
  if (nx < 0 || ny < 0 || nz < 0 || nx >= dimensions[0] || ny >= dimensions[1] || nz >= dimensions[2]) {
    return 0;
  }
  return positiveFaceAperture(
    packedApertures,
    cellIndex(nx, ny, nz, dimensions),
    axis,
  );
}

function neighborIndex(
  dimensions: readonly [number, number, number],
  index: number,
  directionIndex: number,
): number {
  const [x, y, z] = decodeCellCoordinate(index, dimensions);
  const [dx, dy, dz] = DIRECTIONS[directionIndex];
  const nx = x + dx;
  const ny = y + dy;
  const nz = z + dz;
  if (nx < 0 || ny < 0 || nz < 0 || nx >= dimensions[0] || ny >= dimensions[1] || nz >= dimensions[2]) {
    return -1;
  }
  return cellIndex(nx, ny, nz, dimensions);
}

function candidateScore(
  fluidFraction: number,
  pathAperture: number,
  minimumFluidFraction: number,
  depth: number,
): number {
  const regularBonus = fluidFraction >= minimumFluidFraction ? 4 : 1;
  return regularBonus * fluidFraction * pathAperture / Math.max(1, depth);
}

interface NeighborhoodCandidate {
  index: number;
  pathAperture: number;
  depth: number;
  score: number;
}

function countOneRingOpenNeighbors(
  packedApertures: Uint8Array,
  dimensions: readonly [number, number, number],
  index: number,
  minimumFaceAperture: number,
  fluidFractions: Float64Array,
): number {
  let count = 0;
  for (let direction = 0; direction < DIRECTIONS.length; direction += 1) {
    const next = neighborIndex(dimensions, index, direction);
    if (next < 0) continue;
    if (fluidFractions[next] <= 0) continue;
    if (faceAperture(packedApertures, dimensions, index, direction) < minimumFaceAperture) continue;
    count += 1;
  }
  return count;
}

/**
 * CPU study of a CSR neighborhood plan for a future GPU prebuild.
 * Does not implement GPU WSR — only measures storage and one-ring vs overlapping size.
 */
export function createNeighborhoodPlanGpuFeasibility(
  plan: SmallCellNeighborhoodPlan,
  packedApertures: Uint8Array,
): SmallCellGpuPrebuildFeasibility {
  const smallCount = plan.metrics.smallCellCount;
  const membershipCount = plan.metrics.neighborhoodMembershipCount;
  const maxSize = plan.metrics.maximumNeighborhoodSize;
  const histogram = new Array(Math.max(1, maxSize + 1)).fill(0);
  let oneRingSum = 0;
  let overlappingSum = 0;
  let largerCount = 0;
  for (let ordinal = 0; ordinal < smallCount; ordinal += 1) {
    const begin = plan.neighborhoodOffsets[ordinal];
    const end = plan.neighborhoodOffsets[ordinal + 1];
    const size = end - begin;
    histogram[size] = (histogram[size] ?? 0) + 1;
    overlappingSum += size;
    const source = plan.smallCellIndices[ordinal];
    const oneRing = countOneRingOpenNeighbors(
      packedApertures,
      plan.dimensions as [number, number, number],
      source,
      plan.metrics.minimumFaceAperture,
      plan.fluidFractions,
    );
    oneRingSum += oneRing;
    // Overlapping size includes self; one-ring counts neighbors only.
    if (size > oneRing + 1) largerCount += 1;
  }
  const meanOneRing = smallCount > 0 ? oneRingSum / smallCount : 0;
  const meanOverlapping = smallCount > 0 ? overlappingSum / smallCount : 0;
  const ratio = meanOneRing > 0 ? meanOverlapping / (meanOneRing + 1) : null;
  const offsetsBytes = (smallCount + 1) * 4;
  const membersBytes = membershipCount * 4;
  const ownershipBytes = membershipCount * 4;
  const recommendedMax = 16;
  const fluidMillions = Math.max(1e-9, plan.metrics.fluidCellCount / 1_000_000);
  const notes: string[] = [
    'Prebuild CSR on CPU/Worker when collisionRevision changes; bind read-only on GPU.',
    'One-ring gather remains the experimental runtime path until ownership pass lands.',
    'Do not rebuild neighborhood CSR every frame or every substep.',
  ];
  if (maxSize > recommendedMax) {
    notes.push(
      `Maximum neighborhood size ${maxSize} exceeds recommended GPU clamp ${recommendedMax}; truncate or raise budget explicitly.`,
    );
  }
  if (plan.metrics.unresolvedSmallCellCount > 0) {
    notes.push(
      `${plan.metrics.unresolvedSmallCellCount} unresolved small cells would need clamp fallback on GPU.`,
    );
  }
  return {
    method: SMALL_CELL_GPU_PREBUILD_FEASIBILITY_METHOD,
    storageLayout: 'csr-small-cells-offsets-members-ownership-v1',
    rebuildPolicy: 'on-collision-revision-change-only',
    notPerFrame: true,
    smallCellCount: smallCount,
    membershipCount,
    maximumNeighborhoodSize: maxSize,
    averageNeighborhoodSize: plan.metrics.averageNeighborhoodSize,
    maximumOverlapCount: plan.metrics.maximumOverlapCount,
    neighborhoodSizeHistogram: histogram,
    oneRingComparison: {
      method: 'cartesian-six-face-one-ring-v1',
      meanOneRingNeighborCount: meanOneRing,
      meanOverlappingNeighborhoodSize: meanOverlapping,
      meanSizeRatioOverlappingVsOneRing: ratio,
      smallCellsWithLargerOverlappingNeighborhood: largerCount,
    },
    storageBytes: {
      offsetsI32: offsetsBytes,
      membersI32: membersBytes,
      ownershipF32: ownershipBytes,
      total: offsetsBytes + membersBytes + ownershipBytes,
    },
    gpuBudgetHints: {
      recommendedMaxNeighborhoodSize: recommendedMax,
      exceedsRecommendedMaxNeighborhoodSize: maxSize > recommendedMax,
      membershipsPerMillionFluidCells: membershipCount / fluidMillions,
      notes,
    },
    nextGpuSteps: [
      'Rebuild inverted gather CSR on collision revision only (recipient offsets/sources/weights).',
      'Opt-in TSL finalize path `redistribute-rhs-ownership` with clamp fallback if over budget.',
      'Keep open-face-weighted-pressure-rhs-gather-v1 as the one-ring experimental alternative.',
      'Never enable multi-emitter rigid motion in the same slice as GPU WSR.',
    ],
  };
}

export function buildSmallCellNeighborhoodPlan(
  packedApertures: Uint8Array,
  dimensionsInput: readonly number[],
  requestedOptions: SmallCellStudyOptions = {},
): SmallCellNeighborhoodPlan {
  const dimensions = sanitizeDimensions(dimensionsInput);
  const options = sanitizeSmallCellStudyOptions(requestedOptions);
  const count = dimensions[0] * dimensions[1] * dimensions[2];
  if (count > options.maximumCells) {
    throw new Error(
      `Étude petites cellules refusée : ${count.toLocaleString('fr-FR')} cellules, `
      + `limite ${options.maximumCells.toLocaleString('fr-FR')}.`,
    );
  }
  if (packedApertures.length !== count * 4) {
    throw new Error('Le champ d’apertures ne correspond pas aux dimensions annoncées.');
  }

  const fluidFractions = new Float64Array(count);
  const smallIndices: number[] = [];
  let fluidCellCount = 0;
  for (let index = 0; index < count; index += 1) {
    const fluid = packedApertures[index * 4 + 3] / 255;
    fluidFractions[index] = fluid;
    if (fluid > 0) {
      fluidCellCount += 1;
      if (fluid < options.minimumFluidFraction) smallIndices.push(index);
    }
  }

  const overlapCounts = new Uint32Array(count);
  for (let index = 0; index < count; index += 1) {
    if (fluidFractions[index] > 0) overlapCounts[index] = 1;
  }

  const offsets = new Int32Array(smallIndices.length + 1);
  const members: number[] = [];
  const resolved = new Uint8Array(smallIndices.length);
  const visited = new Uint32Array(count);
  let visitGeneration = 0;
  let maximumNeighborhoodSize = 0;
  let resolvedCount = 0;

  for (let smallOrdinal = 0; smallOrdinal < smallIndices.length; smallOrdinal += 1) {
    const sourceIndex = smallIndices[smallOrdinal];
    offsets[smallOrdinal] = members.length;
    visitGeneration += 1;
    if (visitGeneration === 0xffffffff) {
      visited.fill(0);
      visitGeneration = 1;
    }
    visited[sourceIndex] = visitGeneration;
    const localMembers: number[] = [sourceIndex];
    let accumulatedVolume = fluidFractions[sourceIndex];
    const candidates: NeighborhoodCandidate[] = [];

    const enqueueNeighbors = (originIndex: number, depth: number, parentPath: number) => {
      if (depth > options.maximumNeighborhoodRadius) return;
      for (let direction = 0; direction < DIRECTIONS.length; direction += 1) {
        const nextIndex = neighborIndex(dimensions, originIndex, direction);
        if (nextIndex < 0 || visited[nextIndex] === visitGeneration) continue;
        const aperture = Math.min(parentPath, faceAperture(
          packedApertures,
          dimensions,
          originIndex,
          direction,
        ));
        if (aperture < options.minimumFaceAperture) continue;
        const fluid = fluidFractions[nextIndex];
        if (fluid <= 0) continue;
        visited[nextIndex] = visitGeneration;
        candidates.push({
          index: nextIndex,
          pathAperture: aperture,
          depth,
          score: candidateScore(
            fluid,
            aperture,
            options.minimumFluidFraction,
            depth,
          ),
        });
      }
    };

    enqueueNeighbors(sourceIndex, 1, 1);
    while (
      accumulatedVolume < options.targetNeighborhoodVolume
      && localMembers.length < options.maximumNeighborhoodCells
      && candidates.length > 0
    ) {
      candidates.sort((left, right) => right.score - left.score || left.index - right.index);
      const candidate = candidates.shift()!;
      localMembers.push(candidate.index);
      accumulatedVolume += fluidFractions[candidate.index];
      enqueueNeighbors(candidate.index, candidate.depth + 1, candidate.pathAperture);
    }

    if (accumulatedVolume >= options.targetNeighborhoodVolume) {
      resolved[smallOrdinal] = 1;
      resolvedCount += 1;
    }
    maximumNeighborhoodSize = Math.max(maximumNeighborhoodSize, localMembers.length);
    for (const member of localMembers) members.push(member);
    if (members.length > options.maximumMemberships) {
      throw new Error(
        `Étude petites cellules refusée : plus de ${options.maximumMemberships.toLocaleString('fr-FR')} appartenances de voisinage.`,
      );
    }
    for (const member of localMembers) {
      if (member !== sourceIndex) overlapCounts[member] += 1;
    }
  }
  offsets[smallIndices.length] = members.length;

  let overlapSum = 0;
  let maximumOverlapCount = 0;
  for (let index = 0; index < count; index += 1) {
    if (fluidFractions[index] <= 0) continue;
    overlapSum += overlapCounts[index];
    maximumOverlapCount = Math.max(maximumOverlapCount, overlapCounts[index]);
  }

  const metrics: SmallCellNeighborhoodMetrics = {
    cellCount: count,
    fluidCellCount,
    coveredCellCount: count - fluidCellCount,
    regularFluidCellCount: fluidCellCount - smallIndices.length,
    smallCellCount: smallIndices.length,
    resolvedSmallCellCount: resolvedCount,
    unresolvedSmallCellCount: smallIndices.length - resolvedCount,
    neighborhoodMembershipCount: members.length,
    averageNeighborhoodSize: smallIndices.length > 0 ? members.length / smallIndices.length : 0,
    maximumNeighborhoodSize,
    averageOverlapCount: fluidCellCount > 0 ? overlapSum / fluidCellCount : 0,
    maximumOverlapCount,
    minimumFluidFraction: options.minimumFluidFraction,
    targetNeighborhoodVolume: options.targetNeighborhoodVolume,
    minimumFaceAperture: options.minimumFaceAperture,
    maximumNeighborhoodCells: options.maximumNeighborhoodCells,
    maximumNeighborhoodRadius: options.maximumNeighborhoodRadius,
  };

  return {
    dimensions,
    fluidFractions,
    overlapCounts,
    smallCellIndices: Int32Array.from(smallIndices),
    neighborhoodOffsets: offsets,
    neighborhoodMembers: Int32Array.from(members),
    resolved,
    metrics,
  };
}

function validateState(plan: SmallCellNeighborhoodPlan, state: ArrayLike<number>): void {
  if (state.length !== plan.fluidFractions.length) {
    throw new Error('Le champ à redistribuer ne correspond pas au plan petites cellules.');
  }
}

export function applyWeightedStateRedistribution(
  plan: SmallCellNeighborhoodPlan,
  state: ArrayLike<number>,
  requestedStrength = 1,
): Float64Array {
  validateState(plan, state);
  const strength = clamp(requestedStrength, 0, 1);
  const count = plan.fluidFractions.length;
  const ownAverage = new Float64Array(count);
  for (let index = 0; index < count; index += 1) ownAverage[index] = Number(state[index]);

  for (let ordinal = 0; ordinal < plan.smallCellIndices.length; ordinal += 1) {
    const start = plan.neighborhoodOffsets[ordinal];
    const end = plan.neighborhoodOffsets[ordinal + 1];
    let weightedVolume = 0;
    let weightedState = 0;
    for (let cursor = start; cursor < end; cursor += 1) {
      const member = plan.neighborhoodMembers[cursor];
      const ownership = Math.max(1, plan.overlapCounts[member]);
      const weight = plan.fluidFractions[member] / ownership;
      weightedVolume += weight;
      weightedState += weight * Number(state[member]);
    }
    const source = plan.smallCellIndices[ordinal];
    ownAverage[source] = weightedVolume > 0 ? weightedState / weightedVolume : Number(state[source]);
  }

  const redistributed = new Float64Array(count);
  for (let index = 0; index < count; index += 1) {
    if (plan.fluidFractions[index] <= 0) {
      redistributed[index] = Number(state[index]);
      continue;
    }
    redistributed[index] = ownAverage[index] / Math.max(1, plan.overlapCounts[index]);
  }

  for (let ordinal = 0; ordinal < plan.smallCellIndices.length; ordinal += 1) {
    const source = plan.smallCellIndices[ordinal];
    const average = ownAverage[source];
    const start = plan.neighborhoodOffsets[ordinal];
    const end = plan.neighborhoodOffsets[ordinal + 1];
    for (let cursor = start; cursor < end; cursor += 1) {
      const member = plan.neighborhoodMembers[cursor];
      if (member === source) continue;
      redistributed[member] += average / Math.max(1, plan.overlapCounts[member]);
    }
  }

  if (strength >= 1) return redistributed;
  for (let index = 0; index < count; index += 1) {
    redistributed[index] = Number(state[index])
      + strength * (redistributed[index] - Number(state[index]));
  }
  return redistributed;
}

function fieldMetrics(
  plan: SmallCellNeighborhoodPlan,
  packedApertures: Uint8Array,
  state: ArrayLike<number>,
): SmallCellFieldMetrics {
  validateState(plan, state);
  let weightedMass = 0;
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  let l1 = 0;
  let l2Squared = 0;
  let lInf = 0;
  let smallCellLInf = 0;
  let nonFiniteCount = 0;
  let fluidCount = 0;
  const smallThreshold = plan.metrics.minimumFluidFraction;
  for (let index = 0; index < state.length; index += 1) {
    const fluid = plan.fluidFractions[index];
    if (fluid <= 0) continue;
    const value = Number(state[index]);
    if (!Number.isFinite(value)) {
      nonFiniteCount += 1;
      continue;
    }
    fluidCount += 1;
    weightedMass += fluid * value;
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
    l1 += Math.abs(value);
    l2Squared += value * value;
    lInf = Math.max(lInf, Math.abs(value));
    if (fluid < smallThreshold) smallCellLInf = Math.max(smallCellLInf, Math.abs(value));
  }

  let variation = 0;
  const dimensions = plan.dimensions;
  for (let z = 0; z < dimensions[2]; z += 1) {
    for (let y = 0; y < dimensions[1]; y += 1) {
      for (let x = 0; x < dimensions[0]; x += 1) {
        const index = cellIndex(x, y, z, dimensions);
        if (plan.fluidFractions[index] <= 0) continue;
        const value = Number(state[index]);
        if (!Number.isFinite(value)) continue;
        if (x + 1 < dimensions[0]) {
          const neighbor = index + 1;
          variation += positiveFaceAperture(packedApertures, index, 0)
            * Math.abs(value - Number(state[neighbor]));
        }
        if (y + 1 < dimensions[1]) {
          const neighbor = index + dimensions[0];
          variation += positiveFaceAperture(packedApertures, index, 1)
            * Math.abs(value - Number(state[neighbor]));
        }
        if (z + 1 < dimensions[2]) {
          const neighbor = index + dimensions[0] * dimensions[1];
          variation += positiveFaceAperture(packedApertures, index, 2)
            * Math.abs(value - Number(state[neighbor]));
        }
      }
    }
  }

  return {
    weightedMass,
    minimum: fluidCount > 0 ? minimum : 0,
    maximum: fluidCount > 0 ? maximum : 0,
    l1: fluidCount > 0 ? l1 / fluidCount : 0,
    l2: fluidCount > 0 ? Math.sqrt(l2Squared / fluidCount) : 0,
    lInf,
    smallCellLInf,
    openFaceTotalVariation: variation,
    nonFiniteCount,
  };
}

function normalizedConservationError(
  plan: SmallCellNeighborhoodPlan,
  referenceState: ArrayLike<number>,
  candidateMass: number,
  referenceMass: number,
): number {
  let scale = 0;
  for (let index = 0; index < referenceState.length; index += 1) {
    scale += plan.fluidFractions[index] * Math.abs(Number(referenceState[index]));
  }
  return Math.abs(candidateMass - referenceMass) / Math.max(scale, 1e-12);
}

function maximumAbsoluteDifference(left: ArrayLike<number>, right: ArrayLike<number>): number {
  let maximum = 0;
  for (let index = 0; index < left.length; index += 1) {
    maximum = Math.max(maximum, Math.abs(Number(left[index]) - Number(right[index])));
  }
  return maximum;
}

function manufactureZeroSumRawRhs(
  plan: SmallCellNeighborhoodPlan,
): Float64Array {
  const [nx, ny, nz] = plan.dimensions;
  const raw = new Float64Array(plan.fluidFractions.length);
  let sum = 0;
  let count = 0;
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const index = cellIndex(x, y, z, plan.dimensions);
        const fluid = plan.fluidFractions[index];
        if (fluid <= 0) continue;
        const px = (x + 0.5) / nx;
        const py = (y + 0.5) / ny;
        const pz = (z + 0.5) / nz;
        const analytic = Math.sin(Math.PI * 2 * px)
          * Math.cos(Math.PI * 2 * py)
          * Math.sin(Math.PI * 2 * pz)
          + 0.35 * Math.cos(Math.PI * 4 * px + Math.PI * py);
        const value = analytic * (0.35 + 0.65 * (1 - fluid));
        raw[index] = value;
        sum += value;
        count += 1;
      }
    }
  }
  const correction = count > 0 ? sum / count : 0;
  for (let index = 0; index < raw.length; index += 1) {
    if (plan.fluidFractions[index] > 0) raw[index] -= correction;
  }
  return raw;
}

export function runSmallCellConservationStudy(
  packedApertures: Uint8Array,
  dimensionsInput: readonly number[],
  requestedOptions: SmallCellStudyOptions = {},
): SmallCellConservationStudyReport {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const options = sanitizeSmallCellStudyOptions(requestedOptions);
  const plan = buildSmallCellNeighborhoodPlan(packedApertures, dimensionsInput, options);
  const rawRhs = manufactureZeroSumRawRhs(plan);
  const inputState = new Float64Array(rawRhs.length);
  const clampedState = new Float64Array(rawRhs.length);
  let rawRhsSum = 0;
  for (let index = 0; index < rawRhs.length; index += 1) {
    const fluid = plan.fluidFractions[index];
    if (fluid <= 0) continue;
    rawRhsSum += rawRhs[index];
    inputState[index] = rawRhs[index] / Math.max(fluid, 1e-9);
    clampedState[index] = rawRhs[index] / Math.max(fluid, options.minimumFluidFraction);
  }
  const redistributedState = applyWeightedStateRedistribution(
    plan,
    inputState,
    options.redistributionStrength,
  );
  const constant = new Float64Array(rawRhs.length);
  for (let index = 0; index < constant.length; index += 1) {
    if (plan.fluidFractions[index] > 0) constant[index] = 1;
  }
  const redistributedConstant = applyWeightedStateRedistribution(plan, constant, 1);

  const input = fieldMetrics(plan, packedApertures, inputState);
  const clamped = fieldMetrics(plan, packedApertures, clampedState);
  const redistributed = fieldMetrics(plan, packedApertures, redistributedState);
  const constantError = maximumAbsoluteDifference(constant, redistributedConstant);
  const warnings: string[] = [];
  if (plan.metrics.smallCellCount === 0) {
    warnings.push('Aucune cellule sous le seuil demandé : la redistribution est identique au champ d’entrée.');
  }
  if (plan.metrics.unresolvedSmallCellCount > 0) {
    warnings.push(
      `${plan.metrics.unresolvedSmallCellCount.toLocaleString('fr-FR')} petite(s) cellule(s) n’atteignent pas le volume cible dans le rayon autorisé.`,
    );
  }
  if (plan.metrics.maximumOverlapCount > 16) {
    warnings.push(
      `Recouvrement maximal élevé (${plan.metrics.maximumOverlapCount}) : dissipation locale potentiellement importante.`,
    );
  }
  if (redistributed.nonFiniteCount > 0) {
    warnings.push(`${redistributed.nonFiniteCount} valeur(s) non finie(s) après redistribution.`);
  }

  const inputMinimum = input.minimum;
  const inputMaximum = input.maximum;
  const outputWithinInputBounds = redistributed.minimum >= inputMinimum - 1e-10
    && redistributed.maximum <= inputMaximum + 1e-10;
  const finished = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const gpuPrebuildFeasibility = createNeighborhoodPlanGpuFeasibility(plan, packedApertures);
  if (gpuPrebuildFeasibility.gpuBudgetHints.exceedsRecommendedMaxNeighborhoodSize) {
    warnings.push(
      `Plan préconstruit : voisinage max ${gpuPrebuildFeasibility.maximumNeighborhoodSize} > clamp GPU recommandé ${gpuPrebuildFeasibility.gpuBudgetHints.recommendedMaxNeighborhoodSize}.`,
    );
  }
  return {
    schemaVersion: SMALL_CELL_STUDY_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    method: SMALL_CELL_REDISTRIBUTION_METHOD,
    neighborhoodMethod: SMALL_CELL_NEIGHBORHOOD_METHOD,
    dimensions: plan.dimensions,
    options,
    neighborhoods: plan.metrics,
    gpuPrebuildFeasibility,
    manufacturedCase: {
      name: 'zero-sum-cut-cell-pressure-rhs-v1',
      rawRhsSum,
      input,
      clamped,
      redistributed,
      clampRelativeMassError: normalizedConservationError(
        plan,
        inputState,
        clamped.weightedMass,
        input.weightedMass,
      ),
      redistributionRelativeMassError: normalizedConservationError(
        plan,
        inputState,
        redistributed.weightedMass,
        input.weightedMass,
      ),
      redistributionPeakRatio: input.lInf > 0 ? redistributed.lInf / input.lInf : 0,
      redistributionVariationRatio: input.openFaceTotalVariation > 0
        ? redistributed.openFaceTotalVariation / input.openFaceTotalVariation
        : 0,
      constantStateMaximumError: constantError,
      outputWithinInputBounds,
    },
    elapsedMilliseconds: finished - started,
    warnings,
  };
}
