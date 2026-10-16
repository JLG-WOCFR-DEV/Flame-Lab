/** CPU f32 arithmetic mirror. Does not compile or execute any GPU shader. */
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { clipPolygon, polygonArea } from './numerics.mjs';
import { artifactPath } from './artifact-path.mjs';
const f = Math.fround;
function differenceSquares(c, a, b) {
  const pp = v => f(Math.max(v, 0));
  const p = pp(c), pa = pp(f(c - a)), pb = pp(f(c - b)), pab = pp(f(f(c - a) - b));
  return Math.max(0, Math.min(1, f(f(f(f(f(p * p) - f(pa * pa)) - f(pb * pb)) + f(pab * pab)) / f(f(2 * a) * b))));
}
function piecewise(c, a, b) {
  if (a < b) [a, b] = [b, a];
  if (c <= 0) return 0; if (c >= f(a + b)) return 1;
  if (b <= Math.max(f(a * 1e-6), 1e-12)) return Math.max(0, Math.min(1, f(f(c - f(b / 2)) / a)));
  if (c < b) return f(f(c * c) / f(f(2 * a) * b));
  if (c <= a) return f(f(c - f(b / 2)) / a);
  const distance = f(f(a + b) - c);
  return f(1 - f(f(distance * distance) / f(f(2 * a) * b)));
}
const cases = [];
for (const ratio of [1, 0.1, 0.001, 1e-5, 1e-7, 1e-9]) for (const plane of [0.1, 0.5, 0.9]) {
  const a = f(1), b = f(ratio), c = f(plane);
  const exact = polygonArea(clipPolygon([[0, 0], [1, 0], [1, 1], [0, 1]], a, b, c));
  const old = differenceSquares(c, a, b), stable = piecewise(c, a, b);
  cases.push({ a, b, c, exact, differenceSquares: old, piecewise: stable,
    oldError: Math.abs(old - exact), piecewiseError: Math.abs(stable - exact) });
}
const result = { description: 'CPU Math.fround mirror; no GPU execution', cases,
  maximumOldError: Math.max(...cases.map(c => c.oldError)),
  maximumPiecewiseError: Math.max(...cases.map(c => c.piecewiseError)) };
assert.ok(result.maximumPiecewiseError < 1e-6);
assert.ok(result.maximumOldError > 0.01);
const strips = [];
for (const width of [1e-5, 0.001, 0.01, 0.45]) for (const ny of [1, 0.001, 1e-7, 1e-9]) {
  const a = f(width), b = f(ny), c = f(0.37 * (a + b));
  const exact = polygonArea(clipPolygon([[0, 0], [1, 0], [1, 1], [0, 1]], a, b, c)) * width;
  const gpu = f(piecewise(c, a, b) * f(width));
  strips.push({ width, ny, c, exact, gpu, absoluteError: Math.abs(exact - gpu) });
}
result.strips = strips;
result.maximumStripError = Math.max(...strips.map(s => s.absoluteError));
assert.ok(result.maximumStripError < 1e-6);
await writeFile(artifactPath('gpu-geometry-f32-review.json'), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
