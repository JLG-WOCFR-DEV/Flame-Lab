import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { PNG, FRAME_KEYS, DERIVED_KEYS, indicators, derived, tolerance, compareRun, compareValue, blueFlame, coolSmokeIndicators, comparePlumeCoverage } from './analysis.mjs';
import { TIMES, RECIPES, QUALITY as QUALITY_FOR_TEST, benchUrl } from './config.mjs';
import { PROTOCOL, validateBaseline } from './baseline.mjs';
import { options } from './run.mjs';
import { installClock, portlyHolds, registerOnce, sourceFilesCommand } from './capture.mjs';
import { regressionDetection } from './report.mjs';
const picture = () => { const im = new PNG({ width: 1280, height: 900 }); im.data.fill(0); for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255; return im; };
const rectangle = (im, x0, y0, x1, y1, rgb) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) im.data.set([...rgb, 255], 4 * (x + y * im.width));
};
const emptyMetrics = () => Object.fromEntries(FRAME_KEYS.map((key) => [key, ['flameTop', 'blueArea', 'bluePresent'].includes(key) ? null : 0]));
const timeline = (modify = () => ({})) => TIMES.map((time) => ({ time, metrics: { ...emptyMetrics(), ...modify(time) } }));
function baselineFixture() {
  const bytes = PNG.sync.write(picture()), sha256 = createHash('sha256').update(bytes).digest('hex');
  const frames = timeline().map((f) => ({ ...f, sha256 })), d = derived(frames);
  return { schemaVersion: 1, id: 'bois', protocol: PROTOCOL,
    observations: [1, 2, 3].map((round) => ({ round, frames: structuredClone(frames), derived: d })),
    frames: frames.map((f) => ({ time: f.time, image: { encoding: 'png-base64', sha256, data: bytes.toString('base64') },
      metrics: Object.fromEntries(FRAME_KEYS.map((key) => [key, tolerance([f.metrics[key], f.metrics[key], f.metrics[key]], key)])) })),
    derived: Object.fromEntries(DERIVED_KEYS.map((key) => [key, tolerance([d[key], d[key], d[key]], key)])) };
}

test('C22 hot mask excludes blue, cool smoke and warm props below the calibrated ROI', () => {
  const im = picture(), bg = picture();
  rectangle(im, 600, 500, 620, 520, [255, 180, 20]);
  rectangle(im, 600, 630, 740, 690, [255, 180, 20]); // logs/ground
  rectangle(im, 700, 500, 720, 520, [30, 60, 140]);
  rectangle(im, 600, 350, 610, 360, [40, 41, 44]);
  const got = indicators(im, bg, 'bois', RECIPES.bois);
  assert.equal(got.hotArea, 400); assert.equal(got.flameTop, 500);
  assert.equal(got.smokeArea, 100); assert.equal(got.ceilingContact, 0);
});

test('smoke uses its clean upper zone, background subtraction and a contrast floor', () => {
  const im = picture(), bg = picture();
  rectangle(im, 600, 350, 610, 360, [40, 41, 44]);
  rectangle(bg, 600, 350, 610, 360, [40, 41, 44]);
  rectangle(im, 620, 350, 630, 360, [3, 4, 5]);
  rectangle(im, 640, 450, 650, 460, [180, 180, 180]); // white core outside Bougie smoke ROI
  assert.equal(indicators(im, bg, 'bougie', RECIPES.bougie).smokeArea, 0);
});

test('C75 smoke lit by the fire is counted apart; the upper half keeps a neutral witness', () => {
  const im = picture(), bg = picture();
  rectangle(im, 600, 200, 610, 210, [40, 41, 44]); // neutral smoke, upper half of the zone
  rectangle(im, 600, 400, 610, 410, [40, 41, 44]); // neutral smoke, lower half
  rectangle(im, 620, 400, 630, 410, [70, 44, 30]); // warm smoke: too dim for flame, too coloured for neutral smoke
  rectangle(im, 640, 400, 650, 410, [30, 44, 70]); // cold colour: neither
  rectangle(im, 660, 400, 670, 410, [5, 2, 1]); // below the luminance floor
  rectangle(im, 620, 500, 630, 510, [70, 44, 30]); // warm, below the smoke zone
  const got = indicators(im, bg, 'bois', RECIPES.bois);
  assert.equal(got.hotArea, 0);
  assert.equal(got.smokeArea, 200); assert.equal(got.smokeAreaHigh, 100); assert.equal(got.warmSmokeArea, 100);
  // The same warm patch already in the background is not smoke.
  rectangle(bg, 620, 400, 630, 410, [70, 44, 30]);
  assert.equal(indicators(im, bg, 'bois', RECIPES.bois).warmSmokeArea, 0);
});

test('zero-time warm accessories and their antialiased border are excluded from hot area', () => {
  const im = picture(), bg = picture();
  rectangle(bg, 610, 600, 620, 610, [255, 180, 20]);
  rectangle(im, 608, 598, 622, 612, [255, 180, 20]);
  rectangle(im, 630, 550, 640, 560, [255, 180, 20]);
  assert.equal(indicators(bg, bg, 'bois', RECIPES.bois).hotArea, 0);
  const got = indicators(im, bg, 'bois', RECIPES.bois);
  assert.equal(got.hotArea, 100); assert.equal(got.flameTop, 550);
});

test('flat flame/smoke edge at the projected roof differs from an equally flat lower edge', () => {
  for (const rgb of [[255, 180, 20], [40, 41, 44]]) {
    const roof = picture(), lower = picture(), bg = picture();
    rectangle(roof, 600, 225, 640, 300, rgb); rectangle(lower, 600, 300, 640, 400, rgb);
    assert.equal(indicators(roof, bg, 'bois', RECIPES.bois).ceilingContact, 1);
    assert.equal(indicators(roof, bg, 'bois', RECIPES.bois).ceilingRun, 40);
    assert.equal(indicators(lower, bg, 'bois', RECIPES.bois).ceilingContact, 0);
  }
  const isolated = picture(); rectangle(isolated, 620, 225, 622, 280, [255, 180, 20]);
  const got = indicators(isolated, picture(), 'bois', RECIPES.bois);
  assert.equal(got.ceilingContact, 0); assert.equal(got.flameTop, null);
});

test('blue base presence is measured only in the recipe base rectangle', () => {
  const im = picture(); rectangle(im, 620, 490, 630, 500, [30, 60, 140]);
  rectangle(im, 600, 350, 610, 360, [30, 60, 140]);
  const got = indicators(im, picture(), 'bougie', RECIPES.bougie);
  assert.equal(got.blueArea, 100); assert.equal(got.bluePresent, 1); assert.equal(got.hotArea, 0);
  assert.equal(indicators(picture(), picture(), 'bougie', RECIPES.bougie).bluePresent, 0);
});

test('derived windows use 12/20 and 40/50/60; half-area retains its sample bracket', () => {
  const frames = timeline((t) => ({ hotArea: t <= 2 ? t * 40 : t < 40 ? 100 : 200,
    flameTop: t < 40 ? 500 : 400, smokeArea: t < 40 ? 10 : 20, ceilingContact: Number(t >= 40), ceilingHotRun: t >= 40 ? 20 : 0 }));
  const d = derived(frames);
  assert.equal(d.timeToHalfArea, 3); assert.deepEqual(d.halfAreaBracket, [2, 3]);
  assert.equal(d.meanHotAreaLate, 200); assert.equal(d.meanFlameTopLate, 400);
  assert.equal(d.hotAreaDrift, 1); assert.equal(d.flameRise, 100); assert.equal(d.smokeAreaDrift, 1);
  assert.equal(d.ceilingFrames, 3); assert.equal(d.ceilingHotFrames, 3);
  assert.equal(derived(timeline()).timeToHalfArea, null);
  assert.throws(() => derived(frames.slice(1)));
});

test('three-run dispersion, pixel floors and missing/nonfinite values fail closed', () => {
  assert.deepEqual(tolerance([100, 105, 110], 'hotArea'), { samples: [100, 105, 110], centre: 105, min: 100, max: 110, spread: 10, allowance: 20 });
  const ref = tolerance([100, 100, 100], 'hotArea');
  assert.equal(ref.allowance, 12); assert.ok(compareValue(112, ref)); assert.ok(!compareValue(113, ref));
  assert.ok(!compareValue(NaN, ref)); assert.ok(!compareValue(null, ref));
  assert.throws(() => tolerance([0, null, 1], 'flameTop'));
  assert.throws(() => tolerance([1, 2], 'hotArea'));
  const absent = tolerance([null, null, null], 'flameTop');
  assert.ok(compareValue(null, absent)); assert.ok(!compareValue(0, absent));
});

test('slower startup fails even when the final area is unchanged', () => {
  const fast = derived(timeline(() => ({ hotArea: 1000 })));
  const slow = derived(timeline((t) => ({ hotArea: t < 5 ? 100 * t : 1000 })));
  assert.equal(fast.meanHotAreaLate, slow.meanHotAreaLate);
  assert.deepEqual(slow.halfAreaBracket, [3, 5]);
  const reference = tolerance([fast.timeToHalfArea, fast.timeToHalfArea, fast.timeToHalfArea], 'timeToHalfArea');
  assert.ok(slow.timeToHalfArea > fast.timeToHalfArea);
  assert.equal(compareValue(slow.timeToHalfArea, reference), false);
});

test('loss of flame, missing frame, late growth and new ceiling contacts cannot pass', () => {
  const baseline = baselineFixture();
  const frames = timeline();
  assert.deepEqual(compareRun({ frames, derived: derived(frames) }, baseline), []);
  const growth = timeline((t) => t >= 40 ? { hotArea: 500, flameTop: 225, ceilingContact: 1, ceilingRun: 40, ceilingHotRun: 40 } : {});
  const differences = compareRun({ frames: growth, derived: derived(growth) }, baseline);
  assert.ok(differences.some((d) => d.key === 'hotAreaDrift'));
  assert.ok(differences.some((d) => d.key === 'ceilingFrames'));
  assert.throws(() => compareRun({ frames: frames.slice(1) }, baseline));
  baseline.frames[0].metrics.hotArea = tolerance([1000, 1000, 1000], 'hotArea');
  assert.ok(compareRun({ frames, derived: derived(frames) }, baseline).some((d) => d.key === 'hotArea'));
});

test('baseline rejects wrong version, changed protocol, corrupt PNG and widened tolerance', () => {
  const valid = baselineFixture(); validateBaseline(valid, 'bois');
  for (const mutate of [
    (b) => { b.schemaVersion = 99; },
    (b) => { b.protocol.dpr = 2; },
    (b) => { b.protocol.calibration.bois.camera.fov = 41; },
    (b) => { b.frames[0].image.data = 'ZmFrZQ=='; },
    (b) => { b.frames[0].metrics.hotArea.allowance = 1e9; },
    (b) => { b.observations[0].derived.ceilingFrames = 10; },
  ]) { const bad = structuredClone(valid); mutate(bad); assert.throws(() => validateBaseline(bad, 'bois')); }
  const oldOtherRecipe = structuredClone(valid);
  oldOtherRecipe.protocol.calibration.brasier.domain.height = 3.2;
  assert.doesNotThrow(() => validateBaseline(oldOtherRecipe, 'bois'));
});

test('engine is an opaque URL value; invalid recipes, C25 baseline and missing scope are rejected', () => {
  const id = 'future wasm+/=&é';
  assert.equal(new URL(benchUrl(5277, 'bois', id)).searchParams.get('engine'), id);
  assert.equal(new URL(benchUrl(5277, 'bois')).searchParams.has('engine'), false);
  assert.equal(options(['check', '--engine', id]).engine, id);
  assert.deepEqual(options(['baseline', '--recipes', 'brasier']).ids, ['brasier']);
  for (const args of [['baseline', '--regression', 'c25'], ['baseline', '--engine', 'wasm'], ['check', '--recipes', 'bois,bois'],
    ['check', '--port', '5199'], ['check', '--regression', 'unknown'], ['baseline', '--recipes', 'inconnue']]) assert.throws(() => options(args));
});

test('capture observes the façade clock without any private TSL/GPU field access', () => {
  const source = readFileSync(new URL('./capture.mjs', import.meta.url), 'utf8');
  const clock = readFileSync(new URL('./clock.mjs', import.meta.url), 'utf8');
  for (const code of [source, clock]) {
    assert.doesNotMatch(code, /\.(?:solver|renderer|volume|qualityState|readRenderTargetPixels|readBuffer|scalars)\b/);
    assert.doesNotMatch(code, /\.solverForTools\.(?!grid\b)/);
  }
  assert.match(source, /acquireCampaignLock\('recettes C37'\)/);
  assert.match(source, /headless: process\.env\.FLAME_HEADED !== '1'/, 'headless by default, a window only on explicit request (C83)');
});

test('look and studio campaigns open no window unless FLAME_HEADED=1 (C83)', () => {
  for (const file of ['./look.mjs', '../refonte/studio-profile-campaign.mjs', '../refonte/render-budget-campaign.mjs']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /headless: false|FLAME_HEADLESS/, file);
    assert.match(source, /headless: (?:process\.env\.FLAME_HEADED !== '1'|true)/, file);
  }
});

test('clock resumes at exact simulated stops despite slow wall rAF, and rejects hidden/invalid time', async () => {
  let queue = [], running = false, paused = false, time = 0, last = 1000, accumulator = 0, listener, injectNaN = false;
  const events = {}, captured = {};
  const window = { requestAnimationFrame: (callback) => { queue.push(callback); return queue.length; },
    addEventListener: (name, callback, options) => { assert.equal(options.capture, true); captured[name] = callback; } };
  const document = { hidden: false, addEventListener: (name, callback) => { events[name] = callback; } };
  window.__FLAME_CORE__ = {
    stop: () => { running = false; }, start: () => { running = true; last = 1000; },
    setPaused: (value) => { paused = value; accumulator = 0; }, setCameraPose() {}, setFramingOffset() {},
    applyOverrides() {}, resetSimulation: () => { time = 0; }, onMetrics: (callback) => { listener = callback; },
    setPreset() {}, setTier() {}, warmup: async () => {},
  };
  const input = (type, isTrusted) => {
    const event = { type, isTrusted, target: { textContent: 'Réinitialiser' }, stopped: false, prevented: false,
      stopImmediatePropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } };
    captured[type](event); return event;
  };
  const loop = (ms) => {
    window.requestAnimationFrame(loop);
    if (!running) return;
    accumulator += paused ? 0 : Math.min(0.1, Math.max(0, (ms - last) / 1000)); last = ms;
    if (accumulator >= 1 / 60) { time += 1 / 60; accumulator -= 1 / 60; }
    listener({ simulationTime: injectNaN ? NaN : time });
  };
  window.requestAnimationFrame(loop);
  let tick = 0;
  const pump = async () => { const batch = queue; queue = []; for (const callback of batch) callback(++tick % 2 ? 10000 : 99000); await Promise.resolve(); };
  const installing = runInNewContext(`(${installClock.toString()})({ camera: {} })`, { window, document, performance: { now: () => 1000 } });
  await pump(); await pump(); await installing;
  for (const target of [0.5, 1, 2]) {
    const promise = window.__RECIPES__.advance(target);
    while (running) await pump();
    const got = await promise;
    assert.equal(got.steps, Math.round(target * 60)); assert.ok(Math.abs(got.simulationTime - target) < 1e-7);
  }
  await assert.rejects(window.__RECIPES__.advance(1));
  // A real click on the visible campaign window is absorbed and logged; scripted events pass.
  const pending = window.__RECIPES__.advance(2.5);
  const trusted = input('click', true), keyboard = input('keydown', true), scripted = input('click', false);
  assert.deepEqual([trusted.stopped, trusted.prevented, keyboard.stopped, scripted.stopped], [true, true, true, false]);
  while (running) await pump();
  assert.equal((await pending).blockedInputs, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(window.__RECIPES__.inputs.map((e) => [e.type, e.target, e.active]))),
    [['click', 'Réinitialiser', true], ['keydown', 'Réinitialiser', true]]);
  // A reset reaching the façade anyway is named in the clock failure.
  const reset = assert.rejects(window.__RECIPES__.advance(3), /Horloge non déterministe : 2\.\d+ → 0\.0166\d* \(appels de reconstruction : resetSimulation ×1 ; entrées bloquées : 2\)/);
  window.__FLAME_CORE__.resetSimulation();
  while (running) await pump();
  await reset;
  window.__RECIPES__.error = null; time = 2.5;
  injectNaN = true;
  const rejection = assert.rejects(window.__RECIPES__.advance(3), /Horloge non déterministe/);
  await pump(); await rejection; assert.equal(running, false);
  document.hidden = true; events.visibilitychange();
  assert.equal(window.__RECIPES__.hidden, true);
});

test('C25 proof requires both late area/height growth and an excessive ceiling indicator', () => {
  const failures = [
    { id: 'bois', key: 'meanHotAreaLate', actual: 200, expected: 100, time: null },
    { id: 'bois', key: 'meanFlameTopLate', actual: 200, expected: 400, time: null },
    { id: 'bois', key: 'ceilingRun', actual: 80, expected: 30, time: 40 },
  ];
  assert.equal(regressionDetection(failures).detected, true);
  assert.equal(regressionDetection(failures.slice(0, 2)).detected, false);
  assert.equal(regressionDetection([{ ...failures[2], time: 2 }, ...failures.slice(0, 2)]).detected, false);
});

test('C44 fixes inter-engine boundaries independently of C37 dispersion', async () => {
  const { PARITY, parityReference } = await import('./parity.mjs');
  assert.deepEqual(PARITY, { method: 'C44-inter-engine-parity-v1', referenceEngine: 'tsl', areaRelative: 0.05,
    topPixels: 8, halfAreaSeconds: 0.1, driftAbsolute: 0.05, ceilingFrames: 1, bluePresence: 0, flameLoss: 0 });
  for (const [key, centre, allowance] of [
    ['hotArea', 1000, 50], ['smokeArea', 100, 5], ['blueArea', 40, 2], ['meanHotAreaLate', 1000, 50],
    ['flameTop', 500, 8], ['meanFlameTopLate', 500, 8], ['flameRise', -10, 8],
    ['timeToHalfArea', 1, 0.1], ['hotAreaDrift', 0, 0.05], ['smokeAreaDrift', -1, 0.05],
    ['ceilingFrames', 3, 1], ['ceilingHotFrames', 3, 1], ['bluePresent', 1, 0], ['blueFramesLate', 3, 0],
  ]) {
    const reference = parityReference({ centre, allowance: 100000, spread: 1000 }, key);
    assert.equal(reference.allowance, allowance);
    for (const sign of [-1, 1]) {
      assert.equal(compareValue(centre + sign * allowance, reference), true, key);
      assert.equal(compareValue(centre + sign * (allowance + 0.001), reference), false, key);
    }
    for (const actual of [null, undefined, NaN, Infinity, -Infinity]) assert.equal(compareValue(actual, reference), false);
  }
  assert.equal(parityReference({ centre: 0 }, 'hotArea').allowance, 0, 'No pixel floor');
  assert.equal(compareValue(null, parityReference({ centre: null }, 'flameTop')), true);
  assert.equal(compareValue(0, parityReference({ centre: null }, 'flameTop')), false);
  assert.throws(() => parityReference({ centre: 0 }, 'unknown'));
});

test('C44 compares ceiling counts, preserves strict regression and never accepts a lost flame', () => {
  const baseline = baselineFixture();
  const frames = timeline();
  const run = { frames, derived: derived(frames) };
  const original = structuredClone(baseline);
  run.derived.ceilingFrames = 1; run.derived.ceilingHotFrames = 1;
  run.frames[0].metrics.ceilingRun = 200;
  assert.deepEqual(compareRun(run, baseline, { parity: true }), []);
  assert.ok(compareRun(run, baseline).some(d => d.key === 'ceilingFrames'));
  run.derived.ceilingFrames = 2;
  assert.ok(compareRun(run, baseline, { parity: true }).some(d => d.key === 'ceilingFrames'));
  assert.deepEqual(baseline, original, 'Reference must not be rewritten by parity');
  baseline.frames[0].metrics.hotArea = tolerance([1, 1, 1], 'hotArea');
  const differences = compareRun(run, baseline, { parity: true });
  assert.ok(differences.some(d => d.key === 'flameLoss' && d.tolerance === 0));
  assert.throws(() => compareRun({ ...run, frames: frames.slice(1) }, baseline, { parity: true }));
});

test('parity cannot rewrite references, mix injected overrides or omit its engine', () => {
  assert.equal(options(['check', '--parity', '--engine', 'wasm']).parity, true);
  for (const args of [['baseline', '--parity'], ['capture', '--parity', '--engine', 'wasm'],
    ['check', '--parity'], ['check', '--parity', '--engine', 'typo'],
    ['check', '--parity', '--engine', 'wasm', '--regression', 'c25']]) assert.throws(() => options(args));
});

test('C47 null rate, binomial allowance and frozen rule', async () => {
  const { ENSEMBLE_RULE, allowedFailures } = await import('./ensemble.mjs');
  const { median } = await import('./analysis.mjs');
  assert.deepEqual({ ...ENSEMBLE_RULE }, { method: 'C47-ensemble-parity-v1', members: 8, nullFailureRate: 0.076,
    alpha: 0.05, presence: 'majority', flameLoss: 'median' });
  let seed = 0x5eed47;
  const random = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const inRange = (m, x) => m >= Math.min(...x) && m <= Math.max(...x);
  let failures = 0; const trials = 100000;
  for (let i = 0; i < trials; i++) {
    const a = Array.from({ length: 8 }, random), b = Array.from({ length: 8 }, random);
    if (!(inRange(median(b), a) && inRange(median(a), b))) failures++;
  }
  const rate = failures / trials;
  assert.ok(rate > 0.068 && rate <= ENSEMBLE_RULE.nullFailureRate, `taux nul simulé ${rate}`);
  assert.deepEqual([0, 1, 20, 40, 69].map((k) => allowedFailures(k)), [0, 1, 4, 6, 9]);
  for (let k = 1; k < 80; k++) assert.ok(allowedFailures(k) >= allowedFailures(k - 1));
});

test('C47 members perturb vorticity in memory, paired and interleaved, candidates Bois only', async () => {
  const { ENSEMBLE_SETS, memberOverrides, memberLabel, ensembleMembers, baseVorticity } = await import('./members.mjs');
  assert.deepEqual([baseVorticity('bois'), baseVorticity('torche'), baseVorticity('brasier')], [0.4, 1, 0.5]);
  const s1 = ENSEMBLE_SETS.S1, s2 = ENSEMBLE_SETS.S2;
  assert.equal(s1.length, 8); assert.equal(s2.length, 8);
  assert.deepEqual([...s1].map((d) => -d).sort((a, b) => a - b), [...s1]);
  assert.equal(new Set([...s1, ...s2]).size, 16);
  assert.ok(Math.max(...s1.map(Math.abs)) <= 0.01 && !s1.includes(0) && !s2.includes(0));
  assert.deepEqual(memberOverrides('bois', 'S1', 0), { flow: { vorticity: 0.4 * 0.99 } });
  assert.deepEqual(memberOverrides('bois', 'S1', 7, 'vorticite-030-dissipation-200'),
    { flow: { vorticity: 0.3 * 1.01 }, combustion: { fuelDissipation: 2 } });
  assert.deepEqual(memberOverrides('bois', 'S1', 3, 'dissipation-200'), { combustion: { fuelDissipation: 2 }, flow: { vorticity: 0.4 * 0.9975 } });
  assert.equal(memberLabel('S2', 0), 'S2-m0.875%');
  const members = ensembleMembers(['bois', 'torche'], 'S1');
  assert.equal(members.length, 8); assert.equal(members[4].overridesById.torche.flow.vorticity, 1.0025);
  for (const args of [['lance', 'S1', 0], ['bois', 'S3', 0], ['bois', 'S1', 8], ['torche', 'S1', 0, 'vorticite-030'], ['bois', 'S1', 0, 'inconnu']]) {
    assert.throws(() => memberOverrides(...args));
  }
});

test('C48 stabilizer candidates: frozen, any ensemble recipe, perturbation on the base vorticity', async () => {
  const { STABILIZER_CANDIDATES, BOIS_STABILIZER_CANDIDATES, memberOverrides, candidateOverrides } = await import('./members.mjs');
  const { DEFAULT_FLOW } = await import('../../src/core/sim/FlameSolver.ts');
  assert.deepEqual(Object.keys(STABILIZER_CANDIDATES), ['c48-a', 'c48-b', 'c48-c', 'c48-d']);
  assert.deepEqual(STABILIZER_CANDIDATES['c48-a'].flow, { confinementHeatMin: 0.3, confinementHeatMax: 1.2, confinementSourceCut: 1, confinementFloor: 0.05 });
  assert.deepEqual(STABILIZER_CANDIDATES['c48-b'].flow, { viscosity: 2e-4, viscosityHeat: 2 });
  assert.deepEqual(STABILIZER_CANDIDATES['c48-c'].flow, { spongeSide: 6, spongeTop: 3 });
  assert.deepEqual(STABILIZER_CANDIDATES['c48-d'].flow, { ...STABILIZER_CANDIDATES['c48-a'].flow, ...STABILIZER_CANDIDATES['c48-b'].flow, ...STABILIZER_CANDIDATES['c48-c'].flow });
  assert.equal(BOIS_STABILIZER_CANDIDATES['c48-d-vorticite-025'].flow.vorticity, 0.25);
  for (const candidate of Object.values(STABILIZER_CANDIDATES)) for (const key of Object.keys(candidate.flow)) assert.ok(key in DEFAULT_FLOW, key);
  assert.deepEqual(memberOverrides('torche', 'S1', 7, 'c48-d'), { flow: { ...STABILIZER_CANDIDATES['c48-d'].flow, vorticity: 1.01 } });
  assert.deepEqual(memberOverrides('bois', 'S1', 0, 'c48-d-vorticite-025').flow.vorticity, 0.25 * 0.99);
  assert.deepEqual(memberOverrides('brasier', 'S1', 0, 'c48-a').flow.confinementSourceCut, 1);
  assert.throws(() => candidateOverrides('torche', 'c48-d-vorticite-025'));
  assert.throws(() => candidateOverrides('brasier', 'vorticite-025'));
  assert.deepEqual(candidateOverrides('bois', null), {});
});

test('C47 indicator rule: C44 tolerance or mutual containment, presence by majority', async () => {
  const { compareIndicator } = await import('./ensemble.mjs');
  const a = [100, 102, 98, 101, 99, 103, 97, 100];
  assert.equal(compareIndicator('hotArea', a, a).pass, true);
  assert.equal(compareIndicator('hotArea', a, a).informative, true);
  assert.equal(compareIndicator('hotArea', a, a.map((v) => v + 4)).reason, 'tolérance C44');
  const spread = [60, 80, 90, 100, 110, 120, 140, 160];
  assert.equal(compareIndicator('hotArea', spread, spread.map((v) => v * 1.2)).reason, 'contenance');
  assert.equal(compareIndicator('hotArea', a, a.map((v) => v + 30)).pass, false);
  assert.equal(compareIndicator('flameTop', Array(8).fill(null), Array(8).fill(null)).informative, false);
  assert.equal(compareIndicator('flameTop', [null, null, null, null, null, 5, 5, 5], [5, 5, 5, 5, 5, 5, null, null]).reason, 'présence');
  assert.equal(compareIndicator('bluePresent', [1, 1, 1, 1, 1, 0, 0, 0], [1, 1, 1, 1, 1, 1, 0, 0]).pass, true);
  assert.equal(compareIndicator('bluePresent', [1, 1, 1, 1, 1, 0, 0, 0], [1, 1, 1, 0, 0, 0, 0, 0]).pass, false);
  assert.throws(() => compareIndicator('hotArea', a.slice(1), a));
  assert.throws(() => compareIndicator('hotArea', a, [...a.slice(1), NaN]));
  assert.throws(() => compareIndicator('unknown', a, a.map((v) => v + 30)));
});

test('C47 recipe verdict counts informative failures and never accepts a lost flame', async () => {
  const { compareRecipe } = await import('./ensemble.mjs');
  const make = (area) => { const frames = timeline(() => ({ hotArea: area, flameTop: 500 })); return { frames, derived: derived(frames) }; };
  const ref = Array.from({ length: 8 }, (_, i) => make(1000 + 10 * i));
  const same = compareRecipe('bois', ref, ref);
  assert.equal(same.pass, true); assert.equal(same.failures.length, 0); assert.ok(same.informative > 0);
  const lost = compareRecipe('bois', ref, Array.from({ length: 8 }, () => make(0)));
  assert.equal(lost.pass, false); assert.equal(lost.flameLoss.length, TIMES.length);
  const far = compareRecipe('bois', ref, Array.from({ length: 8 }, (_, i) => make(2000 + 10 * i)));
  assert.equal(far.pass, false); assert.ok(far.failures.length > far.allowed);
});

test('C47 CLI keeps ensembles apart from check/baseline and Bois candidates on Bois', async () => {
  const { options: ensembleOptions } = await import('./ensemble.mjs');
  assert.deepEqual(ensembleOptions(['capture', '--set', 'S1', '--engine', 'wasm', '--port', '5352', '--out', 'x']).ids, ['bois', 'torche', 'brasier']);
  assert.equal(ensembleOptions(['capture', '--set', 'S1', '--recipes', 'bois', '--candidate', 'vorticite-025', '--port', '5352', '--out', 'x']).candidate, 'vorticite-025');
  assert.equal(ensembleOptions(['capture', '--set', 'S1', '--candidate', 'c48-d', '--port', '5352', '--out', 'x']).candidate, 'c48-d');
  assert.equal(ensembleOptions(['robustness', '--nominal', 'a', '--compare', 'b', '--recipe', 'torche', '--out', 'x']).recipe, 'torche');
  assert.throws(() => ensembleOptions(['robustness', '--nominal', 'a', '--compare', 'b', '--recipe', 'lance', '--out', 'x']));
  assert.throws(() => ensembleOptions(['capture', '--set', 'S1', '--recipes', 'bois,torche', '--candidate', 'c48-d-vorticite-025', '--port', '5352', '--out', 'x']));
  for (const args of [['capture', '--out', 'x'], ['capture', '--set', 'S1', '--port', '5199', '--out', 'x'],
    ['capture', '--set', 'S1', '--recipes', 'lance', '--port', '5352', '--out', 'x'],
    ['capture', '--set', 'S1', '--candidate', 'vorticite-025', '--port', '5352', '--out', 'x'],
    ['capture', '--set', 'S1', '--engine', 'typo', '--port', '5352', '--out', 'x'],
    ['compare', '--reference', 'a', '--out', 'x'], ['robustness', '--compare', 'a', '--out', 'x'], ['capture', '--set', 'S1', '--port', '5352']]) {
    assert.throws(() => ensembleOptions(args), String(args));
  }
  assert.match(readFileSync(new URL('./run.mjs', import.meta.url), 'utf8'), /assert\.equal\(report\.ensemble \?\? null, null/);
  const capture = readFileSync(new URL('./capture.mjs', import.meta.url), 'utf8');
  assert.match(readFileSync(new URL('./clock.mjs', import.meta.url), 'utf8'), /core\.applyOverrides\(overrides\)/);
  assert.match(capture, /Ensemble et régression C25 sont exclusifs/);
});

test('C47 clock grants two fixed steps per frame, stops exactly and never drops a step', async () => {
  let queue = [], running = false, paused = false, time = 0, last = 1000, accumulator = 0, listener, frames = 0, dropped = 0;
  const window = { requestAnimationFrame: (callback) => { queue.push(callback); return queue.length; }, addEventListener() {} };
  const document = { hidden: false, addEventListener() {} };
  window.__FLAME_CORE__ = {
    stop: () => { running = false; }, start: () => { running = true; last = 1000; },
    setPaused: (value) => { paused = value; accumulator = 0; }, setCameraPose() {}, setFramingOffset() {},
    applyOverrides() {}, resetSimulation: () => { time = 0; }, onMetrics: (callback) => { listener = callback; },
    setPreset() {}, setTier() {}, warmup: async () => {},
  };
  // Mirror of FlameCore.frame(): 0.1 s clamp, budget of two substeps, remainder dropped.
  const loop = (ms) => {
    window.requestAnimationFrame(loop);
    if (!running) return;
    accumulator += paused ? 0 : Math.min(0.1, Math.max(0, (ms - last) / 1000)); last = ms;
    let substeps = 0;
    while (accumulator >= 1 / 60 && substeps < 2) { time += 1 / 60; accumulator -= 1 / 60; substeps++; }
    if (accumulator >= 1 / 60) { dropped++; accumulator %= 1 / 60; }
    frames++;
    listener({ simulationTime: time });
  };
  window.requestAnimationFrame(loop);
  const pump = async () => { const batch = queue; queue = []; for (const callback of batch) callback(50000); await Promise.resolve(); };
  const installing = runInNewContext(`(${installClock.toString()})({ camera: {}, stepsPerFrame: 2 })`, { window, document, performance: { now: () => 1000 } });
  await pump(); await pump(); await installing;
  for (const target of TIMES) {
    const before = frames, previous = window.__RECIPES__.simulationTime;
    const promise = window.__RECIPES__.advance(target);
    while (running) await pump();
    const got = await promise;
    assert.equal(got.steps, Math.round(target * 60)); assert.ok(Math.abs(got.simulationTime - target) < 1e-7);
    assert.equal(frames - before, Math.ceil(Math.round((target - previous) * 60) / 2));
  }
  assert.equal(dropped, 0);
  assert.equal(new URL(benchUrl(5352, 'bois', 'wasm', { ...QUALITY_FOR_TEST, maxSubsteps: 2 })).searchParams.get('traceMaxSubsteps'), '2');
});

test('C125 a Portly registration whose answer was lost is done when Portly holds exactly what was asked', () => {
  const state = { projects: [{ name: 'Flame C125r', root: '/w', servers: [{ name: 'recipes', port: 5526, command: 'node scripts/recipes/serve.mjs C125r' }] }] };
  const wanted = { project: 'Flame C125r', root: '/w', server: 'recipes', port: 5526, serverCommand: 'node scripts/recipes/serve.mjs C125r' };
  assert.equal(portlyHolds(state, { project: 'Flame C125r', root: '/w' }), true);
  assert.equal(portlyHolds(state, wanted), true);
  // Another worktree, another port, another command, another name, an empty or missing state: not ours.
  assert.equal(portlyHolds(state, { ...wanted, root: '/other' }), false);
  assert.equal(portlyHolds(state, { ...wanted, port: 5527 }), false);
  assert.equal(portlyHolds(state, { ...wanted, serverCommand: 'node scripts/recipes/serve.mjs' }), false);
  assert.equal(portlyHolds(state, { ...wanted, server: 'studio' }), false);
  assert.equal(portlyHolds({ projects: [] }, wanted), false);
  assert.equal(portlyHolds(null, wanted), false);
  // The duplicate error of a retry is a success only if the registration is really there.
  const duplicate = () => { throw new Error('A server named recipes already exists'); };
  assert.doesNotThrow(() => registerOnce(duplicate, () => portlyHolds(state, wanted)));
  assert.throws(() => registerOnce(duplicate, () => portlyHolds({ projects: [] }, wanted)), /already exists/);
  assert.throws(() => registerOnce(duplicate, () => portlyHolds(state, { ...wanted, port: 5527 })), /already exists/);
  let ran = 0, asked = 0;
  registerOnce(() => { ran += 1; }, () => { asked += 1; return false; });
  assert.deepEqual([ran, asked], [1, 0], 'a registration that succeeds is not checked again');
});

test('C125 the source fingerprints of a campaign cover new files that are not committed yet', () => {
  const args = sourceFilesCommand();
  assert.deepEqual(args.slice(0, 4), ['ls-files', '--cached', '--others', '--exclude-standard']);
  for (const path of ['src', 'scripts/recipes', 'core.html']) assert.ok(args.includes(path), path);
});

test('C182 counter-example 1: cool rim tint preserves plumeArea while neutral smokeArea drops', () => {
  const bg = picture(), neutral = picture(), cool = picture();
  rectangle(neutral, 600, 260, 680, 420, [70, 71, 74]);
  rectangle(cool, 600, 260, 680, 420, [58, 70, 92]);
  const histNeutral = indicators(neutral, bg, 'fumee', RECIPES.fumee);
  const histCool = indicators(cool, bg, 'fumee', RECIPES.fumee);
  assert.ok(histNeutral.smokeArea > 0 && histCool.smokeArea === 0, 'le détecteur neutre historique chute');
  const gotNeutral = coolSmokeIndicators(neutral, bg, 'fumee', RECIPES.fumee);
  const gotCool = coolSmokeIndicators(cool, bg, 'fumee', RECIPES.fumee);
  assert.equal(gotNeutral.plumeArea, gotCool.plumeArea);
  assert.equal(gotCool.coolSmokeArea, gotNeutral.neutralSmokeArea);
  assert.equal(comparePlumeCoverage(gotCool, gotNeutral, 0.10).pass, true);
});

test('C182 counter-example 2: removing half of the plume fails comparePlumeCoverage', () => {
  const bg = picture(), full = picture(), half = picture();
  rectangle(full, 600, 260, 680, 420, [58, 70, 92]);
  rectangle(half, 600, 260, 640, 420, [58, 70, 92]);
  const gotFull = coolSmokeIndicators(full, bg, 'fumee', RECIPES.fumee);
  const gotHalf = coolSmokeIndicators(half, bg, 'fumee', RECIPES.fumee);
  const cmp = comparePlumeCoverage(gotHalf, gotFull, 0.10);
  assert.equal(cmp.pass, false);
  assert.ok(Math.abs(cmp.relativeError - 0.5) < 1e-6);
});

test('C182 counter-example 3: static blue gradient background without smoke stays empty', () => {
  const bg = picture();
  for (let y = 0; y < bg.height; y++) for (let x = 0; x < bg.width; x++) {
    bg.data.set([20, 45 + (y % 40), 110 + (x % 60), 255], 4 * (x + y * bg.width));
  }
  const got = coolSmokeIndicators(bg, bg, 'fumee', RECIPES.fumee);
  assert.equal(got.coolSmokeArea, 0);
  assert.equal(got.plumeArea, 0);
});

test('C182 counter-example 4: Chalumeau blue flame is classified as blueFlame, never cool smoke', () => {
  const bg = picture(), im = picture();
  const samples = [[40, 95, 220], [110, 155, 245], [30, 60, 140]];
  samples.forEach((rgb, k) => {
    const data = Uint8Array.from([...rgb, 255]);
    assert.equal(blueFlame(data, 0), true, `échantillon bleu ${rgb}`);
    rectangle(im, 590 + k * 20, 300, 610 + k * 20, 340, rgb);
  });
  const got = coolSmokeIndicators(im, bg, 'fumee', RECIPES.fumee);
  assert.equal(got.coolSmokeArea, 0);
  assert.equal(got.plumeArea, 0);
});
