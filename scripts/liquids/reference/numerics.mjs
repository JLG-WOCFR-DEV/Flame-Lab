/** Original CPU reference kernels, Flame Lab A1, 2026-09-25.
 * SI units throughout. No external implementation copied. CPU double precision.
 * This is an oracle package, not a production liquid solver.
 */
export const CONTRACT = Object.freeze({
  version: 'planar-liquid-mass-energy-v1', depth: 0.1,
  cfl: 0.45, maxDt: 1 / 120, maxCommands: 32,
  waterDensity: 1000, fuelDensity: 750,
  waterCp: 4180, fuelCp: 2200,
  waterLatent: 2.26e6, fuelLatent: 3e5,
  oxygenPerFuel: 3, heatPerFuel: 3e7,
  referenceTemperature: 293.15,
});
const finite = (x, label) => {
  if (!Number.isFinite(x)) throw new RangeError(`${label} must be finite`);
  return x;
};
const positive = (x, label) => {
  finite(x, label);
  if (x <= 0) throw new RangeError(`${label} must be positive`);
  return x;
};
const nonnegative = (x, label) => {
  finite(x, label);
  if (x < 0) throw new RangeError(`${label} must be nonnegative`);
  return x;
};
export const sum = a => a.reduce((x, y) => x + y, 0);

/** A single effective dt, selected before ALL physics, including injection.
 * rates is max(|u|/dx + |v|/dy); accelerationRate includes gravity, buoyancy,
 * and a conservative bound on source acceleration. No positive dt floor.
 */
export function effectiveStep({ requested, rates, accelerationRate = 0,
  diffusivityRate = 0, cfl = CONTRACT.cfl, maxDt = CONTRACT.maxDt }) {
  nonnegative(requested, 'requested'); nonnegative(rates, 'rates');
  nonnegative(accelerationRate, 'accelerationRate');
  nonnegative(diffusivityRate, 'diffusivityRate');
  positive(cfl, 'cfl'); positive(maxDt, 'maxDt');
  const waveDt = accelerationRate > 0
    ? 2 * cfl / (rates + Math.sqrt(rates * rates + 4 * accelerationRate * cfl))
    : rates > 0 ? cfl / rates : Infinity;
  return Math.min(requested, maxDt, waveDt,
    diffusivityRate > 0 ? 0.45 / diffusivityRate : Infinity);
}

export function createInventory(cellCount) {
  if (!Number.isInteger(cellCount) || cellCount < 1) throw new RangeError('cellCount');
  return { water: new Float64Array(cellCount), fuel: new Float64Array(cellCount),
    injected: { water: 0, fuel: 0 }, rejected: { water: 0, fuel: 0 } };
}

/** Fractions are volumes/cellVolume. Saturated cells reject the unplaced input;
 * rejected volume is recorded, never counted as injected. A held tool specifies
 * L/s once; pointer event frequency never multiplies its rate.
 */
export function inject(inventory, { material, indices, litresPerSecond, dt,
  cellVolume, solid = new Uint8Array(inventory.water.length) }) {
  if (!['water', 'fuel'].includes(material)) throw new RangeError('material');
  positive(cellVolume, 'cellVolume'); nonnegative(litresPerSecond, 'rate');
  nonnegative(dt, 'dt');
  const cells = [...new Set(indices)];
  for (const i of cells) if (!Number.isInteger(i) || i < 0 || i >= solid.length
    || i >= inventory.water.length) throw new RangeError('index');
  const requested = litresPerSecond * 1e-3 * dt;
  const capacities = cells.map(i => solid[i] ? 0 : Math.max(0,
    1 - inventory.water[i] - inventory.fuel[i]) * cellVolume);
  const capacity = sum(capacities);
  const accepted = Math.min(requested, capacity);
  if (capacity > 0) for (let n = 0; n < cells.length; n++) {
    inventory[material][cells[n]] += accepted * capacities[n] / capacity / cellVolume;
  }
  inventory.injected[material] += accepted;
  inventory.rejected[material] += requested - accepted;
  return { requested, accepted, rejected: requested - accepted };
}

/** Polygon/half-plane clipping. PLIC interface n.x*x+n.y*y <= alpha. */
export function clipPolygon(polygon, nx, ny, alpha) {
  if (polygon.length === 0) return [];
  const output = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = nx * a[0] + ny * a[1] - alpha;
    const db = nx * b[0] + ny * b[1] - alpha;
    if (da <= 0) output.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      output.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return output;
}
export function polygonArea(polygon) {
  let area = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(area) * 0.5;
}
export function plicPolygon(fraction, nx, ny) {
  if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) throw new RangeError('fraction');
  finite(nx, 'nx'); finite(ny, 'ny');
  const square = [[0, 0], [1, 0], [1, 1], [0, 1]];
  if (fraction === 0) return [];
  if (fraction === 1) return square;
  if (Math.hypot(nx, ny) < 1e-12) { nx = 0; ny = 1; }
  const vertices = square.map(([x, y]) => x * nx + y * ny);
  let lo = Math.min(...vertices), hi = Math.max(...vertices);
  for (let k = 0; k < 48; k++) {
    const mid = (lo + hi) / 2;
    if (polygonArea(clipPolygon(square, nx, ny, mid)) < fraction) lo = mid;
    else hi = mid;
  }
  return clipPolygon(square, nx, ny, (lo + hi) / 2);
}

/** Geometric volume in the outflow strip of a unit cell. */
export function plicFlux(fraction, nx, ny, courant, axis = 0) {
  finite(courant, 'courant');
  if (Math.abs(courant) > 1 || (axis !== 0 && axis !== 1)) throw new RangeError('flux');
  if (courant === 0 || fraction === 0) return 0;
  const direction = Math.sign(courant), width = Math.abs(courant);
  const normal = direction > 0 ? -1 : 1;
  const plane = direction > 0 ? -(1 - width) : width;
  return direction * polygonArea(clipPolygon(plicPolygon(fraction, nx, ny),
    axis === 0 ? normal : 0, axis === 1 ? normal : 0, plane));
}

/** Translation oracle: periodic x, prescribed constant velocity per row;
 * solid rows form impermeable channel walls. No pressure/gravity integration.
 * Supports simultaneous materials using identical face volume and donor ratios.
 * Internal material interface is diffuse: this is NOT two-interface PLIC.
 */
export function advectRows(inventory, width, height, courant, solidRows = []) {
  if (width * height !== inventory.water.length || Math.abs(courant) > 0.45)
    throw new RangeError('advection dimensions/CFL');
  const blocked = new Set(solidRows), old = inventory;
  const next = { water: new Float64Array(old.water), fuel: new Float64Array(old.fuel) };
  const amounts = Array.from({ length: width }, () => [0, 0]);
  for (let y = 0; y < height; y++) {
    if (blocked.has(y)) continue;
    const at = x => y * width + (x + width) % width;
    const total = x => old.water[at(x)] + old.fuel[at(x)];
    for (let x = 0; x < width; x++) {
      const donorX = courant >= 0 ? x : (x + 1) % width;
      const i = at(donorX), c = total(donorX);
      // Negative gradient points towards the liquid half-plane's outward normal.
      const nx = total(donorX - 1) - total(donorX + 1);
      const flux = plicFlux(c, Math.abs(nx) > 1e-12 ? nx : 0, Math.abs(nx) > 1e-12 ? 0 : 1, courant);
      amounts[x] = c > 0 ? [flux * old.water[i] / c, flux * old.fuel[i] / c] : [0, 0];
    }
    for (let x = 0; x < width; x++) {
      const i = at(x), left = amounts[(x + width - 1) % width], right = amounts[x];
      next.water[i] += left[0] - right[0]; next.fuel[i] += left[1] - right[1];
      const c = next.water[i] + next.fuel[i];
      if (c < -1e-11 || c > 1 + 1e-11 || next.water[i] < -1e-11 || next.fuel[i] < -1e-11)
        throw new Error('VOF bound failure; do not repair by clamping');
      // Do not clamp: even floating point roundoff remains in the mass ledger.
    }
  }
  inventory.water = next.water; inventory.fuel = next.fuel;
}

/** General 2D conservative low-order VOF transport. Face values are dimensionless
 * signed volume flux / cellVolume (u*dt/dx and v*dt/dy). Each face is evaluated
 * once. It requires a discretely divergence-free MAC field for alpha<=1 and
 * sum of outgoing Courant numbers <=1 for positivity. Neither failure is
 * hidden by a posteriori fraction clipping. Open-boundary liquid is counted.
 */
export function transportVof(inventory, width, height, fx, fy, solid = new Uint8Array(width * height), order = 'donor') {
  if (!['donor', 'bounded-face-correction', 'bounded-plic'].includes(order)) throw new RangeError('transport order');
  const count = width * height;
  if (inventory.water.length !== count || inventory.fuel.length !== count || solid.length !== count
    || fx.length !== (width + 1) * height || fy.length !== width * (height + 1)) throw new RangeError('grid');
  const nextW = new Float64Array(inventory.water), nextF = new Float64Array(inventory.fuel);
  const outgoing = new Float64Array(count), divergence = new Float64Array(count);
  const corrections = [];
  const useCorrection = order === 'bounded-face-correction' || order === 'bounded-plic';
  const normalX = new Float64Array(count), normalY = new Float64Array(count);
  if (order === 'bounded-plic') for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    const total = (xx, yy) => {
      if (xx < 0 || xx >= width || yy < 0 || yy >= height || solid[yy * width + xx])
        return inventory.water[i] + inventory.fuel[i];
      return inventory.water[yy * width + xx] + inventory.fuel[yy * width + xx];
    };
    normalX[i] = total(x - 1, y) - total(x + 1, y);
    normalY[i] = total(x, y - 1) - total(x, y + 1);
  }
  let waterOut = 0, fuelOut = 0;
  const face = (a, b, flux, axis) => {
    finite(flux, 'face flux');
    if ((a >= 0 && solid[a]) || (b >= 0 && solid[b])) {
      if (Math.abs(flux) > 1e-14) throw new Error('nonzero solid face');
      return;
    }
    if (a >= 0) divergence[a] += flux;
    if (b >= 0) divergence[b] -= flux;
    const donor = flux >= 0 ? a : b;
    if (donor >= 0) outgoing[donor] += Math.abs(flux);
    const w = donor >= 0 ? flux * inventory.water[donor] : 0;
    const f = donor >= 0 ? flux * inventory.fuel[donor] : 0;
    if (useCorrection) {
      const high = field => {
        if (a < 0 || b < 0) return donor >= 0 ? flux * field[donor] : 0;
        if (order === 'bounded-plic' && donor >= 0) {
          const total = inventory.water[donor] + inventory.fuel[donor];
          if (total <= 0 || Math.hypot(normalX[donor], normalY[donor]) < 1e-10) return flux * field[donor];
          // Geometry tolerates roundoff at full cells without changing stored mass.
          const volume = plicFlux(Math.min(1, total), normalX[donor], normalY[donor], flux, axis);
          return volume * field[donor] / total;
        }
        const left = a >= 0 ? field[a] : 0, right = b >= 0 ? field[b] : 0;
        return flux * (0.5 * (left + right) - 0.5 * flux * (right - left));
      };
      corrections.push({ a, b, values: [high(inventory.water) - w, high(inventory.fuel) - f] });
    }
    if (a >= 0) { nextW[a] -= w; nextF[a] -= f; }
    else { waterOut -= w; fuelOut -= f; }
    if (b >= 0) { nextW[b] += w; nextF[b] += f; }
    else { waterOut += w; fuelOut += f; }
  };
  for (let y = 0; y < height; y++) for (let x = 0; x <= width; x++)
    face(x > 0 ? y * width + x - 1 : -1, x < width ? y * width + x : -1, fx[y * (width + 1) + x], 0);
  for (let y = 0; y <= height; y++) for (let x = 0; x < width; x++)
    face(y > 0 ? (y - 1) * width + x : -1, y < height ? y * width + x : -1, fy[y * width + x], 1);
  for (let i = 0; i < count; i++) {
    if (outgoing[i] > 1 + 1e-12) throw new Error('CFL outflow failure');
    if (Math.abs(divergence[i]) > 1e-10) throw new Error('projection divergence failure');
    if (nextW[i] < -1e-12 || nextF[i] < -1e-12 || nextW[i] + nextF[i] > 1 + 1e-12)
      throw new Error('VOF fraction failure');
  }
  let correctedFaces = 0, limitedFaces = 0, correctionL1 = 0;
  if (useCorrection) {
    const positive = new Float64Array(count * 3), negative = new Float64Array(count * 3);
    for (const correction of corrections) {
      const { a, b, values } = correction;
      values.push(-values[0] - values[1]); // Air completes the partition exactly.
      for (let k = 0; k < 3; k++) {
        const d = values[k];
        if (a >= 0) { positive[a * 3 + k] += Math.max(0, -d); negative[a * 3 + k] += Math.max(0, d); }
        if (b >= 0) { positive[b * 3 + k] += Math.max(0, d); negative[b * 3 + k] += Math.max(0, -d); }
      }
    }
    const plus = new Float64Array(count * 3), minus = new Float64Array(count * 3);
    for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) {
      const value = k === 0 ? nextW[i] : k === 1 ? nextF[i] : 1 - nextW[i] - nextF[i];
      plus[i * 3 + k] = positive[i * 3 + k] > 0 ? Math.min(1, Math.max(0, 1 - value) / positive[i * 3 + k]) : 1;
      minus[i * 3 + k] = negative[i * 3 + k] > 0 ? Math.min(1, Math.max(0, value) / negative[i * 3 + k]) : 1;
    }
    for (const { a, b, values } of corrections) {
      let scale = 1;
      for (let k = 0; k < 3; k++) {
        if (a >= 0) scale = Math.min(scale, values[k] > 0 ? minus[a * 3 + k] : plus[a * 3 + k]);
        if (b >= 0) scale = Math.min(scale, values[k] > 0 ? plus[b * 3 + k] : minus[b * 3 + k]);
      }
      // Reserve roundoff headroom in the FACE correction, never in cell masses.
      // This leaves a small amount of low-order diffusion and avoids cancelling
      // a cell down to a negative sub-ulp residue when several faces update it.
      const capacityLimited = scale < 1;
      scale *= 1 - 64 * Number.EPSILON;
      const dw = scale * values[0], df = scale * values[1];
      if (values[0] !== 0 || values[1] !== 0) { correctedFaces++; if (capacityLimited) limitedFaces++; }
      correctionL1 += Math.abs(dw) + Math.abs(df);
      if (a >= 0) { nextW[a] -= dw; nextF[a] -= df; }
      else { waterOut -= dw; fuelOut -= df; }
      if (b >= 0) { nextW[b] += dw; nextF[b] += df; }
      else { waterOut += dw; fuelOut += df; }
    }
    for (let i = 0; i < count; i++) if (nextW[i] < -1e-12 || nextF[i] < -1e-12 || nextW[i] + nextF[i] > 1 + 1e-12)
      throw new Error('bounded face correction failure');
  }
  inventory.water = nextW; inventory.fuel = nextF;
  return { waterOut, fuelOut, maxOutgoingCfl: Math.max(...outgoing),
    correctedFaces, limitedFaces, correctionL1,
    maxDivergenceDt: Math.max(...divergence.map(Math.abs)) };
}

/** Minimal PIC/FLIP transfer oracle. Mass is stored on particles. Cell-centred
 * linear scatter/gather is sufficient to measure transfer dissipation, but is
 * NOT the staggered pressure solve required for a production MAC liquid.
 */
export function transferPicFlip(particles, width, gridDelta, flipFraction = 0.95) {
  if (flipFraction < 0 || flipFraction > 1) throw new RangeError('flipFraction');
  const mass = new Float64Array(width), momentum = new Float64Array(width);
  const stencil = x => {
    const s = ((x - 0.5) % width + width) % width, left = Math.floor(s), f = s - left;
    return [[left, 1 - f], [(left + 1) % width, f]];
  };
  for (const p of particles) for (const [i, w] of stencil(p.x)) {
    mass[i] += w * p.mass; momentum[i] += w * p.mass * p.u;
  }
  const before = Float64Array.from(mass, (m, i) => m > 0 ? momentum[i] / m : 0);
  const after = Float64Array.from(before, (u, i) => u + gridDelta[i]);
  for (const p of particles) {
    let pic = 0, delta = 0;
    for (const [i, w] of stencil(p.x)) { pic += w * after[i]; delta += w * (after[i] - before[i]); }
    p.u = (1 - flipFraction) * pic + flipFraction * (p.u + delta);
  }
  return { mass, before, after };
}

export function advectParticles(particles, width, dt) {
  nonnegative(dt, 'dt');
  for (const p of particles) p.x = ((p.x + p.u * dt) % width + width) % width;
}

/** Cell sensible energy measured relative to Tref. Evaporation transfers the
 * parcel's sensible energy to vapour and charges latent energy to the donor.
 * Vapour potential energy = mass*latent is explicitly in the energy ledger.
 */
export function evaporate({ liquid, vapour, liquidEnergy, vapourEnergy,
  requestedMass, cp, latent }) {
  [liquid, vapour, liquidEnergy, vapourEnergy, requestedMass].forEach((x, i) => nonnegative(x, `state${i}`));
  positive(cp, 'cp'); positive(latent, 'latent');
  const specificSensible = liquid > 0 ? liquidEnergy / liquid : 0;
  const moved = Math.min(requestedMass, liquid, liquidEnergy / (latent + specificSensible));
  return { liquid: liquid - moved, vapour: vapour + moved,
    liquidEnergy: liquidEnergy - moved * (latent + specificSensible),
    vapourEnergy: vapourEnergy + moved * specificSensible,
    latentEnergy: moved * latent, moved };
}

/** Reduced reaction: F + s O -> (1+s) products. Q is a model parameter,
 * not a calibrated fuel. No oxygen replenishment inside the domain.
 */
export function react({ fuel, oxygen, products, sensibleEnergy, dt, rate,
  temperature, ignitionTemperature = 600, oxygenPerFuel = CONTRACT.oxygenPerFuel,
  heatPerFuel = CONTRACT.heatPerFuel, fuelVapourLatent = CONTRACT.fuelLatent }) {
  [fuel, oxygen, products, sensibleEnergy, dt, rate].forEach((x, i) => nonnegative(x, `reaction${i}`));
  positive(oxygenPerFuel, 'oxygenPerFuel'); nonnegative(heatPerFuel, 'heatPerFuel');
  nonnegative(fuelVapourLatent, 'fuelVapourLatent');
  finite(temperature, 'temperature'); finite(ignitionTemperature, 'ignitionTemperature');
  const burned = temperature >= ignitionTemperature ? Math.min(fuel, oxygen / oxygenPerFuel,
    fuel * -Math.expm1(-rate * dt)) : 0;
  return { fuel: fuel - burned, oxygen: oxygen - burned * oxygenPerFuel,
    products: products + burned * (1 + oxygenPerFuel),
    sensibleEnergy: sensibleEnergy + burned * (heatPerFuel + fuelVapourLatent),
    heat: burned * (heatPerFuel + fuelVapourLatent), burned };
}

/** Exact two-body lumped heat exchange for fixed positive heat capacities.
 * Energies are relative to Tref; no external heat source, no phase change here.
 */
export function exchangeHeat({ energyA, energyB, capacityA, capacityB, conductance, dt }) {
  nonnegative(energyA, 'energyA'); nonnegative(energyB, 'energyB');
  positive(capacityA, 'capacityA'); positive(capacityB, 'capacityB');
  nonnegative(conductance, 'conductance'); nonnegative(dt, 'dt');
  const difference = energyA / capacityA - energyB / capacityB;
  const inverseCapacity = 1 / capacityA + 1 / capacityB;
  const transfer = difference / inverseCapacity * -Math.expm1(-conductance * inverseCapacity * dt);
  return { energyA: energyA - transfer, energyB: energyB + transfer, transfer };
}

/** Analytic finite-volume hydrostatics with an interface-aligned column.
 * y index increases upwards; air surface pressure is zero gauge.
 */
export function hydrostaticColumn(densities, dy, gravity = 9.81) {
  positive(dy, 'dy'); positive(gravity, 'gravity');
  const pressure = new Float64Array(densities.length + 1);
  for (let y = densities.length - 1; y >= 0; y--)
    pressure[y] = pressure[y + 1] + positive(densities[y], 'density') * gravity * dy;
  return pressure;
}
