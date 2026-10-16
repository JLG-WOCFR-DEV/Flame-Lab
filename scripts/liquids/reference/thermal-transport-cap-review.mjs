/** Independent f32 mirror of a proposed reactive-only phase donor cap.
 * No WebGPU, runtime imports, or edits to the current transport operator.
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { artifactPath } from './artifact-path.mjs';

const f = Math.fround;
const ulp = 2 ** -23;
const phases = ['w', 'fuel'];
const energyKey = { w: 'ew', fuel: 'ef' };

function sum(values) { return values.reduce((a, b) => f(a + b), f(0)); }
function copyEdges(edges) { return edges.map(e => ({ ...e })); }
function budget(nodes, edges, epsilon, sweepCap = 32) {
  const out = copyEdges(edges);
  let limited = 0, sweeps = 0;
  for (; sweeps < sweepCap; sweeps++) {
    const donor = nodes.map((node, i) => {
      const outgoing = Object.fromEntries(phases.map(p => [p, sum(out.filter(e => e.from === i).map(e => e[p]))]));
      const totalOutgoing = sum(out.filter(e => e.from === i).map(e => f(e.w + e.fuel)));
      const totalIncoming = sum(out.filter(e => e.to === i).map(e => f(e.w + e.fuel)));
      const phaseScale = Object.fromEntries(phases.map(p => [p,
        outgoing[p] > 0 ? Math.min(1, f(f(node[p] * f(1 - epsilon)) / outgoing[p])) : 1]));
      const voidScale = totalIncoming > 0
        ? Math.min(1, f(f(f(1 - f(node.w + node.fuel)) + totalOutgoing) / totalIncoming)) : 1;
      return { outgoing, phaseScale, voidScale };
    });
    let changed = false;
    for (const edge of out) {
      const scale = Math.min(donor[edge.from].phaseScale.w, donor[edge.from].phaseScale.fuel,
        donor[edge.to].voidScale);
      if (scale < 1) {
        edge.w = f(edge.w * scale);
        edge.fuel = f(edge.fuel * scale);
        limited++;
        changed = true;
      }
    }
    if (!changed) break;
  }
  if (sweeps === sweepCap) throw new Error('donor cap did not settle within its explicit budget');
  return { edges: out, sweeps: sweeps + 1, limited };
}

function transport(nodes, edges, limitEnergyToOld) {
  const faceEnergy = edges.map(edge => {
    const from = nodes[edge.from];
    return Object.fromEntries(phases.map(p => [p,
      from[p] > 0 ? f(edge[p] * f(from[energyKey[p]] / from[p])) : 0]));
  });
  if (limitEnergyToOld) {
    for (let i = 0; i < nodes.length; i++) for (const p of phases) {
      const total = sum(edges.map((e, k) => e.from === i ? faceEnergy[k][p] : 0));
      const scale = total > 0 ? Math.min(1, f(f(nodes[i][energyKey[p]] * f(1 - 1e-6)) / total)) : 1;
      for (let k = 0; k < edges.length; k++) if (edges[k].from === i) faceEnergy[k][p] = f(faceEnergy[k][p] * scale);
    }
  }
  const states = nodes.map((node, i) => {
    const result = { index: i };
    for (const p of phases) {
      const incoming = sum(edges.filter(e => e.to === i).map(e => e[p]));
      const outgoing = sum(edges.filter(e => e.from === i).map(e => e[p]));
      const inEnergy = sum(edges.map((e, k) => e.to === i ? faceEnergy[k][p] : 0));
      const outEnergy = sum(edges.map((e, k) => e.from === i ? faceEnergy[k][p] : 0));
      const mass = f(node[p] + f(incoming - outgoing));
      const energy = f(node[energyKey[p]] + f(inEnergy - outEnergy));
      const possible = [node[p] > 0 ? f(node[energyKey[p]] / node[p]) : null,
        ...edges.filter(e => e.to === i && e[p] > 0 && nodes[e.from][p] > 0)
          .map(e => f(nodes[e.from][energyKey[p]] / nodes[e.from][p]))].filter(v => v !== null);
      const specific = mass > 0 ? f(energy / mass) : 0;
      const maxInput = possible.length ? Math.max(...possible) : 0;
      const minInput = possible.length ? Math.min(...possible) : 0;
      result[p] = { mass, energy, specific, minInput, maxInput, relativeExcess:
        maxInput > 0 ? Math.max(0, specific - maxInput) / maxInput : Math.max(0, specific) };
    }
    return result;
  });
  return {
    states,
    residual: Object.fromEntries(phases.map(p => [p, {
      mass: sum(states.map(s => s[p].mass)) - sum(nodes.map(n => n[p])),
      energy: sum(states.map(s => s[p].energy)) - sum(nodes.map(n => n[energyKey[p]])),
    }])),
  };
}

function caseRun(name, nodes, edges, epsilon = 8e-6) {
  const old = transport(nodes, edges, true);
  const repaired = budget(nodes, edges, epsilon);
  const current = transport(nodes, repaired.edges, false);
  for (const state of current.states) for (const p of phases) {
    assert.ok(state[p].mass >= 0, `${name} ${p}: negative fraction`);
    assert.ok(state[p].energy >= 0, `${name} ${p}: negative sensible energy`);
  }
  for (const p of phases) {
    assert.ok(Math.abs(current.residual[p].mass) < 32 * ulp, `${name} ${p}: mass residual`);
    assert.ok(Math.abs(current.residual[p].energy) < 32 * ulp, `${name} ${p}: energy residual`);
  }
  return { name, epsilon, original: old.states, repaired, candidate: current.states,
    residual: current.residual,
    maxRelativeExcess: Math.max(...current.states.flatMap(s => phases.map(p => s[p].relativeExcess))) };
}

const cases = [
  caseRun('throughflow-water', [
    { w: f(.01), fuel: 0, ew: f(.1), ef: 0 },
    { w: f(.01), fuel: 0, ew: f(.01), ef: 0 },
    { w: 0, fuel: 0, ew: 0, ef: 0 },
    { w: 0, fuel: 0, ew: 0, ef: 0 },
  ], [
    { from: 0, to: 1, w: f(.009), fuel: 0 },
    { from: 1, to: 2, w: f(.009), fuel: 0 },
    { from: 1, to: 3, w: f(.009), fuel: 0 },
  ]),
  caseRun('mixed-common-face', [
    { w: f(.006), fuel: f(.004), ew: f(.06), ef: f(.02) },
    { w: f(.006), fuel: f(.004), ew: f(.006), ef: f(.012) },
    { w: 0, fuel: 0, ew: 0, ef: 0 },
    { w: 0, fuel: 0, ew: 0, ef: 0 },
  ], [
    { from: 0, to: 1, w: f(.005), fuel: f(.003) },
    { from: 1, to: 2, w: f(.0055), fuel: f(.003) },
    { from: 1, to: 3, w: f(.0055), fuel: f(.003) },
  ]),
  caseRun('rare-stock', [
    { w: f(2.2e-11), fuel: 0, ew: f(2.2e-8), ef: 0 },
    { w: 0, fuel: 0, ew: 0, ef: 0 },
  ], [{ from: 0, to: 1, w: f(2.2e-11), fuel: 0 }]),
  ...[1e-4, 1e-3].map(epsilon => caseRun(`rare-stock-epsilon-${epsilon}`, [
    { w: f(2.2e-11), fuel: 0, ew: f(2.2e-8), ef: 0 },
    { w: 0, fuel: 0, ew: 0, ef: 0 },
  ], [{ from: 0, to: 1, w: f(2.2e-11), fuel: 0 }], epsilon)),
];
assert.ok(cases[0].original[1].w.specific > 8 * cases[0].original[1].w.maxInput,
  'old energy-only limiter must expose compensated-throughflow overheating');
assert.ok(cases[0].candidate[1].w.specific <= cases[0].candidate[1].w.maxInput * (1 + 32 * ulp),
  'donor-capped throughflow must stay in the upstream convex hull');
let seed = 0x5f3759df;
const random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 2 ** 32; };
const epsilonStress = 1e-3;
let stressMaxRelativeExcess = 0, stressLimited = 0;
for (let trial = 0; trial < 2000; trial++) {
  const stock = f(10 ** (-11 + 10 * random()));
  const source = f(10 ** (-11 + 10 * random()));
  const input = f(source * .9 * random());
  const eDonor = f(1 + 10000 * random());
  const eSource = f(1 + 10000 * random());
  const nodes = [
    { w: source, fuel: 0, ew: f(source * eSource), ef: 0 },
    { w: stock, fuel: 0, ew: f(stock * eDonor), ef: 0 },
    { w: 0, fuel: 0, ew: 0, ef: 0 },
    { w: 0, fuel: 0, ew: 0, ef: 0 },
  ];
  const edges = [
    { from: 0, to: 1, w: input, fuel: 0 },
    { from: 1, to: 2, w: f(stock * (1.2 * random())), fuel: 0 },
    { from: 1, to: 3, w: f(stock * (1.2 * random())), fuel: 0 },
  ];
  const repaired = budget(nodes, edges, epsilonStress);
  const state = transport(nodes, repaired.edges, false);
  for (const cell of state.states) {
    assert.ok(cell.w.mass >= 0 && cell.w.energy >= 0, `stress ${trial}: negative stock`);
    stressMaxRelativeExcess = Math.max(stressMaxRelativeExcess, cell.w.relativeExcess);
  }
  stressLimited += repaired.limited;
}
const stress = { trials: 2000, epsilon: epsilonStress, limitedFaces: stressLimited,
  maxRelativeExcess: stressMaxRelativeExcess,
  boundFromF32Cancellation: 8 * ulp / epsilonStress };
assert.ok(stress.maxRelativeExcess <= stress.boundFromF32Cancellation,
  'specific-energy excess must remain within the stated relative f32 cancellation bound');
const report = { scope: 'independent f32 scalar face-flux oracle; no GPU proof', cases, stress };
writeFileSync(artifactPath('thermal-transport-cap-review.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ cases: cases.map(({ name, repaired, maxRelativeExcess, residual }) =>
  ({ name, sweeps: repaired.sweeps, limited: repaired.limited, maxRelativeExcess, residual })), stress }, null, 2));
