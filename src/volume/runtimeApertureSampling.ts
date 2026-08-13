/**
 * CPU mirror of the collision-aperture sampling performed by Volume3D TSL.
 *
 * The collision field usually has a coarser resolution than the fluid grid.
 * Three.js samples the RGBA8 Data3DTexture with linear filtering and
 * clamp-to-edge addressing. RGB contain the positive X/Y/Z face aperture of
 * each collision cell and A contains its fluid fraction.
 *
 * This module reconstructs the exact simulation-grid geometry used by the
 * pressure RHS, Jacobi and projection passes. It is intentionally independent
 * from Three.js so it can be tested in Node and used by user-triggered runtime
 * diagnostics after GPU readback.
 */

export interface RuntimeApertureGeometry {
  dimensions: readonly [number, number, number];
  collisionDimensions: readonly [number, number, number];
  fluidFraction: Float64Array;
  faceOpenX: Float64Array;
  faceOpenY: Float64Array;
  faceOpenZ: Float64Array;
}

const CHANNEL_COUNT = 4;

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function sanitizeDimensions(
  dimensions: readonly [number, number, number],
  label: string,
): [number, number, number] {
  if (
    dimensions.length !== 3
    || dimensions.some((value) => !Number.isInteger(value) || value <= 0 || value > 4096)
  ) {
    throw new Error(`${label} invalides.`);
  }
  const sanitized = [...dimensions] as [number, number, number];
  const count = sanitized[0] * sanitized[1] * sanitized[2];
  if (!Number.isSafeInteger(count) || count <= 0) {
    throw new Error(`${label} produisent un nombre de cellules invalide.`);
  }
  return sanitized;
}

function index3D(
  x: number,
  y: number,
  z: number,
  dimensions: readonly [number, number, number],
): number {
  return x + dimensions[0] * (y + dimensions[1] * z);
}

function faceXIndex(
  x: number,
  y: number,
  z: number,
  dimensions: readonly [number, number, number],
): number {
  return x + (dimensions[0] + 1) * (y + dimensions[1] * z);
}

function faceYIndex(
  x: number,
  y: number,
  z: number,
  dimensions: readonly [number, number, number],
): number {
  return x + dimensions[0] * (y + (dimensions[1] + 1) * z);
}

function faceZIndex(
  x: number,
  y: number,
  z: number,
  dimensions: readonly [number, number, number],
): number {
  return x + dimensions[0] * (y + dimensions[1] * z);
}

function decodeChannel(
  packed: Uint8Array,
  dimensions: readonly [number, number, number],
  x: number,
  y: number,
  z: number,
  channel: 0 | 1 | 2 | 3,
): number {
  return packed[index3D(x, y, z, dimensions) * CHANNEL_COUNT + channel] / 255;
}

/**
 * Mirrors normalized-coordinate linear sampling for a 3D texture with
 * clamp-to-edge addressing. WebGPU maps a normalized coordinate to
 * texelCoordinate = uv * size - 0.5 before interpolation.
 */
export function samplePackedRgba8Linear(
  packed: Uint8Array,
  dimensionsInput: readonly [number, number, number],
  uvwInput: readonly [number, number, number],
): readonly [number, number, number, number] {
  const dimensions = sanitizeDimensions(dimensionsInput, 'Dimensions collision');
  const expected = dimensions[0] * dimensions[1] * dimensions[2] * CHANNEL_COUNT;
  if (packed.length !== expected) {
    throw new Error(`Champ RGBA8 incohérent : ${packed.length} octets, ${expected} attendus.`);
  }

  const base = [0, 0, 0];
  const next = [0, 0, 0];
  const fraction = [0, 0, 0];
  for (let axis = 0; axis < 3; axis += 1) {
    const size = dimensions[axis];
    const uv = clamp(finite(uvwInput[axis]), 0, 1);
    const texel = uv * size - 0.5;
    const floorValue = Math.floor(texel);
    base[axis] = clamp(floorValue, 0, size - 1);
    next[axis] = clamp(floorValue + 1, 0, size - 1);
    fraction[axis] = clamp(texel - floorValue, 0, 1);
  }

  const result = [0, 0, 0, 0];
  for (let dz = 0; dz <= 1; dz += 1) {
    const z = dz === 0 ? base[2] : next[2];
    const wz = dz === 0 ? 1 - fraction[2] : fraction[2];
    for (let dy = 0; dy <= 1; dy += 1) {
      const y = dy === 0 ? base[1] : next[1];
      const wy = dy === 0 ? 1 - fraction[1] : fraction[1];
      for (let dx = 0; dx <= 1; dx += 1) {
        const x = dx === 0 ? base[0] : next[0];
        const wx = dx === 0 ? 1 - fraction[0] : fraction[0];
        const weight = wx * wy * wz;
        for (let channel = 0; channel < CHANNEL_COUNT; channel += 1) {
          result[channel] += decodeChannel(
            packed,
            dimensions,
            x,
            y,
            z,
            channel as 0 | 1 | 2 | 3,
          ) * weight;
        }
      }
    }
  }

  return result as unknown as readonly [number, number, number, number];
}

function samplePositiveFace(
  packed: Uint8Array,
  collisionDimensions: readonly [number, number, number],
  faceUVW: readonly [number, number, number],
  axis: 0 | 1 | 2,
): number {
  const axisCoordinate = faceUVW[axis];
  // VolumeFireEngine deliberately treats both outer domain faces as open.
  if (!(axisCoordinate > 0 && axisCoordinate < 1)) return 1;
  const shifted = [...faceUVW] as [number, number, number];
  shifted[axis] -= 0.5 / collisionDimensions[axis];
  return samplePackedRgba8Linear(packed, collisionDimensions, shifted)[axis];
}

/**
 * Builds the fluid fractions and shared X/Y/Z face apertures sampled at the
 * simulation grid. The result can be consumed directly by the CPU pressure
 * oracle and the CPU mirror of the one-ring RHS redistribution.
 */
export function buildRuntimeApertureGeometry(
  packedApertures: Uint8Array,
  collisionDimensionsInput: readonly [number, number, number],
  simulationDimensionsInput: readonly [number, number, number],
): RuntimeApertureGeometry {
  const collisionDimensions = sanitizeDimensions(
    collisionDimensionsInput,
    'Dimensions collision',
  );
  const dimensions = sanitizeDimensions(
    simulationDimensionsInput,
    'Dimensions simulation',
  );
  const expected = collisionDimensions[0]
    * collisionDimensions[1]
    * collisionDimensions[2]
    * CHANNEL_COUNT;
  if (packedApertures.length !== expected) {
    throw new Error(`Champ d’apertures incohérent : ${packedApertures.length} octets, ${expected} attendus.`);
  }

  const [nx, ny, nz] = dimensions;
  const fluidFraction = new Float64Array(nx * ny * nz);
  const faceOpenX = new Float64Array((nx + 1) * ny * nz);
  const faceOpenY = new Float64Array(nx * (ny + 1) * nz);
  const faceOpenZ = new Float64Array(nx * ny * (nz + 1));

  for (let z = 0; z < nz; z += 1) {
    const centerZ = (z + 0.5) / nz;
    for (let y = 0; y < ny; y += 1) {
      const centerY = (y + 0.5) / ny;
      for (let x = 0; x < nx; x += 1) {
        const centerX = (x + 0.5) / nx;
        fluidFraction[index3D(x, y, z, dimensions)] = samplePackedRgba8Linear(
          packedApertures,
          collisionDimensions,
          [centerX, centerY, centerZ],
        )[3];
      }
    }
  }

  for (let z = 0; z < nz; z += 1) {
    const centerZ = (z + 0.5) / nz;
    for (let y = 0; y < ny; y += 1) {
      const centerY = (y + 0.5) / ny;
      for (let xFace = 0; xFace <= nx; xFace += 1) {
        faceOpenX[faceXIndex(xFace, y, z, dimensions)] = samplePositiveFace(
          packedApertures,
          collisionDimensions,
          [xFace / nx, centerY, centerZ],
          0,
        );
      }
    }
  }

  for (let z = 0; z < nz; z += 1) {
    const centerZ = (z + 0.5) / nz;
    for (let yFace = 0; yFace <= ny; yFace += 1) {
      for (let x = 0; x < nx; x += 1) {
        faceOpenY[faceYIndex(x, yFace, z, dimensions)] = samplePositiveFace(
          packedApertures,
          collisionDimensions,
          [(x + 0.5) / nx, yFace / ny, centerZ],
          1,
        );
      }
    }
  }

  for (let zFace = 0; zFace <= nz; zFace += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        faceOpenZ[faceZIndex(x, y, zFace, dimensions)] = samplePositiveFace(
          packedApertures,
          collisionDimensions,
          [(x + 0.5) / nx, (y + 0.5) / ny, zFace / nz],
          2,
        );
      }
    }
  }

  return {
    dimensions,
    collisionDimensions,
    fluidFraction,
    faceOpenX,
    faceOpenY,
    faceOpenZ,
  };
}

/**
 * Pack a fluid-grid RuntimeApertureGeometry back to shared-face RGBA8 so the
 * small-cell WSR oracle can run on the same resampled field as the GPU RHS
 * diagnostic (positive X/Y/Z apertures in RGB, fluid fraction in A).
 */
export function packRuntimeGeometryToSharedFaceRgba8(
  geometry: RuntimeApertureGeometry,
): Uint8Array {
  const dimensions = sanitizeDimensions(geometry.dimensions, 'Dimensions simulation');
  const [nx, ny, nz] = dimensions;
  const count = nx * ny * nz;
  if (
    geometry.fluidFraction.length !== count
    || geometry.faceOpenX.length !== (nx + 1) * ny * nz
    || geometry.faceOpenY.length !== nx * (ny + 1) * nz
    || geometry.faceOpenZ.length !== nx * ny * (nz + 1)
  ) {
    throw new Error('Géométrie runtime incohérente pour le pack RGBA8 partagé.');
  }
  const packed = new Uint8Array(count * CHANNEL_COUNT);
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const cell = index3D(x, y, z, dimensions);
        const base = cell * CHANNEL_COUNT;
        packed[base + 0] = Math.round(clamp(geometry.faceOpenX[faceXIndex(x + 1, y, z, dimensions)], 0, 1) * 255);
        packed[base + 1] = Math.round(clamp(geometry.faceOpenY[faceYIndex(x, y + 1, z, dimensions)], 0, 1) * 255);
        packed[base + 2] = Math.round(clamp(geometry.faceOpenZ[faceZIndex(x, y, z + 1, dimensions)], 0, 1) * 255);
        packed[base + 3] = Math.round(clamp(geometry.fluidFraction[cell], 0, 1) * 255);
      }
    }
  }
  return packed;
}
