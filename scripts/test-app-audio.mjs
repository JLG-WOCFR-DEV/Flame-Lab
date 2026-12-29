import assert from 'node:assert/strict';
import { AUDIO_SAMPLE_MS, AUDIO_STALE_MS, BOOM_SECONDS, CLIP_VOLUME, MAX_BOOMS, MAX_FX_VOICES, StudioAudioAdapter, fxEvents, fxLevels, attachStudioAudio, createShotCounter, studioAudioActivity } from '../src/app/audio/studioAudio.ts';
import { FX_LOOPS, FX_SECONDS, KNEE, LIMIT_REACH, limiterCurve, synthFx, synthLoop } from '../src/app/audio/fxSounds.ts';
import { createToolEar, createToolSession } from '../src/core/tools.ts';
import { FIRE_AUDIO_KEY, loadFireAudioPreferences, saveFireAudioPreferences } from '../src/shared/fireAudio.ts';

assert.equal(AUDIO_SAMPLE_MS, 100);
assert.deepEqual(studioAudioActivity({ fire: 1, jet: 1 }), { fire: 4, jet: 1 });
assert.deepEqual(studioAudioActivity({ fire: 2, jet: 0 }), { fire: 8, jet: 0 });
assert.deepEqual(studioAudioActivity({ fire: 99, jet: 99 }), { fire: 8, jet: 1 });
for (const bad of [-1, NaN, Infinity, -Infinity]) assert.deepEqual(studioAudioActivity({ fire: bad, jet: bad }), { fire: 0, jet: 0 });
assert.deepEqual(studioAudioActivity(null), { fire: 0, jet: 0 });
assert.deepEqual(studioAudioActivity({ fire: 2, jet: 1 }, false), { fire: 0, jet: 0 });

// C216: a candle at rest is not a campfire.
assert.deepEqual(studioAudioActivity({ fire: 1, jet: 0 }, true, 'bois'), { fire: 4, jet: 0 });
assert.ok(studioAudioActivity({ fire: 1, jet: 0 }, true, 'bougie').fire < 0.5);

const shot = { tool: 'explosion', active: true, point: [0, 0.5, 0], cameraForward: [0, 0, -1] };
const counter = createShotCounter();
assert.equal(counter.observe(shot), 1);
for (let i = 0; i < 1000; i++) assert.equal(counter.observe(shot), 1, 'holding/moving never repeats');
counter.observe({ ...shot, active: false }); assert.equal(counter.observe(shot), 2);
counter.observe({ ...shot, tool: 'lance' }); assert.equal(counter.observe(shot), 3);
counter.observe(null); assert.equal(counter.observe(shot), 4);

class Param {
  value = 0;
  cancelScheduledValues() {}
  setValueAtTime(value) { this.value = value; }
  setTargetAtTime(value) { this.value = value; }
}
class Node {
  gain = new Param(); frequency = new Param(); Q = new Param(); playbackRate = new Param();
  started = 0; stopped = 0; disconnected = false; onended = null;
  connect(node) { return node; }
  disconnect() { this.disconnected = true; }
  start() { this.started++; }
  stop() { this.stopped++; }
}
class Context {
  state = 'suspended'; currentTime = 0; sampleRate = 8000; destination = {}; nodes = []; sources = []; closed = 0; resumePromise = null;
  add() { const node = new Node(); this.nodes.push(node); return node; }
  createGain() { return this.add(); }
  createBiquadFilter() { return this.add(); }
  createWaveShaper() { return this.add(); }
  createMediaStreamDestination() { return Object.assign(this.add(), { stream: { clip: this.nodes.length } }); }
  createBufferSource() { const node = this.add(); this.sources.push(node); return node; }
  createBuffer(_channels, length) {
    return { length, samples: null, copyToChannel(data) {
      assert.equal(data.length, length); assert.ok(data.every(Number.isFinite));
      assert.ok(data.every((value) => Math.abs(value) <= 1)); this.samples = data.slice();
    } };
  }
  resume() { this.state = 'running'; return this.resumePromise ?? Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  close() { this.state = 'closed'; this.closed++; return Promise.resolve(); }
  booms() { return this.sources.filter((source) => source.buffer?.length === Math.ceil(this.sampleRate * BOOM_SECONDS)); }
}
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const preferences = { muted: false, volume: 0.3 };
const context = new Context(); let creations = 0;
const audio = new StudioAudioAdapter(preferences, () => {}, () => { creations++; return context; });
const feed = (now, activity = { fire: 1, jet: 0 }) => {
  audio.sample({ simulationTime: 1 + now / 1000, activity }, now);
  audio.tick(now, true);
};
feed(0); audio.gesture(false); await settle(); assert.equal(creations, 0, 'no context before a trusted gesture');
audio.gesture(true); await settle(); assert.equal(creations, 1); assert.equal(context.state, 'running');
assert.equal(context.nodes[4].gain.value, 0.35 * Math.sqrt(4 / 8), 'rest activity maps to rumble gain');
feed(99, { fire: 2, jet: 1 }); assert.equal(context.nodes[5].gain.value, 0, 'sample rejected before 100 ms');
feed(100, { fire: 2, jet: 1 }); assert.equal(context.nodes[4].gain.value, 0.35); assert.equal(context.nodes[5].gain.value, 0.35);
feed(200, { fire: 0, jet: 0 }); assert.equal(context.nodes[4].gain.value, 0); assert.equal(context.nodes[5].gain.value, 0);

audio.toolInput(shot); assert.equal(context.booms().length, 1);
for (let i = 0; i < 1000; i++) audio.toolInput(shot);
assert.equal(context.booms().length, 1);
for (let i = 0; i < 1000; i++) { audio.toolInput(null); audio.toolInput(shot); }
assert.equal(context.booms().length, MAX_BOOMS, 'rapid events have a fixed voice cap, no deferred queue');
const first = context.booms()[0];
assert.ok(BOOM_SECONDS < 0.6); assert.equal(first.buffer.samples[0], 0);
first.onended(); assert.ok(first.disconnected);
audio.toolInput(null); audio.toolInput(shot); assert.equal(context.booms().length, MAX_BOOMS + 1, 'finished voice is released');

audio.setPreferences({ muted: true, volume: 0.65 });
assert.equal(context.state, 'suspended'); assert.equal(context.nodes[0].gain.value, 0);
assert.ok(context.booms().every((source) => source.disconnected));
const previousBooms = context.booms().length;
for (let i = 0; i < 10; i++) { audio.toolInput(null); audio.toolInput(shot); }
audio.setPreferences({ muted: false, volume: 0.65 }); feed(300); await settle();
assert.equal(context.booms().length, previousBooms, 'muted shots are never replayed');
assert.equal(context.nodes[0].gain.value, 0.65 * 0.5);
audio.toolInput(null); audio.toolInput(shot);
audio.tick(300, false); assert.equal(context.state, 'suspended', 'hidden/warming/pagehide gate cuts all sound');
assert.ok(context.booms().every((source) => source.disconnected));
feed(400); await settle(); assert.equal(creations, 1); assert.equal(context.state, 'running');
audio.pause(); assert.equal(context.state, 'suspended', 'stop() is immediately silent');
audio.tick(401, true); await settle(); assert.equal(context.state, 'suspended', 'old activity cannot restart a paused core');
feed(500); await settle(); assert.equal(context.state, 'running');
audio.tick(500 + AUDIO_STALE_MS + 1, true); assert.equal(context.state, 'suspended', 'missing progress also cuts sound');
audio.setPreferences({ muted: false, volume: 0 }); feed(900); audio.gesture(true); await settle(); assert.equal(context.state, 'suspended');
audio.dispose(); audio.dispose(); assert.equal(context.closed, 1); assert.ok(context.nodes.every((node) => node.disconnected));
feed(1000); audio.gesture(true); audio.toolInput(null); audio.toolInput(shot); await settle(); assert.equal(creations, 1);

{ // C232a: a clip hears the studio as soon as it has a sound, at its own level whatever the listening volume.
  const heard = [], sound = new Context(), player = new StudioAudioAdapter({ muted: false, volume: 0.3 }, () => {}, () => sound);
  const play = (now) => { player.sample({ simulationTime: 1 + now / 1000, activity: { fire: 1, jet: 0 } }, now); player.tick(now, true); };
  player.record((stream) => heard.push(stream)); play(0); assert.equal(heard.length, 0, 'no sound yet');
  player.gesture(true); await settle(); assert.equal(heard.length, 1);
  const level = () => sound.nodes.find((node) => Math.abs(node.gain.value - CLIP_VOLUME / player.preferences.volume) < 1e-9);
  assert.ok(level()); player.setPreferences({ muted: false, volume: 0.6 }); assert.ok(level(), 'the clip keeps its level');
  player.record(null); assert.equal(heard.length, 1); player.record((stream) => heard.push(stream)); assert.equal(heard.length, 2, 'a second clip on the same sound');
  player.dispose(); assert.ok(sound.nodes.every((node) => node.disconnected || node.stream), "nothing left plugged in");
}

let saved;
saveFireAudioPreferences({ setItem(key, value) { assert.equal(key, FIRE_AUDIO_KEY); saved = value; } }, { muted: true, volume: 0.65 });
assert.deepEqual(loadFireAudioPreferences({ getItem: () => saved }), { muted: true, volume: 0.65 });
assert.deepEqual(loadFireAudioPreferences({ getItem() { throw Error('private'); } }), preferences);
let mutedCreations = 0;
const muted = new StudioAudioAdapter({ muted: true, volume: 0.65 }, () => {}, () => { mutedCreations++; return new Context(); });
muted.sample({ simulationTime: 1, activity: { fire: 2, jet: 1 } }, 0); muted.tick(0, true); muted.gesture(true); await settle();
assert.equal(mutedCreations, 0); muted.dispose();

// Effect sounds: bounded synthesis, counted from the core's growing counters.
for (const kind of ['blast', 'backdraft', 'ignite', 'powder', 'crash', 'match', 'log', 'spark', 'sap']) {
  const data = synthFx(kind, 8000);
  assert.equal(data.length, Math.ceil(8000 * FX_SECONDS[kind]));
  assert.ok(data.every((v) => Number.isFinite(v) && Math.abs(v) <= 1), kind);
  assert.ok(data.some((v) => Math.abs(v) > 0.5), `${kind} audible`);
}
for (const kind of FX_LOOPS) {
  const data = synthLoop(kind, 8000);
  assert.ok(data.every((v) => Number.isFinite(v) && Math.abs(v) <= 1), kind);
  // The seam is no louder a step than the ones inside the loop: no click at each turn.
  let step = 0; for (let i = 1; i < data.length; i += 1) step = Math.max(step, Math.abs(data[i] - data[i - 1]));
  assert.ok(Math.abs(data[0] - data.at(-1)) <= step, `${kind}: seamless`);
}
{
  const curve = limiterCurve(), out = (x) => curve[Math.round((x / LIMIT_REACH + 1) / 2 * (curve.length - 1))];
  assert.ok(curve.every((v, i) => Math.abs(v) < 1 && (i === 0 || v >= curve[i - 1])), 'C216: the common output never leaves the range');
  assert.ok(Math.abs(out(KNEE / 2) - KNEE / 2) < 0.002 && Math.abs(out(0)) < 1e-6, 'ordinary sounds go through untouched');
}
const zero = { blasts: 0, backdrafts: 0, ignitions: 0, powders: 0 };
assert.deepEqual(fxEvents(zero, { ...zero, blasts: 1 }), ['blast']);
assert.deepEqual(fxEvents(zero, { ...zero, blasts: 1, backdrafts: 1 }), ['backdraft'], 'a backdraft replaces its own blast');
assert.deepEqual(fxEvents(zero, { blasts: 3, backdrafts: 0, ignitions: 1, powders: 1 }), ['blast', 'blast', 'blast', 'ignite']);
assert.deepEqual(fxEvents(zero, { ...zero, logs: 1 }), ['log'], 'C176.2: a log landing');
assert.deepEqual(fxEvents({ ...zero, falls: 1 }, { ...zero, falls: 3 }), ['crash', 'crash'], 'C209: parts of the cabin landing');
assert.equal(fxEvents(zero, { ...zero, blasts: 99 }).length, MAX_FX_VOICES);
assert.deepEqual(fxEvents({ ...zero, blasts: 5 }, zero), [], 'never negative');
assert.deepEqual(fxEvents(zero, { ...zero, sparks: 1 }), ['spark'], 'C216: the spark');
assert.deepEqual(fxEvents({ ...zero, saps: 2 }, { ...zero, saps: 3 }), ['sap'], 'C177: a pocket of sap');
assert.deepEqual(fxEvents({ ...zero, jets: 1, cuts: 1 }, { ...zero, jets: 2, cuts: 2 }), ['jet', 'cut'], 'C251: the jet catches, the valve shuts');
assert.equal(fxLevels({ ...zero, pilot: 0.4 }).pilot, 0.4, 'C251: the pilot breathes');
assert.deepEqual(fxLevels(undefined), { trail: 0, steam: 0, breath: 0, pour: 0, pilot: 0 });
assert.deepEqual(fxLevels({ ...zero, trail: 24, steam: 0.5 }), { trail: 1, steam: 0.5, breath: 0, pour: 0, pilot: 0 });
assert.deepEqual(fxLevels({ ...zero, trail: 0, steam: 0, breath: 7, pour: NaN }), { trail: 0, steam: 0, breath: 1, pour: 0, pilot: 0 });
{
  // C216: the ear hears what the session really does: it swells, fades, and an empty can is silent.
  const ear = createToolEar(), tools = createToolSession(), heard = {}, dt = 1 / 60;
  const input = (tool, active) => ({ tool, active, point: [0, 0.5, 0], cameraForward: [0, 0, -1], domainHeight: 2, room: 8 });
  const run = (tool, active, seconds) => { for (let i = 0; i < seconds * 60; i += 1) ear(heard, tools.updateReused(dt, input(tool, active)), 2); return { ...heard }; };
  assert.deepEqual(run('souffle', false, 0.1), { breath: 0, pour: 0 });
  assert.ok(run('souffle', true, 0.03).breath < 0.6); assert.equal(run('souffle', true, 0.3).breath, 1);
  assert.equal(run('souffle', false, 0.5).breath, 0);
  assert.ok(run('eau', true, 0.5).pour > 0.99); assert.equal(run('eau', true, 30).pour, 0, 'the can is empty');
  run('eau', false, 0.5); assert.ok(run('eau', true, 0.5).pour > 0.99, 'and full again once released');
  run('eau', false, 0.5); assert.equal(run('etincelle', true, 0.5).sparks, 1, 'a held spark counts once');
  run('etincelle', false, 0.2); assert.equal(run('etincelle', true, 0.2).sparks, 2);
}
{
  const fxContext = new Context();
  const fxAudio = new StudioAudioAdapter({ muted: false, volume: 0.5 }, () => {}, () => fxContext);
  // No fire here: its crackles start at random and would be counted as effect voices.
  const step = (now, fx) => { fxAudio.sample({ simulationTime: 1 + now / 1000, activity: { fire: 0, jet: 0 }, fx }, now); fxAudio.tick(now, true); };
  const fx = { ...zero, trail: 0, steam: 0 };
  step(0, fx); fxAudio.gesture(true); await settle();
  const before = fxContext.sources.length;
  step(100, { ...fx, blasts: 2 });
  assert.equal(fxContext.sources.length - before, 2, 'two detonations, two voices');
  step(200, { ...fx, blasts: 2, trail: 12, steam: 1 });
  const loops = fxContext.sources.slice(before).filter((source) => source.loop);
  assert.equal(loops.length, 2, 'trail and steam loops');
  step(300, { ...fx, blasts: 2, trail: 12, steam: 1 });
  assert.equal(fxContext.sources.slice(before).filter((source) => source.loop).length, 2, 'loops are reused');
  step(400, { ...fx, blasts: 2, trail: 12, steam: 1, breath: 1, pour: 1 });
  loops.push(...fxContext.sources.slice(before).filter((source) => source.loop && !loops.includes(source)));
  assert.equal(loops.length, 4, 'C216: the breath and the water each have their loop');
  fxAudio.pause();
  assert.ok(loops.every((source) => source.stopped && source.disconnected), 'pause stops the loops');
  fxAudio.dispose();
}

const calls = []; let listener; let removals = 0;
const core = {
  isPaused: false,
  setPaused(paused) { assert.equal(this, core); this.isPaused = paused; calls.push(`pause:${paused}`); },
  setToolInput(input) { assert.equal(this, core); calls.push(input); },
  stop() { assert.equal(this, core); calls.push('stop'); },
  onMetrics(callback) { listener = callback; return () => { removals++; }; },
};
const originals = { ...core };
const boundContext = new Context(); const boundAudio = new StudioAudioAdapter(preferences, () => {}, () => boundContext);
let boundNow = 0;
const detach = attachStudioAudio(core, boundAudio, () => boundNow);
listener({ simulationTime: 1, activity: { fire: 1, jet: 0 } }); boundAudio.tick(0, true); boundAudio.gesture(true); await settle();
core.setToolInput(shot); assert.equal(boundContext.booms().length, 1); assert.equal(calls[0], shot);
core.setPaused(true); assert.equal(calls.at(-1), 'pause:true');
assert.equal(boundContext.state, 'suspended', 'simulation pause is immediately silent while rendering continues');
boundNow = 100;
listener({ simulationTime: 1, activity: { fire: 1, jet: 0 } }); boundAudio.tick(boundNow, true);
assert.equal(boundContext.state, 'suspended', 'paused rendering cannot revive audio');
core.setToolInput(null); core.setToolInput(shot);
assert.equal(boundContext.booms().length, 1, 'paused tool input cannot play an explosion');
core.setPaused(false);
listener({ simulationTime: 2, activity: { fire: 1, jet: 0 } }); boundAudio.tick(boundNow, true); await settle();
assert.equal(boundContext.state, 'running', 'new simulated progress resumes audio');
core.stop(); assert.equal(calls.at(-1), 'stop'); assert.equal(boundContext.state, 'suspended');
detach(); detach(); assert.equal(removals, 1); assert.equal(core.setToolInput, originals.setToolInput); assert.equal(core.stop, originals.stop);
assert.equal(core.setPaused, originals.setPaused);
boundAudio.dispose();

const lateContext = new Context(); let finish;
lateContext.resumePromise = new Promise((resolve) => { finish = resolve; });
lateContext.resume = () => lateContext.resumePromise.then(() => { if (lateContext.state !== 'closed') lateContext.state = 'running'; });
const late = new StudioAudioAdapter(preferences, () => {}, () => lateContext);
late.sample({ simulationTime: 1, activity: { fire: 1, jet: 0 } }, 0); late.tick(0, true); late.gesture(true); late.toolInput(shot);
late.dispose(); finish(); await settle(); assert.equal(lateContext.closed, 1); assert.equal(lateContext.booms().length, 0);
const statuses = [];
const broken = new StudioAudioAdapter(preferences, (status) => statuses.push(status), () => { throw Error('unavailable'); });
broken.sample({ simulationTime: 1, activity: { fire: 1, jet: 0 } }, 0); broken.tick(0, true); broken.gesture(true); await settle();
assert.equal(statuses.at(-1), 'unavailable'); broken.dispose();
console.log('[app-audio] PASS activity mapping, 100 ms sampling, trusted gesture, shared context, press counter, bounded/released booms, pause/stale/mute/zero-volume gates, preferences, reversible binding and late disposal. CPU doubles; timbre is not judged.');

// Optional real-browser check. Start this worktree's server through Portly.
if (process.argv.includes('--browser')) {
  const { chromium } = await import('playwright');
  const { mkdir, writeFile, mkdtemp, rm } = await import('node:fs/promises');
  const { spawn } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const out = 'artifacts/refonte/C10';
  await mkdir(out, { recursive: true });
  // Use a disposable native Chrome profile with no Playwright focus override.
  // A normal launch/newContext forces document.visibilityState to 'visible'.
  const profile = await mkdtemp(join(tmpdir(), 'flame-c10-audio-'));
  const chrome = spawn(process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'] });
  const endpoint = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => { chrome.kill(); reject(new Error('Chrome CDP startup timed out')); }, 20_000);
    chrome.once('error', (error) => { clearTimeout(timer); reject(error); });
    chrome.stderr.on('data', (data) => {
      stderr += String(data);
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
  });
  const browser = await chromium.connectOverCDP(endpoint, { noDefaults: true });
  const context = browser.contexts()[0];
  const report = { browser: browser.version(), url: process.env.APP_URL ?? 'http://localhost:5210/?preset=bois&tier=S', errors: [], checks: [] };
  await context.addInitScript(() => {
    const NativeContext = window.AudioContext;
    window.audioProbe = { contexts: [], sources: [] };
    window.AudioContext = class extends NativeContext {
      constructor(...args) {
        super(...args);
        window.audioProbe.contexts.push(this);
        this.probeAnalyser = this.createAnalyser();
        this.probeAnalyser.fftSize = 2048;
        this.probeAnalyser.connect(this.destination);
        const createGain = this.createGain.bind(this);
        this.createGain = () => {
          const gain = createGain();
          const connect = gain.connect.bind(gain);
          gain.connect = (target, ...options) => {
            if (target === this.destination) { connect(this.probeAnalyser); return target; }
            return connect(target, ...options);
          };
          return gain;
        };
        const createSource = this.createBufferSource.bind(this);
        this.createBufferSource = () => { const source = createSource(); window.audioProbe.sources.push(source); return source; };
      }
    };
  });
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (error) => report.errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') report.errors.push(message.text()); });
  const probe = () => page.evaluate(() => {
    const contexts = window.audioProbe.contexts;
    const audio = contexts.at(-1);
    const data = new Float32Array(2048);
    audio?.probeAnalyser.getFloatTimeDomainData(data);
    return { contexts: contexts.length, state: audio?.state ?? null,
      rms: Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length),
      booms: window.audioProbe.sources.filter((source) => Math.abs((source.buffer?.duration ?? 0) - 0.5) < 0.001).length };
  });
  try {
    await page.goto(report.url); await page.bringToFront();
    await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready', undefined, { timeout: 120_000 });
    assert.equal((await probe()).contexts, 0); report.checks.push('no AudioContext before gesture');
    await page.locator('canvas').click({ position: { x: 700, y: 400 } });
    await page.waitForFunction(() => window.audioProbe.contexts[0]?.state === 'running');
    await page.waitForTimeout(350);
    const active = await probe(); assert.equal(active.contexts, 1); assert.ok(active.rms > 0.0001);
    report.active = active; report.checks.push('nonzero live audio output after real click');
    const toggle = page.locator('.sound-toggle');
    await toggle.focus(); await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'Son coupé' }).waitFor();
    assert.equal((await probe()).state, 'suspended'); report.checks.push('keyboard mute');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Son activé' }).waitFor();
    await page.waitForFunction(() => window.audioProbe.contexts[0]?.state === 'running');
    // The volume sits in a drop-down next to the speaker.
    await page.getByRole('button', { name: 'Réglages du son', exact: true }).click();
    await page.getByRole('slider', { name: 'Volume du feu' }).focus();
    await page.keyboard.press('Home');
    assert.equal((await probe()).state, 'suspended');
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('flame-lab:fire-audio:v1')));
    assert.equal(stored.volume, 0.4);
    await page.keyboard.press('Escape');
    assert.ok(await page.getByRole('slider', { name: 'Volume du feu' }).isHidden(), 'Escape closes the volume drop-down');
    report.checks.push('keyboard volume in its drop-down, zero-volume silence, persistence');
    await page.locator('canvas').focus(); await page.keyboard.press('6');
    const before = (await probe()).booms;
    await page.keyboard.down('Space'); await page.waitForTimeout(350);
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowRight');
    assert.equal((await probe()).booms, before + 1, 'held keyboard shot does not repeat');
    await page.keyboard.up('Space'); await page.keyboard.down('Space'); await page.waitForTimeout(100); await page.keyboard.up('Space');
    assert.equal((await probe()).booms, before + 2); report.checks.push('one boom per keyboard press');
    const canvas = page.locator('canvas');
    await canvas.click({ position: { x: 700, y: 400 } });
    assert.equal((await probe()).booms, before + 3); report.checks.push('pointer shot');
    await page.evaluate(() => window.__FLAME_CORE__.stop());
    assert.equal((await probe()).state, 'suspended');
    await page.waitForTimeout(350); assert.equal((await probe()).state, 'suspended');
    await page.evaluate(() => window.__FLAME_CORE__.start());
    await page.waitForFunction(() => window.audioProbe.contexts[0]?.state === 'running');
    report.checks.push('immediate pause and same-context resume');
    const other = await context.newPage(); await other.goto('about:blank'); await other.bringToFront();
    await page.waitForFunction(() => document.hidden && window.audioProbe.contexts[0]?.state === 'suspended', undefined, { polling: 100 });
    report.hidden = await page.evaluate(() => ({ visibility: document.visibilityState, state: window.audioProbe.contexts[0]?.state }));
    await page.bringToFront();
    await page.waitForFunction(() => !document.hidden && window.audioProbe.contexts[0]?.state === 'running');
    await other.close(); report.checks.push('native tab hide and return');
    await page.screenshot({ path: `${out}/desktop.png` });
    await page.setViewportSize({ width: 375, height: 812 });
    await toggle.focus();
    const box = await toggle.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 375);
    await page.screenshot({ path: `${out}/mobile.png` }); report.checks.push('375 px sound controls and keyboard focus');
    await toggle.click();
    const oldVolume = stored.volume;
    await page.reload();
    await page.getByRole('button', { name: 'Son coupé' }).waitFor();
    assert.equal(await page.getByRole('slider', { name: 'Volume du feu' }).inputValue(), String(oldVolume));
    assert.equal((await probe()).contexts, 0); report.checks.push('muted reload retains volume without context');
    await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready', undefined, { timeout: 120_000 });
    await toggle.click(); await page.waitForFunction(() => window.audioProbe.contexts[0]?.state === 'running');
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide')));
    // suspend() settles asynchronously: wait for it instead of reading the state at once.
    await page.waitForFunction(() => window.audioProbe.contexts.at(-1)?.state === 'suspended');
    assert.equal((await probe()).contexts, 1); report.checks.push('pagehide handler suspension');
    // A gesture during preparation, before the audio module loads, unlocks the
    // context inside the event; the adapter then reuses that same context.
    await page.reload();
    // Click once the studio listens, while it is still preparing (audio not imported yet).
    await page.waitForFunction(() => { const phase = document.querySelector('.studio')?.dataset.phase; return phase && phase !== 'ready'; }, undefined, { polling: 5 });
    const beforeImport = await page.evaluate(() => window.audioProbe.contexts.length);
    await page.mouse.click(700, 400);
    assert.equal(beforeImport, 0);
    await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready', undefined, { timeout: 120_000 });
    await page.waitForFunction(() => window.audioProbe.contexts[0]?.state === 'running');
    await page.waitForTimeout(350);
    const early = await probe(); assert.equal(early.contexts, 1); assert.ok(early.rms > 0.0001);
    report.checks.push('gesture before audio import: context unlocked in the event and reused');
    // Saved as muted, then unmuted by the very first click during preparation.
    await page.getByRole('button', { name: 'Son activé' }).click();
    await page.getByRole('button', { name: 'Son coupé' }).waitFor();
    await page.reload();
    await page.waitForFunction(() => { const phase = document.querySelector('.studio')?.dataset.phase; return phase && phase !== 'ready'; }, undefined, { polling: 5 });
    await page.getByRole('button', { name: 'Son coupé' }).click();
    await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready', undefined, { timeout: 120_000 });
    await page.waitForFunction(() => window.audioProbe.contexts[0]?.state === 'running');
    assert.equal((await probe()).contexts, 1);
    report.checks.push('unmute as first gesture before audio import: context unlocked in the click and reused');
    assert.deepEqual(report.errors, []);
    report.result = 'PASS';
  } catch (error) {
    report.failureState = await page.evaluate(() => ({ visibility: document.visibilityState, state: window.audioProbe.contexts.at(-1)?.state })).catch(() => null);
    report.result = 'FAIL'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  } finally {
    await context.close(); await browser.close();
    chrome.kill();
    await new Promise((resolve) => { if (chrome.exitCode !== null) resolve(); else chrome.once('exit', resolve); });
    await rm(profile, { recursive: true, force: true });
    await writeFile(`${out}/report.json`, JSON.stringify(report, null, 2) + '\n');
  }
  console.log(JSON.stringify(report, null, 2));
}
