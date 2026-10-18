/** CPU f64 operator review, not WGSL compilation or CPU/GPU parity.
 * The prescribed-flow cases transport probes on the staggered U/V grids;
 * their advector is supplied separately to isolate interpolation error.
 * The shear case also exercises q === advector, as in the runtime.
 * No forces, projection, variable density, chemistry, or GPU timing here.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { artifactPath } from './artifact-path.mjs';

import { nx, ny, dx, dy, counts, grid, index, position, solid, blocked, fields, transport } from './velocity-advection-operator.mjs';

const report = {
  schema: 'flame-lab-liquid-velocity-advection-cpu-review-v1',
  scope: 'CPU f64 transport operator only; no force, pressure, chemistry, GPU parity, visual verdict or performance claim',
  arithmetic: 'JavaScript Float64Array/Number. Matches equations and discrete trust rules, not WGSL f32 rounding or mix/FMA lowering.',
  grid: { nx, ny, dx, dy },
  limits: { errorRatio: .9, fallbackAbsolute: 1e-12, constantAbsolute: 1e-12, extremaAbsolute: 1e-12 },
  provenance: {}, cases: [], checks: [], pass: false,
};
for (const name of ['src/liquids/shaders/LiquidVelocityAdvection.ts', 'src/liquids/shaders/LiquidKernels.ts',
  'scripts/liquids/reference/velocity-advection-review.mjs', 'scripts/liquids/reference/velocity-advection-operator.mjs']) {
  report.provenance[name] = createHash('sha256').update(readFileSync(new URL(`../../../${name}`, import.meta.url))).digest('hex');
}
const check = (condition, description, details = {}) => report.checks.push({ pass: Boolean(condition), description, ...details });
function errors(q, exact, roi) {
  let square = 0, exactSquare = 0, count = 0, peak = 0, exactPeak = 0;
  for (let axis = 0; axis < 2; axis++) for (let i = 0; i < counts[axis]; i++) {
    const x = i % grid(axis)[0], y = Math.floor(i / grid(axis)[0]);
    if (!roi(...position(axis, x, y))) continue;
    const a = q[axis][i], b = exact[axis][i];
    square += (a - b) ** 2; exactSquare += b * b; count++;
    peak = Math.max(peak, Math.abs(a)); exactPeak = Math.max(exactPeak, Math.abs(b));
  }
  const norm = q.reduce((s, a, axis) => s + a.reduce((t, value, i) => {
    const x = i % grid(axis)[0], y = Math.floor(i / grid(axis)[0]);
    return t + (roi(...position(axis, x, y)) ? value * value : 0);
  }, 0), 0);
  return { rms: Math.sqrt(square / count), relativeL2: Math.sqrt(square / exactSquare),
    squaredNormRatio: norm / exactSquare, peakRatio: peak / exactPeak, faces: count };
}
const interior = (x, y) => x > .3 && x < 1.7 && y > .25 && y < 1.2;
const bump = (x, y, cx, cy, sigma) => Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * sigma ** 2));
function comparison(name, { initial, exactAt, advector, dt, steps, roi = interior, coupled = false }) {
  const result = { name, dt, steps, time: dt * steps, coupled, baseline: null, corrected: null };
  for (const mode of ['semi-lagrangian-v1', 'maccormack-bounded-v1']) {
    let q = initial.map(a => new Float64Array(a));
    let totalCorrected = 0, totalFallback = 0, maxDonorViolation = 0;
    for (let step = 0; step < steps; step++) {
      const t = transport(q, dt, mode, solid, coupled ? q : advector);
      q = t.q;
      totalCorrected += t.counters.corrected; totalFallback += t.counters.fallback;
      maxDonorViolation = Math.max(maxDonorViolation, t.counters.maximumDonorViolation);
    }
    result[mode === 'semi-lagrangian-v1' ? 'baseline' : 'corrected'] = {
      ...errors(q, exactAt(dt * steps), roi), totalCorrected, totalFallback, maxDonorViolation,
    };
  }
  result.errorRatio = result.corrected.relativeL2 / result.baseline.relativeL2;
  check(result.baseline.relativeL2 > 1e-5, `${name}: nontrivial baseline error`, { actual: result.baseline.relativeL2 });
  check(result.errorRatio <= report.limits.errorRatio, `${name}: at least 10% smaller L2 error`, { actual: result.errorRatio });
  check(Math.abs(1 - result.corrected.squaredNormRatio) < Math.abs(1 - result.baseline.squaredNormRatio),
    `${name}: squared probe norm closer to exact`, { baseline: result.baseline.squaredNormRatio, corrected: result.corrected.squaredNormRatio });
  check(result.corrected.totalCorrected > 0 && result.corrected.maxDonorViolation <= 1e-12,
    `${name}: correction exercised within donor bounds`);
  report.cases.push(result);
}
try {
  const constant = fields(axis => axis === 0 ? .3 : -.2), still = fields(() => 0);
  const constantResult = transport(constant, .01, 'maccormack-bounded-v1', solid, still);
  const constantError = Math.max(...constantResult.q.flatMap((a, axis) => Array.from(a, (v, i) => Math.abs(v - constant[axis][i]))));
  check(constantError <= 1e-12, 'constant open-face field with stationary advector preserved, blocked faces zero', { actual: constantError });
  report.cases.push({ name: 'constant-stationary-advector', maximumError: constantError });

  const tx = .21, ty = .13;
  const translated = (axis, x, y, t = 0) => (axis === 0 ? 1 : -.7) * bump(x - tx * t, y - ty * t, .85, .61, .12);
  comparison('prescribed-translation', { initial: fields(translated), advector: fields(axis => axis === 0 ? tx : ty),
    exactAt: t => fields((axis, x, y) => translated(axis, x, y, t)), dt: .0125, steps: 64 });

  const omega = .9, cx = 1, cy = .75;
  const rotating = (axis, x, y, t = 0) => {
    const a = omega * t, xx = x - cx, yy = y - cy;
    const x0 = cx + Math.cos(a) * xx + Math.sin(a) * yy;
    const y0 = cy - Math.sin(a) * xx + Math.cos(a) * yy;
    return (axis === 0 ? 1 : -.7) * bump(x0, y0, 1.23, .75, .11);
  };
  comparison('prescribed-solid-body-rotation', { initial: fields(rotating),
    advector: fields((axis, x, y) => axis === 0 ? -omega * (y - cy) : omega * (x - cx)),
    exactAt: t => fields((axis, x, y) => rotating(axis, x, y, t)), dt: .00625, steps: 160,
    roi: (x, y) => Math.hypot(x - cx, y - cy) < .43 });

  const shearV = .15, shear = (axis, x, y, t = 0) => axis === 1 ? shearV
    : .08 + .12 * Math.exp(-((y - shearV * t - .58) ** 2) / (2 * .11 ** 2));
  comparison('self-advected-translating-shear', { initial: fields(shear), coupled: true,
    exactAt: t => fields((axis, x, y) => shear(axis, x, y, t)), dt: .0125, steps: 48,
    roi: (x, y) => x > .6 && x < 1.4 && y > .35 && y < 1 });

  const mask = new Uint8Array(solid);
  for (let y = 12; y < 32; y++) for (let x = 30; x < 33; x++) mask[y * nx + x] = 1;
  const boundaryQ = fields((axis, x, y) => Math.sin(9 * x + axis) * Math.cos(7 * y), mask);
  const boundaryAdv = fields(axis => axis === 0 ? .2 : .13, mask);
  const baseBoundary = transport(boundaryQ, .025, 'semi-lagrangian-v1', mask, boundaryAdv);
  const correctedBoundary = transport(boundaryQ, .025, 'maccormack-bounded-v1', mask, boundaryAdv);
  let fallbackError = 0, blockedError = 0, solidFallback = 0, topFallback = 0;
  for (let axis = 0; axis < 2; axis++) for (let i = 0; i < counts[axis]; i++) {
    const x = i % grid(axis)[0], y = Math.floor(i / grid(axis)[0]);
    if (blocked(axis, x, y, mask)) blockedError = Math.max(blockedError, Math.abs(correctedBoundary.q[axis][i]));
    else if (correctedBoundary.fallback[axis][i]) {
      fallbackError = Math.max(fallbackError, Math.abs(correctedBoundary.q[axis][i] - baseBoundary.q[axis][i]));
      if (x >= 28 && x <= 34 && y >= 11 && y <= 33) solidFallback++;
      if (y >= ny - 3) topFallback++;
    }
  }
  check(fallbackError <= 1e-12 && blockedError === 0, 'wall/top fallback matches baseline and blocked faces remain zero', { fallbackError, blockedError });
  check(solidFallback > 0 && topFallback > 0 && correctedBoundary.counters.corrected > 0,
    'wall/top fallback and interior correction are both exercised', { solidFallback, topFallback });
  report.cases.push({ name: 'solid-and-open-top', fallbackError, blockedError, solidFallback, topFallback, ...correctedBoundary.counters });

  const sharp = fields((axis, x, y) => (axis === 0 ? 1 : -1) * Number(x > .5 && x < 1.2 && y > .4 && y < 1));
  const sharpResult = transport(sharp, .04, 'maccormack-bounded-v1', solid, fields(axis => axis === 0 ? .23 : .11));
  const extrema = sharpResult.q.map(a => ({ min: Math.min(...a), max: Math.max(...a) }));
  check(extrema[0].min >= -1e-12 && extrema[0].max <= 1 + 1e-12 && extrema[1].min >= -1 - 1e-12 && extrema[1].max <= 1e-12,
    'sharp profile retains global signed extrema', { extrema });
  check(sharpResult.counters.clamped > 0 && sharpResult.counters.maximumDonorViolation <= 1e-12,
    'sharp profile exercises limiter and retains local donor bounds', { ...sharpResult.counters });
  report.cases.push({ name: 'sharp-profile-extrema', extrema, ...sharpResult.counters });

  const invalid = fields(() => .2); invalid[0][index(0, 20, 20)] = NaN;
  let nonfiniteRejected = false;
  try { transport(invalid, .01, 'maccormack-bounded-v1', solid, still); } catch { nonfiniteRejected = true; }
  check(nonfiniteRejected, 'nonfinite calculated data reject CPU operator');
} catch (error) {
  report.checks.push({ pass: false, description: 'unexpected oracle exception', error: error.stack ?? String(error) });
}
report.pass = report.checks.length >= 18 && report.checks.every(c => c.pass);
report.summary = { passed: report.checks.filter(c => c.pass).length, total: report.checks.length };
const destination = artifactPath('velocity-advection-review.json');
writeFileSync(destination, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ report: destination.pathname, pass: report.pass, ...report.summary,
  comparisons: report.cases.filter(c => 'errorRatio' in c).map(c => ({ name: c.name, errorRatio: c.errorRatio })) }, null, 2));
if (!report.pass) process.exitCode = 1;
