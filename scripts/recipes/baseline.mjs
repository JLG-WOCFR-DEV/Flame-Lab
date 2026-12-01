import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { METHOD, IDS, TIER, TIMES, VIEWPORT, FRAMING_OFFSET, QUALITY, ENSEMBLE_QUALITY, RECIPES, C25 } from './config.mjs';
import { assertGridCalibration } from './geometry.mjs';
import { ENSEMBLE_SETS, memberLabel, memberOverrides } from './members.mjs';
import { PNG, DETECTION, FRAME_KEYS, DERIVED_KEYS, indicators, derived, tolerance } from './analysis.mjs';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const json = (value) => JSON.stringify(value, null, 2) + '\n';
export const PROTOCOL = { method: METHOD, viewport: VIEWPORT, dpr: 1, framingOffset: FRAMING_OFFSET, quality: QUALITY, times: TIMES,
  calibration: RECIPES, detection: DETECTION, clock: 'visible-native-raf-fixed-timestamp-60hz-v1' };

export async function readCapture(directory) {
  const report = JSON.parse(await readFile(join(directory, 'capture.json'), 'utf8'));
  assert.equal(report.method, METHOD); assert.equal(report.complete, true, 'Campagne incomplète.');
  assert.equal(report.sourceUnchanged, true); assert.deepEqual(report.sourceBefore, report.sourceAfter);
  assert.deepEqual(report.times, TIMES); assert.deepEqual(report.viewport, VIEWPORT);
  const quality = report.ensemble ? ENSEMBLE_QUALITY : QUALITY;
  assert.deepEqual(report.quality, quality);
  assert.equal(report.dpr, 1); assert.deepEqual(report.errors, []);
  assert.equal(report.framingOffset ?? 0, FRAMING_OFFSET);
  assert.equal(typeof report.regression, 'boolean');
  assert.deepEqual(report.injectedOverrides ?? null, report.regression ? C25 : null);
  const ensemble = report.ensemble ?? null;
  if (ensemble) {
    assert.equal(report.regression, false);
    assert.equal(report.rounds, ENSEMBLE_SETS[ensemble.set]?.length, 'Ensemble inconnu ou incomplet.');
  }
  assert.equal(report.serverAfter.state, 'stopped');
  assert.ok(Number.isInteger(report.rounds) && report.rounds >= 1);
  assert.equal(new Set(report.ids).size, report.ids.length);
  assert.ok(report.ids.length > 0 && report.ids.every((id) => IDS.includes(id)));
  for (const id of report.ids) assert.deepEqual(report.calibration[id], RECIPES[id]);
  assert.equal(report.runs.length, report.ids.length * report.rounds);
  const seen = new Set();
  for (const run of report.runs) {
    const key = `${run.round}-${run.id}`;
    assert.ok(report.ids.includes(run.id) && run.round >= 1 && run.round <= report.rounds && Number.isInteger(run.round));
    assert.ok(!seen.has(key), `Passage dupliqué : ${key}`); seen.add(key);
    assert.equal(run.engine, report.engineQuery ?? 'tsl', 'Identité du moteur réellement instancié requise.');
    assert.equal(run.conditions.engine, run.engine, 'Identité de trace incohérente.');
    if (run.engine === 'tsl' && run.framingOffset !== undefined) assert.equal(run.framingOffset, FRAMING_OFFSET);
    // Each run carries the override it really received (C47); older captures had none.
    if (ensemble) {
      assert.equal(run.member, memberLabel(ensemble.set, run.round - 1));
      assert.deepEqual(run.overrides, memberOverrides(run.id, ensemble.set, run.round - 1, ensemble.candidate ?? null));
    } else assert.deepEqual(run.overrides ?? report.injectedOverrides ?? null, report.injectedOverrides ?? null);
    assert.deepEqual(run.errors, []); assert.equal(run.observer.hidden, false); assert.equal(run.observer.error, null);
    assert.equal(run.conditions.freeze, true); assert.equal(run.conditions.gpuRequested, false);
    assert.deepEqual(run.conditions.viewport, [1280, 900, 1]); assert.equal(run.conditions.visibility, 'visible');
    const url = new URL(run.url);
    assert.equal(url.searchParams.get('preset'), run.id); assert.equal(url.searchParams.get('tier'), TIER);
    assert.equal(url.searchParams.get('engine'), report.engineQuery);
    for (const [key, value] of Object.entries(quality).filter(([key]) => key !== 'pressureCycles')) assert.equal(run.conditions[key], value);
    assert.deepEqual(run.frames.map((f) => f.time), TIMES);
    const decode = async (frame) => {
      assert.ok(typeof frame.file === 'string' && !relative(directory, resolve(directory, frame.file)).startsWith('..'));
      const bytes = await readFile(join(directory, frame.file));
      assert.equal(hash(bytes), frame.sha256, `Image altérée : ${frame.file}`);
      const image = PNG.sync.read(bytes);
      assert.equal(image.width, 1280); assert.equal(image.height, 900);
      return { bytes, image };
    };
    const background = await decode(run.background);
    assert.equal(run.background.simulationTime, 0);
    for (const frame of run.frames) {
      assert.ok(Number.isFinite(frame.simulationTime) && Math.abs(frame.time - frame.simulationTime) < 1e-7);
      assert.equal(frame.steps, Math.round(frame.time * 60)); assert.equal(frame.visible, true);
      const { image } = await decode(frame);
      frame.metrics = indicators(image, background.image, run.id, report.calibration[run.id]);
    }
    run.derived = derived(run.frames);
  }
  return report;
}

export async function writeBaselines(report, directory, baselineDirectory) {
  assert.equal(report.regression, false, 'Une régression injectée ne peut pas devenir référence.');
  assert.equal(report.engineQuery, null, 'Les références C37 sont TSL sans engine= ; comparer les autres moteurs avec check.');
  assert.equal(report.rounds, 3, 'Exactement trois passages indépendants requis.');
  assert.ok(report.gpu?.devices[0]?.deviceString, 'GPU absent de la provenance : relancer recipes:baseline.');
  const baselines = [];
  for (const id of report.ids) {
    const runs = report.runs.filter((r) => r.id === id).sort((a, b) => a.round - b.round);
    assert.deepEqual(runs.map((r) => r.round), [1, 2, 3]);
    const grid = runs[0].grid;
    for (const run of runs) assert.deepEqual(run.grid, grid, `${id} : domaine traversé par la campagne.`);
    assertGridCalibration(id, grid);
    const baseline = { schemaVersion: 1, id, protocol: { ...PROTOCOL, calibration: { [id]: report.calibration[id] } }, grid,
      provenance: { startedAt: report.startedAt, finishedAt: report.finishedAt, commit: report.commit,
        browser: report.browser, headless: report.headless, gpu: report.gpu, host: report.host, sourceHashes: report.sourceBefore,
        captureSha256: hash(await readFile(join(directory, 'capture.json'))),
        note: 'Trois passages ; référence illustrée = passage 2. Tolérance = max(résolution, 2 × étendue mesurée). Matériel local uniquement.' },
      frames: [], derived: {}, observations: runs.map((r) => ({ round: r.round, camera: r.camera, framingOffset: r.framingOffset, profile: r.profile,
        background: r.background, frames: r.frames, derived: r.derived })) };
    for (let i = 0; i < TIMES.length; i++) {
      const sample = runs[1].frames[i], bytes = await readFile(join(directory, sample.file));
      baseline.frames.push({ time: TIMES[i], image: { encoding: 'png-base64', sha256: hash(bytes), data: bytes.toString('base64') },
        metrics: Object.fromEntries(FRAME_KEYS.map((key) => [key, tolerance(runs.map((r) => r.frames[i].metrics[key]), key)])) });
    }
    for (const key of DERIVED_KEYS) baseline.derived[key] = tolerance(runs.map((r) => r.derived[key]), key);
    validateBaseline(baseline, id);
    baselines.push(baseline);
  }
  // Compute and validate all selected references before writing any of them.
  await mkdir(baselineDirectory, { recursive: true });
  for (const baseline of baselines) await writeFile(join(baselineDirectory, `${baseline.id}.json`), json(baseline));
  return baselines;
}

export function validateBaseline(baseline, id) {
  assert.equal(baseline.schemaVersion, 1, 'Version de référence inconnue.');
  assert.equal(baseline.id, id);
  const { calibration, framingOffset = 0, ...shared } = baseline.protocol;
  const { calibration: expected, ...expectedShared } = PROTOCOL;
  const message = `Protocole/calibration C37 différents : relancer npm run recipes:baseline -- --recipes ${id}.`;
  assert.deepEqual({ ...shared, framingOffset }, expectedShared, message);
  assert.deepEqual(calibration[id], expected[id], message);
  if (baseline.grid) assertGridCalibration(id, baseline.grid);
  assert.equal(baseline.observations.length, 3);
  assert.deepEqual(baseline.observations.map((r) => r.round), [1, 2, 3]);
  assert.deepEqual(baseline.frames.map((f) => f.time), TIMES);
  for (const run of baseline.observations) {
    assert.deepEqual(run.frames.map((f) => f.time), TIMES);
    assert.deepEqual(run.derived, derived(run.frames));
  }
  for (let i = 0; i < TIMES.length; i++) {
    const frame = baseline.frames[i];
    assert.equal(frame.image.encoding, 'png-base64');
    const bytes = Buffer.from(frame.image.data, 'base64');
    assert.equal(hash(bytes), frame.image.sha256, 'PNG de référence altéré.');
    const image = PNG.sync.read(bytes); assert.equal(image.width, 1280); assert.equal(image.height, 900);
    assert.equal(frame.image.sha256, baseline.observations[1].frames[i].sha256);
    for (const key of FRAME_KEYS) assert.deepEqual(frame.metrics[key], tolerance(baseline.observations.map((r) => r.frames[i].metrics[key]), key));
  }
  for (const key of DERIVED_KEYS) assert.deepEqual(baseline.derived[key], tolerance(baseline.observations.map((r) => r.derived[key]), key));
  return baseline;
}

export async function readBaseline(directory, id) {
  return validateBaseline(JSON.parse(await readFile(join(directory, `${id}.json`), 'utf8')), id);
}

export function checkObservedCamera(run, baseline) {
  const expected = baseline.observations[0].camera;
  if (run.engine !== 'tsl' || !run.camera || !expected) return;
  const { position, target, fov } = run.camera;
  const wanted = [...expected.position, ...expected.target, expected.fov];
  assert.ok([...position, ...target, fov].every((value, i) => Math.abs(value - wanted[i]) < 1e-7),
    `${run.id} : pose observée différente de la référence. Vérifier le cadrage C37.`);
}
