// C171.4: the burn progression of the witness log (?foyer=temoin), on the
// bench (core.html), Chrome headless, real GPU, Équilibré, grid M.
// Deterministic clock (scripts/recipes/clock.mjs); wood readbacks are
// test-only, with the animation stopped, never from the product or its loop.
//
// States of a wood cell (θ, char c, wood w, release e; the log material reads
// the same values, FlameCore `logProgression`):
//   intact   c = 0 and θ < 0.1
//   bruni    heat reached it (θ ≥ 0.1 or c > 0), c < 0.2
//   braise   c ≥ 0.3 and (θ ≥ 0.35 or e > 5e-4): glowing cracks (the reserve glows from θ 0.2)
//   noir     c ≥ 0.85, θ < 0.35, wood left (w ≥ 35 % of the load)
//   cendre   c ≥ 0.5, the wood spent (w < 35 % of the load)
// Checks: several states at once; a glowing reserve once the large flames are
// gone (release under 10 % of its peak, ≥ 50 hot charred cells that release nothing); no sawn end glows as a
// whole (share of its cells in « braise » below 60 %, cold cells left there
// while it burns), and the cold variant shows no red at all; `temoin-chaud` opens already burning,
// twice the same (reproducible preheat). Images per time.
//
// Usage (Portly server first): node scripts/refonte/c171-progression.mjs --port 5767 [--out dir] [--only temoin|froid|chaud]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { installClock } from '../recipes/capture.mjs';
import { HIDE_UI, QUALITY, benchUrl } from '../recipes/config.mjs';

const { values: args } = parseArgs({ options: {
  port: { type: 'string', default: '5767' },
  out: { type: 'string', default: 'artifacts/refonte/C171/progression' },
  only: { type: 'string', default: '' },
  times: { type: 'string', default: '20,45,90,150,210,240,255,270,285,300' },
} });
const OUT = resolve(args.out);
const TIMES = args.times.split(',').map(Number);
await mkdir(OUT, { recursive: true });
/** Same camera as c171-temoin.mjs. */
const CAMERA = { position: [0.62, 0.36, 0.86], target: [0, 0.16, 0], fov: 40 };
/** The sawn ends of the witness (log from x = −0.3 to 0.3, capsule caps to ±0.365): the last 5 cm. */
const END_X = 0.25;

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const report = { lot: 'C171.4', browser: browser.version(), date: new Date().toISOString(), camera: CAMERA, endX: END_X };

async function open(mode) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(benchUrl(Number(args.port), 'bois', undefined, { ...QUALITY, maxSubsteps: 2 }));
  url.searchParams.set('tier', 'M');
  url.searchParams.set('foyer', mode);
  const started = Date.now();
  await page.goto(url.href);
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__, null, { timeout: 180000 });
  await page.addStyleTag({ content: HIDE_UI });
  return { context, page, errors, started };
}

/** Clock, with a page error ending the wait at once (the clock would wait forever). */
async function clock(page) {
  await page.evaluate(installClock, { camera: CAMERA, overrides: null, stepsPerFrame: 2 });
  const failed = new Promise((_, reject) => page.on('pageerror', reject));
  failed.catch(() => {});
  return (s) => Promise.race([page.evaluate((t) => window.__RECIPES__.advance(t), s), failed]);
}

/** Wood cell states (see the header), the two sawn ends, and the whole field (hashed). */
const states = (page) => page.evaluate(async (endX) => {
  const core = window.__FLAME_CORE__, solver = core.solverForTools, field = solver.woodField;
  const [bx, by, bz] = field.dims, stride = Math.ceil(bx * 16 / 256) * 256 / 4;
  const load = solver.solidFuel.woodLoad, h = solver.grid.cellSize, { min } = solver.bounds, [ox] = field.offset;
  const count = { intact: 0, bruni: 0, braise: 0, noir: 0, cendre: 0 };
  let burning = 0, reserve = 0, cells = 0, released = 0;
  const ends = [{ cells: 0, braise: 0, cold: 0 }, { cells: 0, braise: 0, cold: 0 }];
  const bytes = [];
  for (let z = 0; z < bz; z++) {
    const raw = await core.renderer.backend.copyTextureToBuffer(field.texture, 0, 0, bx, by, z);
    for (let y = 0; y < by; y++) {
      bytes.push(...raw.subarray(y * stride, y * stride + bx * 4));
      for (let x = 0; x < bx; x++) {
        const o = y * stride + x * 4, w = raw[o], theta = raw[o + 1], e = raw[o + 2], c = raw[o + 3];
        if (!(w > 0) && !(c > 0)) continue;
        cells += 1;
        if (e > 1e-5) burning += 1;
        released += e;
        if (c === 0 && theta < 0.1) count.intact += 1;
        else if (c < 0.2) count.bruni += 1;
        if (c >= 0.3 && (theta >= 0.35 || e > 5e-4)) count.braise += 1;
        if (c >= 0.85 && theta < 0.35 && w >= 0.35 * load) count.noir += 1;
        if (c >= 0.5 && w < 0.35 * load) count.cendre += 1;
        if (c >= 0.3 && theta >= 0.35 && e <= 1e-5) reserve += 1;
        const px = min.x + (x + ox + 0.5) * h;
        if (Math.abs(px) > endX) {
          const end = ends[px < 0 ? 0 : 1];
          end.cells += 1;
          if (c >= 0.3 && (theta >= 0.35 || e > 5e-4)) end.braise += 1;
          if (theta < 0.35 && e === 0) end.cold += 1;
        }
      }
    }
  }
  return { time: solver.simulationTime, cells, burning, released, reserve, count, ends, bytes };
}, END_X);

const hashOf = (values) => createHash('sha256').update(new Uint8Array(Float32Array.from(values).buffer)).digest('hex');
const show = (s) => ({ at: s.at, released: +s.released.toFixed(3), burning: s.burning, reserve: s.reserve, ...s.count, ends: s.ends.map((e) => `${e.braise}/${e.cold}/${e.cells}`) });

if (!args.only || args.only === 'chaud') {
  report.chaud = [];
  for (let k = 0; k < 2; k += 1) {
    const { context, page, errors, started } = await open('temoin-chaud');
    // The preheat runs in the frame loop, a simulated second per frame: wait for its end.
    await page.waitForFunction(() => window.__FLAME_CORE__.solverForTools.simulationTime >= 45, null, { timeout: 300000 });
    const wallSeconds = (Date.now() - started) / 1000;
    await page.evaluate(() => { window.__FLAME_CORE__.stop(); window.__FLAME_CORE__.setPaused(true); });
    const { bytes, ...sample } = await states(page);
    await page.screenshot({ path: join(OUT, `temoin-chaud-${k + 1}.png`) });
    report.chaud.push({ time: sample.time, wallSeconds, hash: hashOf(bytes), burning: sample.burning, count: sample.count, errors });
    console.log('chaud', JSON.stringify(report.chaud.at(-1)));
    await context.close();
  }
}
if (!args.only || args.only === 'temoin') {
  const { context, page, errors } = await open('temoin');
  const advance = await clock(page);
  const samples = [];
  for (const t of TIMES) {
    await advance(t);
    const { bytes, ...sample } = await states(page);
    const chaudAt = report.chaud?.[0]?.time;
    if (t === 45 && chaudAt !== undefined) {
      // The preheated variant is read when its page stops, a step or so after its preheat.
      await advance(chaudAt);
      report.temoinHashAtChaud = hashOf((await states(page)).bytes);
    }
    samples.push({ at: t, ...sample });
    await page.screenshot({ path: join(OUT, `temoin-${String(t).padStart(3, '0')}s.png`) });
    console.log('temoin', JSON.stringify(show(samples.at(-1))));
  }
  report.temoin = { samples, errors };
  await context.close();
}

if (!args.only || args.only === 'froid') {
  const { context, page, errors } = await open('temoin-froid');
  const advance = await clock(page);
  await advance(20);
  const shot = join(OUT, 'temoin-froid-020s.png');
  await page.screenshot({ path: shot });
  // No fire, no light: any red on the log would be its own glow.
  const red = await page.evaluate(async () => {
    const canvas = window.__FLAME_CORE__.renderer.domElement;
    const copy = document.createElement('canvas');
    copy.width = canvas.width; copy.height = canvas.height;
    const g = copy.getContext('2d');
    g.drawImage(canvas, 0, 0);
    const { data } = g.getImageData(0, 0, copy.width, copy.height);
    let max = 0;
    for (let i = 0; i < data.length; i += 4) max = Math.max(max, data[i] - Math.max(data[i + 1], data[i + 2]));
    return max;
  });
  report.froid = { red, errors };
  console.log('froid', JSON.stringify({ red }));
  await context.close();
}

await browser.close();
await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');

if (report.temoin) {
  const { samples, errors } = report.temoin;
  assert.deepEqual(errors, [], 'témoin : erreurs de page');
  const rich = samples.filter((s) => Object.values(s.count).filter((n) => n >= 10).length >= 4);
  assert.ok(rich.length > 0, 'au moins quatre états à la fois (≥ 10 cellules chacun)');
  // The large flames are gone once the release is under 10 % of its peak.
  const peak = Math.max(...samples.map((s) => s.released));
  const ember = samples.filter((s) => s.released < peak * 0.1 && s.reserve >= 50);
  assert.ok(ember.length > 0, 'une réserve incandescente après les grandes flammes');
  for (const s of samples) for (const [k, end] of s.ends.entries()) {
    assert.ok(end.braise < end.cells * 0.6, `${s.at} s, bout ${k} : ${end.braise}/${end.cells} cellules en braise`);
    if (s.burning > 0) assert.ok(end.cold > 0, `${s.at} s, bout ${k} : encore des cellules froides pendant le feu`);
  }
  report.verdict = { rich: rich.map((s) => s.at), ember: ember.map((s) => s.at) };
}
if (report.froid) {
  assert.deepEqual(report.froid.errors, [], 'froid : erreurs de page');
  assert.ok(report.froid.red <= 8, `froid : aucun rouge (${report.froid.red})`);
}
if (report.chaud) {
  const [a, b] = report.chaud;
  for (const c of report.chaud) assert.deepEqual(c.errors, [], 'chaud : erreurs de page');
  assert.ok(a.time >= 45 && a.burning > 0, 'chaud : la bûche brûle déjà');
  assert.equal(a.hash, b.hash, 'chaud : deux ouvertures, même champ de bois');
  assert.equal(a.time, b.time, 'chaud : deux arrêts au même pas');
  if (report.temoinHashAtChaud) {
    report.sameAsClock = a.hash === report.temoinHashAtChaud;
    assert.ok(report.sameAsClock, 'chaud : même champ que le témoin mené par l’horloge, au même pas');
  }
}
await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`[C171.4] PASS${report.verdict ? `, états ${JSON.stringify(report.verdict)}` : ''}${report.sameAsClock !== undefined ? `, préchauffage = horloge : ${report.sameAsClock}` : ''}`);
