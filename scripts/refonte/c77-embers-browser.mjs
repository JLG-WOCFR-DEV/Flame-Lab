/**
 * C77 browser campaign: embers in Chrome (visible tab, WebGPU, M grid).
 *
 * Deterministic bench clock (scripts/recipes/capture.mjs installClock). The rate of
 * a recipe is set in the page's module data before a rebuild: the same commit gives
 * the « avant » (rate 0) and « après » images at the same simulated times.
 * Readbacks and texture writes happen with the animation stopped, test-only.
 *
 *   captures   Bois, Cabane (avant/après) and the palette prototype
 *   miroir     one GPU ember step against emberModel.ts, on the fields read back
 *   masque     one ember in front of, inside and behind smoke, then behind a log
 *   planche    the same ember in the exported sheet (C79): in front of the log,
 *              behind it, behind it with the logs removed; the old export path
 *              (empty scene pass) emulated as a control; volume image unchanged;
 *              at 256 px from a 1280 × 900 canvas and at 512 px, against the
 *              studio's own ember pass; pass sizes given back after the export
 *   cycle      reset replay, repeated recipe changes, textures released, dispose ×2
 *   cout       compute pass and drawing, batches between queue fences
 *
 * Usage: npm run embers:browser -- --port 5403 [--only captures,miroir] [--times 4,8] [--out dir]
 * Requires the Portly server of this checkout (scripts/recipes/serve.mjs).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { installClock } from '../recipes/capture.mjs';
import { HIDE_UI, QUALITY, benchUrl } from '../recipes/config.mjs';
import { getPreset } from '../../src/core/presets.ts';
import { birthEmber, birthWindow, emberCapacity, emberRadiance, emberTraits, emberTransmittance, packEmberSources, resolveEmbers, stepEmber } from '../../src/core/embers/emberModel.ts';
import { createNoiseVolumeData, NOISE_SIZE } from '../../src/core/noise.ts';
import { srgbEncode } from '../../src/core/persistence/flipbook.ts';
import { encodePng } from '../../src/core/persistence/png.ts';

const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 ? process.argv[index + 1] : fallback;
};
const PORT = Number(arg('port', '5403'));
const ONLY = arg('only', 'captures,miroir,masque,cycle,cout').split(',');  // planche: on request only
const OUT = arg('out', 'artifacts/refonte/C77/browser');
// The Bois rate of the recipe once it has one; before that, the tuned one of the lot.
const BOIS = JSON.parse(arg('bois', JSON.stringify(getPreset('bois').embers ?? { rate: 36 })));
const TIMES = arg('times', '4,8,14').split(',').map(Number);
const CABIN_TIMES = arg('cabin-times', '20,60,90').split(',').map(Number);
const RECIPES = arg('recipes', 'bois,cabane,palette').split(',');

await mkdir(OUT, { recursive: true });
let release;
while (!release) {
  try { release = await acquireCampaignLock('braises C77'); }
  catch (error) { console.log(error.message); await new Promise((r) => setTimeout(r, 4000)); }
}
const load = () => ({ loadAverage: os.loadavg().map((v) => Math.round(v * 100) / 100), cpus: os.cpus().length });
const report = { startedAt: new Date().toISOString(), commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim(), only: ONLY, bois: BOIS, host: load(), errors: [] };
let browser;

/** Rebuilds the recipe with the given ember parameters (null: none), clock installed. */
async function openRecipe(id, embers) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  await context.addInitScript(() => {
    window.c77Devices = { created: 0, live: 0 };
    const request = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      const device = await request.apply(this, args);
      window.c77Devices.created++; window.c77Devices.live++;
      const destroy = device.destroy.bind(device); let destroyed = false;
      device.destroy = () => { if (!destroyed) { destroyed = true; window.c77Devices.live--; } destroy(); };
      device.addEventListener('uncapturederror', (e) => console.error('WebGPU', e.error.message));
      return device;
    };
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(benchUrl(PORT, id, undefined, { ...QUALITY, maxSubsteps: 2 }));
  await page.goto(url.href);
  await page.bringToFront();
  await page.addStyleTag({ content: HIDE_UI });
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__, null, { timeout: 120000 });
  await page.evaluate(async ({ id, embers }) => {
    // The live recipe object: an import() here may get another module instance (Vite HMR).
    const core = window.__FLAME_CORE__, preset = core.preset;
    if (preset.id !== id) throw new Error(`Recette ${preset.id} au lieu de ${id}`);
    if (embers) preset.embers = embers; else delete preset.embers;
    core.stop();
    core.setPreset(id);
    await core.warmup();
    if ((core.embers !== null) !== Boolean(embers)) throw new Error('Débit non appliqué');
    core.start();
  }, { id, embers });
  await page.evaluate(installClock, { camera: getPreset(id).camera, overrides: { render: { renderScale: 0.5, raySteps: 96 } }, stepsPerFrame: 2 });
  return { page, context, errors };
}

const advance = (page, t) => page.evaluate((s) => window.__RECIPES__.advance(s), t);
/** Alive embers of the current state (animation stopped). */
const readEmbers = (page) => page.evaluate(async () => {
  const b = window.__FLAME_CORE__, e = b.embers;
  const rows = e.capacity / 64, out = [];
  const a = await b.renderer.backend.copyTextureToBuffer(e.stateTexture, 0, 0, 64, rows, 0);
  const v = await b.renderer.backend.copyTextureToBuffer(e.stateTexture, 0, 0, 64, rows, 1);
  for (let i = 0; i < e.capacity; i++) out.push({ position: [...a.slice(i * 4, i * 4 + 3)], age: a[i * 4 + 3], velocity: [...v.slice(i * 4, i * 4 + 3)], temperature: v[i * 4 + 3] });
  return { embers: out, steps: e.steps, capacity: e.capacity };
});
const summary = ({ embers, steps, capacity }) => {
  const alive = embers.filter((e) => e.age >= 0);
  const all = alive.flatMap((e) => [...e.position, ...e.velocity, e.temperature]);
  return { steps, capacity, alive: alive.length, finite: all.every(Number.isFinite),
    bright: alive.filter((e) => e.temperature > 1000).length,
    top: Math.max(0, ...alive.map((e) => e.position[1])), speed: Math.max(0, ...alive.map((e) => Math.hypot(...e.velocity))),
    meanAge: alive.reduce((s, e) => s + e.age, 0) / Math.max(1, alive.length) };
};

async function captures() {
  report.captures = [];
  for (const id of RECIPES.filter((r) => r !== 'palette')) {
    const times = id === 'cabane' ? CABIN_TIMES : TIMES;
    for (const label of ['avant', 'apres']) {
      const embers = label === 'avant' ? null : id === 'bois' ? BOIS : getPreset(id).embers;
      const { page, context, errors } = await openRecipe(id, embers);
      const run = { id, label, embers, samples: [], errors };
      for (const t of times) {
        await advance(page, t);
        const file = join(OUT, `${id}-${label}-${String(t).padStart(3, '0')}.png`);
        await page.screenshot({ path: file });
        run.samples.push({ t, file, ...(label === 'apres' ? summary(await readEmbers(page)) : {}) });
        console.log(id, label, t, JSON.stringify(run.samples.at(-1)));
      }
      report.captures.push(run);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  if (!RECIPES.includes('palette')) return;
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${PORT}/palette.html`);
  await page.bringToFront();
  await page.waitForFunction(() => window.__FLAME_CORE__?.ready, null, { timeout: 120000 });
  await page.evaluate(() => { const b = window.__FLAME_CORE__; b.stop(); b.reset(); });
  const samples = [];
  for (const t of [3, 6]) {
    await page.evaluate(async (steps) => {
      const b = window.__FLAME_CORE__;
      while (b.embers.steps < steps) { b.step(10); b.render(); await new Promise(requestAnimationFrame); }
    }, t * 60);
    for (const [label, count] of [['avant', 0], ['apres', -1]]) {
      // Same fields: only the quads are drawn or not.
      await page.evaluate(async (hide) => { const b = window.__FLAME_CORE__; b.embers.mesh.visible = !hide; b.render(); await new Promise(requestAnimationFrame); b.render(); }, count === 0);
      await page.screenshot({ path: join(OUT, `palette-${label}-${String(t).padStart(3, '0')}.png`) });
    }
    samples.push({ t, ...summary(await readEmbers(page)) });
    console.log('palette', JSON.stringify(samples.at(-1)));
  }
  report.palette = { samples, errors };
  assert.deepEqual(errors, []);
  await context.close();
}

/** Grid fields as flat arrays (RGBA16F), read with the animation stopped. */
const readFields = (page) => page.evaluate(async () => {
  const b = window.__FLAME_CORE__, s = b.solverForTools, [nx, ny, nz] = s.grid.dims;
  const half = (n) => (n & 0x8000 ? -1 : 1) * ((n >> 10 & 31) === 0 ? (n & 1023) * 2 ** -24 : (n >> 10 & 31) === 31 ? NaN : (1 + (n & 1023) / 1024) * 2 ** ((n >> 10 & 31) - 15));
  const read = async (texture) => {
    const stride = nx * 4, out = new Array(nx * ny * nz * 4);
    for (let z = 0; z < nz; z++) {
      const raw = await b.renderer.backend.copyTextureToBuffer(texture, 0, 0, nx, ny, z);
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx * 4; x++) out[x + nx * 4 * (y + ny * z)] = half(raw[y * stride + x]);
    }
    return out;
  };
  const mask = s.solidMask.image?.data;
  return { velocity: await read(s.velocity), scalars: await read(s.scalars), solid: mask ? Array.from(mask, (v) => v / 255) : null,
    dims: [nx, ny, nz], h: s.grid.cellSize, min: s.bounds.min.toArray(), size: s.bounds.size.toArray() };
});

function samplers(f) {
  const clampIndex = (v, n) => Math.max(0, Math.min(n - 1, v));
  const trilinear = (data, dims, channels, uvw, channel, wrap = false) => {
    const p = uvw.map((u, axis) => u * dims[axis] - 0.5), base = p.map(Math.floor);
    let sum = 0;
    for (let o = 0; o < 8; o++) {
      let weight = 1;
      const index = [0, 1, 2].map((axis) => {
        const bit = o >> axis & 1, frac = p[axis] - base[axis];
        weight *= bit ? frac : 1 - frac;
        return wrap ? ((base[axis] + bit) % dims[axis] + dims[axis]) % dims[axis] : clampIndex(base[axis] + bit, dims[axis]);
      });
      sum += weight * data[(index[0] + dims[0] * (index[1] + dims[1] * index[2])) * channels + channel];
    }
    return sum;
  };
  const noise = createNoiseVolumeData();
  const uvw = (p) => p.map((v, axis) => (v - f.min[axis]) / f.size[axis]);
  const at = (data, channel, channels = 4) => (p) => trilinear(data, f.dims, channels, uvw(p), channel);
  const velocity = [0, 1, 2].map((c) => at(f.velocity, c));
  const noiseDims = [NOISE_SIZE, NOISE_SIZE, NOISE_SIZE];
  return {
    velocity: (p) => velocity.map((read) => read(p)),
    heat: at(f.scalars, 1), soot: at(f.scalars, 2), reaction: at(f.scalars, 3), solid: at(f.solid, 0, 1),
    noise: (p) => [0, 1, 2].map((c) => trilinear(noise, noiseDims, 4, p, c, true) / 255 - 0.5),
  };
}

async function miroir() {
  const { page, context, errors } = await openRecipe('bois', BOIS);
  await advance(page, 5);
  const params = resolveEmbers(BOIS), capacity = emberCapacity(params), dt = 1 / 60;
  const sources = packEmberSources(getPreset('bois').brushes);
  const compared = { steps: 0, alive: 0, births: 0, maxPosition: 0, maxVelocity: 0, maxTemperature: 0, maxAge: 0, mismatched: 0, tied: 0, tiedSlots: [], speedScale: 0 };
  // C210: the card filters with weights of 1/256. On the very surface of a log (mask 0.5) it may stop an ember
  // the mirror lets go by, or the reverse, at each step for one that rests there. Those are counted apart.
  const ON_SURFACE = 0.006;
  // Several isolated ember steps on the same gas: the solver does not move.
  for (let n = 0; n < 60; n++) {
    const fields = n === 0 ? await readFields(page) : compared.fields;
    compared.fields = fields;
    const domain = { min: fields.min, size: fields.size };
    const read = compared.read ??= samplers(fields);
    const before = await readEmbers(page);
    await page.evaluate(() => window.__FLAME_CORE__.embers.step(1 / 60));
    const after = await readEmbers(page);
    const window = birthWindow(before.steps, params.rate, dt, capacity);
    for (let slot = 0; slot < capacity; slot++) {
      const born = (slot + capacity - window.start) % capacity < window.count;
      const expected = born ? birthEmber(slot, before.steps, params, sources, null, domain, read) : stepEmber(before.embers[slot], slot, params, domain, read, dt);
      const got = after.embers[slot];
      const from = before.embers[slot];
      if (!born && from.age >= 0) {
        // Same step with the wood just thinner or just thicker, where the ember is and where it goes, apart: it
        // may go by, stop against the wood or die in it. Do they disagree?
        const here = (p) => p.every((v, i) => v === from.position[i]);
        const issues = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([start, end]) => stepEmber(from, slot, params, domain,
          { ...read, solid: (p) => read.solid(p) + ON_SURFACE * (here(p) ? start : end) }, dt));
        if (issues.some((one) => (one.age >= 0) !== (issues[0].age >= 0) || one.position.some((v, i) => v !== issues[0].position[i]))) {
          compared.tied++; if (!compared.tiedSlots.includes(slot)) compared.tiedSlots.push(slot);
          assert.ok(issues.some((one) => (one.age >= 0) === (got.age >= 0) && (got.age < 0 || Math.max(...one.position.map((v, i) => Math.abs(v - got.position[i]))) < 2e-3)), 'braise au ras du bois : aucune des issues possibles');
          continue;
        }
      }
      if ((expected.age >= 0) !== (got.age >= 0)) { compared.mismatched++; (compared.cases ??= []).push({ slot, born, expected, got, before: before.embers[slot] }); continue; }
      if (got.age < 0) continue;
      compared.alive++; if (born) compared.births++;
      const gap = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
      compared.maxPosition = Math.max(compared.maxPosition, gap(expected.position, got.position));
      compared.maxVelocity = Math.max(compared.maxVelocity, gap(expected.velocity, got.velocity));
      compared.maxTemperature = Math.max(compared.maxTemperature, Math.abs(expected.temperature - got.temperature));
      compared.maxAge = Math.max(compared.maxAge, Math.abs(expected.age - got.age));
      compared.speedScale = Math.max(compared.speedScale, Math.hypot(...got.velocity));
    }
    compared.steps++;
  }
  delete compared.fields; delete compared.read;
  report.miroir = compared;
  console.log('miroir', JSON.stringify(compared));
  assert.deepEqual(errors, []);
  assert.ok(compared.births > 5 && compared.alive > 500, 'échantillon');
  assert.ok(compared.maxPosition < 2e-3 && compared.maxVelocity < 0.1 && compared.maxTemperature < 1, 'écart GPU / miroir');
  assert.ok(compared.tied < 0.15 * compared.alive, 'braises au ras du bois : une petite part');
  assert.ok(compared.mismatched <= 2, 'naissances et morts identiques');
  await context.close();
}

// Witness of masque and planche: the camera looks through a log at `target`; one ember is placed on that ray.
const WITNESS_CAMERA = { position: [-0.2, 0.15, 2.4], target: [-0.2, 0.084, 0.1], fov: 22 };
const WITNESS_TARGET = [-0.2, 0.07, -0.35];
const onRay = (z) => {
  const eye = WITNESS_CAMERA.position, target = WITNESS_TARGET, k = (z - eye[2]) / (target[2] - eye[2]);
  return [0, 1, 2].map((a) => eye[a] + (target[a] - eye[a]) * k);
};

/** Stops the bench on an empty field and installs c77Smoke(on) and c77Place(position) (test-only texture writes). */
function installWitness(page, camera, soot, slab) {
  return page.evaluate(({ camera, soot, slab }) => {
    const b = window.__FLAME_CORE__, s = b.solverForTools, [nx, ny, nz] = s.grid.dims;
    b.stop(); b.resetSimulation(); b.setCameraPose(camera);
    window.c77Half = (v) => { const f = new Float32Array([v]), u = new Uint32Array(f.buffer)[0]; if (v === 0) return 0; return (u >> 16 & 0x8000) | (((u >> 23 & 255) - 112) << 10) | (u >> 13 & 1023); };
    const device = b.renderer.backend.device;
    window.c77Smoke = (on) => {
      const data = new Uint16Array(nx * ny * nz * 4), h = s.grid.cellSize, z0 = s.bounds.min.z;
      for (let z = 0; z < nz; z++) {
        const zc = z0 + (z + 0.5) * h;
        if (!on || zc < slab[0] || zc > slab[1]) continue;
        for (let i = 0; i < nx * ny; i++) data[(i + nx * ny * z) * 4 + 2] = window.c77Half(soot);
      }
      device.queue.writeTexture({ texture: b.renderer.backend.get(s.scalars).texture }, data, { bytesPerRow: nx * 8, rowsPerImage: ny }, [nx, ny, nz]);
    };
    window.c77Place = (position) => {
      const e = b.embers, rows = e.capacity / 64, data = new Float32Array(64 * rows * 2 * 4);
      for (let i = 0; i < e.capacity; i++) data[i * 4 + 3] = -1;
      // Slot 7, mid-life and hot: the same ember everywhere, only its position changes.
      if (position) { data.set([...position, 0.3], 28); data.set([0, 0, 0, 1700], e.capacity * 4 + 28); }
      device.queue.writeTexture({ texture: b.renderer.backend.get(e.stateTexture).texture }, data, { bytesPerRow: 64 * 16, rowsPerImage: rows }, [64, rows, 2]);
    };
  }, { camera, soot, slab });
}

async function masque() {
  const { page, context, errors } = await openRecipe('bois', { ...BOIS });
  const camera = WITNESS_CAMERA, eye = camera.position;
  // A slab of soot (z 0.28–0.40 m) written in an otherwise empty field; nothing is simulated.
  const soot = 1.2, slab = [0.28, 0.4];
  await installWitness(page, camera, soot, slab);
  // C221: mirror reads the active recipe's sootExtinction instead of assuming the historic default 8.
  const params = resolveEmbers(BOIS), extinction = getPreset('bois').render?.sootExtinction ?? 8;
  const domain = await page.evaluate(() => { const s = window.__FLAME_CORE__.solverForTools; return { min: s.bounds.min.toArray(), size: s.bounds.size.toArray(), h: s.grid.cellSize, dims: s.grid.dims }; });
  // The written slab is a cell function: the mirror reads it like the GPU (trilinear along z).
  const cellSoot = (z) => { const zc = domain.min[2] + (z + 0.5) * domain.h; return z >= 0 && z < domain.dims[2] && zc >= slab[0] && zc <= slab[1] ? soot : 0; };
  const sootAt = (p) => { const z = (p[2] - domain.min[2]) / domain.h - 0.5, k = Math.floor(z); return cellSoot(k) * (1 - z + k) + cellSoot(k + 1) * (z - k); };
  const peak = async (name, position, smoke) => {
    const value = await page.evaluate(async ({ position, smoke }) => {
      const b = window.__FLAME_CORE__;
      window.c77Smoke(smoke); window.c77Place(position);
      for (let i = 0; i < 3; i++) { b.renderFrame(); await new Promise(requestAnimationFrame); }
      const target = b.embers.scenePass.renderTarget;
      const raw = await b.renderer.readRenderTargetPixelsAsync(target, 0, 0, target.width, target.height);
      const half = (n) => (n & 0x8000 ? -1 : 1) * ((n >> 10 & 31) === 0 ? (n & 1023) * 2 ** -24 : (1 + (n & 1023) / 1024) * 2 ** ((n >> 10 & 31) - 15));
      let sum = 0, best = 0;
      for (let i = 0; i < raw.length; i += 4) { const v = half(raw[i]) + half(raw[i + 1]) + half(raw[i + 2]); if (v > 0) { sum += v; best = Math.max(best, v); } }
      return { sum, best, size: [target.width, target.height] };
    }, { position, smoke });
    await page.screenshot({ path: join(OUT, `masque-${name}.png`) });
    return value;
  };
  const results = [];
  for (const [name, z] of [['devant', 0.5], ['milieu', 0.34], ['derriere-fumee', 0.24], ['derriere-buche', -0.35]]) {
    const position = onRay(z);
    const bare = await peak(`${name}-sans-fumee`, position, false);
    const smoke = await peak(`${name}`, position, true);
    const expected = emberTransmittance(eye, position, domain, sootAt, extinction);
    results.push({ name, position, sansFumee: bare.sum, avecFumee: smoke.sum, transmittance: bare.sum > 0 ? smoke.sum / bare.sum : null, miroir: expected });
    console.log('masque', JSON.stringify(results.at(-1)));
  }
  // Control: the same hidden ember shows once the log meshes are out of the scene.
  await page.evaluate(() => { window.__FLAME_CORE__.propGroup.visible = false; });
  const uncovered = await peak('derriere-buche-temoin-sans-buche', onRay(-0.35), false);
  await page.evaluate(() => { window.__FLAME_CORE__.propGroup.visible = true; });
  const empty = await peak('aucune', null, true);
  report.masque = { camera, soot, slab, extinction, traits: emberTraits(7, params), radiance: emberRadiance({ age: 0.3, temperature: 1700 }, emberTraits(7, params), params), results, uncovered, empty };
  assert.deepEqual(errors, []);
  const [front, middle, back, log] = results;
  assert.equal(empty.sum, 0);
  for (const r of [front, middle, back]) assert.ok(Math.abs(r.transmittance - r.miroir) < 0.02, `${r.name} : ${r.transmittance} ; miroir ${r.miroir}`);
  assert.ok(front.transmittance > 0.99 && middle.transmittance < 0.7 && back.transmittance < middle.transmittance - 0.1, 'ordre devant > milieu > derrière');
  assert.equal(log.sansFumee, 0, 'bûche opaque');
  assert.ok(uncovered.sum > 1, 'témoin sans bûche');
  await context.close();
}

/**
 * C77 × C79: the masque witness in the exported sheet. One image through the
 * façade, nothing simulated (stepSimulation stubbed: the placed ember stays
 * put), linear HDR read back. `legacy` emulates 94cda53 (empty scene pass in
 * the export) by clearing the renderer's export depth switch for this image.
 */
async function planche() {
  const { page, context, errors } = await openRecipe('bois', { ...BOIS });
  let SIZE = 256;
  const exportImage = async (name, { position, volume = false, legacy = false, logs = true }) => {
    const result = await page.evaluate(async ({ position, volume, legacy, logs, size }) => {
      const b = window.__FLAME_CORE__, v = b.volume;
      // undefined: keep the field and the ember state as they are.
      if (position !== undefined) { window.c77Smoke(false); window.c77Place(position); }
      const keep = { step: b.stepSimulation, mesh: v.mesh.visible, ignores: v.marchIgnoresScene, logs: b.propGroup.visible };
      b.stepSimulation = () => {};
      v.mesh.visible = volume;
      b.propGroup.visible = logs;
      if (legacy) v.marchIgnoresScene = null;
      let pixels = null;
      try {
        await b.exportFrames({ frames: 1, stepsPerFrame: 1, size, framing: 'view', onFrame: (p) => { pixels = Float32Array.from(p); } });
      } finally {
        b.stepSimulation = keep.step; v.mesh.visible = keep.mesh; v.marchIgnoresScene = keep.ignores; b.propGroup.visible = keep.logs;
      }
      // Sizes of the passes the embers read: given back by endExport(), then by the next ordinary image.
      const sizes = () => [b.embers.scenePass.renderTarget, v.scenePass.renderTarget].map((t) => [t.width, t.height]);
      const afterExport = sizes();
      b.renderFrame(); await new Promise(requestAnimationFrame);
      return { pixels: Array.from(pixels), switchKept: v.marchIgnoresScene !== null && v.marchIgnoresScene.value === 0, layers: v.scenePass._layers,
        passSizes: { afterExport, afterOrdinary: sizes() } };
    }, { position, volume, legacy, logs, size: SIZE });
    const px = result.pixels;
    let sum = 0, best = 0, alphaMax = 0, finite = true, at = -1;
    for (let i = 0; i < px.length; i += 4) {
      const value = px[i] + px[i + 1] + px[i + 2];
      if (!Number.isFinite(value) || !Number.isFinite(px[i + 3])) finite = false;
      if (value > best) { best = value; at = i / 4; }
      sum += value; alphaMax = Math.max(alphaMax, px[i + 3]);
    }
    // Viewable copy: exposure ×4, sRGB, opaque (the measure is the linear read-back, not this file).
    const rgba = new Uint8Array(SIZE * SIZE * 4);
    for (let i = 0; i < SIZE * SIZE; i += 1) {
      for (let c = 0; c < 3; c += 1) rgba[i * 4 + c] = Math.round(255 * Math.min(1, srgbEncode(Math.max(0, px[i * 4 + c] * 4))));
      rgba[i * 4 + 3] = 255;
    }
    await writeFile(join(OUT, `planche-${name}.png`), await encodePng(SIZE, SIZE, rgba));
    const canvas = await page.evaluate(() => { const c = window.__FLAME_CORE__.renderer.domElement; return [c.width, c.height]; });
    const entry = { name, size: SIZE, canvas, position: position ?? null, volume, legacy, logs, sum, best, brightest: at < 0 ? null : [at % SIZE, Math.floor(at / SIZE)], alphaMax, finite,
      switchKept: result.switchKept, layersAfter: result.layers, passSizes: result.passSizes };
    console.log('planche', JSON.stringify(entry));
    return { entry, pixels: px };
  };
  // 1. Volume visible on a live Bois field, embers emptied: the march must not see the scene depth now kept for the embers.
  await advance(page, 4);
  await page.evaluate(() => window.__FLAME_CORE__.embers.clearNow());
  const volumeNow = await exportImage('volume', { volume: true });
  const volumeLegacy = await exportImage('volume-ancien-chemin', { volume: true, legacy: true });
  // 2. The masque witness on an empty field.
  await installWitness(page, WITNESS_CAMERA, 0, [0, 0]);
  const behind = onRay(-0.35);
  // The same ember in the studio's own ember pass (canvas size), logs removed: the reference the sheet must find.
  const studio = await page.evaluate(async (position) => {
    const b = window.__FLAME_CORE__;
    window.c77Smoke(false); window.c77Place(position);
    b.propGroup.visible = false;
    for (let i = 0; i < 3; i++) { b.renderFrame(); await new Promise(requestAnimationFrame); }
    const target = b.embers.scenePass.renderTarget;
    const raw = await b.renderer.readRenderTargetPixelsAsync(target, 0, 0, target.width, target.height);
    b.propGroup.visible = true;
    const half = (n) => (n & 0x8000 ? -1 : 1) * ((n >> 10 & 31) === 0 ? (n & 1023) * 2 ** -24 : (1 + (n & 1023) / 1024) * 2 ** ((n >> 10 & 31) - 15));
    let sum = 0, best = 0, lit = 0;
    for (let i = 0; i < raw.length; i += 4) { const v = half(raw[i]) + half(raw[i + 1]) + half(raw[i + 2]); if (v > 0) { sum += v; best = Math.max(best, v); lit += 1; } }
    return { sum, best, lit, size: [target.width, target.height] };
  }, behind);
  console.log('planche studio', JSON.stringify(studio));
  // 256 px from the 1280 × 900 canvas: until the ember pass took the image size during an export,
  // a distant ember of 1 to 2 px fell between two of the 256 samples per side (0 here, 25.5 in the studio).
  const small = {};
  for (const [name, options] of [['devant', { position: onRay(0.5) }], ['derriere-buche', { position: behind }],
    ['derriere-buche-sans-buche', { position: behind, logs: false }], ['derriere-buche-ancien-chemin', { position: behind, legacy: true }], ['aucune', { position: null }]]) {
    small[name] = await exportImage(`${name}-256`, options);
  }
  // Then at 512 px. The square window is asked for, but the bench canvas may keep its size:
  // each entry records the canvas it had.
  await page.setViewportSize({ width: 512, height: 512 });
  await page.waitForFunction(() => { const c = window.__FLAME_CORE__.renderer.domElement; return c.width === 512 && c.height === 512; }, null, { timeout: 10000 })
    .catch(() => {});
  await new Promise((r) => setTimeout(r, 500));
  SIZE = 512;
  const front = await exportImage('devant', { position: onRay(0.5) });
  const back = await exportImage('derriere-buche', { position: behind });
  const uncovered = await exportImage('derriere-buche-sans-buche', { position: behind, logs: false });
  const legacy = await exportImage('derriere-buche-ancien-chemin', { position: behind, legacy: true });
  const none = await exportImage('aucune', { position: null });
  let volumeDiff = 0, volumeLit = 0;
  for (let i = 0; i < volumeNow.pixels.length; i += 1) {
    volumeDiff = Math.max(volumeDiff, Math.abs(volumeNow.pixels[i] - volumeLegacy.pixels[i]));
    if (i % 4 === 3 && volumeNow.pixels[i] > 0) volumeLit += 1;
  }
  report.planche = { camera: WITNESS_CAMERA, size: SIZE, framing: 'view', slot: 7, temperature: 1700, age: 0.3, studio,
    results: [front, back, uncovered, legacy, none, volumeNow, volumeLegacy, ...Object.values(small)].map((r) => r.entry), volume: { maxAbsDiff: volumeDiff, opaquePixels: volumeLit } };
  console.log('planche volume', JSON.stringify(report.planche.volume));
  assert.deepEqual(errors, []);
  const all = [front, back, uncovered, legacy, none, volumeNow, volumeLegacy, ...Object.values(small)];
  for (const { entry } of all) {
    assert.ok(entry.finite, `${entry.name} : valeurs non finies`);
    assert.ok(entry.switchKept && entry.layersAfter === null, `${entry.name} : état du renderer rétabli`);
    for (const [when, sizes] of Object.entries(entry.passSizes)) {
      for (const size of sizes) assert.deepEqual(size, entry.canvas, `${entry.name} : passes à la taille de la toile (${when})`);
    }
  }
  for (const { entry } of [front, back, uncovered, legacy, none, ...Object.values(small)]) assert.equal(entry.alphaMax, 0, `${entry.name} : les braises et la scène n’ajoutent aucune opacité`);
  assert.ok(studio.sum > 1, 'studio : braise visible bûches retirées');
  assert.ok(small['devant'].entry.sum > 0, '256 px, devant la bûche : visible');
  assert.equal(small['derriere-buche'].entry.sum, 0, '256 px, derrière la bûche : cachée');
  assert.ok(small['derriere-buche-sans-buche'].entry.sum > 0, '256 px, bûche retirée : retrouvée dans la planche');
  assert.equal(small['aucune'].entry.sum, 0, '256 px, aucune braise');
  assert.equal(none.entry.sum, 0, 'aucune braise : la couleur de la scène n’entre pas dans la planche');
  assert.ok(front.entry.sum > 1, 'devant la bûche : visible');
  assert.equal(back.entry.sum, 0, 'derrière la bûche : cachée');
  assert.ok(uncovered.entry.sum > 1, 'bûche retirée : visible');
  assert.ok(legacy.entry.sum > 1, 'ancien chemin émulé : le défaut est reproduit');
  assert.ok(volumeLit > 100, 'volume présent');
  assert.equal(volumeDiff, 0, 'volume identique au bit près avec et sans profondeur des braises');
  await context.close();
}

async function cycle() {
  const { page, context, errors } = await openRecipe('bois', BOIS);
  const replay = [];
  for (let n = 0; n < 2; n++) {
    await page.evaluate(() => { const b = window.__FLAME_CORE__, r = window.__RECIPES__; b.resetSimulation(); r.simulationTime = 0; r.steps = 0; });
    await advance(page, 3);
    replay.push(await readEmbers(page));
  }
  assert.deepEqual(replay[0], replay[1], 'reset() rejoue les mêmes braises');
  const memory = [];
  const change = async (id, rate) => memory.push({ id, rate, ...await page.evaluate(async ({ id, rate }) => {
    const b = window.__FLAME_CORE__;
    b.stop(); b.setPreset(id);
    const preset = b.preset;
    if (rate > 0) preset.embers = { rate }; else delete preset.embers;
    b.setPreset(id); await b.warmup();
    for (let i = 0; i < 4; i++) { b.renderFrame(); await new Promise(requestAnimationFrame); }
    const { textures, geometries } = b.renderer.info.memory;
    return { textures, geometries, embers: b.embers !== null };
  }, { id, rate }) });
  for (let n = 0; n < 4; n++) { await change('bois', 45); await change('cabane', 150); await change('bois', 0); }
  for (const key of ['bois:45', 'cabane:150', 'bois:0']) {
    const rows = memory.filter((m) => `${m.id}:${m.rate}` === key);
    report[`memoire-${key}`] = rows.map((m) => [m.textures, m.geometries]);
    assert.ok(rows.slice(1).every((m) => m.textures === rows[1].textures && m.geometries === rows[1].geometries), `fuite ${key} : ${JSON.stringify(rows)}`);
    assert.ok(rows.every((m) => m.embers === (m.rate > 0)));
  }
  // Three.js r188 destroys the device just after dispose() returns, not during the call.
  const devices = await page.evaluate(async () => { const b = window.__FLAME_CORE__; const before = { ...window.c77Devices }; b.dispose(); b.dispose(); for (let n = 0; n < 50 && window.c77Devices.live > 0; n++) await new Promise((done) => setTimeout(done, 20)); return { before, after: { ...window.c77Devices } }; });
  report.cycle = { replayAlive: summary(replay[0]), memory, devices, errors };
  console.log('cycle', JSON.stringify(report.cycle));
  assert.deepEqual(errors, []);
  assert.deepEqual([devices.before.live, devices.after.live], [1, 0]);
  await context.close();
}

async function cout() {
  report.cout = [];
  for (const [id, embers, at] of [['bois', BOIS, 8], ['cabane', getPreset('cabane').embers, 60]]) {
    const { page, context, errors } = await openRecipe(id, embers);
    await advance(page, at);
    const before = load();
    const alive = summary(await readEmbers(page));
    const rounds = await page.evaluate(async () => {
      const b = window.__FLAME_CORE__, e = b.embers, renderer = b.renderer, device = renderer.backend.device, N = 60;
      const fence = () => device.queue.onSubmittedWorkDone();
      const time = async (work, n) => { await fence(); const t0 = performance.now(); for (let i = 0; i < n; i++) work(); await fence(); return (performance.now() - t0) / n; };
      const rounds = [];
      const step = () => time(() => b.solver.step(1 / 60), N);
      const compute = () => time(() => e.step(1 / 60), N);
      const frame = (visible) => { e.mesh.visible = visible; return time(() => b.renderFrame(), N); };
      // The ember pass alone, on its own target.
      const draw = () => { const target = renderer.getRenderTarget(); e.mesh.visible = true; renderer.setRenderTarget(e.scenePass.renderTarget); const r = time(() => renderer.render(e.scene, b.camera), N); return r.finally(() => renderer.setRenderTarget(target)); };
      await step(); await compute(); await frame(true); await frame(false); await draw();
      for (let r = 0; r < 8; r++) {
        const row = {};
        const parts = [['step', step], ['compute', compute], ['frameWith', () => frame(true)], ['frameWithout', () => frame(false)], ['draw', draw]];
        for (const [name, run] of r % 2 ? parts.reverse() : parts) row[name] = await run();
        rounds.push(row);
      }
      return { rounds, hidden: document.hidden };
    });
    const median = (key) => { const v = rounds.rounds.map((r) => r[key]).sort((a, b) => a - b); return (v[3] + v[4]) / 2; };
    const delta = rounds.rounds.map((r) => r.frameWith - r.frameWithout).sort((a, b) => a - b);
    const entry = { id, at, alive, hidden: rounds.hidden, loadBefore: before, loadAfter: load(),
      medianMs: { step: median('step'), compute: median('compute'), draw: median('draw'), frameWith: median('frameWith'), frameWithout: median('frameWithout'), frameDelta: (delta[3] + delta[4]) / 2 }, rounds: rounds.rounds };
    report.cout.push(entry);
    console.log('cout', id, JSON.stringify(entry.medianMs), JSON.stringify(entry.loadAfter));
    assert.deepEqual(errors, []);
    await context.close();
  }
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: false,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] });
  report.browser = browser.version();
  for (const [name, run] of Object.entries({ captures, miroir, masque, planche, cycle, cout })) if (ONLY.includes(name)) await run();
} catch (error) {
  report.errors.push(String(error.stack ?? error));
  console.error(error);
} finally {
  await browser?.close().catch(() => {});
  await release?.();
  report.finishedAt = new Date().toISOString();
  await writeFile(join(OUT, `report-${ONLY.join('-')}.json`), JSON.stringify(report, null, 2) + '\n');
}
if (report.errors.length) process.exitCode = 1;
