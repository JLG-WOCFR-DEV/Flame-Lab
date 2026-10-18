#!/usr/bin/env node
/** Offline, explicit comparison. Never launches a process or touches a GPU. */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

const MODE = 'semi-lagrangian-v1', TARGET = 5, ENERGY_RTOL = 1e-4;
const args = process.argv.slice(2), options = {};
for (let i = 0; i < args.length; i += 2) {
  const key = args[i]?.slice(2);
  if (!['central', 'spread', 'out'].includes(key) || !args[i].startsWith('--')
    || !args[i + 1] || args[i + 1].startsWith('--') || options[key]) throw new Error('CLI: --central rapport --spread rapport --out dossier-neuf');
  options[key] = resolve(args[i + 1]);
}
if (!options.central || !options.spread || !options.out) throw new Error('Les trois options sont requises.');
const result = { schema: 'flame-lab-liquid-source-layout-comparison-v1', ok: false,
  targetSeconds: TARGET, energyRelativeTolerance: ENERGY_RTOL, inputs: options,
  scope: 'Offline scalar interpolation only; original endpoint images and profiles; no local reaction-rate field.',
  checks: [], layouts: {}, differencesSpreadMinusCentral: {}, error: null };
const finite = x => typeof x === 'number' && Number.isFinite(x);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function check(ok, label, details = null) {
  result.checks.push({ ok: Boolean(ok), label, details });
  if (!ok) throw new Error(`${label}: ${JSON.stringify(details)}`);
}
async function json(path, expectedHash) {
  const bytes = await readFile(path), sha256 = hash(bytes);
  if (expectedHash) check(sha256 === expectedHash, 'file SHA-256 matches recorded provenance', path);
  return { value: JSON.parse(bytes), sha256, path };
}
function energyCheck(value, time, label) {
  check(finite(value) && Math.abs(value - 100 * time) <= ENERGY_RTOL * 100 * time,
    `${label}: delivered energy agrees with 100 W × simulated time`, { actualJ: value, expectedJ: 100 * time, relativeTolerance: ENERGY_RTOL });
}
function moments(weights, dx) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) return { total: 0, centerXM: null, rmsWidthXM: null };
  const centerXM = weights.reduce((s, w, i) => s + w * (i + .5) * dx, 0) / sum;
  return { total: sum, centerXM, rmsWidthXM: Math.sqrt(weights.reduce((s, w, i) => s + w * ((i + .5) * dx - centerXM) ** 2, 0) / sum) };
}
function metrics(raw) {
  const n = 64 * 48, f = raw.thermal?.fields;
  check(raw.width === 64 && raw.height === 48 && raw.dx === .005 && raw.dy === .005
    && raw.depth === .025 && raw.thermal?.mode === 'reactive-v1', 'resolved fixture snapshot geometry');
  const arrays = [raw.alphaF, raw.alphaW, raw.solid, ...Object.values(f ?? {})];
  check(f && arrays.every(a => Array.isArray(a) && a.length === n && a.every(x => finite(x) && x >= 0))
    && raw.alphaF.every(x => x <= 1) && raw.alphaW.every(x => x <= 1), 'finite nonnegative snapshot fields');
  const cell = raw.dx * raw.dy * raw.depth;
  const mass = raw.alphaF.map(a => a * cell * 750);
  const fuelT = mass.map((m, i) => m > 0 ? 293.15 + f.fuelEnergyJ[i] / (m * 2200) : 293.15);
  const gasT = f.gasEnergyJ.map((e, i) => {
    const c = 2000 * f.fuelVapourKg[i] + 918 * f.oxygenKg[i] + 1500 * f.productsKg[i] + 1860 * f.steamKg[i] + 1040 * f.inertKg[i];
    return c > 0 ? 293.15 + e / c : 293.15;
  });
  check([...fuelT, ...gasT].every(finite), 'finite reconstructed temperatures');
  const scalars = {}, groups = {};
  for (const [name, predicate] of Object.entries({ all: a => a > 0, bulk: a => a > .95,
    trace: a => a > 0 && a < .001, hotTrace: (a, t) => a > 0 && a < .001 && t > 1000 })) {
    const indices = raw.alphaF.flatMap((a, i) => !raw.solid[i] && predicate(a, fuelT[i]) ? [i] : []);
    const kg = indices.reduce((s, i) => s + mass[i], 0), joules = indices.reduce((s, i) => s + f.fuelEnergyJ[i], 0);
    groups[name] = { count: indices.length, massKg: kg, sensibleJ: joules,
      meanK: kg > 0 ? 293.15 + joules / (kg * 2200) : null,
      minK: indices.length ? Math.min(...indices.map(i => fuelT[i])) : null,
      maxK: indices.length ? Math.max(...indices.map(i => fuelT[i])) : null };
  }
  for (const [name, group] of Object.entries(groups)) {
    group.massFraction = groups.all.massKg > 0 ? group.massKg / groups.all.massKg : null;
    group.sensibleFraction = groups.all.sensibleJ > 0 ? group.sensibleJ / groups.all.sensibleJ : null;
    for (const [key, value] of Object.entries(group)) scalars[`fuel.${name}.${key}`] = value;
  }
  for (const [key, value] of Object.entries(raw.thermal.ledger)) {
    check(finite(value), 'finite thermal ledger', key); scalars[`ledger.${key}`] = value;
  }
  scalars.fuelVapourKg = f.fuelVapourKg.reduce((a, b) => a + b, 0);
  scalars.gasEnergyJ = f.gasEnergyJ.reduce((a, b) => a + b, 0);
  const eligible = i => !raw.solid[i] && gasT[i] >= 600 && f.fuelVapourKg[i] > 0 && f.oxygenKg[i] > 0;
  scalars.reactionEligibleCells = gasT.filter((_, i) => eligible(i)).length;
  const rows = [.045, .065, .105].map(targetYM => {
    // Select the row containing the requested physical height; report its actual centre.
    const row = Math.floor(targetYM / raw.dy + 1e-10), actualYM = (row + .5) * raw.dy;
    const gasEnergyJ = Array.from({ length: 64 }, (_, x) => raw.solid[row * 64 + x] ? 0 : f.gasEnergyJ[row * 64 + x]);
    const fuelVapourKg = Array.from({ length: 64 }, (_, x) => raw.solid[row * 64 + x] ? 0 : f.fuelVapourKg[row * 64 + x]);
    const entry = { targetYM, row, actualYM, gasEnergyJ, fuelVapourKg,
      gasTemperatureK: gasT.slice(row * 64, (row + 1) * 64),
      eligibleCells: Array.from({ length: 64 }, (_, x) => eligible(row * 64 + x)).filter(Boolean).length };
    scalars[`row${row}.eligibleCells`] = entry.eligibleCells;
    for (const [name, weights] of Object.entries({ gasEnergy: gasEnergyJ, vapour: fuelVapourKg })) {
      entry[name] = moments(weights, raw.dx);
      for (const [key, value] of Object.entries(entry[name])) scalars[`row${row}.${name}.${key}`] = value;
    }
    return entry;
  });
  return { scalars, rows };
}
async function layout(name, spread) {
  const input = await json(options[name]), r = input.value, c = r.config;
  check(r.schema === 'flame-lab-liquid-advection-time-comparison-v1' && r.ok && !r.error
    && r.checks.length > 0 && r.checks.every(c => c.ok), `${name}: upstream comparison passed`);
  check(c.mode === MODE && c.targetSeconds === TARGET && c.watts === 100 && c.igniterX === .16
    && c.igniterY === .0325 && c.igniterRadius === .01 && c.igniterSpread === spread,
  `${name}: fixed source protocol`, c);
  check(r.sourceSha256?.fixture && Object.values(r.sourceSha256).every(h => /^[a-f0-9]{64}$/.test(h)), `${name}: source hash manifest`);
  const fixture = await json(c.fixture, r.sourceSha256.fixture);
  check(same(fixture.value.domain, { width: .32, height: .24, depth: .025, nx: 64, ny: 48 })
    && fixture.value.thermalMode === 'reactive-v1', `${name}: resolved fixture`);
  const b = r.brackets[MODE];
  check(b && b.upper.steps === b.lower.steps + 1 && b.lower.time <= TARGET && b.upper.time >= TARGET
    && b.upper.time > b.lower.time, `${name}: adjacent bracket encloses target`, b && { lower: b.lower.time, upper: b.upper.time });
  const endpoints = [];
  for (const endpoint of [b.lower, b.upper]) {
    const run = r.runs.find(v => v.mode === MODE && v.heatSteps === endpoint.steps);
    check(run && run.reportSha256 && endpoint.rawSnapshotSha256 && run.rawSnapshotSha256 === endpoint.rawSnapshotSha256,
      `${name}: endpoint replay provenance`);
    const child = (await json(run.report, run.reportSha256)).value;
    check(child.ok && !child.error && child.checks.every(v => v.ok) && child.runtimeErrorCount === 0
      && child.pageErrors.length === 0 && same(child.sourceSha256Before, r.sourceSha256)
      && same(child.sourceSha256Before, child.sourceSha256After) && same(child.fixture, fixture.value), `${name}: endpoint campaign and sources`);
    check(child.config.igniterSpread === spread && child.config.velocityAdvection === MODE
      && child.config.heatSteps === endpoint.steps && child.drive === 'explicit-substeps', `${name}: endpoint protocol`);
    const commands = child.phases.find(p => p.label === 'heated')?.command;
    const count = spread === 0 ? 1 : 4;
    check(commands?.length === count && commands.every((v, k) => v.tool === 'ignite' && v.y === .0325
      && Math.abs(v.x - (.16 - spread / 2 + (count === 1 ? 0 : k * spread / 3))) < 1e-14
      && v.radius === .01 && v.ignitionWatts === 100 / count && v.litresPerSecond === 0), `${name}: actual source commands`, commands);
    const checkpoint = child.checkpoints.find(v => v.label === 'heated');
    const rawFile = await json(endpoint.rawSnapshot, endpoint.rawSnapshotSha256), raw = rawFile.value;
    check(raw.time === endpoint.time && raw.steps === endpoint.steps && raw.velocityAdvection === MODE
      && checkpoint.time === raw.time && checkpoint.steps === raw.steps && checkpoint.rawSnapshot === endpoint.rawSnapshot
      && checkpoint.fieldSha256 === raw.fieldSha256 && raw.fieldSha256 === endpoint.fieldSha256,
    `${name}: raw state matches bracket and checkpoint`);
    const fields = [raw.alphaW, raw.alphaF, raw.u, raw.v, ...Object.values(raw.thermal.fields)];
    const fieldBytes = Buffer.concat(fields.map(values => Buffer.from(new Float32Array(values).buffer)));
    check(hash(fieldBytes) === raw.fieldSha256, `${name}: reconstructed f32 field SHA-256`);
    const measured = metrics(raw);
    energyCheck(raw.thermal.ledger.igniterEnergy, raw.time, `${name}/${raw.steps}`);
    const imagePaths = {};
    for (const kind of ['visual', 'diagnostic']) {
      imagePaths[kind] = join(run.output, `display-${kind}.png`);
      const capture = child.checkpoints.find(v => v.label === `display-${kind}`);
      check(child.screenshots.includes(imagePaths[kind]) && capture?.time === raw.time
        && capture.steps === raw.steps && capture.fieldSha256 === raw.fieldSha256,
      `${name}: display capture belongs to endpoint`, kind);
    }
    endpoints.push({ time: raw.time, steps: raw.steps, path: rawFile.path, sha256: rawFile.sha256, imagePaths, ...measured });
  }
  const fraction = (TARGET - endpoints[0].time) / (endpoints[1].time - endpoints[0].time);
  const atTarget = Object.fromEntries(Object.keys(endpoints[0].scalars).map(key => {
    const a = endpoints[0].scalars[key], z = endpoints[1].scalars[key];
    return [key, a === null || z === null ? null : a + fraction * (z - a)];
  }));
  energyCheck(atTarget['ledger.igniterEnergy'], TARGET, name);
  const nearest = TARGET - endpoints[0].time <= endpoints[1].time - TARGET ? endpoints[0] : endpoints[1];
  const images = r.images[MODE];
  check(images.actualTime === nearest.time && images.sourceHeatSteps === nearest.steps
    && images.deltaSeconds === nearest.time - TARGET
    && images.visual === nearest.imagePaths.visual && images.diagnostic === nearest.imagePaths.diagnostic,
  `${name}: images identify nearest real endpoint`);
  const imageHashes = {};
  for (const kind of ['visual', 'diagnostic']) imageHashes[kind] = hash(await readFile(images[kind]));
  return { input: { path: input.path, sha256: input.sha256 }, sourceSha256: r.sourceSha256,
    fixtureSha256: fixture.sha256, endpoints, interpolationFraction: fraction, atTarget,
    bracketBurnedFuelSlopeKgPerS: (endpoints[1].scalars['ledger.burnedFuel'] - endpoints[0].scalars['ledger.burnedFuel']) / (endpoints[1].time - endpoints[0].time),
    images: { ...images, sha256: imageHashes } };
}
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
function html() {
  const cards = Object.entries(result.layouts).map(([name, v]) => `<section><h2>${esc(name)}</h2><p>État réel : ${v.images.actualTime.toFixed(9)} s ; Δt=${v.images.deltaSeconds.toExponential(3)} s ; ${v.images.sourceHeatSteps} sous-pas. Pixels non interpolés.</p>${['visual', 'diagnostic'].map(k => `<img alt="${name} ${k}" src="${esc(relative(options.out, v.images[k]).split('/').map(encodeURIComponent).join('/'))}">`).join('')}</section>`).join('');
  const keys = Object.keys(result.layouts.central?.atTarget ?? {});
  const display = n => n == null ? 'sans support' : Number(n).toPrecision(8);
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Sources à 5 s</title><style>body{font:15px system-ui;margin:2rem;background:#14191f;color:#eee}article{display:flex;gap:1rem}section{flex:1;min-width:0}img{width:49%}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:.35rem;border-bottom:1px solid #53606b}code{overflow-wrap:anywhere}</style><h1>Disposition de source — ${result.ok ? 'contrôles PASS' : 'FAIL'}</h1><p>Interpolation des scalaires à 5 s uniquement. Profils complets des deux états dans comparison.json. Comptages et extrema interpolés sont des estimations, pas un état physique reconstruit. Carte d’éligibilité ≠ réaction locale. Aucun critère « plus large = meilleur ».</p>${result.error ? `<pre>${esc(result.error)}</pre>` : ''}<article>${cards}</article><table><tr><th>Métrique</th><th>Centrale</th><th>Élargie</th><th>Élargie − centrale</th></tr>${keys.map(k => `<tr><td>${esc(k)}</td><td>${display(result.layouts.central.atTarget[k])}</td><td>${display(result.layouts.spread?.atTarget[k])}</td><td>${display(result.differencesSpreadMinusCentral[k])}</td></tr>`).join('')}</table></html>`;
}
let created = false;
try {
  await mkdir(dirname(options.out), { recursive: true });
  await mkdir(options.out); created = true;
  result.layouts.central = await layout('central', 0);
  result.layouts.spread = await layout('spread', .02);
  check(same(result.layouts.central.sourceSha256, result.layouts.spread.sourceSha256), 'identical source and fixture hashes across layouts');
  for (const [key, a] of Object.entries(result.layouts.central.atTarget)) {
    const b = result.layouts.spread.atTarget[key];
    result.differencesSpreadMinusCentral[key] = a === null || b === null ? null : b - a;
  }
  result.ok = true;
} catch (error) { result.error = error.stack ?? String(error); process.exitCode = 1; }
if (created) {
  await writeFile(join(options.out, 'comparison.json'), JSON.stringify(result, null, 2));
  await writeFile(join(options.out, 'comparison.html'), html());
}
console.log(`[liquid-source-layouts] ${result.ok ? 'PASS' : 'FAIL'} ${options.out}`);
if (result.error) console.error(result.error);
