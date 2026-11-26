/**
 * C79 browser checks of the image sheet (visible Chrome, real WebGPU, grid M, TSL).
 *
 *   --part studio  Studio index.html, real pointer and keyboard: « Planche » on
 *                  the Bois and the Torche, with and without a loop; state of
 *                  the studio during and after (loop suspended then restored,
 *                  quality, camera, pause); cancellation by button and Escape;
 *                  375 px; one WebGPU device.
 *   --part core    Façade exportFrames(): a soot-free Torche (sootYield 0), the
 *                  halo, the ordinary image on a black scene against the
 *                  exported one at the same simulated instant, textures freed.
 *   --part braises C77 × C79 on the Cabane (embers on): two studio sheets in a
 *                  row, a square then a rectangular window; the embers alone
 *                  (volume and solids hidden) exported through the façade, their lit
 *                  pixels compared to the read-back ember positions projected
 *                  in the export view, and followed from one image to the
 *                  next; then the studio resumes.
 *
 * Every downloaded sheet is decoded here, composed over black, white and a
 * checkerboard in linear light (and over black and white in encoded sRGB, the
 * way browsers and image viewers do), and its loop join is measured.
 * Look only; nothing here qualifies a cadence. All effects are visual.
 *
 * Usage: npm run sheet:browser -- --part studio|core|braises [--port 5405] [--out dir]
 * Requires the Portly server « Flame C79/studio » (scripts/refonte/c79-serve.mjs).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { createSheetAssembler, planSheet, srgbDecode, srgbEncode } from '../../src/core/persistence/flipbook.ts';
import { encodePng } from '../../src/core/persistence/png.ts';
import { EMBER_COLD_K } from '../../src/core/embers/emberModel.ts';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const PART = arg('part', 'studio');
const PORT = Number(arg('port', '5405'));
const OUT = arg('out', `artifacts/refonte/C79/${PART}`);
assert.ok(['studio', 'core', 'braises'].includes(PART), `partie inconnue : ${PART}`);
const base = `http://127.0.0.1:${PORT}/index.html`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const seconds1 = (value) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(value);

await mkdir(OUT, { recursive: true });
let release;
while (!release) {
  try { release = await acquireCampaignLock(`planche C79 ${PART}`); }
  catch (error) { if (!/déjà active/.test(error.message)) throw error; await wait(2000); }
}
const report = { part: PART, startedAt: new Date().toISOString(), tier: 'M', port: PORT, checks: [], sheets: [], errors: [],
  host: { platform: os.platform(), release: os.release(), cpu: os.cpus()[0].model, sharedMachine: true,
    uptimeBefore: execFileSync('uptime', { encoding: 'utf8' }).trim() } };
const save = () => writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
const check = (text) => { report.checks.push(text); console.log(`[C79] ${text}`); };

// --- Pixels -------------------------------------------------------------------
function decodePng(buffer) {
  const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20);
  assert.deepEqual([...buffer.subarray(24, 26)], [8, 6], 'PNG RGBA 8 bits');
  const data = [];
  for (let at = 8; at < buffer.length;) {
    const length = buffer.readUInt32BE(at);
    if (buffer.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(buffer.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data)), stride = width * 4, pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x += 1) {
      const value = raw[y * (stride + 1) + 1 + x];
      const a = x >= 4 ? pixels[y * stride + x - 4] : 0, b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? pixels[(y - 1) * stride + x - 4] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predictor = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      pixels[y * stride + x] = value + predictor;
    }
  }
  return { width, height, pixels };
}
const decodeLut = Float64Array.from({ length: 256 }, (_, i) => srgbDecode(i / 255));
const checker = (x, y) => ((x >> 5) + (y >> 5)) % 2 ? 0.75 : 0.35; // encoded grey
const BACKGROUNDS = { noir: () => 0, blanc: () => 1, damier: checker };
/** Straight alpha over a grey; `linear` = game engine / linear editing, otherwise encoded sRGB blending. */
function compose({ width, height, pixels }, background, linear) {
  const out = new Uint8Array(pixels.length);
  for (let y = 0, i = 0; y < height; y += 1) for (let x = 0; x < width; x += 1, i += 4) {
    const bg = background(x, y), a = pixels[i + 3] / 255;
    for (let c = 0; c < 3; c += 1) {
      const value = linear ? srgbEncode(decodeLut[pixels[i + c]] * a + srgbDecode(bg) * (1 - a)) : pixels[i + c] / 255 * a + bg * (1 - a);
      out[i + c] = Math.round(value * 255);
    }
    out[i + 3] = 255;
  }
  return { width, height, pixels: out };
}
const writePng = async (file, image) => writeFile(join(OUT, file), await encodePng(image.width, image.height, image.pixels));
async function compositions(name, image) {
  for (const [label, background] of Object.entries(BACKGROUNDS)) await writePng(`${name}-sur-${label}.png`, compose(image, background, true));
  for (const label of ['noir', 'blanc']) await writePng(`${name}-sur-${label}-srgb.png`, compose(image, BACKGROUNDS[label], false));
}
function tile(image, size, columns, index) {
  const pixels = new Uint8Array(size * size * 4), left = (index % columns) * size, top = Math.floor(index / columns) * size;
  for (let y = 0; y < size; y += 1) pixels.set(image.pixels.subarray(((top + y) * image.width + left) * 4, ((top + y) * image.width + left + size) * 4), y * size * 4);
  return { width: size, height: size, pixels };
}
/** Mean absolute difference (encoded, over black) between consecutive images, and at the join last → first. */
function loopJoin(image, size, columns, count) {
  const tiles = Array.from({ length: count }, (_, i) => compose(tile(image, size, columns, i), BACKGROUNDS.noir, true).pixels);
  const difference = (a, b) => { let sum = 0; for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return sum / (a.length / 4 * 3); };
  const steps = Array.from({ length: count - 1 }, (_, i) => difference(tiles[i], tiles[i + 1]));
  return { join: difference(tiles[count - 1], tiles[0]), median: [...steps].sort((a, b) => a - b)[steps.length >> 1], max: Math.max(...steps), steps };
}
function alphaStats(image) {
  let empty = 0, partial = 0, opaque = 0, litEmpty = 0;
  for (let i = 0; i < image.pixels.length; i += 4) {
    const a = image.pixels[i + 3];
    if (a === 0) { empty += 1; if (image.pixels[i] || image.pixels[i + 1] || image.pixels[i + 2]) litEmpty += 1; } else if (a === 255) opaque += 1; else partial += 1;
  }
  const border = []; // corners must be empty: no floor, no decor, no background
  for (const [x, y] of [[0, 0], [image.width - 1, 0], [0, image.height - 1], [image.width - 1, image.height - 1]]) border.push(image.pixels[(y * image.width + x) * 4 + 3]);
  return { empty, partial, opaque, litEmpty, corners: border };
}

// --- Browser ------------------------------------------------------------------
let browser;
async function open(context, url) {
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /webgpu|wgsl|validation/i.test(m.text()))) report.errors.push(m.text()); });
  await page.addInitScript(() => {
    // Every text the sheet box shows (status line and buttons), in order.
    window.c79Texts = [];
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('.sheet-progress span, .sheet-body button, .sheet-choice small')) {
        const text = el.textContent;
        if (text && window.c79Texts.at(-1) !== text) window.c79Texts.push(text);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
    window.c79Devices = 0;
    const request = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      window.c79Devices += 1;
      const device = await request.apply(this, args);
      device.addEventListener('uncapturederror', (event) => { (window.c79GpuErrors ??= []).push(String(event.error?.message)); });
      return device;
    };
  });
  await page.goto(url);
  await page.bringToFront();
  await ready(page);
  return page;
}
const ready = (page, preset) => page.waitForFunction((preset) => document.querySelector('.studio')?.dataset.phase === 'ready'
  && (!preset || window.__FLAME_CORE__?.presetId === preset), preset ?? null, { timeout: 240000 });
const state = (page) => page.evaluate(() => {
  const core = window.__FLAME_CORE__;
  return { running: core.isRunning, paused: core.isPaused, exporting: core.exportRun !== null,
    // Decisions of the governor; its timing window restarts with the loop, as on any start().
    quality: (({ tier, raySteps, renderScale, pressureCycles, maxSubsteps, ceiling }) => ({ tier, raySteps, renderScale, pressureCycles, maxSubsteps, ceiling }))(core.quality), params: { raySteps: core.renderParams.raySteps, renderScale: core.renderParams.renderScale },
    pressureCycles: core.solver.pressureCycles, pose: core.getCameraPose(), aspect: core.camera.aspect, view: core.camera.view && { ...core.camera.view }, layers: core.volume.scenePass._layers,
    time: core.solver.simulationTime, textures: core.renderer.info.memory.textures, jitter: core.volume.frame, target: core.volume.exportTarget === null };
});
const notice = (page) => page.locator('.action-notice').textContent();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const settle = async (page, seconds) => { const { time } = await state(page); await page.waitForFunction((t) => window.__FLAME_CORE__.solver.simulationTime >= t, time + seconds, { timeout: 120000 }); };

/** Per image: bounding box of the visible fire (alpha ≥ 8/255) as fractions of the image, and the share of the top row touched. */
function fill(image, size, columns, count) {
  const boxes = [];
  for (let index = 0; index < count; index += 1) {
    const { pixels } = tile(image, size, columns, index);
    let x0 = size, x1 = -1, y0 = size, y1 = -1, top = 0;
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (pixels[(y * size + x) * 4 + 3] >= 8) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); if (y === 0) top += 1;
    }
    boxes.push({ width: (x1 - x0 + 1) / size, height: (y1 - y0 + 1) / size, topRow: top / size });
  }
  const mean = (key) => boxes.reduce((s, b) => s + b[key], 0) / boxes.length;
  return { width: mean('width'), height: mean('height'), area: boxes.reduce((s, b) => s + b.width * b.height, 0) / boxes.length,
    topRowMax: Math.max(...boxes.map((b) => b.topRow)) };
}

async function sheet(page, name, { count, seconds, loop, framing = 'fit', during }) {
  await button(page, 'Planche').click();
  const dialog = page.getByRole('dialog', { name: 'Planche d’images' });
  await dialog.waitFor();
  await dialog.getByRole('button', { name: String(count), exact: true }).click();
  await dialog.getByRole('button', { name: `${seconds} s`, exact: true }).click();
  await dialog.getByRole('button', { name: loop ? 'Oui' : 'Non', exact: true }).click();
  await dialog.getByRole('button', { name: framing === 'fit' ? 'Feu entier' : 'Vue actuelle', exact: true }).click();
  const realDuration = await dialog.locator('.sheet-choice small').textContent().catch(() => null);
  await page.evaluate(() => { window.c79Texts.length = 0; });
  const before = await state(page), started = Date.now();
  const downloading = page.waitForEvent('download', { timeout: 240000 });
  await dialog.getByRole('button', { name: 'Créer la planche' }).click();
  await page.waitForFunction(() => window.__FLAME_CORE__.exportRun !== null);
  if (during) await during();
  const download = await downloading;
  const elapsedMs = Date.now() - started;
  assert.match(download.suggestedFilename(), /^flame-lab-planche-[a-z]+-\d+x\d+-.*\.png$/);
  await download.saveAs(join(OUT, `${name}.png`));
  await dialog.waitFor({ state: 'hidden' });
  const after = await state(page), message = await notice(page);
  const file = await readFile(join(OUT, `${name}.png`)), image = decodePng(file);
  const plan = planSheet(count, count <= 16 ? 512 : 256, seconds, loop);
  const texts = await page.evaluate(() => [...window.c79Texts]);
  // The box states the real playback when it differs from the button, and tells images from loop blends.
  assert.equal(realDuration, Math.abs(plan.seconds - seconds) > 1e-9 ? `Lecture : ${seconds1(plan.seconds)} s` : null);
  // Promised images first, then the loop blend captures, then the PNG (the last capture goes straight to it).
  const said = texts.join(' | ');
  assert.ok(texts.includes(`Image 1 sur ${count}`) && texts.includes(`Image ${count - 1} sur ${count}`) && texts.includes('Assemblage du PNG…'), `${name} : ${said}`);
  assert.ok(!texts.some((t) => /^Image (\d+) sur/.test(t) && Number(t.split(' ')[1]) > count), said);
  if (plan.overlap) assert.ok(texts.includes(`Fondu de boucle 1 sur ${plan.overlap}`) && texts.indexOf(`Fondu de boucle 1 sur ${plan.overlap}`) > texts.indexOf(`Image ${count - 1} sur ${count}`), said);
  else assert.ok(!texts.some((t) => t.startsWith('Fondu')), said);
  assert.deepEqual([image.width, image.height], [plan.layout.width, plan.layout.height], name);
  // An independent decoder agrees on the size.
  assert.deepEqual(await page.evaluate(async (b64) => { const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()); return [bitmap.width, bitmap.height]; }, file.toString('base64')), [image.width, image.height]);
  const { size, columns } = plan.layout;
  const alpha = alphaStats(image), join_ = loopJoin(image, size, columns, count);
  assert.equal(alpha.litEmpty, 0);
  // No floor, no decor, no background: the bottom row of every image is empty.
  for (let index = 0; index < count; index += 1) {
    const { pixels } = tile(image, size, columns, index);
    for (let x = 0; x < size; x += 1) assert.equal(pixels[((size - 1) * size + x) * 4 + 3], 0, `${name} : image ${index}, bas de l’image non vide`);
  }
  assert.ok(alpha.partial > 0 && alpha.empty > 0, `${name} : alpha ${JSON.stringify(alpha)}`);
  assert.equal(after.exporting, false);
  assert.deepEqual([after.quality, after.params, after.pressureCycles], [before.quality, before.params, before.pressureCycles], 'qualité inchangée');
  assert.deepEqual([after.aspect, after.view, after.layers, after.target], [before.aspect, before.view, null, true]);
  assert.ok(after.time - before.time >= plan.advancedSeconds - 1e-6, `${name} : ${before.time} → ${after.time}`);
  assert.match(message, /Planche téléchargée/);
  assert.match(message, /Le feu a avancé de/);
  assert.match(message, new RegExp(`${seconds1(plan.seconds)} s de lecture`));
  assert.deepEqual(after.pose, before.pose, 'la caméra du studio ne bouge pas');
  const framed = fill(image, size, columns, count);
  const entry = { name, count, seconds, loop, framing, plan, bytes: file.length, elapsedMs, message, realDuration, statuses: texts.slice(0, 6).concat(texts.slice(-4)), fill: framed, alpha, loopJoin: join_, before, after };
  report.sheets.push(entry);
  console.log(`[C79] ${name} : ${image.width} × ${image.height}, ${(file.length / 1e6).toFixed(2)} Mo, ${elapsedMs} ms ; jointure ${join_.join.toFixed(2)}, écart médian ${join_.median.toFixed(2)}, maximum ${join_.max.toFixed(2)} ; feu ${(framed.width * 100).toFixed(0)} × ${(framed.height * 100).toFixed(0)} % de la case, haut touché ${(framed.topRowMax * 100).toFixed(0)} %`);
  await compositions(name, image);
  await save();
  return { entry, image };
}

async function studio(context) {
  const page = await open(context, `${base}?preset=bois&tier=M`);
  report.engine = await page.evaluate(() => window.__FLAME_CORE__.constructor.name);
  await settle(page, 8);
  await page.screenshot({ path: join(OUT, 'studio-bois-avant.png') });
  // Texture census before any export.
  const initial = await state(page);
  // 1. Bois, loop, real pointer; the interactive loop is suspended meanwhile.
  await button(page, 'Planche').click();
  await page.screenshot({ path: join(OUT, 'boite-1280.png') });
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Planche', 'Échap ferme la boîte et rend le focus');
  const bois = await sheet(page, 'bois-16-boucle', { count: 16, seconds: 2, loop: true, during: async () => {
    const first = await state(page);
    const metrics = await page.evaluate(() => new Promise((resolve) => { let n = 0; const off = window.__FLAME_CORE__.onMetrics(() => { n += 1; }); setTimeout(() => { off(); resolve(n); }, 500); }));
    const second = await state(page);
    report.suspended = { running: first.running, metricsIn500ms: metrics, jitterFrozen: first.jitter === second.jitter };
    assert.deepEqual(report.suspended, { running: false, metricsIn500ms: 0, jitterFrozen: true });
    await page.screenshot({ path: join(OUT, 'boite-en-cours.png') });
  } });
  assert.equal(bois.entry.after.running, true);
  assert.deepEqual(bois.entry.after.pose, bois.entry.before.pose, 'caméra inchangée');
  await settle(page, 1);
  check('Bois : boucle suspendue pendant la prise (aucune image ordinaire, compteur de jitter immobile), puis relancée ; qualité et caméra inchangées');
  await button(page, 'Planche').focus();
  // 2. Bois without loop, keyboard only, while paused: the pause stays.
  await button(page, 'Mettre en pause').click();
  await wait(300);
  const pausedBefore = await state(page);
  await button(page, 'Planche').focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Planche d’images' });
  await dialog.waitFor();
  await page.keyboard.press('Escape');
  await sheet(page, 'bois-16-sans-boucle', { count: 16, seconds: 2, loop: false });
  // Same paused field, the current view: framing comparison.
  await sheet(page, 'bois-16-boucle-vue', { count: 16, seconds: 2, loop: true, framing: 'view' });
  const pausedAfter = await state(page);
  await wait(400);
  const pausedLater = await state(page);
  assert.deepEqual([pausedAfter.paused, pausedAfter.running], [true, true]);
  assert.ok(Math.abs(pausedAfter.time - pausedBefore.time - (16 + 16 + 4) * 8 / 60) < 1e-6, 'nombre exact de pas');
  assert.equal(pausedLater.time, pausedAfter.time, 'la pause tient après la prise');
  check('En pause : exactement le nombre de pas prévu (16 × 8 puis 20 × 8), la pause tient après la prise');
  // 3. Cancel with the button, then with Escape: no download, everything restored.
  let downloads = 0;
  page.on('download', () => { downloads += 1; });
  for (const how of ['bouton', 'Échap']) {
    const before = await state(page);
    await button(page, 'Planche').click();
    await dialog.getByRole('button', { name: '64', exact: true }).click();
    await dialog.getByRole('button', { name: '4 s', exact: true }).click();
    await dialog.getByRole('button', { name: 'Créer la planche' }).focus();
    await page.evaluate(() => { window.c79Texts.length = 0; });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => Number(document.querySelector('.sheet-progress progress')?.value) >= 3);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Annuler', 'le focus va sur Annuler');
    if (how === 'bouton') await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
    else await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    const after = await state(page);
    assert.match(await notice(page), /Planche annulée\. Le feu a avancé de \d+(,\d)? s\./);
    const texts = await page.evaluate(() => [...window.c79Texts]);
    assert.ok(texts.includes('Annulation…'), `« Annulation… » jamais affiché : ${texts.join(' | ')}`);
    assert.deepEqual([after.running, after.paused, after.exporting, after.target], [true, true, false, true]);
    assert.ok(after.time > before.time);
    assert.deepEqual(after.quality, before.quality);
  }
  await wait(500);
  assert.equal(downloads, 0);
  check('Annulation par le bouton et par Échap : aucun téléchargement, boucle et pause restaurées, message court');
  await button(page, 'Reprendre l’animation').click();
  await settle(page, 1);
  // 4. Torche, loop of 16, then 36 images.
  await page.locator('.recipes-trigger').click();
  await page.locator('#recipes-catalogue').getByRole('button', { name: 'Torche', exact: true }).click();
  await ready(page, 'torche');
  await settle(page, 4);
  await page.screenshot({ path: join(OUT, 'studio-torche-avant.png') });
  await sheet(page, 'torche-16-boucle', { count: 16, seconds: 2, loop: true });
  await sheet(page, 'torche-16-boucle-vue', { count: 16, seconds: 2, loop: true, framing: 'view' });
  await sheet(page, 'torche-36-boucle', { count: 36, seconds: 1, loop: true });
  await sheet(page, 'torche-64-boucle', { count: 64, seconds: 2, loop: true });
  for (const { name, loop, loopJoin: j } of report.sheets) if (loop) assert.ok(j.join <= 1.25 * j.max, `${name} : jointure ${j.join} pour un maximum de ${j.max}`);
  // « Feu entier »: the whole box in the square (its fit is tested on CPU), so the plume is never cut at the top
  // nor the bottom; the studio camera does not move (checked in sheet()). The measured fill is reported.
  for (const entry of report.sheets.filter((s) => s.framing === 'fit')) assert.ok(entry.fill.topRowMax < 0.02, `${entry.name} : haut coupé ${entry.fill.topRowMax}`);
  report.framing = Object.fromEntries(report.sheets.map((s) => [s.name, s.fill]));
  check('Cadrage « Feu entier » : boîte entière dans la case, panache jamais coupé en haut ; caméra du studio inchangée');
  const [looped, plain] = ['bois-16-boucle', 'bois-16-sans-boucle'].map((name) => report.sheets.find((s) => s.name === name).loopJoin);
  assert.ok(looped.join / looped.median < plain.join / plain.median, 'le fondu rapproche la dernière image de la première');
  check('Jointure : au plus 1,25 fois le plus grand écart entre deux images voisines de la même planche ; plus faible qu’à Bois sans boucle');
  // 5. Ordinary actions still work after the exports; no texture left behind.
  const photo = page.waitForEvent('download');
  await button(page, 'Photo').click();
  await (await photo).saveAs(join(OUT, 'photo-apres.png'));
  // 6. 375 px.
  for (const [width, height] of [[375, 812], [800, 600], [1280, 900]]) {
    await page.setViewportSize({ width, height });
    await wait(700);
    const measure = () => page.evaluate(() => {
      const boxes = (selector) => [...document.querySelectorAll(selector)].map((el) => { const r = el.getBoundingClientRect(); return { text: el.textContent, left: r.left, right: r.right, width: r.width, height: r.height, top: r.top }; });
      return { overflow: document.documentElement.scrollWidth > innerWidth, bar: boxes('.action-bar button'), dialog: boxes('dialog:modal, dialog:modal button') };
    });
    const bar = await measure();
    await page.screenshot({ path: join(OUT, `barre-${width}.png`) });
    await button(page, 'Planche').click();
    await wait(200);
    const box = await measure();
    await page.screenshot({ path: join(OUT, `boite-${width}.png`) });
    await page.keyboard.press('Escape');
    (report.layout ??= {})[width] = { bar, box };
    assert.equal(bar.overflow || box.overflow, false);
    assert.ok([...bar.bar, ...box.dialog].every((r) => r.left >= 0 && r.right <= width), `débordement à ${width} px`);
    assert.ok([...bar.bar, ...box.dialog].every((r) => r.width >= 44 && r.height >= 44), `cible trop petite à ${width} px`);
    assert.ok(box.dialog.length >= 9);
  }
  check('1280, 800 et 375 px : aucun débordement, boutons de 44 px au moins');
  report.devices = await page.evaluate(() => window.c79Devices);
  assert.equal(report.devices, 1, 'un seul device');
  report.gpuErrors = await page.evaluate(() => window.c79GpuErrors ?? []);
  assert.deepEqual(report.gpuErrors, []);
  report.textures = { initial: initial.textures };
  // 7. The page is left while the PNG is compressed: no late download.
  let late = 0;
  page.on('download', () => { late += 1; });
  await page.evaluate(() => {
    const Native = window.CompressionStream;
    window.CompressionStream = class extends Native {
      constructor(format) {
        super(format);
        window.c79Compressing = true;
        const readable = this.readable;
        // Hold the compressed bytes 2 s: the page leaves meanwhile.
        Object.defineProperty(this, 'readable', { get: () => readable.pipeThrough(new TransformStream({ async start() { await new Promise((r) => setTimeout(r, 2000)); } })) });
      }
    };
  });
  await button(page, 'Planche').click();
  const sheetBox = page.getByRole('dialog', { name: 'Planche d’images' });
  await sheetBox.getByRole('button', { name: '16', exact: true }).click();
  await sheetBox.getByRole('button', { name: '1 s', exact: true }).click();
  await sheetBox.getByRole('button', { name: 'Créer la planche' }).click();
  await page.waitForFunction(() => window.c79Compressing === true, null, { timeout: 120000 });
  const during = await page.evaluate(() => document.querySelector('.sheet-progress span')?.textContent);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
  await wait(4000);
  report.pagehide = { statusWhenLeaving: during, downloads: late, dialogOpen: await page.evaluate(() => Boolean(document.querySelector('dialog.sheet-dialog[open]'))), notice: await notice(page) };
  console.log(`[C79] fermeture pendant la compression : ${JSON.stringify(report.pagehide)}`);
  assert.equal(report.pagehide.statusWhenLeaving, 'Assemblage du PNG…');
  assert.equal(late, 0, 'aucun téléchargement après le départ de la page');
  check('Page quittée pendant la compression du PNG : aucun téléchargement tardif');
  await page.close();
}

// --- Core ---------------------------------------------------------------------
/** Raw frames through the façade; returns Float32Arrays in Node. */
async function rawFrames(page, options) {
  const frames = await page.evaluate(async (options) => {
    const core = window.__FLAME_CORE__, out = [];
    await core.exportFrames({ ...options, onFrame: (pixels) => {
      const bytes = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
      let text = '';
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      out.push(btoa(text));
    } });
    return out;
  }, options);
  return frames.map((b64) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); });
}
const single = (frame, size) => { const assembler = createSheetAssembler(planSheet(1, size, 1 / 60, false)); assembler.add(0, frame); return { width: size, height: size, pixels: assembler.finish() }; };
const maxima = (frame) => { const m = [0, 0, 0, 0]; for (let i = 0; i < frame.length; i += 1) m[i & 3] = Math.max(m[i & 3], frame[i]); return m; };

async function core(context) {
  // 1. Same instant, black scene: ordinary composed image against the export.
  for (const preset of ['bois', 'torche', 'fumee', 'brasier']) {
    const page = await open(context, `${base}?preset=${preset}&tier=M`);
    await settle(page, 6);
    await page.evaluate(() => {
      const core = window.__FLAME_CORE__;
      core.setPaused(true);
      core.setFramingOffset(0);
      for (const child of core.scene.children) if (!child.isLight) child.visible = false;
      core.scene.background.setRGB(0, 0, 0);
      core.setRenderParams({ renderScale: 1 });
    });
    const size = 512;
    const [frame] = await rawFrames(page, { frames: 1, stepsPerFrame: 1, size });
    // Ordinary image of the same field, square canvas, converged temporal filter.
    await page.setViewportSize({ width: 1024, height: 1024 });
    await page.addStyleTag({ content: 'body *{visibility:hidden!important} #flame-viewport{visibility:visible!important}' });
    // The studio re-applies its own framing offset on resize: clear it once that settled.
    await wait(800);
    await page.evaluate(() => { window.__FLAME_CORE__.setFramingOffset(0); });
    await wait(1500);
    assert.equal((await state(page)).view?.enabled ?? false, false, 'cadrage sans décalage');
    const shot = decodeOpaque(await page.screenshot({ path: join(OUT, `${preset}-ordinaire-fond-noir.png`) }));
    const exported = single(frame, size), seen = compose(exported, BACKGROUNDS.noir, true);
    await writePng(`${preset}-export-fond-noir.png`, seen);
    // Ordinary image averaged 2 × 2 in linear light to the export size.
    let sum = 0, bright = 0, worst = 0, mean = [0, 0];
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) for (let c = 0; c < 3; c += 1) {
      const a = [[0, 0], [1, 0], [0, 1], [1, 1]].reduce((s, [dx, dy]) => s + decodeLut[shot.pixels[((y * 2 + dy) * shot.width + x * 2 + dx) * 4 + c]], 0) / 4;
      const b = decodeLut[seen.pixels[(y * size + x) * 4 + c]];
      const d = Math.abs(srgbEncode(a) - srgbEncode(b)) * 255;
      sum += d; worst = Math.max(worst, d); mean[0] += a; mean[1] += b;
      if (Math.max(a, b) > 0.02) bright += 1;
    }
    const values = size * size * 3;
    const entry = { preset, meanAbsolute8bit: sum / values, worst8bit: worst, meanLinearOrdinary: mean[0] / values, meanLinearExport: mean[1] / values, litChannels: bright, maxima: maxima(frame), time: (await state(page)).time };
    (report.reference ??= []).push(entry);
    console.log(`[C79] ${preset} : écart moyen ${entry.meanAbsolute8bit.toFixed(2)}/255, lumière moyenne ${entry.meanLinearOrdinary.toFixed(5)} (image ordinaire) et ${entry.meanLinearExport.toFixed(5)} (export)`);
    await compositions(`${preset}-seul`, exported);
    await save();
    await page.close();
  }
  for (const { preset, meanAbsolute8bit, meanLinearOrdinary: a, meanLinearExport: b } of report.reference) {
    assert.ok(meanAbsolute8bit < 4, `${preset} : écart moyen ${meanAbsolute8bit}`);
    assert.ok(Math.abs(a - b) / a < 0.08, `${preset} : lumière ${a} et ${b}`);
  }
  check('Même champ, scène noire : l’export composé sur noir rend l’image ordinaire (une seule transformation de sortie, halo compris)');
  // 2. A flame without any soot: coverage nil, visual alpha not.
  const page = await open(context, `${base}?preset=torche&tier=M`);
  await page.evaluate(() => { const core = window.__FLAME_CORE__; core.setCombustion({ sootYield: 0 }); core.resetSimulation(); });
  await settle(page, 4);
  const before = await state(page);
  const size = 512, [clean] = await rawFrames(page, { frames: 1, stepsPerFrame: 1, size });
  const image = single(clean, size), peak = maxima(clean);
  let flame = 0, halo = 0, minAlpha = 255;
  for (let i = 0; i < clean.length; i += 4) {
    const lum = Math.max(clean[i], clean[i + 1], clean[i + 2]);
    if (lum > 0.5) { flame += 1; minAlpha = Math.min(minAlpha, image.pixels[i + 3]); }
    if (lum > 0.002 && lum < 0.05 && image.pixels[i + 3] > 0) halo += 1;
  }
  report.sootFree = { peak, flamePixels: flame, minAlphaOnFlame: minAlpha, haloPixels: halo, alpha: alphaStats(image) };
  console.log(`[C79] Torche sans suie : ${JSON.stringify(report.sootFree)}`);
  assert.ok(peak[3] < 1e-3, `couverture de suie ${peak[3]}`);
  assert.ok(flame > 200 && minAlpha > 80 && halo > 200);
  await compositions('torche-sans-suie', image);
  check('Torche sans suie : couverture nulle, alpha visuel non nul sur la flamme et dans le halo');
  // 3. The halo is in the export. Paused first: otherwise the loop runs for a wall-clock time between two
  // captures and the flicker of the flame outweighs the halo. With, without, with again, one step apart.
  const strength = await page.evaluate(() => { const core = window.__FLAME_CORE__; core.setPaused(true); return core.renderParams.bloomStrength; });
  const total = (frame) => frame.reduce((s, v, i) => i % 4 < 3 ? s + v : s, 0);
  const haloFrame = async (bloomStrength) => {
    await page.evaluate((value) => window.__FLAME_CORE__.setRenderParams({ bloomStrength: value }), bloomStrength);
    return total((await rawFrames(page, { frames: 1, stepsPerFrame: 1, size }))[0]);
  };
  report.halo = { strength, with: [await haloFrame(strength)], without: await haloFrame(0) };
  report.halo.with.push(await haloFrame(strength));
  assert.ok(strength > 0 && Math.min(...report.halo.with) > report.halo.without * 1.05, JSON.stringify(report.halo));
  check('Halo coupé : moins de lumière exportée');
  // 4. Tools and spells play on the export clock; textures are freed; dispose during an export.
  await page.evaluate(() => { const core = window.__FLAME_CORE__; core.setRenderParams({ bloomStrength: 0.4 }); core.setPaused(false); });
  await settle(page, 0.3);
  report.spells = await page.evaluate(async () => {
    const core = window.__FLAME_CORE__, step = core.spellStep;
    await core.exportFrames({ frames: 2, stepsPerFrame: 5, size: 64, onFrame: () => {} });
    return core.spellStep - step;
  });
  assert.ok(report.spells >= 10);
  // A held tool (lance): brushes before, during and after the same export clock.
  report.tool = await page.evaluate(async () => {
    const core = window.__FLAME_CORE__;
    core.setPaused(true);
    const before = core.toolBrushes.length, seen = [];
    core.setToolInput({ tool: 'lance', active: true, point: [0, 0.5, 0], cameraForward: [0, 0, -1] });
    await core.exportFrames({ frames: 3, stepsPerFrame: 5, size: 64, onFrame: () => seen.push(core.toolBrushes.length) });
    core.setToolInput(null);
    return { before, seen };
  });
  assert.equal(report.tool.before, 0);
  assert.ok(report.tool.seen.every((count) => count > 0), JSON.stringify(report.tool));
  // Width 17: rows come back padded by the GPU read; the façade hands them packed.
  const [odd] = await rawFrames(page, { frames: 1, stepsPerFrame: 1, size: 17 });
  report.oddWidth = { values: odd.length, finite: odd.every(Number.isFinite) };
  assert.deepEqual(report.oddWidth, { values: 17 * 17 * 4, finite: true });
  // Camera and look edited after the first image: the export keeps its own; the edits stay for afterwards.
  report.frozen = await page.evaluate(async () => {
    const core = window.__FLAME_CORE__, seen = [];
    const pose = core.getCameraPose(), steps = core.renderParams.raySteps;
    await core.exportFrames({ frames: 3, stepsPerFrame: 1, size: 64, framing: 'fit', onFrame: (_, i) => {
      seen.push({ raySteps: core.volume.exportSettings.raySteps, lightSteps: core.volume.exportSettings.lightSteps });
      if (i === 0) { core.setCameraPose({ ...pose, fov: 60 }); core.setRenderParams({ raySteps: 48, lightSteps: 8 }); }
    } });
    const after = { fov: core.getCameraPose().fov, raySteps: core.renderParams.raySteps, lightSteps: core.renderParams.lightSteps };
    core.setCameraPose(pose); core.setRenderParams({ raySteps: steps, lightSteps: 16 });
    return { seen, after, initialRaySteps: steps };
  });
  assert.ok(report.frozen.seen.every((v) => v.raySteps === report.frozen.initialRaySteps && v.lightSteps === 16), JSON.stringify(report.frozen));
  assert.deepEqual(report.frozen.after, { fov: 60, raySteps: 48, lightSteps: 8 });
  check('Largeur 17 lue sans remplissage ; caméra et qualité figées pendant la prise, nouveaux choix gardés pour après');
  const texturesBefore = (await state(page)).textures;
  for (let i = 0; i < 5; i += 1) await rawFrames(page, { frames: 1, stepsPerFrame: 1, size: 128 });
  const after = await state(page);
  report.textures = { first: before.textures, before: texturesBefore, after: after.textures };
  assert.equal(after.textures, texturesBefore, 'aucune texture laissée par cinq exports');
  report.hidden = await page.evaluate(() => document.hidden);
  report.dispose = await page.evaluate(async () => {
    const core = window.__FLAME_CORE__;
    const result = core.exportFrames({ frames: 30, stepsPerFrame: 2, size: 256, onFrame: (_, i) => { if (i === 2) core.dispose(); } }).then(() => 'fini', (error) => `${error.name} : ${error.message}`);
    const message = await result;
    core.dispose();
    return { message, running: core.isRunning };
  });
  assert.match(report.dispose.message, /AbortError/);
  assert.equal(report.dispose.running, false);
  check('Pas d’outils et de sorts joués sur l’horloge d’export ; aucune texture laissée ; destruction pendant un export sans erreur');
  report.gpuErrors = await page.evaluate(() => window.c79GpuErrors ?? []);
  assert.deepEqual(report.gpuErrors, []);
  await page.close();
  // Device lost during an export: the export ends, its target goes, no new export on that device.
  const lostPage = await open(context, `${base}?preset=torche&tier=M`);
  await settle(lostPage, 1);
  report.deviceLoss = await lostPage.evaluate(async () => {
    const core = window.__FLAME_CORE__;
    const outcome = await core.exportFrames({ frames: 30, stepsPerFrame: 2, size: 256, onFrame: (_, i) => { if (i === 1) {
      // Three ignores a destroy() (reason « destroyed »): call its loss handler as a real loss would, then destroy.
      core.renderer.onDeviceLost({ api: 'WebGPU', message: 'perte simulée', reason: 'unknown' });
      core.renderer.backend.device.destroy();
      // Studio resuming while the export ends: no loop at its end on the lost renderer.
      core.start();
    } } })
      .then(() => 'fini', (error) => `${error.name} : ${error.message}`);
    await new Promise((r) => setTimeout(r, 500));
    // Nor afterwards.
    core.start();
    const again = await core.exportFrames({ frames: 1, stepsPerFrame: 1, size: 64, onFrame: () => {} }).then(() => 'fini', (error) => error.message);
    return { outcome, again, target: core.volume.exportTarget === null, exporting: core.exportRun !== null, running: core.isRunning,
      status: document.querySelector('.scene-status')?.textContent ?? '' };
  });
  console.log(`[C79] perte du device : ${JSON.stringify(report.deviceLoss)}`);
  assert.match(report.deviceLoss.outcome, /GPU a été perdu/);
  assert.match(report.deviceLoss.again, /GPU a été perdu/);
  assert.deepEqual([report.deviceLoss.target, report.deviceLoss.exporting, report.deviceLoss.running], [true, false, false]);
  check('Perte du device simulée pendant une prise (gestionnaire de Three appelé, device détruit) : prise annulée, cible libérée, start() sans effet pendant et après, nouvelle prise refusée');
  report.errors = report.errors.filter((e) => !/destroyed|Device was lost|lost/i.test(e)); // the loss itself is expected here
  await lostPage.close();
}
// --- Embers (C77 × C79) ---------------------------------------------------------
/** Alive, drawn embers of the current state, read back in the page (test only, outside the frame loop). */
// Both copies are encoded and submitted before the first await, and the step count read then:
// the state of this instant even if the loop steps again before the copies land.
const EMBER_STATE = `async (core) => {
  const e = core.embers, rows = e.capacity / 64, steps = e.steps;
  const [a, v] = await Promise.all([0, 1].map((layer) => core.renderer.backend.copyTextureToBuffer(e.stateTexture, 0, 0, 64, rows, layer)));
  return { a: Array.from(a), v: Array.from(v), steps };
}`;
function drawnEmbers({ a, v }) {
  const out = [];
  for (let i = 0; i < a.length / 4; i += 1) {
    if (a[i * 4 + 3] >= 0 && v[i * 4 + 3] > EMBER_COLD_K) out.push({ slot: i, p: a.slice(i * 4, i * 4 + 3), v: v.slice(i * 4, i * 4 + 3), age: a[i * 4 + 3] });
  }
  return out;
}
const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
/** Pixel (x right, y down) of a world point in the square export view; `aspect` ≠ 1 is the control of a wrong mapping. */
function projector(view, size, aspect = 1) {
  const forward = unit(view.forward), right = unit(cross(forward, [0, 1, 0])), up = cross(right, forward), t = Math.tan(view.fov * Math.PI / 360);
  return (p) => {
    const d = sub(p, view.position), z = dot(d, forward);
    if (z <= view.near) return null;
    return [(dot(d, right) / (z * t * aspect) + 1) / 2 * size, (1 - dot(d, up) / (z * t)) / 2 * size];
  };
}
/** Distance from a pixel to the streak of an ember (centred on it, shutter 1/150 s), in pixels. */
function streakDistance(project, ember, x, y) {
  const shutter = 1 / 150, a = project(ember.p.map((c, i) => c - ember.v[i] * shutter / 2)), b = project(ember.p.map((c, i) => c + ember.v[i] * shutter / 2));
  if (!a || !b) return Infinity;
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]], l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)) : 0;
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}
/** Brightest pixels of a frame (linear HDR, before straight alpha), at most `limit`, above a fiftieth of the maximum. */
function litPixels(frame, size, limit = 300) {
  const lum = new Float64Array(size * size);
  let max = 0;
  for (let i = 0; i < lum.length; i += 1) { lum[i] = frame[i * 4] + frame[i * 4 + 1] + frame[i * 4 + 2]; max = Math.max(max, lum[i]); }
  const lit = [];
  for (let i = 0; i < lum.length; i += 1) if (max > 0 && lum[i] >= max / 50) lit.push(i);
  lit.sort((i, j) => lum[j] - lum[i]);
  // Readback rows: the export target's first row is the top of the image (same as the sheet).
  return { max, pixels: lit.slice(0, limit).map((i) => [i % size + 0.5, Math.floor(i / size) + 0.5]) };
}

/** The embers alone through the façade: volume hidden, ember state read at each delivered image. */
async function embersAlone(page, label, { framing, frames = 6, stepsPerFrame = 4, size = 256 }) {
  const result = await page.evaluate(async ({ framing, frames, stepsPerFrame, size, readState }) => {
    const core = window.__FLAME_CORE__, read = eval(readState), states = [], images = [];
    const view = core.exportView(framing);
    const mesh = core.volume.mesh;
    mesh.visible = false;
    // Placement only: logs and walls out of the scene, which hide the embers behind them in the
    // sheet too (C77 × C79, witness « planche » of c77-embers-browser.mjs).
    core.propGroup.visible = false;
    try {
      await core.exportFrames({ frames, stepsPerFrame, size, framing, onFrame: (pixels) => {
        // Queued before the next step: the state this image was drawn from.
        states.push(read(core));
        const bytes = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
        let text = '';
        for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
        images.push(btoa(text));
      } });
    } finally { mesh.visible = true; core.propGroup.visible = true; }
    return { view, states: await Promise.all(states), images, canvas: [core.renderer.domElement.width, core.renderer.domElement.height], aspect: core.camera.aspect };
  }, { framing, frames, stepsPerFrame, size, readState: EMBER_STATE });
  const frames_ = result.images.map((b64) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); });
  const canvasAspect = result.canvas[0] / result.canvas[1];
  const project = projector(result.view, size), wrong = projector(result.view, size, canvasAspect);
  const perImage = frames_.map((frame, index) => {
    const embers = drawnEmbers(result.states[index]), { max, pixels } = litPixels(frame, size);
    const near = (proj) => pixels.filter(([x, y]) => embers.some((e) => streakDistance(proj, e, x, y) <= 3)).length / Math.max(1, pixels.length);
    const inside = embers.map((e) => project(e.p)).filter((q) => q && q[0] >= 0 && q[0] < size && q[1] >= 0 && q[1] < size);
    const finite = Array.from(frame).every(Number.isFinite);
    return { steps: result.states[index].steps, drawn: embers.length, inImage: inside.length, lit: pixels.length, maxLuminance: max, finite,
      litNearEmbers: near(project), litNearWrongAspect: canvasAspect === 1 ? null : near(wrong), embers };
  });
  // Motion: same slots in consecutive images (age grown, not reborn), projected displacement; lit pixels changed.
  const motion = perImage.slice(1).map((now, i) => {
    const before = new Map(perImage[i].embers.map((e) => [e.slot, e]));
    const moved = [];
    for (const e of now.embers) {
      const b = before.get(e.slot);
      if (!b || e.age <= b.age) continue;
      const [p, q] = [project(b.p), project(e.p)];
      if (p && q) moved.push(Math.hypot(q[0] - p[0], q[1] - p[1]));
    }
    let difference = 0;
    const [x, y] = [frames_[i], frames_[i + 1]];
    for (let k = 0; k < x.length; k += 4) difference += Math.abs(x[k] - y[k]) + Math.abs(x[k + 1] - y[k + 1]) + Math.abs(x[k + 2] - y[k + 2]);
    moved.sort((a, b) => a - b);
    return { followed: moved.length, medianPixels: moved[moved.length >> 1] ?? 0, imageDifference: difference / (x.length / 4 * 3) };
  });
  for (const [index, frame] of frames_.entries()) if (index === 0 || index === frames_.length - 1) {
    await compositions(`${label}-${index}`, single(frame, size));
  }
  const entry = { label, framing, size, stepsPerFrame, canvas: result.canvas, canvasAspect, cameraAspect: result.aspect, view: result.view,
    images: perImage.map(({ embers, ...rest }) => rest), motion };
  (report.embersAlone ??= []).push(entry);
  console.log(`[C79×C77] ${label} : toile ${result.canvas.join(' × ')}, ${JSON.stringify(entry.images.map((i) => [i.steps, i.drawn, i.inImage, i.lit, i.litNearEmbers.toFixed(2), i.litNearWrongAspect?.toFixed(2)]))} ; mouvement ${JSON.stringify(motion.map((m) => [m.followed, m.medianPixels.toFixed(2), m.imageDifference.toExponential(2)]))}`);
  for (const image of entry.images) {
    assert.ok(image.finite, `${label} : valeurs non finies`);
    assert.ok(image.drawn > 20 && image.inImage > 20 && image.lit > 20, `${label} : trop peu de braises ${JSON.stringify(image)}`);
    assert.ok(image.litNearEmbers >= 0.9, `${label} : ${image.litNearEmbers} des pixels allumés près d’une braise projetée`);
    if (image.litNearWrongAspect !== null) assert.ok(image.litNearWrongAspect < image.litNearEmbers - 0.2, `${label} : le témoin à l’aspect de la toile ne se distingue pas`);
  }
  const steps = entry.images.map((i) => i.steps);
  assert.deepEqual(steps.slice(1).map((s, i) => s - steps[i]), Array(steps.length - 1).fill(stepsPerFrame), `${label} : pas des braises ${steps}`);
  // 0.25 px: with « Feu entier » the camera backs off and 4 steps move the median ember by 0.39 to
  // 0.59 px only (Cabane around step 2 300); the positions are read back, the drawing does not move them.
  for (const m of motion) assert.ok(m.followed > 10 && m.medianPixels > 0.25 && m.imageDifference > 0, `${label} : braises immobiles ${JSON.stringify(m)}`);
  return entry;
}

async function embers(context) {
  const page = await open(context, `${base}?preset=cabane&tier=M`);
  report.engine = await page.evaluate(() => window.__FLAME_CORE__.constructor.name);
  report.seam = await page.evaluate(() => { const core = window.__FLAME_CORE__; return { embers: core.embers !== null, capacity: core.embers?.capacity, extraRadiance: core.volume.extraRadiance !== null }; });
  assert.deepEqual([report.seam.embers, report.seam.extraRadiance], [true, true], 'Cabane : braises et couture');
  // The cabin lights slowly: wait for embers in numbers.
  await settle(page, 25);
  const live = drawnEmbers(await page.evaluate(`(${EMBER_STATE})(window.__FLAME_CORE__)`));
  report.embersBefore = live.length;
  console.log(`[C79×C77] braises dessinées après la chauffe : ${live.length}`);
  assert.ok(live.length > 50);
  await page.screenshot({ path: join(OUT, 'studio-cabane-avant.png') });
  // 1. Two studio sheets in a row: square window, then rectangular window.
  await page.setViewportSize({ width: 900, height: 900 });
  await wait(1000);
  const square = await sheet(page, 'cabane-16-boucle-carre', { count: 16, seconds: 2, loop: true });
  await settle(page, 1);
  await page.setViewportSize({ width: 1280, height: 900 });
  await wait(1000);
  const wide = await sheet(page, 'cabane-16-boucle-vue', { count: 16, seconds: 2, loop: true, framing: 'view' });
  for (const s of [square, wide]) {
    assert.equal(s.entry.after.running, true, `${s.entry.name} : studio relancé`);
    assert.ok(s.entry.loopJoin.median > 0, `${s.entry.name} : images toutes identiques`);
  }
  // The studio camera follows its canvas (bars excluded): record both, the second clearly not square.
  report.studioAspects = { carre: square.entry.before.aspect, rectangle: wide.entry.before.aspect };
  assert.ok(wide.entry.before.aspect > 1.2 && wide.entry.before.aspect > square.entry.before.aspect + 0.2, `aspects ${JSON.stringify(report.studioAspects)}`);
  check('Cabane, braises actives : deux planches de suite par le studio (fenêtre carrée « Feu entier », fenêtre rectangulaire « Vue actuelle »), studio relancé, caméra et qualité inchangées');
  // 2. The embers alone in the export view: where they are drawn, and that they move.
  await embersAlone(page, 'braises-seules-rectangle-vue', { framing: 'view' });
  await embersAlone(page, 'braises-seules-rectangle-entier', { framing: 'fit' });
  await page.setViewportSize({ width: 900, height: 900 });
  await wait(1000);
  await embersAlone(page, 'braises-seules-carre-entier', { framing: 'fit' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await wait(1000);
  check('Braises seules (volume et solides cachés) : pixels allumés à moins de 3 px de la traînée projetée des braises relues, sur fenêtre carrée et rectangulaire ; le témoin à l’aspect de la toile s’en écarte ; mêmes braises suivies d’une image à l’autre, pas des braises = pas de la planche');
  // 3. The studio resumes: loop, ordinary images, embers stepping, sheet button usable.
  const before = await state(page), stepsBefore = await page.evaluate(() => window.__FLAME_CORE__.embers.steps);
  const metrics = await page.evaluate(() => new Promise((resolve) => { let n = 0; const off = window.__FLAME_CORE__.onMetrics(() => { n += 1; }); setTimeout(() => { off(); resolve(n); }, 1000); }));
  await settle(page, 1);
  const after = await state(page), stepsAfter = await page.evaluate(() => window.__FLAME_CORE__.embers.steps);
  report.resume = { running: after.running, exporting: after.exporting, target: after.target, metricsIn1s: metrics, time: [before.time, after.time], emberSteps: [stepsBefore, stepsAfter],
    volumeVisible: await page.evaluate(() => window.__FLAME_CORE__.volume.mesh.visible), sheetEnabled: await button(page, 'Planche').isEnabled() };
  console.log(`[C79×C77] reprise : ${JSON.stringify(report.resume)}`);
  assert.deepEqual([after.running, after.exporting, after.target, report.resume.volumeVisible, report.resume.sheetEnabled], [true, false, true, true, true]);
  assert.ok(metrics > 10 && after.time > before.time && stepsAfter > stepsBefore);
  await page.screenshot({ path: join(OUT, 'studio-cabane-apres.png') });
  check('Reprise du studio : boucle, images ordinaires et pas des braises repartent ; volume visible ; bouton Planche disponible');
  report.devices = await page.evaluate(() => window.c79Devices);
  assert.equal(report.devices, 1, 'un seul device');
  report.gpuErrors = await page.evaluate(() => window.c79GpuErrors ?? []);
  assert.deepEqual(report.gpuErrors, []);
  await page.close();
}

/** Playwright screenshots are RGB or RGBA 8 bits. */
function decodeOpaque(buffer) {
  if (buffer[25] === 6) return decodePng(buffer);
  assert.deepEqual([buffer[24], buffer[25]], [8, 2]);
  const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20), data = [];
  for (let at = 8; at < buffer.length;) { const length = buffer.readUInt32BE(at); if (buffer.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(buffer.subarray(at + 8, at + 8 + length)); at += 12 + length; }
  const raw = inflateSync(Buffer.concat(data)), stride = width * 3, rgb = new Uint8Array(stride * height), pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x += 1) {
      const a = x >= 3 ? rgb[y * stride + x - 3] : 0, b = y > 0 ? rgb[(y - 1) * stride + x] : 0, c = x >= 3 && y > 0 ? rgb[(y - 1) * stride + x - 3] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      rgb[y * stride + x] = raw[y * (stride + 1) + 1 + x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
    }
  }
  for (let i = 0; i < width * height; i += 1) { pixels.set(rgb.subarray(i * 3, i * 3 + 3), i * 4); pixels[i * 4 + 3] = 255; }
  return { width, height, pixels };
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,1000'] });
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
  if (PART === 'studio') await studio(context); else if (PART === 'core') await core(context); else await embers(context);
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (error) {
  report.pass = false;
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  report.host.uptimeAfter = execFileSync('uptime', { encoding: 'utf8' }).trim();
  await save();
  await browser?.close();
  release();
}
console.log(`[C79 ${PART}] ${report.pass ? 'PASS' : 'ÉCHEC'} ${report.failure ?? ''}`);
