import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { PNG, FRAME_KEYS, DERIVED_KEYS, indicators, derived, tolerance, compareRun, compareValue } from './analysis.mjs';
import { TIMES, RECIPES, benchUrl } from './config.mjs';
import { PROTOCOL, validateBaseline } from './baseline.mjs';
import { options } from './run.mjs';
import { installClock } from './capture.mjs';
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
    (b) => { b.frames[0].image.data = 'ZmFrZQ=='; },
    (b) => { b.frames[0].metrics.hotArea.allowance = 1e9; },
    (b) => { b.observations[0].derived.ceilingFrames = 10; },
  ]) { const bad = structuredClone(valid); mutate(bad); assert.throws(() => validateBaseline(bad, 'bois')); }
});

test('engine is an opaque URL value; invalid recipes, C25 baseline and missing scope are rejected', () => {
  const id = 'future wasm+/=&é';
  assert.equal(new URL(benchUrl(5277, 'bois', id)).searchParams.get('engine'), id);
  assert.equal(new URL(benchUrl(5277, 'bois')).searchParams.has('engine'), false);
  assert.equal(options(['check', '--engine', id]).engine, id);
  for (const args of [['baseline', '--regression', 'c25'], ['baseline', '--engine', 'wasm'], ['check', '--recipes', 'bois,bois'],
    ['check', '--port', '5199'], ['check', '--regression', 'unknown'], ['baseline', '--recipes', 'bois']]) assert.throws(() => options(args));
});

test('capture observes the façade clock without any private TSL/GPU field access', () => {
  const source = readFileSync(new URL('./capture.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\.(?:solver|solverForTools|renderer|volume|qualityState|readRenderTargetPixels|readBuffer|scalars)\b/);
  assert.match(source, /acquireCampaignLock\('recettes C37'\)/);
  assert.match(source, /headless: false/);
});

test('clock resumes at exact simulated stops despite slow wall rAF, and rejects hidden/invalid time', async () => {
  let queue = [], running = false, paused = false, time = 0, last = 1000, accumulator = 0, listener, injectNaN = false;
  const events = {};
  const window = { requestAnimationFrame: (callback) => { queue.push(callback); return queue.length; } };
  const document = { hidden: false, addEventListener: (name, callback) => { events[name] = callback; } };
  window.__FLAME_CORE__ = {
    stop: () => { running = false; }, start: () => { running = true; last = 1000; },
    setPaused: (value) => { paused = value; accumulator = 0; }, setCameraPose() {}, setFramingOffset() {},
    applyOverrides() {}, resetSimulation: () => { time = 0; }, onMetrics: (callback) => { listener = callback; },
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
