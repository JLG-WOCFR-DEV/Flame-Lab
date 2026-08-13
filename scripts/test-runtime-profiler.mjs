/** Deterministic CPU-only checks for the bounded runtime profiler. */
import { strict as assert } from 'node:assert';
import { dirname, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const profiler = await import(pathToFileURL(join(root, 'src/diagnostics/runtimeProfiler.ts')).href);

profiler.resetRuntimeProfilerForTests();
for (let index = 0; index < profiler.MAX_RUNTIME_EVENTS + 12; index += 1) {
  profiler.recordRuntimeEvent({
    kind: 'control',
    scope: 'test',
    message: `event-${index}`,
    detail: { index, ignored: { nested: true } },
  }, 1_000 + index);
}
const events = profiler.getRuntimeEvents();
assert.equal(events.length, profiler.MAX_RUNTIME_EVENTS, 'event ring is bounded');
assert.equal(events[0].message, 'event-12', 'oldest events are evicted');
assert.deepEqual(events.at(-1).detail, { index: 211 }, 'details are scalar-only');

profiler.resetRuntimeProfilerForTests();
profiler.recordRuntimeEvent({ kind: 'status', scope: 'test', message: 'ready' }, 2_000);
const duplicate = profiler.recordRuntimeEvent(
  { kind: 'status', scope: 'test', message: 'ready' },
  2_100,
);
assert.equal(duplicate, null, 'rapid exact duplicate is coalesced');

let calls = 0;
profiler.measureRuntimeScope('test.disabled', () => { calls += 1; });
assert.equal(calls, 1, 'disabled wrapper still runs the operation');
assert.equal(profiler.getRuntimeTimingSamples().length, 0, 'disabled profiler stores no timing');

profiler.beginRuntimeProfiling();
for (let index = 0; index < 5; index += 1) {
  profiler.measureRuntimeScope('test.enabled', () => {
    let total = 0;
    for (let value = 0; value < 1_000; value += 1) total += value;
    return total;
  });
}
profiler.endRuntimeProfiling();
const timings = profiler.getRuntimeTimingSamples();
assert.equal(timings.length, 5, 'enabled profiler stores timings');
assert(timings.every(({ durationMs }) => durationMs >= 0), 'durations are finite');
assert.equal(performance.getEntriesByName('flame-lab:test.enabled').length, 0, 'measures are cleared');
const summaries = profiler.summarizeRuntimeTimings(timings);
assert.equal(summaries[0].scope, 'test.enabled', 'scope summary');
assert.equal(summaries[0].sampleCount, 5, 'summary count');

console.log('[runtime-profiler:behavior] événements bornés, coalescence et User Timing opt-in vérifiés.');
