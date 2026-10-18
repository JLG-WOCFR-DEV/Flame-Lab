#!/usr/bin/env node
/** Bounded, explicit replay search for selected liquid velocity transports.
 * The child campaign owns all GPU work and snapshots only at phase boundaries.
 * This script never starts a server or reads a GPU buffer per frame.
 */
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const runner = join(root, 'scripts/liquids/run-liquid-thermal-campaign.mjs');
const args = process.argv.slice(2);
function option(name, fallback = null) {
  const matches = args.flatMap((value, index) => value === `--${name}` ? [index] : []);
  if (matches.length > 1) throw new Error(`--${name} fourni plusieurs fois`);
  if (!matches.length) return fallback;
  const value = args[matches[0] + 1];
  if (!value || value.startsWith('--')) throw new Error(`--${name} attend une valeur`);
  return value;
}
const config = {
  url: option('url'), targetSeconds: Number(option('target-seconds', '1.5')),
  maxSteps: Number(option('max-steps', '1200')),
  fixture: resolve(option('fixture', join(root, 'scripts/liquids/fixtures/finite-fuel-5ml.json'))),
  watts: Number(option('watts', '5000')),
  igniterX: Number(option('igniter-x', '1')),
  igniterY: Number(option('igniter-y', '0.18')),
  igniterRadius: Number(option('igniter-radius', '0.12')),
  igniterSpread: Number(option('igniter-spread', '0')),
  mode: option('mode', 'both'),
  output: resolve(option('out', join(root, 'artifacts/liquids',
    `advection-time-${new Date().toISOString().replaceAll(':', '-')}`))),
};
const modes = config.mode === 'both'
  ? ['semi-lagrangian-v1', 'maccormack-bounded-v1'] : [config.mode];
const expectedIgniter = config.igniterSpread === 0
  ? [{ pointerId: 201, tool: 'ignite', x: config.igniterX, y: config.igniterY,
    radius: config.igniterRadius, litresPerSecond: 0, ignitionWatts: config.watts }]
  : Array.from({ length: 4 }, (_, i) => ({ pointerId: 201 + i, tool: 'ignite',
    x: config.igniterX - config.igniterSpread / 2 + i * config.igniterSpread / 3,
    y: config.igniterY, radius: config.igniterRadius, litresPerSecond: 0,
    ignitionWatts: config.watts / 4 }));
const result = {
  schema: 'flame-lab-liquid-advection-time-comparison-v1', ok: false,
  startedAt: new Date().toISOString(), config,
  scope: 'Constant requested igniter and fixture, reactive 64 × 48, explicit substeps; numerical comparison at a declared simulated time.',
  checks: [], runs: [], brackets: {}, metrics: {}, images: {},
  metricDifferencesCorrectedMinusBaseline: null, error: null,
};
const finite = value => typeof value === 'number' && Number.isFinite(value);
function ensure(condition, label, details) {
  result.checks.push({ label, ok: Boolean(condition), details });
  if (!condition) throw new Error(`${label}: ${JSON.stringify(details ?? null)}`);
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const checkpoint = (report, label) => report.checkpoints.find(value => value.label === label);
const boundedText = (previous, chunk) => (previous + chunk).slice(-65536);

async function childCampaign(mode, steps, output) {
  const childArgs = [runner, '--url', config.url, '--out', output,
    '--fixture', config.fixture,
    '--explicit-substeps', '--heat-steps', String(steps), '--off-steps', '2',
    '--water-steps', '0', '--quench-steps', '0', '--relight-steps', '0',
    '--max-phase-steps', String(Math.max(1200, config.maxSteps)),
    '--pause-frames', '2', '--watts', String(config.watts), '--water-lps', '0.1',
    '--igniter-x', String(config.igniterX), '--igniter-y', String(config.igniterY),
    '--igniter-radius', String(config.igniterRadius), '--igniter-spread', String(config.igniterSpread),
    '--velocity-advection', mode, '--compare-display'];
  return await new Promise((resolveChild, rejectChild) => {
    const child = spawn(process.execPath, childArgs, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout = boundedText(stdout, chunk.toString()); });
    child.stderr.on('data', chunk => { stderr = boundedText(stderr, chunk.toString()); });
    child.once('error', rejectChild);
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    }, 720000);
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolveChild({ code, signal, stdout, stderr });
    });
  });
}

function sourceIdentity(report) {
  return report.sourceSha256Before;
}
function verifyCampaign(report, mode, steps, fixture, fixtureSha256) {
  ensure(report.schema === 'flame-lab-liquid-thermal-campaign-v1' && report.ok && !report.error,
    `${mode}/${steps}: child campaign passed`, report.error);
  ensure(report.checks.every(value => value.ok) && report.runtimeErrorCount === 0
    && report.pageErrors.length === 0, `${mode}/${steps}: all numerical and runtime checks passed`,
    { failed: report.checks.filter(value => !value.ok), runtimeErrorCount: report.runtimeErrorCount, pageErrors: report.pageErrors });
  ensure(report.drive === 'explicit-substeps' && report.config.explicitSubsteps === true
    && report.config.velocityAdvection === mode && report.config.heatSteps === steps
    && report.config.offSteps === 2 && report.config.waterSteps === 0
    && report.config.quenchSteps === 0 && report.config.relightSteps === 0
    && report.config.maxPhaseSteps === Math.max(1200, config.maxSteps)
    && report.config.compareDisplay === true && report.config.watts === config.watts
    && report.config.fixture === config.fixture
    && report.config.igniterX === config.igniterX
    && report.config.igniterY === config.igniterY
    && report.config.igniterRadius === config.igniterRadius
    && report.config.igniterSpread === config.igniterSpread
    && report.config.pauseFrames === 2, `${mode}/${steps}: fixed explicit command protocol`, report.config);
  ensure(report.commandPosition?.x === config.igniterX && report.commandPosition?.y === config.igniterY
    && report.commandPosition?.radius === config.igniterRadius,
  `${mode}/${steps}: reported igniter position matches request`, report.commandPosition);
  ensure(same(report.igniterCommands, expectedIgniter),
    `${mode}/${steps}: reported igniter command array matches request`, report.igniterCommands);
  ensure(report.budgets?.unit === 'substeps' && report.budgets.heat === steps
    && report.budgets.off === 2 && report.budgets.water === 0
    && report.budgets.quench === 0 && report.budgets.relight === 0,
  `${mode}/${steps}: exact phase budgets`, report.budgets);
  const hotPhase = report.phases.find(value => value.label === 'heated');
  const offPhase = report.phases.find(value => value.label === 'igniter-off');
  ensure(hotPhase && offPhase && same(hotPhase.command, expectedIgniter)
    && same(offPhase.command, []), `${mode}/${steps}: constant requested igniter and empty off command`,
    { heated: hotPhase?.command, off: offPhase?.command });
  ensure(report.fixture?.thermalMode === 'reactive-v1' && report.fixture?.domain?.nx === 64
    && report.fixture?.domain?.ny === 48 && same(report.fixture, fixture)
    && report.sourceSha256Before?.fixture === fixtureSha256,
  `${mode}/${steps}: exact requested reactive 64 × 48 fixture and source hash`);
  ensure(same(report.sourceSha256Before, report.sourceSha256After)
    && report.sourceSha256Before?.fixture, `${mode}/${steps}: sources unchanged during replay`);
  ensure(report.checkpoints.every(value => value.velocityAdvection === mode),
    `${mode}/${steps}: snapshot mode matches request`);
  const heated = checkpoint(report, 'heated');
  ensure(heated && heated.steps === steps && finite(heated.time) && heated.time > 0,
    `${mode}/${steps}: heated checkpoint committed exact steps`, heated);
  ensure(checkpoint(report, 'initial')?.steps === 0 && checkpoint(report, 'initial')?.time === 0,
    `${mode}/${steps}: initial state starts at time zero`);
  return heated;
}

function metrics(snapshot) {
  const { width, height, dx, dy, solid, alphaW, alphaF, u, v } = snapshot;
  const thermal = snapshot.thermal?.fields;
  ensure(width === 64 && height === 48 && thermal && u.length === 65 * 48 && v.length === 64 * 49,
    'raw heated snapshot dimensions and thermal fields');
  let heatWeight = 0, weightedX = 0, weightedY = 0;
  let weightedX2 = 0, weightedY2 = 0, hotCells = 0, velocitySum2 = 0, fluidCells = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (solid[i]) continue;
    const masses = [thermal.fuelVapourKg[i], thermal.oxygenKg[i], thermal.productsKg[i],
      thermal.steamKg[i], thermal.inertKg[i]];
    const capacity = 2000 * masses[0] + 918 * masses[1] + 1500 * masses[2]
      + 1860 * masses[3] + 1040 * masses[4];
    const energy = thermal.gasEnergyJ[i];
    const temperature = capacity > 0 ? 293.15 + energy / capacity : 293.15;
    if (!finite(capacity) || capacity < 0 || !finite(energy) || energy < 0
      || !finite(temperature)) throw new Error(`Cellule ${i}: métrique thermique non finie.`);
    if (temperature >= 600) hotCells++;
    const px = (x + .5) * dx, py = (y + .5) * dy;
    heatWeight += energy;
    weightedX += energy * px; weightedY += energy * py;
    weightedX2 += energy * px * px; weightedY2 += energy * py * py;
    const cellU = .5 * (u[y * (width + 1) + x] + u[y * (width + 1) + x + 1]);
    const cellV = .5 * (v[y * width + x] + v[(y + 1) * width + x]);
    if (!finite(cellU) || !finite(cellV)) throw new Error(`Cellule ${i}: vitesse non finie.`);
    velocitySum2 += cellU * cellU + cellV * cellV;
    fluidCells++;
  }
  ensure(heatWeight > 0 && fluidCells > 0 && finite(heatWeight) && finite(velocitySum2),
    'positive heat support and finite velocity metric');
  const centerX = weightedX / heatWeight, centerY = weightedY / heatWeight;
  const widthX = Math.sqrt(Math.max(0, weightedX2 / heatWeight - centerX * centerX));
  const widthY = Math.sqrt(Math.max(0, weightedY2 / heatWeight - centerY * centerY));
  const values = {
    gasEnergyWeightedCenterXM: centerX,
    gasEnergyWeightedCenterYM: centerY,
    gasEnergyWeightedRmsWidthXM: widthX,
    gasEnergyWeightedRmsWidthYM: widthY,
    gasTemperatureAtLeast600AreaM2: hotCells * dx * dy,
    meanCellCenteredSpeedSquaredM2PerS2: velocitySum2 / fluidCells,
  };
  ensure(Object.values(values).every(finite), 'finite declared metrics', values);
  return values;
}

function interpolate(lower, upper, target) {
  const span = upper.time - lower.time;
  ensure(finite(span) && span > 0, 'strictly increasing adjacent simulated clocks',
    { lower: lower.time, upper: upper.time });
  const fraction = (target - lower.time) / span;
  ensure(fraction >= -1e-9 && fraction <= 1 + 1e-9, 'target within adjacent clocks', fraction);
  return Object.fromEntries(Object.keys(lower.metrics).map(key => [key,
    lower.metrics[key] + fraction * (upper.metrics[key] - lower.metrics[key])]));
}

async function main() {
  ensure(args.every((value, index) => !value.startsWith('--') ||
    ['--url', '--target-seconds', '--max-steps', '--fixture', '--watts', '--igniter-x',
      '--igniter-y', '--igniter-radius', '--igniter-spread', '--mode', '--out'].includes(value)), 'known CLI options');
  ensure(config.url && ['http:', 'https:'].includes(new URL(config.url).protocol),
    '--url points to an existing HTTP(S) server');
  ensure(finite(config.targetSeconds) && config.targetSeconds > 0 && config.targetSeconds <= 10,
    'target simulated seconds in (0,10]');
  ensure(Number.isInteger(config.maxSteps) && config.maxSteps >= 3 && config.maxSteps <= 6000,
    'max-steps integer in [3,6000]');
  ensure(['both', 'semi-lagrangian-v1', 'maccormack-bounded-v1'].includes(config.mode),
    'known mode selection', config.mode);
  const fixtureBytes = await readFile(config.fixture);
  const fixtureSha256 = sha256(fixtureBytes);
  const fixture = JSON.parse(fixtureBytes);
  ensure(fixture?.thermalMode === 'reactive-v1' && fixture?.domain?.nx === 64
    && fixture?.domain?.ny === 48 && finite(fixture.domain.width)
    && finite(fixture.domain.height) && fixture.domain.width > 0 && fixture.domain.height > 0,
  'requested fixture is reactive 64 × 48 with finite positive dimensions');
  ensure(finite(config.watts) && config.watts > 0 && config.watts <= 5000,
    'igniter watts in (0,5000]', config.watts);
  ensure(finite(config.igniterX) && config.igniterX >= 0 && config.igniterX <= fixture.domain.width
    && finite(config.igniterY) && config.igniterY >= 0 && config.igniterY <= fixture.domain.height,
    'igniter coordinates finite and within requested fixture domain',
    {x:config.igniterX,y:config.igniterY,width:fixture.domain.width,height:fixture.domain.height});
  ensure(finite(config.igniterRadius) && config.igniterRadius >= .005 && config.igniterRadius <= .25,
    'igniter radius within command limits [0.005,0.25]', config.igniterRadius);
  ensure(finite(config.igniterSpread) && config.igniterSpread >= 0
    && config.igniterX - config.igniterSpread / 2 >= 0
    && config.igniterX + config.igniterSpread / 2 <= fixture.domain.width,
    'igniter spread finite with all centers within requested fixture domain',
    {centerX:config.igniterX,spread:config.igniterSpread,width:fixture.domain.width});
  const comparisonSource = sha256(await readFile(fileURLToPath(import.meta.url)));
  const cache = new Map();
  let commonSources = null, commonFixture = null;
  const cap = Math.ceil(Math.log2(config.maxSteps)) + 3;
  async function evaluate(mode, steps) {
    ensure(Number.isInteger(steps) && steps >= 2 && steps <= config.maxSteps,
      'replay step count in bounds', { mode, steps });
    const key = `${mode}/${steps}`;
    if (cache.has(key)) return cache.get(key);
    const modeRuns = result.runs.filter(value => value.mode === mode).length;
    ensure(modeRuns < cap, `${mode}: bounded replay count`, { cap, modeRuns });
    const output = join(config.output, 'replays', mode, `heat-${String(steps).padStart(4, '0')}`);
    const entry = { mode, heatSteps: steps, output, report: join(output, 'report.json') };
    result.runs.push(entry);
    const child = await childCampaign(mode, steps, output);
    entry.child = child;
    let report;
    try { report = JSON.parse(await readFile(entry.report, 'utf8')); }
    catch (error) { throw new Error(`${key}: child report unavailable after exit ${child.code}: ${error}`); }
    entry.reportSha256 = sha256(await readFile(entry.report));
    ensure(child.code === 0 && child.signal === null, `${key}: child process exited successfully`, child);
    const heated = verifyCampaign(report, mode, steps, fixture, fixtureSha256);
    if (commonSources === null) commonSources = sourceIdentity(report);
    ensure(same(sourceIdentity(report), commonSources), `${key}: identical runtime, fixture and runner hashes across every replay`);
    if (commonFixture === null) commonFixture = report.fixture;
    ensure(same(report.fixture, commonFixture), `${key}: identical logical fixture across every replay`);
    const rawPath = resolve(heated.rawSnapshot);
    const rawBytes = await readFile(rawPath);
    const raw = JSON.parse(rawBytes);
    ensure(raw.steps === steps && raw.time === heated.time && raw.velocityAdvection === mode,
      `${key}: raw heated state matches checkpoint`, { rawSteps: raw.steps, rawTime: raw.time, summary: heated });
    const value = { mode, steps, time: heated.time, rawSnapshot: rawPath,
      rawSnapshotSha256: sha256(rawBytes), fieldSha256: heated.fieldSha256,
      metrics: metrics(raw), output };
    entry.time = value.time; entry.rawSnapshot = rawPath;
    entry.rawSnapshotSha256 = value.rawSnapshotSha256;
    entry.fieldSha256 = value.fieldSha256;
    cache.set(key, value);
    return value;
  }
  for (const mode of modes) {
    let lower = await evaluate(mode, 2);
    let upper = await evaluate(mode, config.maxSteps);
    ensure(lower.time <= config.targetSeconds && config.targetSeconds <= upper.time,
      `${mode}: target reachable between heat 2 and max-steps`,
      { target: config.targetSeconds, lower: lower.time, upper: upper.time });
    while (upper.steps - lower.steps > 1) {
      const middle = await evaluate(mode, Math.floor((lower.steps + upper.steps) / 2));
      ensure(lower.time <= middle.time && middle.time <= upper.time,
        `${mode}: monotone simulated time`, { lower, middle, upper });
      if (middle.time <= config.targetSeconds) lower = middle;
      else upper = middle;
    }
    ensure(upper.steps === lower.steps + 1 && lower.time <= config.targetSeconds
      && config.targetSeconds <= upper.time, `${mode}: adjacent bracket encloses target`,
      { lowerSteps: lower.steps, upperSteps: upper.steps, lowerTime: lower.time, upperTime: upper.time });
    const closest = config.targetSeconds - lower.time <= upper.time - config.targetSeconds ? lower : upper;
    result.brackets[mode] = { lower, upper, closestSteps: closest.steps,
      closestTime: closest.time, closestDeltaSeconds: closest.time - config.targetSeconds,
      interpolationFraction: (config.targetSeconds - lower.time) / (upper.time - lower.time) };
    result.metrics[mode] = interpolate(lower, upper, config.targetSeconds);
    result.images[mode] = {
      visual: join(closest.output, 'display-visual.png'),
      diagnostic: join(closest.output, 'display-diagnostic.png'),
      actualTime: closest.time, deltaSeconds: closest.time - config.targetSeconds,
      sourceHeatSteps: closest.steps,
    };
  }
  if (config.mode === 'both') {
    result.metricDifferencesCorrectedMinusBaseline = Object.fromEntries(
      Object.keys(result.metrics[modes[0]]).map(key => [key,
        result.metrics[modes[1]][key] - result.metrics[modes[0]][key]]));
  }
  ensure(sha256(await readFile(fileURLToPath(import.meta.url))) === comparisonSource,
    'comparison script unchanged during all replays');
  result.sourceSha256 = commonSources;
  result.replayCapPerMode = cap;
  result.ok = true;
}

let outputCreated = false;
try {
  await mkdir(dirname(config.output), { recursive: true });
  await mkdir(config.output, { recursive: false });
  outputCreated = true;
  await main();
} catch (error) {
  result.error = error?.stack ?? String(error);
  process.exitCode = 1;
} finally {
  result.finishedAt = new Date().toISOString();
  if (outputCreated) {
    const reportPath = join(config.output, 'comparison.json');
    await writeFile(reportPath, JSON.stringify(result, null, 2));
    console.log(`[liquid-advection-time] ${result.ok ? 'PASS' : 'FAIL'} ${reportPath}`);
  }
  if (result.error) console.error(result.error);
}
