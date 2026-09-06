/** Deterministic CPU-only checks for exact-raf-intervals-v1 (RV2 / CR-02). */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  EXACT_RAF_INTERVALS_METHOD,
  FRAME_INTERVAL_CLOCK,
  FRAME_INTERVAL_PRESENTATION_CLAIM,
  SAMPLED_HUD_WINDOWS_METHOD,
  beginFrameIntervalSession,
  endFrameIntervalSession,
  evaluateExactFrameIntervalGate,
  isFrameIntervalSessionActive,
  isFrameIntervalSessionRecording,
  noteFrameIntervalGap,
  recordRenderedFrameInterval,
  resetFrameIntervalSessionForTests,
  resumeFrameIntervalRecording,
  setFrameIntervalPhase,
  snapshotFrameIntervalSession,
  summarizeFrameIntervalValues,
} = await import(pathToFileURL(join(root, 'src/diagnostics/frameIntervalSession.ts')).href);

resetFrameIntervalSessionForTests();

function hitchWindows() {
  const intervals = [];
  for (let windowIndex = 0; windowIndex < 10; windowIndex += 1) {
    for (let frame = 0; frame < 30; frame += 1) {
      intervals.push(frame >= 1 && frame <= 3 ? 40 : 16.7);
    }
  }
  return intervals;
}

const cr02 = hitchWindows();
assert.equal(cr02.length, 300, '300 rendered intervals');
assert.equal(cr02.filter((value) => value === 40).length, 30, '30 hitch frames');
assert.equal(cr02.filter((value) => value === 16.7).length, 270, '270 vsync frames');

const exact = summarizeFrameIntervalValues(cr02);
assert.equal(exact.p95, 40, 'true p95 of the 300-frame series is 40 ms');
assert.equal(exact.max, 40);
assert.equal(exact.sampleCount, 300);

const sampledHudLastOfWindow = cr02.filter((_, index) => index % 30 === 29);
assert.equal(sampledHudLastOfWindow.length, 10);
assert.ok(sampledHudLastOfWindow.every((value) => value === 16.7));
const sampled = summarizeFrameIntervalValues(sampledHudLastOfWindow);
assert.equal(sampled.p95, 16.7, 'HUD last-of-window sampling hides the 40 ms hitch');
assert.notEqual(sampled.p95, exact.p95, 'sampled HUD p95 must not be treated as exact');

beginFrameIntervalSession({ nowMs: 1_000, capacity: 400, skipFirst: false, phase: 'measure' });
assert.equal(isFrameIntervalSessionActive(), true);
assert.equal(isFrameIntervalSessionRecording(), true);
for (const intervalMs of cr02) {
  assert.equal(recordRenderedFrameInterval({
    intervalMs,
    frameCpuMs: 2,
    simulationCpuMs: 1,
    renderCpuMs: 1,
    backend: 'volume3d',
  }), true);
}
const measured = endFrameIntervalSession(2_000);
assert.equal(measured.method, EXACT_RAF_INTERVALS_METHOD);
assert.equal(measured.clock, FRAME_INTERVAL_CLOCK);
assert.equal(measured.presentationClaim, FRAME_INTERVAL_PRESENTATION_CLAIM);
assert.equal(measured.recordedCount, 300);
assert.equal(measured.completeness, 'complete');
assert.equal(measured.exactGateEligible, true);
assert.equal(measured.statistics.intervalMs.p95, 40);
assert.equal(
  evaluateExactFrameIntervalGate(measured, { minRecordedCount: 300, maxP95Ms: 20 }).issues.includes(
    'frame-interval-p95-over-budget',
  ),
  true,
);
assert.equal(evaluateExactFrameIntervalGate(measured, { minRecordedCount: 300 }).eligible, true);
assert.equal(isFrameIntervalSessionActive(), false);

beginFrameIntervalSession({ nowMs: 1_000, capacity: 32, skipFirst: false });
for (let index = 0; index < 32; index += 1) {
  recordRenderedFrameInterval({ intervalMs: 16.7, backend: 'volume3d' });
}
assert.equal(recordRenderedFrameInterval({ intervalMs: 40, backend: 'volume3d' }), false);
const overflowed = endFrameIntervalSession(1_100);
assert.equal(overflowed.completeness, 'overflow');
assert.equal(overflowed.overflowCount >= 1, true);
assert.equal(overflowed.recordedCount, 32);
assert.equal(overflowed.exactGateEligible, false);
assert.deepEqual(
  evaluateExactFrameIntervalGate(overflowed).issues,
  ['exact-frame-intervals-overflow'],
);

beginFrameIntervalSession({ nowMs: 1_000, skipFirst: false, capacity: 32 });
recordRenderedFrameInterval({ intervalMs: 16.7, backend: 'volume3d' });
noteFrameIntervalGap('hidden', 1_020);
assert.equal(isFrameIntervalSessionRecording(), false);
assert.equal(recordRenderedFrameInterval({ intervalMs: 40, backend: 'volume3d' }), false);
resumeFrameIntervalRecording(1_040);
assert.equal(recordRenderedFrameInterval({ intervalMs: 50, backend: 'volume3d' }), false, 'first after resume skipped');
assert.equal(recordRenderedFrameInterval({ intervalMs: 16.7, backend: 'volume3d' }), true);
const hidden = endFrameIntervalSession(1_080);
assert.equal(hidden.completeness, 'hidden-gap');
assert.equal(hidden.exactGateEligible, false);
assert.ok(hidden.gaps.some(({ reason }) => reason === 'hidden'));
assert.ok(evaluateExactFrameIntervalGate(hidden).issues.includes('exact-frame-intervals-hidden-gap'));

beginFrameIntervalSession({ nowMs: 1_000, skipFirst: false, capacity: 32 });
recordRenderedFrameInterval({ intervalMs: 16.7, backend: 'volume3d' });
assert.equal(recordRenderedFrameInterval({ intervalMs: 16.7, backend: 'planar2d' }), false);
const switched = snapshotFrameIntervalSession(1_050);
assert.equal(switched.completeness, 'backend-switch');
assert.equal(evaluateExactFrameIntervalGate(endFrameIntervalSession(1_060)).eligible, false);

beginFrameIntervalSession({ nowMs: 1_000, skipFirst: false, capacity: 32, phase: 'warmup' });
setFrameIntervalPhase('measure', 1_010);
recordRenderedFrameInterval({ intervalMs: 16.7, backend: 'volume3d', paused: true });
const phased = endFrameIntervalSession(1_020);
assert.deepEqual(phased.phases.map(({ name }) => name), ['warmup', 'measure']);

beginFrameIntervalSession({ nowMs: 1_000, skipFirst: true, capacity: 8 });
assert.equal(recordRenderedFrameInterval({ intervalMs: 99, backend: 'volume3d' }), false);
assert.equal(recordRenderedFrameInterval({ intervalMs: 16.7, backend: 'volume3d' }), true);
const skippedFirst = endFrameIntervalSession(1_020);
assert.equal(skippedFirst.recordedCount, 1);
assert.equal(skippedFirst.skippedFirstAfterResumeCount, 1);
assert.equal(skippedFirst.intervalsMs[0], 16.7);

assert.deepEqual(
  evaluateExactFrameIntervalGate(null).issues,
  ['exact-frame-intervals-missing'],
);
beginFrameIntervalSession({ nowMs: 1_000, skipFirst: false, capacity: 8 });
const incomplete = snapshotFrameIntervalSession(1_010);
assert.equal(incomplete.completeness, 'incomplete');
assert.equal(incomplete.exactGateEligible, false);
resetFrameIntervalSessionForTests();
assert.equal(isFrameIntervalSessionActive(), false);
assert.equal(recordRenderedFrameInterval({ intervalMs: 16.7, backend: 'volume3d' }), false);

const disabledStart = Date.now();
for (let index = 0; index < 20_000; index += 1) {
  recordRenderedFrameInterval({ intervalMs: 16.7, backend: 'volume3d' });
}
assert.ok(Date.now() - disabledStart < 200, 'disabled recorder is a cheap no-op');

beginFrameIntervalSession({ nowMs: 1_000, skipFirst: false, capacity: 4 });
recordRenderedFrameInterval({ intervalMs: Number.NaN, backend: 'volume3d' });
recordRenderedFrameInterval({ intervalMs: 0, backend: 'volume3d' });
recordRenderedFrameInterval({ intervalMs: -1, backend: 'volume3d' });
assert.equal(snapshotFrameIntervalSession().recordedCount, 0);
resetFrameIntervalSessionForTests();

assert.equal(SAMPLED_HUD_WINDOWS_METHOD, 'sampled-hud-windows-v2');

const collectorSource = await readFile(join(root, 'src/diagnostics/frameIntervalSession.ts'), 'utf8');
for (const forbidden of [
  'mapAsync',
  'copyTextureToBuffer',
  'getMappedRange',
  'resolveTimestampsAsync',
  'TimestampQuery',
  'readback',
  'useState',
  'setState',
]) {
  assert.equal(collectorSource.includes(forbidden), false, `collector must not mention ${forbidden}`);
}

const engineSource = await readFile(join(root, 'src/volume/VolumeFireEngine.ts'), 'utf8');
const planarSource = await readFile(join(root, 'src/components/FlameViewport.tsx'), 'utf8');
const recorderSource = await readFile(join(root, 'src/components/usePerformanceSessionRecorder.ts'), 'utf8');
assert.match(engineSource, /recordRenderedFrameInterval\(/);
assert.match(planarSource, /recordRenderedFrameInterval\(/);
assert.match(recorderSource, /beginFrameIntervalSession\(/);
assert.match(recorderSource, /endFrameIntervalSession\(/);
const animationLoop = engineSource.slice(
  engineSource.indexOf('start(getControls, onMetrics)'),
  engineSource.indexOf('this.frameCounter += 1'),
);
assert.doesNotMatch(animationLoop, /mapAsync\(/);
assert.doesNotMatch(animationLoop, /copyTextureToBuffer\(/);
assert.doesNotMatch(animationLoop, /resolveTimestampsAsync\(/);

console.log('[frame-interval-session:behavior] CR-02 300-frame p95, overflow, hidden, backend, pause/reprise et no-op vérifiés.');
