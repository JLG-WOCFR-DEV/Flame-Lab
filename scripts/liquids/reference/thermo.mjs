/** Spatial, reduced T1/F1/E1 reference. Original implementation, SI units.
 * Gas transport is conservative upwind with a prescribed buoyant vertical draft.
 * It is NOT a low-Mach solver, EOS or calibrated fire model.
 */
import { CONTRACT as C, exchangeHeat, sum } from './numerics.mjs';
import { resolveEvaporation } from './evaporation-enthalpy.mjs';

export const THERMO = Object.freeze({ version: 'passive-gas-capacity-thermal-finite-fuel-v1',
  referenceK: 293.15, ignitionK: 600, fuelOnsetK: 340, waterOnsetK: 373.15,
  maxVapourDensityRatio: 0.1, maxGasDensityRatio: 1.1,
  fuelTransfer: 0.002, waterTransfer: 0.001, fuelSaturation: 2, waterSaturation: 0.6,
  reactionRate: 20, liquidGasFilm: 200, liquidContact: 100,
  waterConductivity: 0.6, fuelConductivity: 0.13, gasConductivity: 0.03,
  ambientGasDensity: 1.2, ambientOxygenMassFraction: 0.233,
  fuelGasCp: 2000, oxygenCp: 918, productsCp: 1500, steamCp: 1860, inertCp: 1040,
  maxIgniterW: 5000, maxDt: 1 / 120, cfl: 0.4,
  frontBackEmissivity: 0.15, ambientFilm: 2, sigma: 5.670374419e-8,
});
const fields = ['fuel', 'oxygen', 'products', 'steam', 'inert'];
const requireFinite = (value, label) => {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(label);
  return value;
};
const phaseCp = { water: C.waterCp, fuel: C.fuelCp };
const rho = { water: C.waterDensity, fuel: C.fuelDensity };
const latent = { water: C.waterLatent, fuel: C.fuelLatent };
const gasCp = { fuel: THERMO.fuelGasCp, oxygen: THERMO.oxygenCp, products: THERMO.productsCp,
  steam: THERMO.steamCp, inert: THERMO.inertCp };

export function createThermalGrid({ width = 12, height = 16, dx = 0.01, dy = 0.01, depth = 0.1,
  solid = new Uint8Array(width * height), water = new Float64Array(width * height),
  fuel = new Float64Array(width * height), initialTemperature = THERMO.referenceK } = {}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 2 || height < 2
    || ![dx, dy, depth].every(v => Number.isFinite(v) && v > 0)
    || !Number.isFinite(initialTemperature) || initialTemperature < THERMO.referenceK) throw new RangeError('thermal grid');
  const n = width * height, V = dx * dy * depth;
  const state = { width, height, dx, dy, depth, V, time: 0, steps: 0,
    solid: new Uint8Array(solid), water: new Float64Array(water), fuel: new Float64Array(fuel),
    waterEnergy: new Float64Array(n), fuelEnergy: new Float64Array(n),
    gas: Object.fromEntries(fields.map(k => [k, new Float64Array(n)])), gasEnergy: new Float64Array(n),
    ledger: { initialMass: 0, initialEnergy: 0, liquidIn: { water: 0, fuel: 0 }, liquidOut: { water: 0, fuel: 0 }, liquidOutEnergy: 0,
      injectedEnergy: 0, igniterEnergy: 0, boundaryIn: Object.fromEntries(fields.map(k => [k, 0])),
      boundaryOut: Object.fromEntries(fields.map(k => [k, 0])), boundaryEnergyIn: 0, boundaryEnergyOut: 0,
      displacedGas: Object.fromEntries(fields.map(k => [k, 0])), displacedEnergy: 0,
      heatLoss: 0, evaporated: { water: 0, fuel: 0 }, burned: 0, heatReleased: 0,
      rejectedVolume: { water: 0, fuel: 0 } }, stats: { maxTemperature: initialTemperature,
      maxGasCfl: 0, maxMassResidual: 0, maxEnergyResidual: 0, maxVapourDensityRatio: 0, maxGasDensityRatio: 0 } };
  if ([state.solid.length, state.water.length, state.fuel.length].some(v => v !== n)) throw new RangeError('thermal fields');
  for (let i = 0; i < n; i++) {
    const liquid = state.water[i] + state.fuel[i];
    if (state.water[i] < 0 || state.fuel[i] < 0 || liquid > 1 || !Number.isFinite(liquid)
      || (state.solid[i] && liquid > 0)) throw new RangeError('thermal fractions');
    state.waterEnergy[i] = state.water[i] * V * C.waterDensity * C.waterCp * (initialTemperature - THERMO.referenceK);
    state.fuelEnergy[i] = state.fuel[i] * V * C.fuelDensity * C.fuelCp * (initialTemperature - THERMO.referenceK);
    const m = state.solid[i] ? 0 : (1 - liquid) * V * THERMO.ambientGasDensity;
    state.gas.oxygen[i] = m * THERMO.ambientOxygenMassFraction;
    state.gas.inert[i] = m * (1 - THERMO.ambientOxygenMassFraction);
    state.gasEnergy[i] = gasCapacity(state, i) * (initialTemperature - THERMO.referenceK);
  }
  const totals = thermalTotals(state);
  state.ledger.initialMass = totals.mass; state.ledger.initialEnergy = totals.energy;
  return state;
}
export function gasCapacity(state, i) {
  return fields.reduce((s, k) => s + gasCp[k] * state.gas[k][i], 0);
}
function capacity(state, kind, i) {
  return kind === 'gas' ? gasCapacity(state, i) : state[kind][i] * state.V * rho[kind] * phaseCp[kind];
}
function energyArray(state, kind) { return kind === 'gas' ? state.gasEnergy : state[`${kind}Energy`]; }
export function temperature(state, kind, i) {
  const c = capacity(state, kind, i);
  return THERMO.referenceK + (c > 0 ? energyArray(state, kind)[i] / c : 0);
}
function gasFraction(state, i) { return Math.max(0, 1 - state.water[i] - state.fuel[i]); }
function formationGas(state, i) { return state.gas.fuel[i] * (C.heatPerFuel + C.fuelLatent) + state.gas.steam[i] * C.waterLatent; }

export function thermalTotals(state) {
  const liquidMass = { water: sum(state.water) * state.V * C.waterDensity,
    fuel: sum(state.fuel) * state.V * C.fuelDensity };
  const gasMass = Object.fromEntries(fields.map(k => [k, sum(state.gas[k])]));
  const sensible = sum(state.waterEnergy) + sum(state.fuelEnergy) + sum(state.gasEnergy);
  const energy = sensible + liquidMass.fuel * C.heatPerFuel
    + gasMass.fuel * (C.heatPerFuel + C.fuelLatent) + gasMass.steam * C.waterLatent;
  return { liquidMass, gasMass, sensible, energy,
    mass: liquidMass.water + liquidMass.fuel + sum(Object.values(gasMass)) };
}

/** A dose adds actual liquid and sensible/formation energy. Displaced gas and
 * all its sensible/formation energy leave via a separate, explicit reservoir.
 */
export function pourThermal(state, { material, indices, litres, temperatureK = THERMO.referenceK }) {
  if (!['water', 'fuel'].includes(material) || temperatureK < THERMO.referenceK || !Number.isFinite(temperatureK)) throw new RangeError('pour material/temperature');
  requireFinite(litres, 'litres');
  const cells = [...new Set(indices)];
  if (cells.some(i => !Number.isInteger(i) || i < 0 || i >= state.water.length)) throw new RangeError('pour indices');
  const room = cells.map(i => state.solid[i] ? 0 : gasFraction(state, i) * state.V);
  const available = sum(room), accepted = Math.min(available, litres * 1e-3);
  for (let k = 0; k < cells.length; k++) {
    if (room[k] <= 0 || accepted <= 0) continue;
    const i = cells[k], volume = accepted * room[k] / available, fraction = volume / room[k];
    const gasE = state.gasEnergy[i] + formationGas(state, i);
    state.ledger.displacedEnergy += fraction * gasE;
    state.gasEnergy[i] *= 1 - fraction;
    for (const name of fields) { const moved = state.gas[name][i] * fraction;
      state.gas[name][i] -= moved; state.ledger.displacedGas[name] += moved; }
    const mass = volume * rho[material], e = mass * phaseCp[material] * (temperatureK - THERMO.referenceK);
    state[material][i] += volume / state.V; state[`${material}Energy`][i] += e;
    state.ledger.liquidIn[material] += mass;
    state.ledger.injectedEnergy += e + (material === 'fuel' ? mass * C.heatPerFuel : 0);
  }
  state.ledger.rejectedVolume[material] += litres * 1e-3 - accepted;
  return { acceptedM3: accepted, rejectedM3: litres * 1e-3 - accepted };
}

function exchange(state, kindA, i, kindB, j, conductance, dt) {
  const cA = capacity(state, kindA, i), cB = capacity(state, kindB, j);
  if (cA <= 1e-20 || cB <= 1e-20 || conductance <= 0) return;
  const a = energyArray(state, kindA), b = energyArray(state, kindB);
  const out = exchangeHeat({ energyA: a[i], energyB: b[j], capacityA: cA, capacityB: cB, conductance, dt });
  a[i] = out.energyA; b[j] = out.energyB;
}
function fraction(state, kind, i) { return kind === 'gas' ? gasFraction(state, i) : state[kind][i]; }

function conduct(state, dt) {
  const kinds = ['water', 'fuel', 'gas'], conductivity = { water: THERMO.waterConductivity,
    fuel: THERMO.fuelConductivity, gas: THERMO.gasConductivity };
  for (let y = 0; y < state.height; y++) for (let x = 0; x < state.width; x++) {
    const i = y * state.width + x; if (state.solid[i]) continue;
    // Unresolved interfaces inside a cell have a bounded model area.
    for (let a = 0; a < kinds.length; a++) for (let b = a + 1; b < kinds.length; b++) {
      const A = state.depth * Math.min(state.dx, state.dy)
        * Math.min(fraction(state, kinds[a], i), fraction(state, kinds[b], i));
      exchange(state, kinds[a], i, kinds[b], i, A * (kinds[b] === 'gas' ? THERMO.liquidGasFilm : THERMO.liquidContact), dt);
    }
    for (const [xx, yy, face, distance] of [[x + 1, y, state.dy * state.depth, state.dx],
      [x, y + 1, state.dx * state.depth, state.dy]]) {
      if (xx >= state.width || yy >= state.height) continue;
      const j = yy * state.width + xx; if (state.solid[j]) continue;
      for (const a of kinds) for (const b of kinds) {
        const weight = fraction(state, a, i) * fraction(state, b, j);
        const coefficient = (a === 'gas') !== (b === 'gas') ? THERMO.liquidGasFilm
          : 2 * conductivity[a] * conductivity[b] / (conductivity[a] + conductivity[b]) / distance;
        exchange(state, a, i, b, j, weight * face * coefficient, dt);
      }
    }
  }
}

function gasFaces(state, draft, buoyancy) {
  const faces = [], w = state.width, h = state.height;
  for (let y = 0; y <= h; y++) for (let x = 0; x < w; x++) {
    const a = y > 0 ? (y - 1) * w + x : -1, b = y < h ? y * w + x : -1;
    if ((a >= 0 && state.solid[a]) || (b >= 0 && state.solid[b])) continue;
    const openA = a >= 0 ? gasFraction(state, a) : 1, openB = b >= 0 ? gasFraction(state, b) : 1;
    const temperatureExcess = Math.max(a >= 0 ? temperature(state, 'gas', a) - THERMO.referenceK : 0,
      b >= 0 ? temperature(state, 'gas', b) - THERMO.referenceK : 0);
    const speed = Math.min(2, buoyancy * Math.sqrt(Math.max(0, temperatureExcess)));
    const volumeRate = speed * state.dx * state.depth * Math.min(openA, openB);
    if (volumeRate > 0) faces.push({ a, b, volumeRate });
  }
  for (let y = 0; y < h; y++) for (let x = 0; x <= w; x++) {
    const a = x > 0 ? y * w + x - 1 : -1, b = x < w ? y * w + x : -1;
    if ((a >= 0 && state.solid[a]) || (b >= 0 && state.solid[b])) continue;
    const aperture = Math.min(a >= 0 ? gasFraction(state, a) : 1, b >= 0 ? gasFraction(state, b) : 1);
    if (draft * aperture > 0) faces.push({ a, b, volumeRate: draft * state.dy * state.depth * aperture });
  }
  return faces;
}

/** Explicit diagnostic drain, never an automatic extinction action. */
export function drainThermal(state, { material = 'water', fraction: removedFraction = 1 } = {}) {
  if (!['water', 'fuel'].includes(material) || !Number.isFinite(removedFraction) || removedFraction < 0 || removedFraction > 1) throw new RangeError('drain');
  for (let i = 0; i < state.water.length; i++) {
    const mass = state[material][i] * state.V * rho[material] * removedFraction;
    const energy = state[`${material}Energy`][i] * removedFraction;
    state[material][i] *= 1 - removedFraction; state[`${material}Energy`][i] *= 1 - removedFraction;
    state.ledger.liquidOut[material] += mass;
    state.ledger.liquidOutEnergy += energy + (material === 'fuel' ? mass * C.heatPerFuel : 0);
  }
}

function transportGas(state, faces, dt) {
  const proposals = faces.map(({ a, b, volumeRate }) => {
    const volume = volumeRate * dt, donorVolume = a >= 0 ? gasFraction(state, a) * state.V : 1;
    const donorFraction = a >= 0 && donorVolume > 0 ? volume / donorVolume : 0;
    const masses = Object.fromEntries(fields.map(k => [k, a >= 0 ? state.gas[k][a] * donorFraction
      : volume * THERMO.ambientGasDensity * (k === 'oxygen' ? THERMO.ambientOxygenMassFraction : k === 'inert' ? 1 - THERMO.ambientOxygenMassFraction : 0)]));
    return { a, b, masses, sensible: a >= 0 ? state.gasEnergy[a] * donorFraction : 0,
      total: sum(Object.values(masses)), vapour: masses.fuel + masses.steam, scale: 1 };
  });
  const n = state.water.length, caps = new Float64Array(n * 2), initial = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const volume = gasFraction(state, i) * state.V;
    caps[2 * i] = THERMO.maxGasDensityRatio * THERMO.ambientGasDensity * volume;
    caps[2 * i + 1] = THERMO.maxVapourDensityRatio * THERMO.ambientGasDensity * volume;
    initial[2 * i] = fields.reduce((s, k) => s + state.gas[k][i], 0);
    initial[2 * i + 1] = state.gas.fuel[i] + state.gas.steam[i];
  }
  let converged = false;
  for (let iteration = 0; iteration < 64; iteration++) {
    const incoming = new Float64Array(n * 2), outgoing = new Float64Array(n * 2), ratio = new Float64Array(n).fill(1);
    for (const p of proposals) for (let k = 0; k < 2; k++) {
      const mass = p.scale * (k === 0 ? p.total : p.vapour);
      if (p.a >= 0) outgoing[2 * p.a + k] += mass;
      if (p.b >= 0) incoming[2 * p.b + k] += mass;
    }
    let violation = 0;
    for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) {
      const j = 2 * i + k, available = Math.max(0, caps[j] - initial[j] + outgoing[j]);
      violation = Math.max(violation, incoming[j] - available);
      if (incoming[j] > available && incoming[j] > 0) ratio[i] = Math.min(ratio[i], available / incoming[j] * (1 - 64 * Number.EPSILON));
    }
    if (violation <= 1e-16) { converged = true; break; }
    for (const p of proposals) if (p.b >= 0) p.scale *= ratio[p.b];
  }
  if (!converged) throw new Error('gas capacity limiter failed after 64 bounded sweeps');
  const next = Object.fromEntries(fields.map(k => [k, new Float64Array(state.gas[k])])), energy = new Float64Array(state.gasEnergy);
  for (const { a, b, masses, sensible: rawSensible, scale } of proposals) {
    const sensible = rawSensible * scale; let formation = 0;
    for (const k of fields) {
      const moved = masses[k] * scale;
      if (a >= 0) next[k][a] -= moved; else state.ledger.boundaryIn[k] += moved;
      if (b >= 0) next[k][b] += moved; else state.ledger.boundaryOut[k] += moved;
      if (k === 'fuel') formation += moved * (C.heatPerFuel + C.fuelLatent);
      if (k === 'steam') formation += moved * C.waterLatent;
    }
    if (a >= 0) energy[a] -= sensible; else state.ledger.boundaryEnergyIn += sensible + formation;
    if (b >= 0) energy[b] += sensible; else state.ledger.boundaryEnergyOut += sensible + formation;
  }
  state.gas = next; state.gasEnergy = energy;
}

function evaporateSurfaces(state, dt) {
  const w = state.width, h = state.height, proposals = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, total = state.water[i] + state.fuel[i];
    if (state.solid[i] || total <= 0) continue;
    const receivers = [];
    const localGas = gasFraction(state, i);
    if (localGas > 1e-6) receivers.push({ j: i, area: state.dx * state.depth * Math.min(total, localGas) });
    for (const [xx, yy, area] of [[x - 1, y, state.dy * state.depth], [x + 1, y, state.dy * state.depth],
      [x, y - 1, state.dx * state.depth], [x, y + 1, state.dx * state.depth]]) {
      if (xx < 0 || xx >= w || yy < 0 || yy >= h) continue;
      const j = yy * w + xx;
      if (!state.solid[j] && gasFraction(state, j) > 1e-6) receivers.push({ j, area: area * total * gasFraction(state, j) });
    }
    for (const material of ['fuel', 'water']) {
      const liquidMass = state[material][i] * state.V * rho[material];
      if (liquidMass <= 0) continue;
      const T = temperature(state, material, i), onset = material === 'fuel' ? THERMO.fuelOnsetK : THERMO.waterOnsetK;
      if (T <= onset) continue;
      const vaporName = material === 'fuel' ? 'fuel' : 'steam';
      const transfer = material === 'fuel' ? THERMO.fuelTransfer : THERMO.waterTransfer;
      const saturation = material === 'fuel' ? THERMO.fuelSaturation : THERMO.waterSaturation;
      const share = state[material][i] / total;
      const demands = receivers.map(({ j, area }) => {
        const availableVolume = gasFraction(state, j) * state.V;
        const density = availableVolume > 0 ? state.gas[vaporName][j] / availableVolume : Infinity;
        const vaporRoom = THERMO.maxVapourDensityRatio * THERMO.ambientGasDensity * availableVolume - state.gas.fuel[j] - state.gas.steam[j];
        const gasRoom = THERMO.maxGasDensityRatio * THERMO.ambientGasDensity * availableVolume
          - fields.reduce((s, k) => s + state.gas[k][j], 0);
        return Math.min(Math.max(0, Math.min(vaporRoom, gasRoom)),
          transfer * area * share * (T - onset) * Math.max(0, 1 - density / saturation) * dt);
      });
      // Keep the existing explicit demand bound. After receiver acceptance,
      // resolve common liquid/vapour enthalpy rather than fixing vapour at old T.
      const requested = sum(demands), specificSensible = gasCp[vaporName] * (T - THERMO.referenceK);
      // Thermal-onset reserve: the donor cannot evaporatively cool below onset
      // within this explicit phase step. Removing a parcel also removes its cp.
      const aboveOnset = Math.max(0, state[`${material}Energy`][i] - liquidMass * phaseCp[material] * (onset - THERMO.referenceK));
      const moved = Math.min(requested, liquidMass,
        aboveOnset / (latent[material] + specificSensible - phaseCp[material] * (onset - THERMO.referenceK)));
      if (moved <= 0 || requested <= 0) continue;
      for (let k = 0; k < receivers.length; k++) {
        const mass = moved * demands[k] / requested, j = receivers[k].j;
        proposals.push({ i, j, material, vaporName, mass, specificSensible });
      }
    }
  }
  // Shared capacity across BOTH materials and every liquid donor. This avoids
  // giving the first material in a CPU loop priority over a shared gas cell.
  const incoming = new Float64Array(state.water.length), scale = new Float64Array(state.water.length).fill(1);
  for (const p of proposals) incoming[p.j] += p.mass;
  for (let j = 0; j < incoming.length; j++) if (incoming[j] > 0) {
    const Vg = gasFraction(state, j) * state.V;
    const vaporRoom = THERMO.maxVapourDensityRatio * THERMO.ambientGasDensity * Vg - state.gas.fuel[j] - state.gas.steam[j];
    const gasRoom = THERMO.maxGasDensityRatio * THERMO.ambientGasDensity * Vg
      - fields.reduce((s, k) => s + state.gas[k][j], 0);
    scale[j] = Math.min(1, Math.max(0, Math.min(vaporRoom, gasRoom)) / incoming[j]);
  }
  const donors=new Map();
  for(const p of proposals){const key=`${p.material}:${p.i}`;
    if(!donors.has(key))donors.set(key,{i:p.i,material:p.material,vaporName:p.vaporName,requests:[]});
    donors.get(key).requests.push({j:p.j,mass:p.mass*scale[p.j]});}
  for(const {i,material,vaporName,requests} of donors.values()){
    const resolved=resolveEvaporation({alpha:state[material][i],volume:state.V,rho:rho[material],
      cpLiquid:phaseCp[material],cpVapour:gasCp[vaporName],latent:latent[material],energy:state[`${material}Energy`][i],
      transfers:requests.map(p=>p.mass)});
    state[material][i]=resolved.alpha;state[`${material}Energy`][i]=resolved.energy;
    for(let k=0;k<requests.length;k++){const p=requests[k];state.gas[vaporName][p.j]+=p.mass;state.gasEnergy[p.j]+=resolved.vapourEnergy[k];}
    state.ledger.evaporated[material]+=resolved.moved;
  }
}

function reactGas(state, dt) {
  let burnedThisStep = 0;
  for (let i = 0; i < state.water.length; i++) {
    if (state.solid[i] || temperature(state, 'gas', i) < THERMO.ignitionK) continue;
    const burned = Math.min(state.gas.fuel[i], state.gas.oxygen[i] / C.oxygenPerFuel,
      state.gas.fuel[i] * -Math.expm1(-THERMO.reactionRate * dt));
    state.gas.fuel[i] -= burned; state.gas.oxygen[i] -= burned * C.oxygenPerFuel;
    state.gas.products[i] += burned * (1 + C.oxygenPerFuel);
    const heat = burned * (C.heatPerFuel + C.fuelLatent);
    state.gasEnergy[i] += heat; state.ledger.heatReleased += heat;
    state.ledger.burned += burned; burnedThisStep += burned;
  }
  return burnedThisStep;
}

function ignite(state, igniter, dt) {
  if (!igniter || igniter.watts === 0) return;
  requireFinite(igniter.watts, 'igniter watts');
  if (igniter.watts > THERMO.maxIgniterW) throw new RangeError('igniter exceeds model limit');
  const cells = [...new Set(igniter.indices)];
  if (cells.some(i => !Number.isInteger(i) || i < 0 || i >= state.water.length)) throw new RangeError('igniter indices');
  const nodes = [];
  for (const i of cells) if (!state.solid[i]) for (const kind of ['water', 'fuel', 'gas']) {
    const c = capacity(state, kind, i); if (c > 0) nodes.push({ i, kind, c });
  }
  const total = sum(nodes.map(n => n.c));
  if (total <= 0) return;
  const energy = igniter.watts * dt;
  for (const { i, kind, c } of nodes) energyArray(state, kind)[i] += energy * c / total;
  state.ledger.igniterEnergy += energy;
}

function ambientLoss(state, dt, multiplier) {
  for (let i = 0; i < state.water.length; i++) if (!state.solid[i]) for (const kind of ['water', 'fuel', 'gas']) {
    const E = energyArray(state, kind), T = temperature(state, kind, i);
    const area = 2 * state.dx * state.dy * fraction(state, kind, i);
    const power = multiplier * area * (THERMO.ambientFilm * Math.max(0, T - THERMO.referenceK)
      + THERMO.frontBackEmissivity * THERMO.sigma * Math.max(0, T ** 4 - THERMO.referenceK ** 4));
    const removed = Math.min(E[i], power * dt);
    E[i] -= removed; state.ledger.heatLoss += removed;
  }
}

export function stepThermal(state, { requested = THERMO.maxDt, draft = 0.1, buoyancy = 0.005,
  igniter = null, heatLossMultiplier = 1, frozenDt = null } = {}) {
  [requested, draft, buoyancy, heatLossMultiplier].forEach((v, i) => requireFinite(v, `thermal control ${i}`));
  if (requested === 0) return { dt: 0, burned: 0 };
  // Validate the external command before the first mutation.
  if (igniter && (!Number.isFinite(igniter.watts) || igniter.watts < 0 || igniter.watts > THERMO.maxIgniterW
    || igniter.indices.some(i => !Number.isInteger(i) || i < 0 || i >= state.water.length))) throw new RangeError('igniter command');
  const faces = gasFaces(state, draft, buoyancy), rates = new Float64Array(state.water.length);
  for (const { a, volumeRate } of faces) if (a >= 0) rates[a] += volumeRate / Math.max(1e-30, gasFraction(state, a) * state.V);
  const rate = rates.reduce((m, r) => Math.max(m, r), 0);
  const limit = Math.min(requested, THERMO.maxDt, rate > 0 ? THERMO.cfl / rate : Infinity);
  if (frozenDt !== null && (!Number.isFinite(frozenDt) || frozenDt <= 0 || frozenDt > limit * (1 + 1e-12)))
    throw new RangeError('frozen common dt exceeds thermal CFL; reject complete coupled substep');
  const dt = frozenDt ?? limit;
  transportGas(state, faces, dt);
  ignite(state, igniter, dt); conduct(state, dt); evaporateSurfaces(state, dt);
  const burned = reactGas(state, dt);
  ambientLoss(state, dt, heatLossMultiplier);
  state.time += dt; state.steps++; state.stats.maxGasCfl = Math.max(state.stats.maxGasCfl, rate * dt);
  for (let i = 0; i < state.water.length; i++) for (const kind of ['water', 'fuel', 'gas'])
    state.stats.maxTemperature = Math.max(state.stats.maxTemperature, temperature(state, kind, i));
  const balance = thermalBalance(state);
  state.stats.maxMassResidual = Math.max(state.stats.maxMassResidual, Math.abs(balance.massResidual));
  state.stats.maxEnergyResidual = Math.max(state.stats.maxEnergyResidual, Math.abs(balance.energyResidual));
  for (const a of [state.water, state.fuel, state.waterEnergy, state.fuelEnergy, state.gasEnergy, ...Object.values(state.gas)])
    if (a.some(v => !Number.isFinite(v) || v < -1e-12)) throw new Error('thermal nonfinite/negative state');
  for (let i = 0; i < state.water.length; i++) {
    const reference = THERMO.ambientGasDensity * gasFraction(state, i) * state.V;
    const total = fields.reduce((s, k) => s + state.gas[k][i], 0);
    if (reference > 0) {
      state.stats.maxVapourDensityRatio = Math.max(state.stats.maxVapourDensityRatio, (state.gas.fuel[i] + state.gas.steam[i]) / reference);
      state.stats.maxGasDensityRatio = Math.max(state.stats.maxGasDensityRatio, total / reference);
    }
    if (state.gas.fuel[i] + state.gas.steam[i] > THERMO.maxVapourDensityRatio * reference + 1e-14
      || total > THERMO.maxGasDensityRatio * reference + 1e-14) throw new Error('gas density exceeds reduced model capacity');
  }
  return { dt, burned };
}

export function thermalBalance(state) {
  const current = thermalTotals(state), l = state.ledger;
  const massIn = l.initialMass + l.liquidIn.water + l.liquidIn.fuel + sum(Object.values(l.boundaryIn));
  const massOut = sum(Object.values(l.boundaryOut)) + sum(Object.values(l.displacedGas)) + l.liquidOut.water + l.liquidOut.fuel;
  const energyIn = l.initialEnergy + l.injectedEnergy + l.igniterEnergy + l.boundaryEnergyIn;
  const energyOut = l.boundaryEnergyOut + l.displacedEnergy + l.heatLoss + l.liquidOutEnergy;
  return { ...current, time: state.time, steps: state.steps, massIn, massOut, energyIn, energyOut,
    massResidual: current.mass + massOut - massIn, energyResidual: current.energy + energyOut - energyIn,
    burned: l.burned, evaporated: { ...l.evaporated }, maxTemperature: state.stats.maxTemperature,
    ledger: structuredClone(l), stats: { ...state.stats } };
}
