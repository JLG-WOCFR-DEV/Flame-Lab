/** Independent CPU reference for the look-only three-tap quadratic B-spline. */
export const FLAME_RECONSTRUCTION_METHOD = 'quadratic-bspline-flame-reconstruction-v1' as const;
export function quadraticFlameWeights(offset: number): readonly [number, number, number] {
  if (!Number.isFinite(offset) || Math.abs(offset) > 0.5) throw new RangeError('Offset must be in [-0.5,0.5]');
  return [0.5 * (0.5 - offset) ** 2, 0.75 - offset ** 2, 0.5 * (0.5 + offset) ** 2];
}
export function reconstructFlameReference(field: Float32Array, grid: readonly [number, number, number],
  uvw: readonly [number, number, number]): number {
  if (!grid.every(n => Number.isInteger(n) && n > 0) || field.length !== grid[0] * grid[1] * grid[2]
    || !uvw.every(Number.isFinite)) throw new RangeError('Invalid reconstruction field');
  const p = uvw.map((u, i) => Math.max(0, Math.min(grid[i] - 1, u * grid[i] - 0.5)));
  const center = p.map(v => Math.floor(v + 0.5));
  const weights = p.map((v, i) => quadraticFlameWeights(v - center[i]));
  let value = 0;
  for (let z = 0; z < 3; z++) for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
    const coord = [x, y, z].map((offset, axis) => Math.max(0, Math.min(grid[axis] - 1, center[axis] + offset - 1)));
    const index = coord[0] + grid[0] * (coord[1] + grid[1] * coord[2]);
    value += field[index] * weights[0][x] * weights[1][y] * weights[2][z];
  }
  return Math.max(0, Math.min(1, value));
}
