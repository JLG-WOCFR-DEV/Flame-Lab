/** Conservative mechanical-transport operator used by the thermal WGSL port.
 * f64 oracle with identical signed MAC/complement flux definitions. This does
 * not claim f32 arithmetic parity, a compiled shader, or moving fire validation.
 * All writes are transactional: a failed capacity/energy check changes no state.
 */
import { THERMO, thermalTotals } from './thermo.mjs';
const species = ['fuel', 'oxygen', 'products', 'steam', 'inert'];
const channels = ['waterEnergy', 'fuelEnergy', ...species, 'gasEnergy'];
const sum = a => a.reduce((s, x) => s + x, 0);
export function transportThermalMac(state, { dt, u, v, waterFluxX, fuelFluxX, waterFluxY, fuelFluxY,
  waterNext = state.water, fuelNext = state.fuel, sweeps = 64, headroom = 1e-6, ambientK = THERMO.referenceK } = {}) {
  const w = state.width, h = state.height, n = w * h, V = state.V;
  if (!Number.isFinite(ambientK) || ambientK < THERMO.referenceK) throw new RangeError('MAC ambient temperature');
  if (!(dt > 0 && dt <= THERMO.maxDt) || !Number.isFinite(dt)) throw new RangeError('MAC frozen dt');
  for (const [array, length] of [[u, (w + 1) * h], [v, w * (h + 1)], [waterFluxX, (w + 1) * h],
    [fuelFluxX, (w + 1) * h], [waterFluxY, w * (h + 1)], [fuelFluxY, w * (h + 1)], [waterNext, n], [fuelNext, n]])
    if (!array || array.length !== length || array.some(x => !Number.isFinite(x))) throw new RangeError('MAC field');
  if (!Number.isInteger(sweeps) || sweeps < 0 || sweeps > 64 || headroom < 0 || headroom > 1e-4) throw new RangeError('MAC limiter');
  const source = [state.waterEnergy, state.fuelEnergy, ...species.map(k => state.gas[k]), state.gasEnergy];
  const oldGasVolume = i => Math.max(0, 1 - state.water[i] - state.fuel[i]) * V;
  const nextGasVolume = i => Math.max(0, 1 - waterNext[i] - fuelNext[i]) * V;
  const faces = [];
  for (let axis = 0; axis < 2; axis++) {
    const width = axis === 0 ? w + 1 : w, height = axis === 0 ? h : h + 1;
    const W = axis === 0 ? waterFluxX : waterFluxY, F = axis === 0 ? fuelFluxX : fuelFluxY;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const f = y * width + x, a = axis === 0 ? (x > 0 ? y * w + x - 1 : -1) : (y > 0 ? (y - 1) * w + x : -1);
      const b = axis === 0 ? (x < w ? y * w + x : -1) : (y < h ? y * w + x : -1);
      const blocked = (a >= 0 && state.solid[a]) || (b >= 0 && state.solid[b]) || (axis === 0 && (a < 0 || b < 0)) || (axis === 1 && a < 0);
      if (blocked && (W[f] !== 0 || F[f] !== 0)) throw new Error('liquid flux crosses closed face');
      const q = blocked ? 0 : ((axis === 0 ? u[f] / state.dx : v[f] / state.dy) * dt - W[f] - F[f]) * V;
      const donor = q >= 0 ? a : b, receiver = q >= 0 ? b : a;
      const raw = Array(8).fill(0);
      for (let k = 0; k < 2; k++) {
        const flux = k === 0 ? W[f] : F[f], d = flux >= 0 ? a : b;
        const alpha = d >= 0 ? (k === 0 ? state.water[d] : state.fuel[d]) : 0;
        raw[k] = alpha > 0 ? flux * source[k][d] / alpha : 0;
      }
      for (let k = 2; k < 8; k++) {
        const concentration = donor >= 0 ? (oldGasVolume(donor) > 0 ? source[k][donor] / oldGasVolume(donor) : 0)
          : k === 3 ? 1.2 * .233 : k === 6 ? 1.2 * .767 : k === 7 ? 1.2 * (.233 * 918 + .767 * 1040) * (ambientK - THERMO.referenceK) : 0;
        raw[k] = q * concentration;
      }
      faces.push({ a, b, donor, receiver, q, raw, scale: 1, energyScale: [1, 1], liquidF: F[f], top: axis === 1 && y === h });
    }
  }
  // Liquid mass can have compensating inflow while its hot energy cannot.
  // Limit ONLY energy fluxes per donor, conserving each signed face transfer.
  const donorEnergyOut = [new Float64Array(n), new Float64Array(n)];
  for (const f of faces) for (let k = 0; k < 2; k++) {
    const donor = f.raw[k] >= 0 ? f.a : f.b;
    if (donor >= 0) donorEnergyOut[k][donor] += Math.abs(f.raw[k]);
  }
  const energyRatio = donorEnergyOut.map((out, k) => Float64Array.from(out, (v, i) =>
    v > 0 ? Math.min(1, Math.max(0, source[k][i]) * (1 - headroom) / v) : 1));
  const limitedEnergyTransport = sum(donorEnergyOut.map((out, k) => sum(Array.from(out, (v, i) => v * (1 - energyRatio[k][i])))));
  for (const f of faces) for (let k = 0; k < 2; k++) {
    const donor = f.raw[k] >= 0 ? f.a : f.b;
    if (donor >= 0) f.energyScale[k] = energyRatio[k][donor];
  }
  const outgoingVolume = new Float64Array(n);
  for (const f of faces) if (f.donor >= 0) outgoingVolume[f.donor] += Math.abs(f.q);
  for (const f of faces) if (f.donor >= 0 && outgoingVolume[f.donor] > 0)
    f.scale = Math.min(1, oldGasVolume(f.donor) / outgoingVolume[f.donor]) * (1 - headroom);
  for (let sweep = 0; sweep < sweeps; sweep++) {
    const incoming = Array.from({ length: n }, () => [0, 0]), outgoing = Array.from({ length: n }, () => [0, 0]);
    for (const f of faces) {
      const mass = sum(f.raw.slice(2, 7).map(Math.abs)) * f.scale;
      const vapor = (Math.abs(f.raw[2]) + Math.abs(f.raw[5])) * f.scale;
      for (let k = 0; k < 2; k++) {
        if (f.donor >= 0) outgoing[f.donor][k] += k === 0 ? mass : vapor;
        if (f.receiver >= 0) incoming[f.receiver][k] += k === 0 ? mass : vapor;
      }
    }
    const ratio = new Float64Array(n).fill(1);
    for (let i = 0; i < n; i++) {
      const start = [sum(species.map(k => state.gas[k][i])), state.gas.fuel[i] + state.gas.steam[i]];
      for (let k = 0; k < 2; k++) {
        const room = Math.max(0, nextGasVolume(i) * 1.2 * (k === 0 ? 1.1 : .1) - start[k] + outgoing[i][k]);
        if (incoming[i][k] > room && incoming[i][k] > 0) ratio[i] = Math.min(ratio[i], room / incoming[i][k] * (1 - headroom));
      }
    }
    for (const f of faces) if (f.receiver >= 0) f.scale *= ratio[f.receiver];
  }
  const next = source.map(a => new Float64Array(a));
  const boundaryIn = Object.fromEntries(species.map(k => [k, 0])), boundaryOut = { ...boundaryIn };
  let energyIn = 0, energyOut = 0, liquidEnergyOut = 0;
  for (const f of faces) for (let k = 0; k < 8; k++) {
    const moved = f.raw[k] * (k >= 2 ? f.scale : f.energyScale[k]);
    if (f.a >= 0) next[k][f.a] -= moved;
    if (f.b >= 0) next[k][f.b] += moved;
    if (f.top) {
      if (k >= 2 && k < 7) { boundaryIn[species[k - 2]] += Math.max(0, -moved); boundaryOut[species[k - 2]] += Math.max(0, moved); }
      const E = k === 2 ? moved * 3.03e7 : k === 5 ? moved * 2.26e6 : k === 7 ? moved : 0;
      energyIn += Math.max(0, -E); energyOut += Math.max(0, E);
      if (k < 2) liquidEnergyOut += moved;
    }
  }
  liquidEnergyOut += sum(faces.filter(f => f.top).map(f => f.liquidF * V * 750 * 3e7));
  for (const a of next) if (a.some(x => !Number.isFinite(x) || x < -1e-12)) throw new Error('MAC thermal nonpositive energy/mass; reject transaction');
  for (let i = 0; i < n; i++) {
    const total = sum(next.slice(2, 7).map(a => a[i])), vapor = next[2][i] + next[5][i];
    if (total > nextGasVolume(i) * 1.2 * 1.1 + V * 1.2 * 2e-6 || vapor > nextGasVolume(i) * 1.2 * .1 + V * 1.2 * 2e-6)
      throw new Error('MAC thermal capacity unresolved; reject transaction');
  }
  // Mutate only after the last check. Interior heat/mass fluxes cancel in sums.
  state.water = new Float64Array(waterNext); state.fuel = new Float64Array(fuelNext);
  state.waterEnergy = next[0]; state.fuelEnergy = next[1]; state.gasEnergy = next[7];
  species.forEach((k, i) => { state.gas[k] = next[i + 2]; state.ledger.boundaryIn[k] += boundaryIn[k]; state.ledger.boundaryOut[k] += boundaryOut[k]; });
  state.ledger.limitedEnergyTransport = (state.ledger.limitedEnergyTransport ?? 0) + limitedEnergyTransport;
  state.ledger.boundaryEnergyIn += energyIn; state.ledger.boundaryEnergyOut += energyOut; state.ledger.liquidOutEnergy += liquidEnergyOut;
  state.ledger.liquidOut.water += sum(faces.filter(f => f.top).map(f => waterFluxY[h * w + f.a % w] * V * 1000));
  state.ledger.liquidOut.fuel += sum(faces.filter(f => f.top).map(f => f.liquidF * V * 750));
  return { boundaryIn, boundaryOut, energyIn, energyOut, liquidEnergyOut, faces: faces.length,
    limitedEnergyTransport, limitedFaces: faces.filter(f => f.scale < 1).length, totals: thermalTotals(state) };
}
export const MAC_THERMAL_CHANNELS = Object.freeze(channels);
