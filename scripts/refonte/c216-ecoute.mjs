#!/usr/bin/env node
// C216: every sound of the studio through the studio's own player, on an offline clock. Headless Chrome.
// It measures loudness (K-weighted, 400 ms windows, as in BS.1770), peaks and onsets, and writes the
// listening file. It cannot tell whether a sound is pleasant: only a listener can.
// Usage (Portly server first): npm run c216:ecoute:browser -- --port 5311 [--out dir] [--measure-only]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C216' }, 'measure-only': { type: 'boolean', default: false } } });
const out = resolve(values.out), RATE = 48_000; await mkdir(out, { recursive: true });

/** One sound: activity and effects by time (s); `shots`: presses of the Explosion tool. */
const at = (counter, ...times) => (t) => ({ fx: { [counter]: times.filter((x) => t >= x).length } });
const level = (key, value, from, to) => (t) => ({ fx: { [key]: t >= from && t < to ? value : 0 } });
const fire = (value, jet = 0) => (t) => ({ activity: { fire: value, jet: typeof jet === 'function' ? jet(t) : jet } });
/** dB above the resting fire, loudest 400 ms: [low, high]. The table the gains are set from. */
const SOUNDS = {
  feu: { seconds: 6, play: [fire(1)], steady: true, range: [-0.1, 0.1] },
  lance: { seconds: 3, play: [fire(0, 1)], range: [2, 6] },
  souffle: { seconds: 4, play: [level('breath', 1, 0.5, 3)], range: [1, 5] },
  eau: { seconds: 4, play: [level('pour', 1, 0.5, 3)], range: [1, 5] },
  vapeur: { seconds: 3, play: [level('steam', 2, 0.5, 2.5)], range: [1, 5] },
  'essence en feu': { seconds: 4, play: [level('trail', 12, 0.5, 3.5)], range: [2, 6] },
  etincelle: { seconds: 1.5, play: [at('sparks', 0.5)], range: [-3, 3] },
  seve: { seconds: 1.5, play: [at('saps', 0.5)], range: [2, 6] },
  allumette: { seconds: 2, play: [at('matches', 0.5)], range: [1, 5] },
  buche: { seconds: 1.5, play: [at('logs', 0.5)], range: [3, 7] },
  poudre: { seconds: 1.5, play: [at('powders', 0.5)], range: [3, 7] },
  'prise de l’essence': { seconds: 2, play: [at('ignitions', 0.5)], range: [5, 9] },
  'outil Explosion': { seconds: 1.5, play: [], shots: [0.5], range: [5, 9] },
  'retour de flamme': { seconds: 2.5, play: [at('backdrafts', 0.5)], range: [8, 12] },
  effondrement: { seconds: 2.5, play: [at('falls', 0.5)], range: [9, 13] },
  veilleuse: { seconds: 4, play: [level('pilot', 1, 0.5, 3.5)], range: [-9, -4] },
  'prise du jet': { seconds: 2, play: [at('jets', 0.5)], range: [7, 11] },
  'coupure du jet': { seconds: 1.5, play: [at('cuts', 0.5)], range: [0, 4] },
  explosion: { seconds: 2.5, play: [at('blasts', 0.5)], range: [10, 14] },
};
/** The listening file: the fire alone, then each sound over it. [second, name, seconds]. */
const TOUR = [[4, 'souffle', 3], [9, 'eau', 5], [16, 'allumette'], [18.5, 'etincelle'], [21, 'buche'], [23.5, 'poudre'], [26, 'lance', 2.5], [30, 'essence en feu', 3], [35, 'retour de flamme'], [38.5, 'effondrement'], [42, 'explosion']];

async function render({ seconds, frames, shots, rate, volume }) {
  const { StudioAudioAdapter } = await import('/src/app/audio/studioAudio.ts');
  const context = new OfflineAudioContext(1, Math.round(seconds * rate), rate), go = context.resume.bind(context), wait = context.suspend.bind(context);
  Object.defineProperties(context, { state: { get: () => 'running' }, resume: { value: async () => {} }, suspend: { value: async () => {} }, close: { value: async () => {} } });
  let seed = 7; Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const player = new StudioAudioAdapter({ muted: false, volume }, () => {}, () => context), pause = () => new Promise((r) => setTimeout(r));
  const feed = async (k) => { player.sample(frames[k], 1000 + k * 100); player.tick(1000 + k * 100, true);
    if (shots.includes(k)) { player.toolInput(null); player.toolInput({ tool: 'explosion', active: true }); } await pause(); };
  player.gesture(true); await feed(0); player.tick(1000, true);
  for (let k = 1; k < frames.length; k += 1) void wait(k * 0.1).then(async () => { await feed(k); void go(); });
  const data = new Uint8Array((await context.startRendering()).getChannelData(0).buffer); let text = '';
  for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(text);
}
const ZERO = { blasts: 0, backdrafts: 0, ignitions: 0, powders: 0, logs: 0, falls: 0, matches: 0, sparks: 0, saps: 0, trail: 0, steam: 0, breath: 0, pour: 0, jets: 0, cuts: 0, pilot: 0 };
const track = (seconds, play) => Array.from({ length: Math.floor(seconds * 10) }, (_, k) => { const t = k / 10, parts = play.map((f) => f(t)), fx = { ...ZERO };
  for (const part of parts) for (const [key, v] of Object.entries(part.fx ?? {})) fx[key] += v;
  // As in the core, a backdraft is also a detonation.
  fx.blasts += fx.backdrafts;
  return { activity: Object.assign({ fire: 0, jet: 0 }, ...parts.map((p) => p.activity ?? {})), simulationTime: 1 + t, fx }; });

/** BS.1770 K-weighting at 48 kHz, then the mean square over 400 ms every 100 ms. */
function loudness(data) {
  const stage = (x, [b0, b1, b2], [a1, a2]) => { const y = new Float64Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < x.length; i += 1) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; } return y; };
  const k = stage(stage(data, [1.53512485958697, -2.69169618940638, 1.19839281085285], [-1.69065929318241, 0.73248077421585]), [1, -2, 1], [-1.99004745483398, 0.99007225036621]);
  const rows = [], span = RATE * 0.4; for (let i = 0; i + span <= k.length; i += RATE / 10) { let sum = 0; for (let j = i; j < i + span; j += 1) sum += k[j] * k[j]; rows.push(-0.691 + 10 * Math.log10(sum / span + 1e-12)); }
  return rows;
}
const wav = (data) => { const b = Buffer.alloc(44 + data.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + data.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(data.length * 2, 40); data.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2)); return b; };
const peak = (data) => data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

const browser = await chromium.launch({ channel: 'chrome', headless: true }), rows = [], errors = [];
const check = (name, ok, detail) => { rows.push({ name, ok: Boolean(ok), detail }); console.log(ok ? '  ok ' : 'FAUX ', name, detail); };
try {
  // Four pages share the renders. Any page of the site gives the modules their origin; this one has no 3D and no player.
  const free = await Promise.all(Array.from({ length: 4 }, async () => { const page = await browser.newPage(); page.on('pageerror', (e) => errors.push(e.message)); await page.goto(`http://127.0.0.1:${values.port}/flamme2d.html`); return page; })), queue = [];
  const take = async () => free.pop() ?? new Promise((r) => queue.push(r)), give = (page) => (queue.shift() ?? ((p) => free.push(p)))(page);
  const play = async (seconds, parts, shots = [], volume = 1) => { const page = await take(); const text = await page.evaluate(render, { seconds, frames: track(seconds, parts), shots: shots.map((t) => Math.round(t * 10)), rate: RATE, volume }).finally(() => give(page)); const b = Buffer.from(text, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  let rest = 0;
  const heard = await Promise.all(Object.values(SOUNDS).map(({ seconds, play: parts, shots }) => play(seconds, parts, shots)));
  for (const [i, [name, { steady, range }]] of Object.entries(SOUNDS).entries()) {
    const data = heard[i], all = loudness(data), loud = steady ? all.slice(10).reduce((a, b) => a + b, 0) / (all.length - 10) : Math.max(...all);
    if (steady) rest = loud;
    const over = loud - rest;
    check(name.padEnd(20), over >= range[0] && over <= range[1], `${over >= 0 ? '+' : ''}${over.toFixed(1)} dB sur le feu (attendu ${range.join(' à ')}), crête ${peak(data).toFixed(2)}`);
    if (!values['measure-only']) await writeFile(join(out, `${name.replace(/[^a-z]+/gi, '-')}.wav`), wav(data));
  }
  // Everything at once, at full volume: the output never leaves the range of a loudspeaker.
  const crowd = await play(3, [fire(2, 1), level('breath', 1, 0, 3), level('pour', 1, 0, 3), level('steam', 2, 0, 3), level('trail', 24, 0, 3), at('blasts', 0.5, 0.6), at('falls', 0.5, 0.6)], [0.5, 0.6, 0.7, 0.8]);
  check('tout à la fois', peak(crowd) <= 0.99, `crête ${peak(crowd).toFixed(3)} au volume maximal`);
  if (!values['measure-only']) {
    const seconds = 46, parts = [fire(1)], shots = [];
    for (const [t, name, held] of TOUR) for (const f of SOUNDS[name].play) parts.push(name === 'lance' ? (now) => ({ activity: { jet: now >= t && now < t + held ? 1 : 0 } }) : (now) => { const local = held ? (now >= t && now < t + held ? 1 : 0) : now - t + 0.5; return f(local); });
    // The water is heard with the hiss it makes on the logs.
    parts.push(level('steam', 1.6, 10, 14.5));
    const tour = await play(seconds, parts, shots); await writeFile(join(out, 'ecoute.wav'), wav(tour)); check('fichier d’écoute', peak(tour) > 0.05 && peak(tour) <= 0.99, `${seconds} s, crête ${peak(tour).toFixed(2)}`);
  }
} finally { await browser.close(); }
check('aucune erreur de page', errors.length === 0, errors.join(' | ') || '-');
await writeFile(join(out, 'ecoute.json'), JSON.stringify({ date: new Date().toISOString(), rows }, null, 2));
const bad = rows.filter((r) => !r.ok).length; console.log(`[c216:ecoute] ${rows.length - bad}/${rows.length}`); assert.equal(bad, 0);
