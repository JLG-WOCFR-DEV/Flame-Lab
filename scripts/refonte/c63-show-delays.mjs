/**
 * C63 browser measurements for the festival score (visible tab, WebGPU, grid M).
 *
 *   --part delays   For each effect, a probe score played as written (no lead):
 *                   one screenshot per fixed simulated step, mean luma of the
 *                   frame, delay from the command to half the peak response,
 *                   at the rise and at the fall. Three repetitions or more, each
 *                   in a fresh page. The cut probe measures the delay to half
 *                   the light lost.
 *   --part compare  Bolas heads as spheres then as swept capsules, same steps.
 *   --part play     The whole festival score with its leads: screenshots on the
 *                   strong beats and explicit scalar readbacks, animation
 *                   stopped; then a live pass with reset and double dispose.
 *
 * Screenshots and readbacks are taken between fixed steps, outside the frame
 * loop (scripts/recipes/capture.mjs installClock), test only. Luma is Rec. 709
 * weights on the sRGB bytes of the 1280×900 screenshot, not a photometric
 * luminance. Delays hold for grid M and the festival combustion only. Not a
 * look or performance qualification. All effects are visual.
 *
 * Usage: npm run festival:delays -- --part delays|compare|play [--port 5384] [--out dir] [--reps 3]
 * Requires the Portly server "Flame C63/recipes" (scripts/recipes/serve.mjs).
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import os from 'node:os';
import { inflateSync } from 'node:zlib';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { installClock } from '../recipes/capture.mjs';
import { HIDE_UI, QUALITY, benchUrl } from '../recipes/config.mjs';
import { getPreset } from '../../src/core/presets.ts';
import { FESTIVAL_BOLAS, FESTIVAL_CUT, FESTIVAL_FLAME, FESTIVAL_LANCE, FESTIVAL_SCORE } from '../../src/core/show/festival.ts';
import { SHOW_LEADS, cueLead, cueSteps } from '../../src/core/show/score.ts';

const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 ? process.argv[index + 1] : fallback;
};
const PART = arg('part', 'delays');
// --led plays the probes with SHOW_LEADS: the response should then land on the written beat (delay ≈ 0).
const LED = process.argv.includes('--led');
const PORT = Number(arg('port', '5384'));
const REPS = Number(arg('reps', '3'));
const OUT = arg('out', `artifacts/refonte/C63/${PART}${LED ? '-led' : ''}`);
const DT = 1 / 60;
const preset = getPreset('festival');
const BPM = FESTIVAL_SCORE.bpm;
const BEAT = 60 / BPM;
assert.ok(['delays', 'compare', 'play'].includes(PART), `partie inconnue : ${PART}`);

// --- PNG luma (Chrome screenshots: 8-bit RGB or RGBA, not interlaced) ---------

function pngLuma(buffer) {
  let offset = 8, width = 0, height = 0, channels = 0;
  const data = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset), type = buffer.toString('ascii', offset + 4, offset + 8);
    const body = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      assert.equal(body[8], 8, 'PNG 8 bits attendu'); assert.equal(body[12], 0, 'PNG non entrelacé attendu');
      channels = { 2: 3, 6: 4 }[body[9]];
      assert.ok(channels, `type de couleur PNG ${body[9]} non géré`);
    } else if (type === 'IDAT') data.push(body);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data)), stride = width * channels;
  let previous = new Uint8Array(stride), sum = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = new Uint8Array(stride);
    for (let i = 0; i < stride; i += 1) {
      const left = i >= channels ? row[i - channels] : 0, up = previous[i], corner = i >= channels ? previous[i - channels] : 0;
      let value = line[i];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner, pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - corner);
        value += pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      }
      row[i] = value & 255;
    }
    for (let x = 0; x < width; x += 1) sum += 0.2126 * row[x * channels] + 0.7152 * row[x * channels + 1] + 0.0722 * row[x * channels + 2];
    previous = row;
  }
  return sum / (width * height * 255);
}

// --- Probe scores, played as written ------------------------------------------

const probe = (cues, beats = 8) => ({
  version: 1, bpm: BPM, beatsPerBar: 4, beats, lead: LED, tableaux: [{ id: 'sonde', label: 'Sonde', beat: 0 }], cues,
});
const PROBES = {
  flame: { score: probe([{ effect: 'flame', voice: 'sonde', beat: 1, beats: 4, ...FESTIVAL_FLAME }]), rise: 1, fall: 5 },
  bolas: {
    score: probe([{ effect: 'bolas', voice: 'sonde', beat: 1, beats: 4, ...FESTIVAL_BOLAS, at: [0, 1.2, 0], turns: 1.5, phase: 0 }]),
    rise: 1, fall: 5,
  },
  lance: {
    score: probe([{ effect: 'lance', voice: 'sonde', beat: 1, beats: 4, ...FESTIVAL_LANCE, at: [0, 0.08, 0], direction: [0, 1, 0] }]),
    rise: 1, fall: 5,
  },
  // A lit flame released on the cut, as in the score: delay to half the light lost.
  cut: {
    score: probe([
      { effect: 'flame', voice: 'sonde', beat: 0.5, beats: 4.5, ...FESTIVAL_FLAME, lead: { fall: SHOW_LEADS.cut.rise } },
      { effect: 'cut', voice: 'coupure', beat: 5, beats: 2, ...FESTIVAL_CUT },
    ]),
    cut: 5,
  },
  // Same flame released without a cut, the cut's control.
  release: { score: probe([{ effect: 'flame', voice: 'sonde', beat: 0.5, beats: 4.5, ...FESTIVAL_FLAME }]), cut: 5 },
};

const stepOf = (beat) => Math.round(beat * BEAT / DT);

/** Fractional step where `series` first crosses `level` from index `from`, going `up` or down. */
function crossing(series, from, level, up) {
  for (let k = Math.max(from, 1); k < series.length; k += 1) {
    const hit = up ? series[k] >= level : series[k] <= level;
    if (hit) {
      const a = series[k - 1], b = series[k];
      const t = b === a ? 0 : (level - a) / (b - a);
      return k - 1 + Math.min(1, Math.max(0, t));
    }
  }
  return null;
}

/** Step the cue is really commanded at: its written beat, minus its rise lead under --led. */
const commanded = (beat, effect) => stepOf(beat) - (LED ? Math.round(SHOW_LEADS[effect].rise / DT) : 0);

function analyse(name, luma) {
  const spec = PROBES[name];
  if (spec.cut !== undefined) {
    const cutStep = stepOf(spec.cut), firstFlame = commanded(0.5, 'flame');
    const floor = mean(luma.slice(Math.max(0, firstFlame - 20), firstFlame));
    // Under --led the cut (and the flame it ends) is commanded early: windows end at that command.
    const release = cutStep - (LED ? Math.round((name === 'cut' ? SHOW_LEADS.cut.rise : SHOW_LEADS.flame.fall) / DT) : 0);
    const lit = mean(luma.slice(release - 20, release));
    const half = crossing(luma, release, floor + 0.5 * (lit - floor), false);
    return { floor, lit, halfStep: half, delay: half === null ? null : (half - cutStep) * DT, cutStep };
  }
  const riseStep = stepOf(spec.rise), fallStep = stepOf(spec.fall);
  const first = commanded(spec.rise, name);
  const base = mean(luma.slice(Math.max(0, first - 20), first));
  const hold = luma.slice(riseStep, fallStep);
  const peak = Math.max(...hold), plateau = mean(luma.slice(fallStep - 20, fallStep));
  const level = base + 0.5 * (peak - base);
  const released = fallStep - (LED ? Math.round(SHOW_LEADS[name].fall / DT) : 0);
  const up = crossing(luma, first, level, true), down = crossing(luma, released, level, false);
  return {
    base, peak, plateau, level, riseStep, fallStep,
    rise: up === null ? null : (up - riseStep) * DT,
    fall: down === null ? null : (down - fallStep) * DT,
  };
}

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const spread = (values) => {
  const v = values.filter((x) => x !== null && x !== undefined);
  if (v.length === 0) return null;
  const sorted = [...v].sort((a, b) => a - b), m = mean(v);
  return { n: v.length, mean: m, median: sorted[Math.floor(sorted.length / 2)], min: sorted[0], max: sorted.at(-1),
    sd: Math.sqrt(mean(v.map((x) => (x - m) ** 2))) };
};

// --- Browser ------------------------------------------------------------------

await mkdir(OUT, { recursive: true });
let release;
while (!release) {
  try { release = await acquireCampaignLock(`festival C63 ${PART}`); }
  catch (error) { console.log(error.message); await new Promise((r) => setTimeout(r, 15000)); }
}
const report = {
  part: PART, led: LED, leads: SHOW_LEADS, startedAt: new Date().toISOString(), port: PORT, quality: QUALITY, tier: 'M', dt: DT, bpm: BPM,
  host: { platform: os.platform(), release: os.release(), cpu: os.cpus()[0].model, sharedMachine: true },
  method: 'one 1280×900 screenshot per fixed step (installClock, one step per frame), mean Rec. 709 luma of sRGB bytes',
  errors: [],
};
const save = () => writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
let browser;

async function openPage(context, score) {
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push(m.text()); });
  await page.goto(benchUrl(PORT, 'festival', undefined, QUALITY));
  await page.bringToFront();
  await page.addStyleTag({ content: HIDE_UI });
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__, null, { timeout: 120000 });
  if (score) {
    // Test only: the probe replaces the festival score in the page's module, then rebuilds.
    await page.evaluate(async (probeScore) => {
      // The module instance the page runs: Vite may serve it with a ?t= query after an edit.
      const loaded = performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => new URL(name).pathname === '/src/core/presets.ts');
      if (loaded.length !== 1) throw new Error(`Module des recettes ambigu : ${loaded.join(', ') || 'absent'}`);
      const presets = await import(loaded[0]);
      presets.getPreset('festival').show = probeScore;
      window.__FLAME_CORE__.setPreset('festival');
    }, score);
  }
  await page.evaluate(installClock, { camera: preset.camera, overrides: null, stepsPerFrame: 1 });
  await page.evaluate(() => {
    window.__FLAME_CORE__.onMetrics((metrics) => { window.__C63_SHOW__ = { ...metrics.show, simulationTime: metrics.simulationTime }; });
  });
  return page;
}

const advance = (page, time) => page.evaluate((t) => Promise.race([
  window.__RECIPES__.advance(t),
  new Promise((_, reject) => setTimeout(() => reject(new Error('Avancement bloqué (180 s murales).')), 180000)),
]), time);

// Metrics only fire while the clock runs: the last position is kept from the last frame.
const readShow = (page) => page.evaluate(() => window.__C63_SHOW__);

const readScalars = (page) => page.evaluate(async () => {
  const core = window.__FLAME_CORE__, solver = core.solverForTools;
  const [nx, ny, nz] = solver.grid.dims, stride = Math.ceil(nx * 8 / 256) * 256 / 2;
  const half = (n) => (n & 0x8000 ? -1 : 1) * ((n >> 10 & 31) === 0 ? (n & 1023) * 2 ** -24
    : (n >> 10 & 31) === 31 ? (n & 1023 ? NaN : Infinity) : (1 + (n & 1023) / 1024) * 2 ** ((n >> 10 & 31) - 15));
  let peakFuel = 0, peakHeat = 0, burning = 0, finite = true;
  for (let z = 0; z < nz; z++) {
    const raw = await core.renderer.backend.copyTextureToBuffer(solver.scalars, 0, 0, nx, ny, z);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const fuel = half(raw[y * stride + x * 4]), heat = half(raw[y * stride + x * 4 + 1]);
      if (!Number.isFinite(fuel) || !Number.isFinite(heat)) finite = false;
      peakFuel = Math.max(peakFuel, fuel); peakHeat = Math.max(peakHeat, heat);
      if (heat > 0.25) burning += 1;
    }
  }
  return { peakFuel, peakHeat, burning, finite };
});

async function checkObserver(page) {
  const observer = await page.evaluate(() => ({ hidden: window.__RECIPES__.hidden, error: window.__RECIPES__.error, blocked: window.__RECIPES__.blockedInputs }));
  assert.equal(observer.hidden, false, 'onglet masqué');
  assert.equal(observer.error, null, observer.error ?? '');
  return observer;
}

async function delays(context) {
  report.probes = Object.fromEntries(Object.entries(PROBES).map(([name, spec]) => [name, spec.score]));
  report.runs = [];
  for (let rep = 0; rep < REPS; rep += 1) {
    for (const name of Object.keys(PROBES)) {
      const spec = PROBES[name];
      const page = await openPage(context, spec.score);
      const steps = stepOf(spec.score.beats);
      const luma = [pngLuma(await page.screenshot({ animations: 'allow' }))];
      for (let k = 1; k <= steps; k += 1) {
        await advance(page, k * DT);
        luma.push(pngLuma(await page.screenshot({ animations: 'allow' })));
      }
      const show = await readShow(page);
      assert.equal(show.tableau, 'sonde', 'la sonde remplace la partition');
      const observer = await checkObserver(page);
      const result = analyse(name, luma);
      report.runs.push({ rep: rep + 1, probe: name, at: new Date().toISOString(), steps, observer, result, luma: luma.map((v) => Number(v.toFixed(6))) });
      console.log(`[C63] ${name} n°${rep + 1} : ${JSON.stringify(result, (k, v) => (typeof v === 'number' ? Number(v.toFixed(4)) : v))}`);
      await save();
      await page.close();
    }
  }
  const pick = (name, key) => report.runs.filter((run) => run.probe === name).map((run) => run.result[key]);
  report.summary = {
    flame: { rise: spread(pick('flame', 'rise')), fall: spread(pick('flame', 'fall')) },
    bolas: { rise: spread(pick('bolas', 'rise')), fall: spread(pick('bolas', 'fall')) },
    lance: { rise: spread(pick('lance', 'rise')), fall: spread(pick('lance', 'fall')) },
    cut: { rise: spread(pick('cut', 'delay')) },
    release: { fall: spread(pick('release', 'delay')) },
  };
}

async function compare(context) {
  const base = { effect: 'bolas', voice: 'sonde', beat: 0, beats: 5, ...FESTIVAL_BOLAS, at: [0, 1.2, 0], turns: 2, phase: 0 };
  const times = [1, 2, 3, 3.5];
  report.compare = [];
  for (const swept of [false, true]) {
    const page = await openPage(context, probe([{ ...base, swept }], 6));
    for (const time of times) {
      await advance(page, time);
      const file = `${swept ? 'capsule' : 'sphere'}-${String(time).replace('.', '_')}s.png`;
      const png = await page.screenshot({ path: join(OUT, file), animations: 'allow' });
      const scalars = await readScalars(page);
      assert.ok(scalars.finite, `valeur non finie à ${time} s`);
      report.compare.push({ swept, time, file, luma: pngLuma(png), ...scalars });
      console.log(`[C63] ${swept ? 'capsule' : 'sphère'} ${time} s : ${scalars.burning} cellules`);
    }
    await checkObserver(page);
    await page.close();
    await save();
  }
}

async function play(context) {
  // Clocked pass: the whole score with its leads, strong beats only.
  const beats = [1, 1.5, 4, 7, 12, 15, 15.5, 18, 22, 26, 30, 34, 40, 46, 50, 53, 54, 54.5, 58, 60, 60.5, 61.5, 64.5, 70, 76.5, 80, 83, 84, 84.5, 88];
  report.leads = FESTIVAL_SCORE.cues.map((cue) => ({ voice: cue.voice, effect: cue.effect, beat: cue.beat, ...cueSteps(cue, BPM, DT, cueLead(cue, FESTIVAL_SCORE)) }));
  report.samples = [];
  const page = await openPage(context, null);
  report.engine = await page.evaluate(() => window.__FLAME_CORE__.engineId);
  assert.equal(report.engine, 'tsl');
  report.dispatchesPerStep = await page.evaluate(() => window.__FLAME_CORE__.solverForTools.dispatchesPerStep);
  for (const beat of beats) {
    const time = Math.round(beat * BEAT / DT) * DT;
    const metadata = await advance(page, time);
    const file = `${String(beat).replace('.', '_')}b.png`;
    const png = await page.screenshot({ path: join(OUT, file), animations: 'allow' });
    const scalars = await readScalars(page);
    assert.ok(scalars.finite, `valeur non finie au temps ${beat}`);
    const show = await readShow(page);
    report.samples.push({ beat, time, steps: metadata.steps, file, tableau: show.tableau, luma: pngLuma(png), ...scalars });
    console.log(`[C63] temps ${beat} (${show.tableau}) : chaleur ${scalars.peakHeat.toFixed(2)}, ${scalars.burning} cellules`);
    await save();
  }
  const end = await readShow(page);
  assert.equal(end.ended, true, 'fin de partition');
  report.observer = await checkObserver(page);
  await page.close();

  // Live pass: plays in real time, reset replays, dispose twice.
  const live = await context.newPage();
  live.on('pageerror', (e) => report.errors.push(String(e.stack ?? e)));
  await live.goto(benchUrl(PORT, 'festival', undefined, QUALITY));
  await live.bringToFront();
  await live.waitForFunction(() => window.__FLAME_CORE__?.isRunning, null, { timeout: 120000 });
  await live.evaluate(() => { window.__FLAME_CORE__.onMetrics((metrics) => { window.__C63_SHOW__ = metrics.show; }); });
  await live.waitForFunction(() => window.__C63_SHOW__?.tableau === 'bolas', null, { timeout: 120000 });
  await live.evaluate(() => window.__FLAME_CORE__.resetSimulation());
  await live.waitForFunction(() => window.__C63_SHOW__?.tableau === 'ouverture', null, { timeout: 10000 });
  await live.waitForFunction(() => window.__C63_SHOW__?.ended === true, null, { timeout: 240000 });
  report.live = { ended: await live.evaluate(() => window.__C63_SHOW__) };
  await live.evaluate(() => { const core = window.__FLAME_CORE__; core.dispose(); core.dispose(); });
  await live.close();
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: false,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] });
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  if (PART === 'delays') await delays(context);
  else if (PART === 'compare') await compare(context);
  else await play(context);
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (error) {
  report.pass = false;
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await save();
  await browser?.close();
  release();
}
console.log(`[C63 ${PART}] ${report.pass ? 'PASS' : 'ÉCHEC'} ${report.failure ?? ''}`);
