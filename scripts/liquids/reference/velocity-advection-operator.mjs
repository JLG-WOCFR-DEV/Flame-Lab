/** Pure CPU f64 mirror of the bounded MAC transport equations and trust rules.
 * No I/O, GPU dependency, forces or projection. Inputs may be Float32Array;
 * arithmetic remains JS f64 and does not promise WGSL mix/FMA rounding parity.
 */
const nx = 64, ny = 48, dx = 2 / nx, dy = 1.5 / ny;
const counts = [(nx + 1) * ny, nx * (ny + 1)];
const grid = axis => axis === 0 ? [nx + 1, ny] : [nx, ny + 1];
const index = (axis, x, y) => y * grid(axis)[0] + x;
const position = (axis, x, y) => [(x + (axis === 1 ? .5 : 0)) * dx, (y + (axis === 0 ? .5 : 0)) * dy];
const finite = value => Number.isFinite(value) && Math.abs(value) < 3.402823e38;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const solid = new Uint8Array(nx * ny);
const blocked = (axis, x, y, mask) => axis === 0
  ? x === 0 || x === nx || mask[y * nx + x - 1] || mask[y * nx + x]
  : y === 0 || mask[(y - 1) * nx + x] || (y < ny && mask[y * nx + x]);
function fields(fn, mask = solid) {
  return counts.map((count, axis) => Float64Array.from({ length: count }, (_, i) => {
    const x = i % grid(axis)[0], y = Math.floor(i / grid(axis)[0]);
    return blocked(axis, x, y, mask) ? 0 : fn(axis, ...position(axis, x, y));
  }));
}
function stencil(axis, px, py) {
  if (!finite(px) || !finite(py)) throw new Error('nonfinite trace before index conversion');
  const [w, h] = grid(axis);
  const xx = clamp(px, 0, w - 1), yy = clamp(py, 0, h - 1);
  const x0 = Math.floor(xx), y0 = Math.floor(yy);
  const x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1);
  return { x0, y0, x1, y1, tx: xx - x0, ty: yy - y0,
    ids: [index(axis, x0, y0), index(axis, x1, y0), index(axis, x0, y1), index(axis, x1, y1)] };
}
function sample(axis, values, px, py) {
  const { ids, tx, ty } = stencil(axis, px, py);
  const [a, b, c, d] = ids.map(i => values[i]);
  // Explicit bilinear interpolation; JS f64 is not WGSL f32 mix/FMA parity.
  return ((1 - tx) * a + tx * b) * (1 - ty) + ((1 - tx) * c + tx * d) * ty;
}
function bounds(axis, values, px, py, mask) {
  const [w, h] = grid(axis);
  if (!finite(px) || !finite(py) || px < 0 || py < 0 || px > w - 1 || py > h - 1) return null;
  const s = stencil(axis, px, py);
  if (s.y1 >= ny - 1 || blocked(axis, s.x0, s.y0, mask) || blocked(axis, s.x1, s.y0, mask)
    || blocked(axis, s.x0, s.y1, mask) || blocked(axis, s.x1, s.y1, mask)) return null;
  const values4 = s.ids.map(i => values[i]);
  if (!values4.every(finite)) return null;
  return { lo: Math.min(...values4), hi: Math.max(...values4), stencil: s };
}
function trace(axis, x, y, advector, dt) {
  const u = axis === 0 ? advector[0][index(0, x, y)] : sample(0, advector[0], x + .5, y - .5);
  const v = axis === 1 ? advector[1][index(1, x, y)] : sample(1, advector[1], x - .5, y + .5);
  return [x - u * dt / dx, y - v * dt / dy];
}
function transport(q, dt, mode, mask = solid, advector = q) {
  const forward = counts.map(n => new Float64Array(n));
  const reverse = counts.map(n => new Float64Array(n));
  const output = counts.map(n => new Float64Array(n));
  const counters = { corrected: 0, fallback: 0, clamped: 0, maximumDonorViolation: 0 };
  const forwardTrusted = (axis, x, y) => {
    if (blocked(axis, x, y, mask)) return false;
    const crossed = axis === 0 ? bounds(1, advector[1], x - .5, y + .5, mask)
      : bounds(0, advector[0], x + .5, y - .5, mask);
    if (!crossed) return false;
    const [px, py] = trace(axis, x, y, advector, dt);
    return Boolean(bounds(axis, q[axis], px, py, mask));
  };
  const reverseTrusted = (axis, px, py) => {
    const b = bounds(axis, forward[axis], px, py, mask);
    if (!b) return false;
    const s = b.stencil;
    return [[s.x0, s.y0], [s.x1, s.y0], [s.x0, s.y1], [s.x1, s.y1]]
      .every(([x, y]) => forwardTrusted(axis, x, y));
  };
  for (let axis = 0; axis < 2; axis++) for (let i = 0; i < counts[axis]; i++) {
    const x = i % grid(axis)[0], y = Math.floor(i / grid(axis)[0]);
    if (blocked(axis, x, y, mask)) continue;
    const p = trace(axis, x, y, advector, dt);
    const f = sample(axis, q[axis], ...p);
    if (!finite(f)) throw new Error('nonfinite forward');
    forward[axis][i] = f;
  }
  if (mode === 'semi-lagrangian-v1') return { q: forward, forward, reverse: null, counters };
  if (mode !== 'maccormack-bounded-v1') throw new Error('unknown mode');
  const reverseTrust = counts.map(n => new Uint8Array(n)); // CPU diagnostics only, not GPU scratch.
  for (let axis = 0; axis < 2; axis++) for (let i = 0; i < counts[axis]; i++) {
    const x = i % grid(axis)[0], y = Math.floor(i / grid(axis)[0]);
    reverse[axis][i] = q[axis][i];
    if (blocked(axis, x, y, mask)) continue;
    const p = trace(axis, x, y, advector, -dt);
    if (!p.every(finite)) throw new Error('nonfinite reverse trace');
    if (!reverseTrusted(axis, ...p)) continue;
    const r = sample(axis, forward[axis], ...p);
    if (!finite(r)) throw new Error('nonfinite reverse');
    reverse[axis][i] = r;
    reverseTrust[axis][i] = 1;
  }
  const fallback = counts.map(n => new Uint8Array(n));
  for (let axis = 0; axis < 2; axis++) for (let i = 0; i < counts[axis]; i++) {
    const x = i % grid(axis)[0], y = Math.floor(i / grid(axis)[0]);
    if (blocked(axis, x, y, mask)) continue;
    const original = q[axis][i], f = forward[axis][i], r = reverse[axis][i];
    if (![original, f, r].every(finite)) throw new Error('nonfinite correction inputs');
    let value = f;
    const trusted = forwardTrusted(axis, x, y);
    if (trusted) {
      const p = trace(axis, x, y, advector, dt);
      const b = bounds(axis, q[axis], ...p, mask);
      const candidate = f + .5 * (original - r);
      if (!finite(candidate)) throw new Error('nonfinite correction');
      value = clamp(candidate, b.lo, b.hi);
      counters.clamped += Number(value !== candidate);
      counters.maximumDonorViolation = Math.max(counters.maximumDonorViolation, b.lo - value, value - b.hi);
    }
    const isFallback = !trusted || !reverseTrust[axis][i];
    fallback[axis][i] = Number(isFallback);
    counters[isFallback ? 'fallback' : 'corrected']++;
    output[axis][i] = value;
  }
  return { q: output, forward, reverse, counters, fallback };
}

export { nx, ny, dx, dy, counts, grid, index, position, finite, clamp, solid, blocked, fields, stencil, sample, bounds, trace, transport };
