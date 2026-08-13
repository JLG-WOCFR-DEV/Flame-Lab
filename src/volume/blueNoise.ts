/**
 * CPU blue-noise tile for ray-start dither (VolumeNodeMaterial.offsetNode).
 * Best-candidate point set → distance field → rank normalization.
 * Better low-sample look than pure IGN (STBN / Heitz practice).
 */

import * as THREE from 'three/webgpu';

const DEFAULT_SIZE = 64;

function toroidalDistance2(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  size: number,
): number {
  let dx = Math.abs(x0 - x1);
  let dy = Math.abs(y0 - y1);
  if (dx > size * 0.5) dx = size - dx;
  if (dy > size * 0.5) dy = size - dy;
  return dx * dx + dy * dy;
}

/** Generate a ranked blue-noise field in [0, 1] (row-major, size²). */
export function generateBlueNoiseField(size = DEFAULT_SIZE, seed = 0x9e3779b9): Float32Array {
  const n = size * size;
  const field = new Float32Array(n);
  let state = seed >>> 0;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };

  // Best-candidate Poisson-ish points (~12% of pixels).
  const pointCount = Math.max(8, Math.floor(n * 0.12));
  const candidatesPerPoint = 28;
  const points: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < pointCount; i += 1) {
    let bestX = 0;
    let bestY = 0;
    let bestScore = -1;
    for (let c = 0; c < candidatesPerPoint; c += 1) {
      const x = next() * size;
      const y = next() * size;
      let minD2 = Infinity;
      for (let p = 0; p < points.length; p += 1) {
        const d2 = toroidalDistance2(x, y, points[p].x, points[p].y, size);
        if (d2 < minD2) minD2 = d2;
      }
      if (points.length === 0) minD2 = 1;
      if (minD2 > bestScore) {
        bestScore = minD2;
        bestX = x;
        bestY = y;
      }
    }
    points.push({ x: bestX, y: bestY });
  }

  // Distance-to-nearest-point field + tiny hash jitter.
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = y * size + x;
      let minD2 = Infinity;
      for (let p = 0; p < points.length; p += 1) {
        const d2 = toroidalDistance2(x + 0.5, y + 0.5, points[p].x, points[p].y, size);
        if (d2 < minD2) minD2 = d2;
      }
      const jitter = ((Math.imul(index + 1, seed) >>> 0) % 997) / 997;
      field[index] = Math.sqrt(minD2) + jitter * 0.08;
    }
  }

  // Rank-normalize → flat histogram in [0,1] (critical for unbiased ray offset).
  const ranked = Array.from(field, (value, index) => ({ value, index }));
  ranked.sort((a, b) => a.value - b.value || a.index - b.index);
  for (let rank = 0; rank < n; rank += 1) {
    field[ranked[rank].index] = (rank + 0.5) / n;
  }
  return field;
}

/** Three.js texture: R channel blue-noise, nearest, repeat. */
export function createBlueNoiseTexture(size = DEFAULT_SIZE): THREE.DataTexture {
  const field = generateBlueNoiseField(size);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < field.length; i += 1) {
    const v = Math.max(0, Math.min(255, Math.round(field[i] * 255)));
    const o = i * 4;
    data[o] = v;
    data[o + 1] = v;
    data[o + 2] = v;
    data[o + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  texture.name = 'FlameLabBlueNoise64';
  return texture;
}

export const BLUE_NOISE_TILE_SIZE = DEFAULT_SIZE;
