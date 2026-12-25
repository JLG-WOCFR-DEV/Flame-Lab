/** C215: tubes drawn along a bent line (twigs, watering can). Plain arrays, no GPU: the callers build their own geometry. */
import type { Vec3 } from '../sim/emitters.ts';

export interface Sweep {
  /** Point of the line under each vertex, and its offset from it: a caller may thin or lower a tube without rebuilding it. */
  readonly spine: number[]; readonly offset: number[]; readonly normal: number[];
  /** Distance along the line (m) and turn around it (rad). */
  readonly along: number[]; readonly around: number[];
  readonly index: number[];
}
export const emptySweep = (): Sweep => ({ spine: [], offset: [], normal: [], along: [], around: [], index: [] });

const each = (f: (axis: 0 | 1 | 2) => number): Vec3 => [f(0), f(1), f(2)];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

/**
 * Adds to `out` a closed tube along `line`. `radius(u, turn)`: distance to the line at u 0…1, for each side.
 * `flat`: thickness of the section over its width (1: round). The ends are closed by a point.
 */
export function sweep(out: Sweep, line: readonly Vec3[], radius: (u: number, turn: number) => number, sides = 7, flat = 1): void {
  const first = out.along.length, last = line.length - 1;
  let far = 0, side: Vec3 | null = null;
  const vertex = (p: Vec3, o: Vec3, n: Vec3, turn: number) => { out.spine.push(...p); out.offset.push(...o); out.normal.push(...n); out.along.push(far); out.around.push(turn); };
  const tangentAt = (i: number) => unit(sub(line[Math.min(last, i + 1)], line[Math.max(0, i - 1)]));
  for (let i = 0; i <= last; i += 1) {
    if (i) far += Math.hypot(...sub(line[i], line[i - 1]));
    const t = tangentAt(i);
    // The side follows the line without twisting.
    const from: Vec3 = side ?? (Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]), b = unit(cross(t, from)), e = unit(cross(b, t));
    side = e;
    for (let k = 0; k <= sides; k += 1) {
      const turn = k / sides * 2 * Math.PI, c = Math.cos(turn), s = Math.sin(turn), r = radius(i / last, turn);
      vertex(line[i], each((a) => (e[a] * c * flat + b[a] * s) * r), unit(each((a) => e[a] * c / flat + b[a] * s)), turn);
    }
  }
  const row = sides + 1;
  for (let i = 0; i < last; i += 1) for (let k = 0; k < sides; k += 1) { const a = first + i * row + k; out.index.push(a, a + 1, a + row, a + 1, a + row + 1, a + row); }
  for (const end of [0, last]) {
    const t = tangentAt(end), n: Vec3 = end ? t : [-t[0], -t[1], -t[2]], base = out.along.length;
    if (!end) far = 0; else far = out.along[first + last * row];
    vertex(line[end], [0, 0, 0], n, 0);
    for (let k = 0; k <= sides; k += 1) { const at = (first + end * row + k) * 3; vertex(line[end], [out.offset[at], out.offset[at + 1], out.offset[at + 2]], n, k / sides * 2 * Math.PI); }
    for (let k = 0; k < sides; k += 1) out.index.push(base, base + 1 + k + (end ? 0 : 1), base + 1 + k + (end ? 1 : 0));
  }
}

/** Smooth line through `points` (Catmull-Rom), `steps` pieces between two of them. */
export function smoothLine(points: readonly Vec3[], steps: number): Vec3[] {
  const out: Vec3[] = [], n = points.length - 1, at = (i: number) => points[Math.min(n, Math.max(0, i))];
  for (let i = 0; i < n; i += 1) for (let k = 0; k < steps; k += 1) {
    const t = k / steps, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push(each((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3)));
  }
  out.push(points[n]);
  return out;
}
