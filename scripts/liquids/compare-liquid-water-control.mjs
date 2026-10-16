#!/usr/bin/env node
/** Read-only comparison of two completed, explicit GPU campaigns. No browser. */
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';

const arg = name => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1]; };
const output = resolve(arg('out') ?? 'artifacts/liquids/water-control-comparison.json');
const result = {
  schema: 'flame-lab-water-control-comparison-v1', ok: false, checks: [],
  scope: 'Reduced-model water suppression, identical pre-intervention state, overlapping observation windows. Not calibrated fire physics.',
  timingLimit: 'Driving budgets match (native frames or explicit substeps), but simulated durations differ after intervention. This is not an equal-time rate convergence experiment.',
};
function ensure(ok, label, details) {
  result.checks.push({ label, ok: Boolean(ok), details });
  if (!ok) throw new Error(label);
}
async function load(path) {
  const file = resolve(path), bytes = await readFile(file);
  return { file, sha256: createHash('sha256').update(bytes).digest('hex'), data: JSON.parse(bytes) };
}
const checkpoint = (report, label) => report.checkpoints.find(c => c.label === label);
try {
  ensure(arg('water') && arg('control'), '--water and --control reports required');
  const water = await load(arg('water')), control = await load(arg('control'));
  result.inputs = { water: { file: water.file, sha256: water.sha256 }, control: { file: control.file, sha256: control.sha256 } };
  const w = water.data, c = control.data;
  ensure(w.ok && c.ok, 'both numerical campaigns passed');
  ensure(!w.config.waterControl && c.config.waterControl, 'water and water-free roles');
  ensure((w.config.igniterX ?? 1) === (c.config.igniterX ?? 1), 'same igniter position');
  ensure(JSON.stringify(w.fixture) === JSON.stringify(c.fixture), 'same logical fixture');
  ensure(JSON.stringify(w.sourceSha256Before) === JSON.stringify(c.sourceSha256Before), 'same runtime and campaign sources');
  for (const report of [w, c]) ensure(JSON.stringify(report.sourceSha256Before) === JSON.stringify(report.sourceSha256After), 'sources unchanged during campaign');
  const transport = report => report.config.velocityAdvection ?? 'semi-lagrangian-v1';
  ensure(['semi-lagrangian-v1','maccormack-bounded-v1'].includes(transport(w)) && transport(w) === transport(c), 'same known velocity advection');
  for (const report of [w,c]) if (report.config.velocityAdvection !== undefined) {
    ensure(report.checkpoints.every(item => item.velocityAdvection === report.config.velocityAdvection), 'recorded checkpoint transport matches configuration');
  }
  ensure(Boolean(w.config.explicitSubsteps) === Boolean(c.config.explicitSubsteps), 'same drive mode (rAF frames vs explicit substeps)');
  const budgetKeys=w.config.explicitSubsteps
    ? ['heatSteps', 'offSteps', 'waterSteps', 'quenchSteps', 'relightSteps', 'watts']
    : ['heatFrames', 'offFrames', 'waterFrames', 'quenchFrames', 'relightFrames', 'watts'];
  ensure(budgetKeys.every(k => w.config[k] === c.config[k]), 'same command budgets except water');
  const wb = checkpoint(w, 'igniter-off'), cb = checkpoint(c, 'igniter-off');
  ensure(wb && cb && wb.time === cb.time && wb.steps === cb.steps && wb.fieldSha256 === cb.fieldSha256, 'identical fields and simulated clock before intervention');
  ensure(JSON.stringify(wb.thermalLedger) === JSON.stringify(cb.thermalLedger) && JSON.stringify(wb.ledger) === JSON.stringify(cb.ledger), 'identical pre-intervention ledgers');
  const wa = checkpoint(w, 'water-added'), ca = checkpoint(c, 'water-free-control');
  const we = checkpoint(w, 'after-water'), ce = checkpoint(c, 'after-water');
  ensure(wa && ca && we && ce, 'both observation windows exist');
  const ws = w.observations.suppression, cs = c.observations.suppression;
  ensure(ws.status === 'observed' && cs.status === 'water-free-control', 'water rate gate and explicit control');
  const overlap = Math.min(we.time, ce.time) - Math.max(wa.time, ca.time);
  ensure(overlap >= 1 && ce.time >= wa.time && ce.time <= we.time, 'control endpoint lies within water observation window with >=1 second overlap', { overlap, water: [wa.time, we.time], control: [ca.time, ce.time] });
  const waterRateUpper = ws.rateUpper;
  const controlRateLower = (cs.suppressed.burnedKg - cs.suppressed.noiseKg) / cs.suppressed.seconds;
  ensure(controlRateLower > 0 && waterRateUpper < 0.01 * controlRateLower, 'resolved control reaction versus water window', { waterRateUpperKgPerS: waterRateUpper, controlRateLowerKgPerS: controlRateLower });
  const raw = await load(ce.rawSnapshot), s = raw.data, f = s.thermal.fields;
  const eligible = [];
  for (let i = 0; i < s.width * s.height; i++) {
    const capacity = 2000 * f.fuelVapourKg[i] + 918 * f.oxygenKg[i] + 1500 * f.productsKg[i] + 1860 * f.steamKg[i] + 1040 * f.inertKg[i];
    const temperature = capacity > 0 ? 293.15 + f.gasEnergyJ[i] / capacity : 293.15;
    if (!s.solid[i] && temperature >= 600 && f.fuelVapourKg[i] > 0 && f.oxygenKg[i] > 0) eligible.push({ cell: i, temperatureK: temperature, fuelVapourKg: f.fuelVapourKg[i], oxygenKg: f.oxygenKg[i] });
  }
  ensure(eligible.length > 0, 'control endpoint retains fuel, oxygen and reaction-temperature cells', eligible);
  ensure(we.inventory.phaseMaximumTemperatureK.gas < 600, 'water endpoint gas below model reaction threshold', we.inventory.phaseMaximumTemperatureK.gas);
  ensure(ws.remainingFuelFraction > 0.2, 'water suppression retains >20% of initial liquid fuel', ws.remainingFuelFraction);
  result.measurements = {
    baselineTime: wb.time, overlapSeconds: overlap,
    water: { seconds: ws.suppressed.seconds, burnedKg: ws.suppressed.burnedKg, noiseKg: ws.suppressed.noiseKg, rateUpperKgPerS: waterRateUpper, remainingFuelFraction: ws.remainingFuelFraction, acceptedWaterM3: wa.ledger.acceptedWaterM3 - wb.ledger.acceptedWaterM3 },
    control: { seconds: cs.suppressed.seconds, burnedKg: cs.suppressed.burnedKg, rateLowerKgPerS: controlRateLower, eligibleEndpointCells: eligible, rawSnapshotSha256: raw.sha256 },
  };
  result.ok = true;
} catch (error) { result.error = error.stack ?? String(error); process.exitCode = 1; }
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(result, null, 2));
console.log(`${result.ok ? 'PASS' : 'FAIL'} reduced-model water/control comparison: ${output}`);
if (result.error) console.error(result.error);
