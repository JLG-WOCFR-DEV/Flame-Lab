import assert from 'node:assert/strict';
import { createCoreHost } from '../src/app/coreHost.ts';

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const tick = () => new Promise((resolve) => setImmediate(resolve));
let devices = 0;
let peak = 0;
const events = [];
function fake(name, warmup = () => Promise.resolve()) {
  devices += 1;
  peak = Math.max(peak, devices);
  let disposed = false;
  return {
    name,
    stop: () => events.push(`${name}:stop`),
    start: () => { assert.ok(!disposed); events.push(`${name}:start`); },
    warmup,
    dispose: () => { if (!disposed) { disposed = true; devices -= 1; events.push(`${name}:dispose`); } },
  };
}
const unexpected = (error) => { throw error; };
const creation = deferred();
let firstSignal;
let firstReady = 0;
const first = createCoreHost(async (signal) => { firstSignal = signal; await creation.promise; return fake('cancelled'); }, () => { firstReady += 1; }, unexpected);
await tick();
first.dispose();
first.dispose();
assert.ok(firstSignal.aborted);
let secondCreated = false;
const second = createCoreHost(async () => { secondCreated = true; return fake('live'); }, (core) => core.start(), unexpected);
await tick();
assert.equal(secondCreated, false, 'second mount waits for the cancelled create');
creation.resolve();
await first.settled;
await tick();
assert.equal(firstReady, 0);
assert.ok(second.current);
assert.equal(peak, 1);
events.length = 0;
assert.equal(await second.rebuild(() => events.push('change')), true);
assert.deepEqual(events, ['live:stop', 'change', 'live:start']);
second.dispose();
await second.settled;
assert.equal(devices, 0);

const warmup = deferred();
let thirdReady = false;
const third = createCoreHost(async () => fake('warming', () => warmup.promise), () => { thirdReady = true; }, unexpected);
await tick();
assert.ok(thirdReady);
events.length = 0;
const rebuild = third.rebuild(() => events.push('rebuild'));
assert.equal(await third.rebuild(() => assert.fail('overlapping mutation')), false);
assert.deepEqual(events, ['warming:stop', 'rebuild']);
third.dispose();
let fourthReady = false;
const fourth = createCoreHost(async () => fake('next'), () => { fourthReady = true; }, unexpected);
await tick();
assert.equal(fourthReady, false, 'next renderer waits for abandoned warmup');
warmup.resolve();
assert.equal(await rebuild, false);
await third.settled;
await tick();
assert.ok(fourthReady);
assert.ok(!events.includes('warming:start'), 'never restart after unmount');
fourth.dispose();
await fourth.settled;

let failure;
const failed = createCoreHost(async () => { throw new Error('WebGPU absent'); }, () => assert.fail('unexpected ready'), (error) => { failure = error; });
await failed.settled;
assert.equal(failure.message, 'WebGPU absent');
failed.dispose();
assert.equal(devices, 0);
assert.equal(peak, 1);
console.log('[app:lifecycle] PASS · cancelled creation, StrictMode serialization, single device, rebuild ordering, warmup lock, unmount and error cleanup (CPU doubles).');
