/** Original variable-density MAC pressure oracle, liquid-only or full mixture.
 * Cell-centred unknowns, SI velocities, fixed atmospheric pressure at the face
 * between active liquid and air. This face-aligned surface is an approximation
 * for partially filled cells; geometric theta reconstruction is NOT implemented.
 * No external numerical implementation copied.
 */
export function projectLiquid({ width, height, dx, dy, dt, water, fuel, solid,
  u, v, waterDensity = 1000, fuelDensity = 750, tolerance = 1e-10, maxIterations = 1024,
  mode = 'liquid', airDensity = 1.2, sealedGauge = 'reject' }) {
  const count = width * height;
  if (!['liquid', 'mixture'].includes(mode) || !['reject', 'pin'].includes(sealedGauge)
    || !Number.isFinite(airDensity) || airDensity <= 0) throw new RangeError('pressure mode');
  if (![dx, dy, dt, waterDensity, fuelDensity, tolerance].every(x => Number.isFinite(x) && x > 0))
    throw new RangeError('pressure parameters');
  if (water.length !== count || fuel.length !== count || solid.length !== count
    || u.length !== (width + 1) * height || v.length !== width * (height + 1)) throw new RangeError('pressure grid');
  const active = new Uint8Array(count), rho = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const alpha = water[i] + fuel[i];
    if (water[i] < 0 || fuel[i] < 0 || alpha > 1 + 1e-12 || !Number.isFinite(alpha)) throw new RangeError('pressure fractions');
    active[i] = !solid[i] && (mode === 'mixture' || alpha > 1e-6) ? 1 : 0;
    rho[i] = mode === 'mixture' ? water[i] * waterDensity + fuel[i] * fuelDensity + (1 - alpha) * airDensity
      : alpha > 0 ? (water[i] * waterDensity + fuel[i] * fuelDensity) / alpha : 0;
  }
  const outU = new Float64Array(u), outV = new Float64Array(v);
  const diagonal = new Float64Array(count), edges = [], dirichlet = new Uint8Array(count);
  const cell = (x, y) => {
    if (x < 0 || x >= width || y < 0) return -2; // solid outside sides and bottom
    if (y >= height) return -1; // open atmospheric top
    const i = y * width + x;
    return solid[i] ? -2 : active[i] ? i : -1;
  };
  function edge(a, b, h, velocity, faceIndex) {
    if (a === -2 || b === -2) { velocity[faceIndex] = 0; return; }
    if (a === -1 && b === -1) return;
    // Arithmetic face density gives a symmetric coefficient and balanced
    // piecewise hydrostatics for face-aligned water/fuel layers.
    const beta = a >= 0 && b >= 0 ? 2 / (rho[a] + rho[b]) : 1 / rho[a >= 0 ? a : b];
    const theta = a < 0 || b < 0 ? 0.5 : 1;
    const gradientCoefficient = beta / (theta * h);
    const coefficient = gradientCoefficient / h;
    if (a >= 0) { diagonal[a] += coefficient; if (b < 0) dirichlet[a] = 1; }
    if (b >= 0) { diagonal[b] += coefficient; if (a < 0) dirichlet[b] = 1; }
    edges.push({ a, b, coefficient, gradientCoefficient, velocity, faceIndex });
  }
  for (let y = 0; y < height; y++) for (let x = 0; x <= width; x++)
    edge(cell(x - 1, y), cell(x, y), dx, outU, y * (width + 1) + x);
  for (let y = 0; y <= height; y++) for (let x = 0; x < width; x++)
    edge(cell(x, y - 1), cell(x, y), dy, outV, y * width + x);
  // Explicitly reject a sealed component. Adding a gauge is a distinct change;
  // this oracle does not silently regularise a singular Poisson system.
  const connected = new Uint8Array(count), stack = [];
  for (let i = 0; i < count; i++) if (dirichlet[i]) { connected[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(), x = i % width, y = Math.floor(i / width);
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      const j = cell(nx, ny);
      if (j >= 0 && !connected[j]) { connected[j] = 1; stack.push(j); }
    }
  }
  const pinned = new Uint8Array(count), sealedComponents = [];
  for (let i = 0; i < count; i++) if (active[i] && !connected[i]) {
    if (sealedGauge !== 'pin') throw new Error('sealed liquid component needs explicit pressure gauge');
    const members = [], todo = [i]; connected[i] = 1; pinned[i] = 1;
    while (todo.length) {
      const j = todo.pop(), x = j % width, y = Math.floor(j / width); members.push(j);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const k = cell(nx, ny);
        if (k >= 0 && !connected[k]) { connected[k] = 1; todo.push(k); }
      }
    }
    sealedComponents.push(members);
  }
  const solveActive = active.map((a, i) => a && !pinned[i] ? 1 : 0);
  const apply = values => {
    const result = new Float64Array(count);
    for (const { a, b, coefficient } of edges) {
      const difference = coefficient * ((a >= 0 && !pinned[a] ? values[a] : 0) - (b >= 0 && !pinned[b] ? values[b] : 0));
      if (a >= 0 && !pinned[a]) result[a] += difference;
      if (b >= 0 && !pinned[b]) result[b] -= difference;
    }
    return result;
  };
  const divergence = () => {
    const result = new Float64Array(count);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (active[i]) result[i] = (outU[y * (width + 1) + x + 1] - outU[y * (width + 1) + x]) / dx
        + (outV[(y + 1) * width + x] - outV[y * width + x]) / dy;
    }
    return result;
  };
  const dot = (a, b) => a.reduce((s, value, i) => s + value * b[i], 0);
  const rhs = divergence().map(d => -d / dt), pressure = new Float64Array(count);
  let compatibilityCorrection = 0;
  for (const component of sealedComponents) {
    const mean = component.reduce((s, i) => s + rhs[i], 0) / component.length;
    const scale = component.reduce((s, i) => s + Math.abs(rhs[i]), 0) / component.length;
    if (Math.abs(mean) > 1e-10 * Math.max(1, scale)) throw new Error('sealed component has incompatible volume source');
    compatibilityCorrection = Math.max(compatibilityCorrection, Math.abs(mean));
    for (const i of component) rhs[i] = pinned[i] ? 0 : rhs[i] - mean;
  }
  const residual = new Float64Array(rhs), z = residual.map((r, i) => solveActive[i] ? r / diagonal[i] : 0);
  const direction = new Float64Array(z);
  let rz = dot(residual, z), iterations = 0;
  const initialNorm = Math.sqrt(dot(rhs, rhs)), target = tolerance * Math.max(initialNorm, 1);
  let residualNorm = initialNorm;
  for (; residualNorm > target && iterations < maxIterations; iterations++) {
    const Ad = apply(direction), dAd = dot(direction, Ad);
    if (!(dAd > 0) || !Number.isFinite(dAd)) throw new Error('pressure matrix/CG breakdown');
    const step = rz / dAd;
    for (let i = 0; i < count; i++) {
      pressure[i] += step * direction[i]; residual[i] -= step * Ad[i];
      z[i] = solveActive[i] ? residual[i] / diagonal[i] : 0;
    }
    const nextRz = dot(residual, z), beta = nextRz / rz;
    for (let i = 0; i < count; i++) direction[i] = z[i] + beta * direction[i];
    rz = nextRz; residualNorm = Math.sqrt(dot(residual, residual));
  }
  if (residualNorm > target) throw new Error(`pressure convergence failed: ${residualNorm} > ${target}`);
  for (const { a, b, gradientCoefficient, velocity, faceIndex } of edges)
    velocity[faceIndex] -= dt * gradientCoefficient * ((b >= 0 ? pressure[b] : 0) - (a >= 0 ? pressure[a] : 0));
  const after = divergence();
  return { u: outU, v: outV, pressure, iterations, residualNorm,
    sealedComponents: sealedComponents.length, compatibilityCorrection,
    relativeResidual: initialNorm > 0 ? residualNorm / initialNorm : 0,
    maxLiquidDivergence: after.reduce((m, d) => Math.max(m, Math.abs(d)), 0) };
}
