/** Rodrigues rotation: a visual forcing, no speed gain and no pressure solve. */
export const FLAME_SHREDDING_METHOD = 'flame-gradient-speed-preserving-rotation-v1' as const;
export type FlameVector = readonly [number, number, number];

export function rotateFlameVelocity(velocity: FlameVector, gradient: FlameVector, flame: number, strengthPerSecond: number, deltaSeconds: number): [number, number, number] {
  const clean = (v: number) => Number.isFinite(v) ? v : 0;
  const v = velocity.map(clean), g = gradient.map(clean);
  const norm = Math.hypot(...g);
  const mask = Math.min(1, Math.max(0, clean(flame)));
  const angle = Math.max(0, clean(strengthPerSecond)) * mask * Math.min(1 / 30, Math.max(0, clean(deltaSeconds)));
  if (norm < 1e-8 || angle === 0) return [v[0], v[1], v[2]];
  const a = g.map(value => value / norm), c = Math.cos(angle), s = Math.sin(angle);
  const dot = a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
  const cross = [a[1] * v[2] - a[2] * v[1], a[2] * v[0] - a[0] * v[2], a[0] * v[1] - a[1] * v[0]];
  return [0, 1, 2].map(i => v[i] * c + cross[i] * s + a[i] * dot * (1 - c)) as [number, number, number];
}
