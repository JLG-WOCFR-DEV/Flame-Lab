import type {
  VolumeFieldMigrationMode,
  VolumeFieldMigrationReport,
  VolumeFieldSnapshot,
  VolumeFieldTextureSnapshot,
} from '../types';

export const RGBA16_FLOAT_BYTES_PER_TEXEL = 8;
export const RGBA16_FLOAT_COMPONENTS_PER_TEXEL = 4;
export const WEBGPU_COPY_BYTES_PER_ROW_ALIGNMENT = 256;
export const VOLUME_DYE_FUEL_LAYOUT = 'density-temperature-age-visual-fuel-v1' as const;

export function assertVolumeDyeLayout(value: unknown): asserts value is VolumeFieldSnapshot['dyeLayout'] {
  if (value !== undefined && value !== VOLUME_DYE_FUEL_LAYOUT) {
    throw new Error('Disposition des canaux dye non prise en charge.');
  }
}

/** Explicit restore only: old padding must never become a volume of fuel. */
export function prepareVolumeDyeForRuntime(
  snapshot: VolumeFieldSnapshot,
): { dye: VolumeFieldTextureSnapshot; hasFuel: boolean } {
  assertVolumeFieldSnapshot(snapshot);
  const legacy = snapshot.dyeLayout === undefined;
  const dye = legacy ? cloneTexture(snapshot.dye) : snapshot.dye;
  const view = new DataView(dye.data);
  const [width, height, depth] = dye.grid;
  let hasFuel = false;
  for (let z = 0; z < depth; z += 1) {
    for (let y = 0; y < height; y += 1) {
      const row = (z * height + y) * dye.bytesPerRow;
      for (let x = 0; x < width; x += 1) {
        const offset = row + x * RGBA16_FLOAT_BYTES_PER_TEXEL + 6;
        if (legacy) view.setUint16(offset, 0, true);
        else if (float16BitsToFloat32(view.getUint16(offset, true)) > 0.001) hasFuel = true;
      }
    }
  }
  return { dye, hasFuel };
}

const HALF_FLOAT_MAX = 65_504;
const MASS_EPSILON = 1e-12;
const DEFAULT_WORLD_SIZE = [1, 1, 1] as const;

const conversionBuffer = new ArrayBuffer(4);
const conversionFloat = new Float32Array(conversionBuffer);
const conversionUint = new Uint32Array(conversionBuffer);

interface ResampleResult {
  values: Float32Array;
  clampedByChannel: [number, number, number, number];
}

interface ScalarRange {
  minimum: number;
  maximum: number;
}

interface MigrationOptions {
  targetWorldSize?: readonly [number, number, number];
}

export function alignTo(value: number, alignment: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  if (!Number.isFinite(alignment) || alignment <= 0) return Math.ceil(value);
  return Math.ceil(value / alignment) * alignment;
}

export function volumeSnapshotBytesPerRow(
  width: number,
  bytesPerTexel = RGBA16_FLOAT_BYTES_PER_TEXEL,
): number {
  return alignTo(
    Math.max(1, Math.floor(width)) * bytesPerTexel,
    WEBGPU_COPY_BYTES_PER_ROW_ALIGNMENT,
  );
}

/**
 * Promotes a native r32float copyTextureToBuffer payload to the historical
 * RGBA16F snapshot layout. User-triggered diagnostics keep the RGBA16F
 * quantized red channel required by AGENTS.md; this is not a per-frame path.
 */
export function promoteR32FloatReadbackToRgba16f(
  source: ArrayBuffer,
  grid: readonly [number, number, number],
  sourceBytesPerRow: number,
): VolumeFieldTextureSnapshot {
  const [width, height, depth] = grid;
  const destBytesPerRow = volumeSnapshotBytesPerRow(width);
  const destination = new ArrayBuffer(destBytesPerRow * height * depth);
  const srcView = new DataView(source);
  const destView = new DataView(destination);
  for (let z = 0; z < depth; z += 1) {
    for (let y = 0; y < height; y += 1) {
      const srcRow = (z * height + y) * sourceBytesPerRow;
      const destRow = (z * height + y) * destBytesPerRow;
      for (let x = 0; x < width; x += 1) {
        const value = srcView.getFloat32(srcRow + x * 4, true);
        destView.setUint16(destRow + x * 8, float32ToFloat16Bits(value), true);
      }
    }
  }
  return {
    grid: [width, height, depth],
    bytesPerRow: destBytesPerRow,
    data: destination,
  };
}

export function expectedVolumeSnapshotByteLength(
  grid: readonly [number, number, number],
  bytesPerRow = volumeSnapshotBytesPerRow(grid[0]),
): number {
  return bytesPerRow * grid[1] * grid[2];
}

function assertGrid(
  grid: readonly [number, number, number],
  label: string,
): void {
  if (!grid.every((value) => Number.isInteger(value) && value > 0 && value <= 4096)) {
    throw new Error(`${label} invalide : trois dimensions entières positives sont attendues.`);
  }
}

function sanitizeWorldSize(
  value: readonly [number, number, number] | undefined,
): [number, number, number] {
  if (!value) return [...DEFAULT_WORLD_SIZE];
  return value.map((component) => (
    Number.isFinite(component) && component > 0 ? component : 1
  )) as [number, number, number];
}

function worldVolume(worldSize: readonly [number, number, number]): number {
  return worldSize[0] * worldSize[1] * worldSize[2];
}

function relativeError(reference: number, value: number): number {
  if (Math.abs(reference) <= MASS_EPSILON) return Math.abs(value) <= MASS_EPSILON ? 0 : 1;
  return Math.abs(value - reference) / Math.abs(reference);
}

export function assertVolumeFieldTextureSnapshot(
  snapshot: VolumeFieldTextureSnapshot,
): void {
  const [width, height, depth] = snapshot.grid;
  assertGrid(snapshot.grid, 'Snapshot volumétrique');
  const unpadded = width * RGBA16_FLOAT_BYTES_PER_TEXEL;
  if (!Number.isInteger(snapshot.bytesPerRow) || snapshot.bytesPerRow < unpadded) {
    throw new Error('Snapshot volumétrique invalide : bytesPerRow trop petit.');
  }
  if (snapshot.bytesPerRow % WEBGPU_COPY_BYTES_PER_ROW_ALIGNMENT !== 0) {
    throw new Error('Snapshot volumétrique invalide : bytesPerRow non aligné sur 256 octets.');
  }
  const expected = expectedVolumeSnapshotByteLength([width, height, depth], snapshot.bytesPerRow);
  if (snapshot.data.byteLength !== expected) {
    throw new Error(
      `Snapshot volumétrique tronqué : ${snapshot.data.byteLength} octets, ${expected} attendus.`,
    );
  }
}

/**
 * Returns tightly packed half-float components (RGBA = four Uint16 values per voxel).
 * Values are moved bit-for-bit; this function never decodes or rounds the half floats.
 */
export function unpackVolumeFieldTexture(
  snapshot: VolumeFieldTextureSnapshot,
): Uint16Array {
  assertVolumeFieldTextureSnapshot(snapshot);
  const [width, height, depth] = snapshot.grid;
  const bytesPerPackedRow = width * RGBA16_FLOAT_BYTES_PER_TEXEL;
  const source = new Uint8Array(snapshot.data);
  const packed = new Uint8Array(bytesPerPackedRow * height * depth);
  for (let layer = 0; layer < depth; layer += 1) {
    for (let row = 0; row < height; row += 1) {
      const sourceOffset = (layer * height + row) * snapshot.bytesPerRow;
      const destinationOffset = (layer * height + row) * bytesPerPackedRow;
      packed.set(
        source.subarray(sourceOffset, sourceOffset + bytesPerPackedRow),
        destinationOffset,
      );
    }
  }
  return new Uint16Array(packed.buffer);
}

/** Packs tightly packed RGBA16F bit patterns into WebGPU-copy-aligned rows. */
export function packVolumeFieldTexture(
  packed: Uint16Array,
  grid: readonly [number, number, number],
): VolumeFieldTextureSnapshot {
  assertGrid(grid, 'Grille cible');
  const [width, height, depth] = grid;
  const expectedComponents = width * height * depth * RGBA16_FLOAT_COMPONENTS_PER_TEXEL;
  if (packed.length !== expectedComponents) {
    throw new Error(
      `Champ compact incohérent : ${packed.length} composantes, ${expectedComponents} attendues.`,
    );
  }
  const bytesPerPackedRow = width * RGBA16_FLOAT_BYTES_PER_TEXEL;
  const bytesPerRow = volumeSnapshotBytesPerRow(width);
  const destination = new Uint8Array(bytesPerRow * height * depth);
  const source = new Uint8Array(packed.buffer, packed.byteOffset, packed.byteLength);
  for (let layer = 0; layer < depth; layer += 1) {
    for (let row = 0; row < height; row += 1) {
      const sourceOffset = (layer * height + row) * bytesPerPackedRow;
      const destinationOffset = (layer * height + row) * bytesPerRow;
      destination.set(
        source.subarray(sourceOffset, sourceOffset + bytesPerPackedRow),
        destinationOffset,
      );
    }
  }
  return {
    grid: [width, height, depth],
    bytesPerRow,
    data: destination.buffer,
  };
}

export function float16BitsToFloat32(bits: number): number {
  const value = bits & 0xffff;
  const sign = (value & 0x8000) === 0 ? 1 : -1;
  const exponent = (value >>> 10) & 0x1f;
  const fraction = value & 0x03ff;
  if (exponent === 0) {
    if (fraction === 0) return sign < 0 ? -0 : 0;
    return sign * 2 ** -14 * (fraction / 1024);
  }
  if (exponent === 0x1f) {
    return fraction === 0 ? sign * Number.POSITIVE_INFINITY : Number.NaN;
  }
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}

export function float32ToFloat16Bits(input: number): number {
  const value = Number.isNaN(input)
    ? 0
    : Math.max(-HALF_FLOAT_MAX, Math.min(HALF_FLOAT_MAX, input));
  conversionFloat[0] = value;
  const word = conversionUint[0];
  const sign = (word >>> 16) & 0x8000;
  const exponent = (word >>> 23) & 0xff;
  const mantissa = word & 0x7fffff;

  if (exponent === 0xff) {
    return sign | (mantissa === 0 ? 0x7c00 : 0x7e00);
  }

  let halfExponent = exponent - 127 + 15;
  if (halfExponent >= 0x1f) return sign | 0x7bff;
  if (halfExponent <= 0) {
    if (halfExponent < -10) return sign;
    const normalizedMantissa = mantissa | 0x800000;
    const shift = 14 - halfExponent;
    let halfMantissa = normalizedMantissa >>> shift;
    const roundBit = 1 << (shift - 1);
    const roundMask = roundBit - 1;
    const halfway = (normalizedMantissa & roundBit) !== 0;
    const remainder = normalizedMantissa & roundMask;
    if (halfway && (remainder !== 0 || (halfMantissa & 1) !== 0)) {
      halfMantissa += 1;
      if (halfMantissa === 0x0400) {
        return sign | 0x0400;
      }
    }
    return sign | halfMantissa;
  }

  let halfMantissa = mantissa >>> 13;
  const remainder = mantissa & 0x1fff;
  if (remainder > 0x1000 || (remainder === 0x1000 && (halfMantissa & 1) !== 0)) {
    halfMantissa += 1;
    if (halfMantissa === 0x0400) {
      halfMantissa = 0;
      halfExponent += 1;
      if (halfExponent >= 0x1f) return sign | 0x7bff;
    }
  }
  return sign | (halfExponent << 10) | halfMantissa;
}

export const halfFloatToNumber = float16BitsToFloat32;
export const numberToHalfFloat = float32ToFloat16Bits;

export function decodeVolumeFieldTexture(
  snapshot: VolumeFieldTextureSnapshot,
): Float32Array {
  const packed = unpackVolumeFieldTexture(snapshot);
  const decoded = new Float32Array(packed.length);
  for (let index = 0; index < packed.length; index += 1) {
    const value = float16BitsToFloat32(packed[index]);
    decoded[index] = Number.isFinite(value) ? value : 0;
  }
  return decoded;
}

export function encodeVolumeFieldTexture(
  values: Float32Array,
  grid: readonly [number, number, number],
): VolumeFieldTextureSnapshot {
  const packed = new Uint16Array(values.length);
  for (let index = 0; index < values.length; index += 1) {
    packed[index] = float32ToFloat16Bits(Number.isFinite(values[index]) ? values[index] : 0);
  }
  return packVolumeFieldTexture(packed, grid);
}

/**
 * Nearest-neighbour index-space resampling for a user-triggered quality migration.
 * This deliberately preserves raw half-float bit patterns and is not conservative.
 */
export function resampleVolumeFieldTextureNearest(
  snapshot: VolumeFieldTextureSnapshot,
  targetGrid: readonly [number, number, number],
): VolumeFieldTextureSnapshot {
  assertVolumeFieldTextureSnapshot(snapshot);
  assertGrid(targetGrid, 'Grille cible');
  const [sourceWidth, sourceHeight, sourceDepth] = snapshot.grid;
  const [targetWidth, targetHeight, targetDepth] = targetGrid;

  if (
    sourceWidth === targetWidth
    && sourceHeight === targetHeight
    && sourceDepth === targetDepth
  ) {
    return {
      grid: [...snapshot.grid],
      bytesPerRow: snapshot.bytesPerRow,
      data: snapshot.data.slice(0),
    };
  }

  const source = unpackVolumeFieldTexture(snapshot);
  const target = new Uint16Array(
    targetWidth * targetHeight * targetDepth * RGBA16_FLOAT_COMPONENTS_PER_TEXEL,
  );
  const sourceRowStride = sourceWidth;
  const sourceLayerStride = sourceWidth * sourceHeight;
  const targetRowStride = targetWidth;
  const targetLayerStride = targetWidth * targetHeight;

  for (let z = 0; z < targetDepth; z += 1) {
    const sourceZ = Math.min(
      sourceDepth - 1,
      Math.floor(((z + 0.5) * sourceDepth) / targetDepth),
    );
    for (let y = 0; y < targetHeight; y += 1) {
      const sourceY = Math.min(
        sourceHeight - 1,
        Math.floor(((y + 0.5) * sourceHeight) / targetHeight),
      );
      for (let x = 0; x < targetWidth; x += 1) {
        const sourceX = Math.min(
          sourceWidth - 1,
          Math.floor(((x + 0.5) * sourceWidth) / targetWidth),
        );
        const sourceIndex = (
          sourceZ * sourceLayerStride + sourceY * sourceRowStride + sourceX
        ) * RGBA16_FLOAT_COMPONENTS_PER_TEXEL;
        const targetIndex = (
          z * targetLayerStride + y * targetRowStride + x
        ) * RGBA16_FLOAT_COMPONENTS_PER_TEXEL;
        target[targetIndex] = source[sourceIndex];
        target[targetIndex + 1] = source[sourceIndex + 1];
        target[targetIndex + 2] = source[sourceIndex + 2];
        target[targetIndex + 3] = source[sourceIndex + 3];
      }
    }
  }
  return packVolumeFieldTexture(target, targetGrid);
}

function sourceCoordinate(targetIndex: number, sourceSize: number, targetSize: number): number {
  return ((targetIndex + 0.5) * sourceSize) / targetSize - 0.5;
}

interface AxisOverlapContribution {
  sourceIndex: number;
  targetAverageWeight: number;
}

/**
 * Builds a one-dimensional finite-volume remap stencil. Source and target
 * domains are assumed to share the same centre; cells outside the source
 * extent contribute zero. Weights convert source cell averages into target
 * cell averages, so the tensor product of the three axes preserves the
 * integral over the common physical volume.
 */
function buildAxisOverlapStencil(
  sourceCount: number,
  sourceLength: number,
  targetCount: number,
  targetLength: number,
): AxisOverlapContribution[][] {
  const sourceCell = sourceLength / sourceCount;
  const targetCell = targetLength / targetCount;
  const sourceMinimum = -sourceLength * 0.5;
  const targetMinimum = -targetLength * 0.5;
  const contributions: AxisOverlapContribution[][] = [];

  for (let targetIndex = 0; targetIndex < targetCount; targetIndex += 1) {
    const targetLeft = targetMinimum + targetIndex * targetCell;
    const targetRight = targetLeft + targetCell;
    const firstSource = Math.max(
      0,
      Math.min(sourceCount - 1, Math.floor((targetLeft - sourceMinimum) / sourceCell)),
    );
    const lastSource = Math.max(
      0,
      Math.min(
        sourceCount - 1,
        Math.ceil((targetRight - sourceMinimum) / sourceCell) - 1,
      ),
    );
    const row: AxisOverlapContribution[] = [];
    if (targetRight > sourceMinimum && targetLeft < sourceMinimum + sourceLength) {
      for (let sourceIndex = firstSource; sourceIndex <= lastSource; sourceIndex += 1) {
        const sourceLeft = sourceMinimum + sourceIndex * sourceCell;
        const sourceRight = sourceLeft + sourceCell;
        const overlap = Math.max(
          0,
          Math.min(targetRight, sourceRight) - Math.max(targetLeft, sourceLeft),
        );
        if (overlap > 0) {
          row.push({
            sourceIndex,
            targetAverageWeight: overlap / targetCell,
          });
        }
      }
    }
    contributions.push(row);
  }
  return contributions;
}

/**
 * Conservative tensor-product remap for one scalar channel. This is a
 * separable finite-volume overlap operator, not point sampling. The output is
 * a target-cell average and therefore preserves integrated mass when the
 * target domain contains the source domain (up to floating-point error).
 */
function resampleScalarFiniteVolume(
  source: Float32Array,
  channel: number,
  sourceGrid: readonly [number, number, number],
  targetGrid: readonly [number, number, number],
  sourceWorldSize: readonly [number, number, number],
  targetWorldSize: readonly [number, number, number],
): Float32Array {
  const [sourceWidth, sourceHeight, sourceDepth] = sourceGrid;
  const [targetWidth, targetHeight, targetDepth] = targetGrid;
  const overlapX = buildAxisOverlapStencil(
    sourceWidth,
    sourceWorldSize[0],
    targetWidth,
    targetWorldSize[0],
  );
  const overlapY = buildAxisOverlapStencil(
    sourceHeight,
    sourceWorldSize[1],
    targetHeight,
    targetWorldSize[1],
  );
  const overlapZ = buildAxisOverlapStencil(
    sourceDepth,
    sourceWorldSize[2],
    targetDepth,
    targetWorldSize[2],
  );

  const remappedX = new Float32Array(targetWidth * sourceHeight * sourceDepth);
  for (let z = 0; z < sourceDepth; z += 1) {
    for (let y = 0; y < sourceHeight; y += 1) {
      const sourceLine = (z * sourceHeight + y) * sourceWidth;
      const targetLine = (z * sourceHeight + y) * targetWidth;
      for (let x = 0; x < targetWidth; x += 1) {
        let value = 0;
        for (const contribution of overlapX[x]) {
          const sourceIndex = (sourceLine + contribution.sourceIndex) * 4 + channel;
          const sample = source[sourceIndex];
          if (Number.isFinite(sample)) value += sample * contribution.targetAverageWeight;
        }
        remappedX[targetLine + x] = value;
      }
    }
  }

  const remappedY = new Float32Array(targetWidth * targetHeight * sourceDepth);
  for (let z = 0; z < sourceDepth; z += 1) {
    for (let y = 0; y < targetHeight; y += 1) {
      const targetLine = (z * targetHeight + y) * targetWidth;
      for (let x = 0; x < targetWidth; x += 1) {
        let value = 0;
        for (const contribution of overlapY[y]) {
          const sourceIndex = (
            (z * sourceHeight + contribution.sourceIndex) * targetWidth + x
          );
          value += remappedX[sourceIndex] * contribution.targetAverageWeight;
        }
        remappedY[targetLine + x] = value;
      }
    }
  }

  const target = new Float32Array(targetWidth * targetHeight * targetDepth);
  for (let z = 0; z < targetDepth; z += 1) {
    for (let y = 0; y < targetHeight; y += 1) {
      const targetLine = (z * targetHeight + y) * targetWidth;
      for (let x = 0; x < targetWidth; x += 1) {
        let value = 0;
        for (const contribution of overlapZ[z]) {
          const sourceIndex = (
            (contribution.sourceIndex * targetHeight + y) * targetWidth + x
          );
          value += remappedY[sourceIndex] * contribution.targetAverageWeight;
        }
        target[targetLine + x] = Number.isFinite(value) ? Math.max(0, value) : 0;
      }
    }
  }
  return target;
}

function resampleTrilinearBounded(
  source: Float32Array,
  sourceGrid: readonly [number, number, number],
  targetGrid: readonly [number, number, number],
): ResampleResult {
  const [sourceWidth, sourceHeight, sourceDepth] = sourceGrid;
  const [targetWidth, targetHeight, targetDepth] = targetGrid;
  const target = new Float32Array(
    targetWidth * targetHeight * targetDepth * RGBA16_FLOAT_COMPONENTS_PER_TEXEL,
  );
  const clampedByChannel: [number, number, number, number] = [0, 0, 0, 0];
  const sourceRow = sourceWidth;
  const sourceLayer = sourceWidth * sourceHeight;
  const targetRow = targetWidth;
  const targetLayer = targetWidth * targetHeight;

  for (let z = 0; z < targetDepth; z += 1) {
    const sourceZPosition = sourceCoordinate(z, sourceDepth, targetDepth);
    const z0 = Math.max(0, Math.min(sourceDepth - 1, Math.floor(sourceZPosition)));
    const z1 = Math.min(sourceDepth - 1, z0 + 1);
    const tz = Math.max(0, Math.min(1, sourceZPosition - Math.floor(sourceZPosition)));
    for (let y = 0; y < targetHeight; y += 1) {
      const sourceYPosition = sourceCoordinate(y, sourceHeight, targetHeight);
      const y0 = Math.max(0, Math.min(sourceHeight - 1, Math.floor(sourceYPosition)));
      const y1 = Math.min(sourceHeight - 1, y0 + 1);
      const ty = Math.max(0, Math.min(1, sourceYPosition - Math.floor(sourceYPosition)));
      for (let x = 0; x < targetWidth; x += 1) {
        const sourceXPosition = sourceCoordinate(x, sourceWidth, targetWidth);
        const x0 = Math.max(0, Math.min(sourceWidth - 1, Math.floor(sourceXPosition)));
        const x1 = Math.min(sourceWidth - 1, x0 + 1);
        const tx = Math.max(0, Math.min(1, sourceXPosition - Math.floor(sourceXPosition)));
        const targetBase = (z * targetLayer + y * targetRow + x) * 4;

        const indices = [
          (z0 * sourceLayer + y0 * sourceRow + x0) * 4,
          (z0 * sourceLayer + y0 * sourceRow + x1) * 4,
          (z0 * sourceLayer + y1 * sourceRow + x0) * 4,
          (z0 * sourceLayer + y1 * sourceRow + x1) * 4,
          (z1 * sourceLayer + y0 * sourceRow + x0) * 4,
          (z1 * sourceLayer + y0 * sourceRow + x1) * 4,
          (z1 * sourceLayer + y1 * sourceRow + x0) * 4,
          (z1 * sourceLayer + y1 * sourceRow + x1) * 4,
        ];

        for (let channel = 0; channel < 4; channel += 1) {
          const samples = indices.map((index) => {
            const value = source[index + channel];
            return Number.isFinite(value) ? value : 0;
          });
          const minimum = Math.min(...samples);
          const maximum = Math.max(...samples);
          const c00 = samples[0] * (1 - tx) + samples[1] * tx;
          const c10 = samples[2] * (1 - tx) + samples[3] * tx;
          const c01 = samples[4] * (1 - tx) + samples[5] * tx;
          const c11 = samples[6] * (1 - tx) + samples[7] * tx;
          const c0 = c00 * (1 - ty) + c10 * ty;
          const c1 = c01 * (1 - ty) + c11 * ty;
          const interpolated = c0 * (1 - tz) + c1 * tz;
          const bounded = Math.max(minimum, Math.min(maximum, interpolated));
          if (Math.abs(bounded - interpolated) > 1e-6) clampedByChannel[channel] += 1;
          target[targetBase + channel] = Number.isFinite(bounded) ? bounded : 0;
        }
      }
    }
  }
  return { values: target, clampedByChannel };
}

function scalarRange(values: Float32Array, channel: number): ScalarRange {
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  for (let index = channel; index < values.length; index += 4) {
    const value = Number.isFinite(values[index]) ? values[index] : 0;
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
  }
  if (!Number.isFinite(minimum)) return { minimum: 0, maximum: 0 };
  return { minimum, maximum };
}

function smokeMass(
  dye: Float32Array,
  grid: readonly [number, number, number],
  worldSize: readonly [number, number, number],
): number {
  const voxelVolume = worldVolume(worldSize) / (grid[0] * grid[1] * grid[2]);
  let sum = 0;
  for (let index = 0; index < dye.length; index += 4) {
    const density = dye[index];
    if (Number.isFinite(density) && density > 0) sum += density;
  }
  return sum * voxelVolume;
}

function maximumVelocityMagnitude(velocity: Float32Array): number {
  let maximum = 0;
  for (let index = 0; index < velocity.length; index += 4) {
    const x = Number.isFinite(velocity[index]) ? velocity[index] : 0;
    const y = Number.isFinite(velocity[index + 1]) ? velocity[index + 1] : 0;
    const z = Number.isFinite(velocity[index + 2]) ? velocity[index + 2] : 0;
    maximum = Math.max(maximum, Math.hypot(x, y, z));
  }
  return maximum;
}

function conserveDensityMass(
  dye: Float32Array,
  targetGrid: readonly [number, number, number],
  targetWorldSize: readonly [number, number, number],
  targetMass: number,
  sourceMaximumDensity: number,
): number {
  const voxelVolume = worldVolume(targetWorldSize)
    / (targetGrid[0] * targetGrid[1] * targetGrid[2]);
  if (targetMass <= MASS_EPSILON) {
    for (let index = 0; index < dye.length; index += 4) dye[index] = 0;
    return 0;
  }

  let currentMass = smokeMass(dye, targetGrid, targetWorldSize);
  const requiredAverage = targetMass / Math.max(worldVolume(targetWorldSize), MASS_EPSILON);
  const upperBound = Math.max(sourceMaximumDensity, requiredAverage * 1.01, 1e-6);

  if (currentMass <= MASS_EPSILON) {
    const uniform = Math.min(upperBound, requiredAverage);
    for (let index = 0; index < dye.length; index += 4) dye[index] = uniform;
  } else {
    const scale = targetMass / currentMass;
    for (let index = 0; index < dye.length; index += 4) {
      dye[index] = Math.max(0, Math.min(upperBound, dye[index] * scale));
    }
  }

  let iteration = 0;
  for (; iteration < 12; iteration += 1) {
    currentMass = smokeMass(dye, targetGrid, targetWorldSize);
    const residual = targetMass - currentMass;
    if (Math.abs(residual) <= Math.max(targetMass, 1) * 1e-7) break;

    let capacity = 0;
    if (residual > 0) {
      for (let index = 0; index < dye.length; index += 4) {
        capacity += Math.max(0, upperBound - dye[index]) * voxelVolume;
      }
      if (capacity <= MASS_EPSILON) break;
      const fraction = Math.min(1, residual / capacity);
      for (let index = 0; index < dye.length; index += 4) {
        const headroom = Math.max(0, upperBound - dye[index]);
        dye[index] += headroom * fraction;
      }
    } else {
      for (let index = 0; index < dye.length; index += 4) {
        capacity += Math.max(0, dye[index]) * voxelVolume;
      }
      if (capacity <= MASS_EPSILON) break;
      const fraction = Math.min(1, -residual / capacity);
      for (let index = 0; index < dye.length; index += 4) {
        dye[index] = Math.max(0, dye[index] * (1 - fraction));
      }
    }
  }
  return iteration;
}

function cloneTexture(snapshot: VolumeFieldTextureSnapshot): VolumeFieldTextureSnapshot {
  return {
    grid: [...snapshot.grid],
    bytesPerRow: snapshot.bytesPerRow,
    data: snapshot.data.slice(0),
  };
}

function buildMigrationReport(
  mode: VolumeFieldMigrationReport['mode'],
  algorithm: string,
  source: VolumeFieldSnapshot,
  target: VolumeFieldSnapshot,
  targetMassBeforeCorrection: number,
  boundedVelocitySamples: number,
  boundedTemperatureSamples: number,
  densityRedistributionIterations: number,
): VolumeFieldMigrationReport {
  const sourceWorldSize = sanitizeWorldSize(source.domainWorldSize);
  const targetWorldSize = sanitizeWorldSize(target.domainWorldSize);
  const sourceVelocity = decodeVolumeFieldTexture(source.velocity);
  const sourceDye = decodeVolumeFieldTexture(source.dye);
  const targetVelocity = decodeVolumeFieldTexture(target.velocity);
  const targetDye = decodeVolumeFieldTexture(target.dye);
  const sourceMass = smokeMass(sourceDye, source.sourceGrid, sourceWorldSize);
  const targetMassAfter = smokeMass(targetDye, target.sourceGrid, targetWorldSize);
  const sourceDensity = scalarRange(sourceDye, 0);
  const targetDensity = scalarRange(targetDye, 0);
  const sourceTemperature = scalarRange(sourceDye, 1);
  const targetTemperature = scalarRange(targetDye, 1);

  return {
    mode,
    algorithm,
    sourceGrid: [...source.sourceGrid],
    targetGrid: [...target.sourceGrid],
    sourceWorldSize,
    targetWorldSize,
    sourceSmokeMass: sourceMass,
    targetSmokeMassBeforeCorrection: targetMassBeforeCorrection,
    targetSmokeMassAfterCorrection: targetMassAfter,
    relativeSmokeMassErrorBefore: relativeError(sourceMass, targetMassBeforeCorrection),
    relativeSmokeMassErrorAfter: relativeError(sourceMass, targetMassAfter),
    sourceDensityMin: sourceDensity.minimum,
    sourceDensityMax: sourceDensity.maximum,
    targetDensityMin: targetDensity.minimum,
    targetDensityMax: targetDensity.maximum,
    sourceTemperatureMin: sourceTemperature.minimum,
    sourceTemperatureMax: sourceTemperature.maximum,
    targetTemperatureMin: targetTemperature.minimum,
    targetTemperatureMax: targetTemperature.maximum,
    sourceVelocityMax: maximumVelocityMagnitude(sourceVelocity),
    targetVelocityMax: maximumVelocityMagnitude(targetVelocity),
    boundedVelocitySamples,
    boundedTemperatureSamples,
    densityRedistributionIterations,
  };
}

export function migrateVolumeFieldSnapshot(
  snapshot: VolumeFieldSnapshot,
  targetGrid: readonly [number, number, number],
  mode: Exclude<VolumeFieldMigrationMode, 'reset'>,
  { targetWorldSize = snapshot.domainWorldSize ?? DEFAULT_WORLD_SIZE }: MigrationOptions = {},
): { snapshot: VolumeFieldSnapshot; report: VolumeFieldMigrationReport } {
  assertVolumeFieldSnapshot(snapshot);
  assertGrid(targetGrid, 'Grille cible');
  const sourceWorldSize = sanitizeWorldSize(snapshot.domainWorldSize);
  const sanitizedTargetWorldSize = sanitizeWorldSize(targetWorldSize);
  const sameGrid = snapshot.sourceGrid.length === targetGrid.length
    && snapshot.sourceGrid.every((value, index) => value === targetGrid[index]);
  const sameWorldSize = sourceWorldSize.length === sanitizedTargetWorldSize.length
    && sourceWorldSize.every((value, index) => (
      Math.abs(value - sanitizedTargetWorldSize[index]) <= 1e-9
    ));

  if (sameGrid && (mode === 'stretch' || sameWorldSize)) {
    const migrated: VolumeFieldSnapshot = {
      format: 'rgba16float',
      ...(snapshot.dyeLayout ? { dyeLayout: snapshot.dyeLayout } : {}),
      sourceGrid: [...targetGrid],
      domainWorldSize: sanitizedTargetWorldSize,
      capturedAtSimulationTime: snapshot.capturedAtSimulationTime,
      velocity: cloneTexture(snapshot.velocity),
      dye: cloneTexture(snapshot.dye),
    };
    const mass = smokeMass(
      decodeVolumeFieldTexture(migrated.dye),
      migrated.sourceGrid,
      sanitizedTargetWorldSize,
    );
    return {
      snapshot: migrated,
      report: buildMigrationReport(
        'direct',
        'same-grid bit-exact RGBA16F clone',
        { ...snapshot, domainWorldSize: sourceWorldSize },
        migrated,
        mass,
        0,
        0,
        0,
      ),
    };
  }

  if (mode === 'stretch') {
    const velocity = resampleVolumeFieldTextureNearest(snapshot.velocity, targetGrid);
    const dye = resampleVolumeFieldTextureNearest(snapshot.dye, targetGrid);
    const migrated: VolumeFieldSnapshot = {
      format: 'rgba16float',
      ...(snapshot.dyeLayout ? { dyeLayout: snapshot.dyeLayout } : {}),
      sourceGrid: [...targetGrid],
      domainWorldSize: sanitizedTargetWorldSize,
      capturedAtSimulationTime: snapshot.capturedAtSimulationTime,
      velocity,
      dye,
    };
    const mass = smokeMass(
      decodeVolumeFieldTexture(dye),
      targetGrid,
      sanitizedTargetWorldSize,
    );
    return {
      snapshot: migrated,
      report: buildMigrationReport(
        'stretch',
        'nearest-neighbour index-space RGBA16F bit-pattern stretch',
        { ...snapshot, domainWorldSize: sourceWorldSize },
        migrated,
        mass,
        0,
        0,
        0,
      ),
    };
  }

  const sourceVelocity = decodeVolumeFieldTexture(snapshot.velocity);
  const sourceDye = decodeVolumeFieldTexture(snapshot.dye);
  const velocityResample = resampleTrilinearBounded(
    sourceVelocity,
    snapshot.sourceGrid,
    targetGrid,
  );
  const dyeResample = resampleTrilinearBounded(
    sourceDye,
    snapshot.sourceGrid,
    targetGrid,
  );
  const conservativeDensity = resampleScalarFiniteVolume(
    sourceDye,
    0,
    snapshot.sourceGrid,
    targetGrid,
    sourceWorldSize,
    sanitizedTargetWorldSize,
  );
  for (let voxel = 0; voxel < conservativeDensity.length; voxel += 1) {
    dyeResample.values[voxel * 4] = conservativeDensity[voxel];
  }
  const sourceMass = smokeMass(sourceDye, snapshot.sourceGrid, sourceWorldSize);
  const targetMassBefore = smokeMass(dyeResample.values, targetGrid, sanitizedTargetWorldSize);
  const sourceDensity = scalarRange(sourceDye, 0);
  const redistributionIterations = conserveDensityMass(
    dyeResample.values,
    targetGrid,
    sanitizedTargetWorldSize,
    sourceMass,
    Math.max(0, sourceDensity.maximum),
  );

  const migrated: VolumeFieldSnapshot = {
    format: 'rgba16float',
    ...(snapshot.dyeLayout ? { dyeLayout: snapshot.dyeLayout } : {}),
    sourceGrid: [...targetGrid],
    domainWorldSize: sanitizedTargetWorldSize,
    capturedAtSimulationTime: snapshot.capturedAtSimulationTime,
    velocity: encodeVolumeFieldTexture(velocityResample.values, targetGrid),
    dye: encodeVolumeFieldTexture(dyeResample.values, targetGrid),
  };
  return {
    snapshot: migrated,
    report: buildMigrationReport(
      'conservative',
      'separable finite-volume density overlap plus bounded trilinear velocity/thermals and residual mass correction',
      { ...snapshot, domainWorldSize: sourceWorldSize },
      migrated,
      targetMassBefore,
      velocityResample.clampedByChannel[0]
        + velocityResample.clampedByChannel[1]
        + velocityResample.clampedByChannel[2],
      dyeResample.clampedByChannel[1],
      redistributionIterations,
    ),
  };
}

export function resampleVolumeFieldSnapshotConservative(
  snapshot: VolumeFieldSnapshot,
  targetGrid: readonly [number, number, number],
  targetWorldSize?: readonly [number, number, number],
): { snapshot: VolumeFieldSnapshot; report: VolumeFieldMigrationReport } {
  return migrateVolumeFieldSnapshot(snapshot, targetGrid, 'conservative', { targetWorldSize });
}

export function createNearestMigrationReport(
  source: VolumeFieldSnapshot,
  target: VolumeFieldSnapshot,
  targetWorldSize?: readonly [number, number, number],
): VolumeFieldMigrationReport {
  assertVolumeFieldSnapshot(source);
  assertVolumeFieldSnapshot(target);
  const normalizedTarget: VolumeFieldSnapshot = {
    ...target,
    domainWorldSize: sanitizeWorldSize(targetWorldSize ?? target.domainWorldSize),
  };
  const mass = smokeMass(
    decodeVolumeFieldTexture(normalizedTarget.dye),
    normalizedTarget.sourceGrid,
    sanitizeWorldSize(normalizedTarget.domainWorldSize),
  );
  const sameGrid = source.sourceGrid.length === target.sourceGrid.length
    && source.sourceGrid.every((value, index) => value === target.sourceGrid[index]);
  return buildMigrationReport(
    sameGrid ? 'direct' : 'stretch',
    sameGrid
      ? 'same-grid bit-exact RGBA16F clone'
      : 'nearest-neighbour index-space RGBA16F bit-pattern stretch',
    source,
    normalizedTarget,
    mass,
    0,
    0,
    0,
  );
}

export function createResetMigrationReport(
  sourceGrid: readonly [number, number, number],
  targetGrid: readonly [number, number, number],
  sourceWorldSize: readonly [number, number, number],
  targetWorldSize: readonly [number, number, number],
): VolumeFieldMigrationReport {
  return {
    mode: 'reset',
    algorithm: 'field reset',
    sourceGrid: [...sourceGrid],
    targetGrid: [...targetGrid],
    sourceWorldSize: sanitizeWorldSize(sourceWorldSize),
    targetWorldSize: sanitizeWorldSize(targetWorldSize),
    sourceSmokeMass: 0,
    targetSmokeMassBeforeCorrection: 0,
    targetSmokeMassAfterCorrection: 0,
    relativeSmokeMassErrorBefore: 0,
    relativeSmokeMassErrorAfter: 0,
    sourceDensityMin: 0,
    sourceDensityMax: 0,
    targetDensityMin: 0,
    targetDensityMax: 0,
    sourceTemperatureMin: 0,
    sourceTemperatureMax: 0,
    targetTemperatureMin: 0,
    targetTemperatureMax: 0,
    sourceVelocityMax: 0,
    targetVelocityMax: 0,
    boundedVelocitySamples: 0,
    boundedTemperatureSamples: 0,
    densityRedistributionIterations: 0,
  };
}

export function assertVolumeFieldSnapshot(snapshot: VolumeFieldSnapshot): void {
  assertVolumeDyeLayout(snapshot.dyeLayout);
  if (snapshot.format !== 'rgba16float') {
    throw new Error(`Format de snapshot non pris en charge : ${String(snapshot.format)}.`);
  }
  assertVolumeFieldTextureSnapshot(snapshot.velocity);
  assertVolumeFieldTextureSnapshot(snapshot.dye);
  const sameGrid = snapshot.sourceGrid.length === snapshot.velocity.grid.length
    && snapshot.sourceGrid.length === snapshot.dye.grid.length
    && snapshot.sourceGrid.every((value, index) => (
      value === snapshot.velocity.grid[index]
      && value === snapshot.dye.grid[index]
    ));
  if (!sameGrid) throw new Error('Les champs vitesse et dye ne partagent pas la même grille source.');
  if (snapshot.domainWorldSize) {
    const validWorldSize = snapshot.domainWorldSize.every(
      (value) => Number.isFinite(value) && value > 0,
    );
    if (!validWorldSize) throw new Error('Dimensions monde invalides dans le snapshot volumétrique.');
  }
  if (!Number.isFinite(snapshot.capturedAtSimulationTime)
    || snapshot.capturedAtSimulationTime < 0) {
    throw new Error('Temps de simulation invalide dans le snapshot volumétrique.');
  }
}
