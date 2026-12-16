// C169.4: measure the entry framing of the studio for Bois.
// Wood width (fraction of the canvas, from the log capsules with and without
// their radius), flame extent read from real captures (rows holding at least
// MIN_ROW flame pixels between the header and the fixed bar), and the world
// height of the flame tips found by projecting the hearth axis. The interface is hidden
// (visibility only) during each capture. Real time, real GPU, headless Chrome, profile Équilibré. Nothing is changed in the page.
//
// Usage (server started with Portly first):
//   node scripts/refonte/c169-cadrage.mjs --port 5767 [--out artifacts/refonte/C169/cadrage] [--samples 24]
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: args } = parseArgs({ options: {
  port: { type: 'string', default: '5767' },
  out: { type: 'string', default: 'artifacts/refonte/C169/cadrage' },
  samples: { type: 'string', default: '24' },
  only: { type: 'string' },
} });
const BASE = `http://127.0.0.1:${args.port}/`;
const OUT = resolve(args.out);
const SAMPLES = Number(args.samples);
const MIN_ROW = 6;

const front = (pose) => {
  const [x, y, z] = pose.position, [tx, , tz] = pose.target;
  return { ...pose, position: [tx, y, tz + Math.hypot(x - tx, z - tz)] };
};
const RUNS = [
  { id: 'bureau-trois-quarts', size: [1440, 900], dpr: 1, mobile: false, view: null },
  { id: 'bureau-face', size: [1440, 900], dpr: 1, mobile: false, view: front },
  { id: 'portable-trois-quarts', size: [1280, 800], dpr: 1, mobile: false, view: null },
  { id: 'mobile-face', size: [390, 844], dpr: 3, mobile: true, view: front },
  { id: 'mobile-paysage', size: [844, 390], dpr: 3, mobile: true, view: null },
].filter((run) => !args.only || args.only.split(',').includes(run.id));

/** Page side: wood width, bands and the projection of the hearth axis. */
function geometry() {
  const core = window.__FLAME_CORE__, camera = core.camera;
  camera.updateMatrixWorld();
  const rect = core.renderer.domElement.getBoundingClientRect();
  const v = camera.matrixWorldInverse.elements, p = camera.projectionMatrix.elements;
  const mul = (m, [x, y, z, w]) => [m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    m[2] * x + m[6] * y + m[10] * z + m[14] * w, m[3] * x + m[7] * y + m[11] * z + m[15] * w];
  const project = (point) => { const c = mul(p, mul(v, [...point, 1])); return [rect.left + (c[0] / c[3] + 1) / 2 * rect.width, rect.top + (1 - c[1] / c[3]) / 2 * rect.height]; };
  const solids = core.preset?.solids ?? [];
  const ends = solids.flatMap((s) => [s.a, s.b]);
  const padded = solids.flatMap((s) => [s.a, s.b].flatMap((q) => [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
    .map((d) => q.map((c, i) => c + d[i] * s.radius))));
  const span = (points) => { const xs = points.map((q) => project(q)[0]); return (Math.max(...xs) - Math.min(...xs)) / rect.width; };
  const ys = padded.map((q) => project(q)[1]);
  const center = ends.reduce((a, q) => a.map((c, i) => c + q[i] / ends.length), [0, 0, 0]);
  const axis = [];
  for (let h = 0; h <= 2.4; h += 0.01) axis.push([+h.toFixed(2), project([center[0], h, center[2]])[1]]);
  const bar = [...document.querySelectorAll('.studio-bottom [data-framing-anchor]')]
    .filter((el) => getComputedStyle(el).position !== 'fixed').map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0);
  const header = document.querySelector('.studio-header')?.getBoundingClientRect();
  const xs = padded.map((q) => project(q)[0]);
  return {
    camera: core.getCameraPose(), canvas: [rect.width, rect.height],
    framingOffset: core.camera.view?.enabled ? +(core.camera.view.offsetY / core.camera.view.fullHeight).toFixed(5) : 0,
    woodWidth: +span(ends).toFixed(4), woodWidthWithRadius: +span(padded).toFixed(4),
    woodX: [Math.min(...xs), Math.max(...xs)].map((n) => +n.toFixed(1)), woodRows: [Math.min(...ys), Math.max(...ys)].map((n) => +n.toFixed(1)),
    barTop: bar.length ? Math.min(...bar.map((r) => r.top)) : rect.bottom, headerBottom: header ? header.bottom : rect.top,
    axis,
  };
}

/** Page side: flame rows of one capture (base64 PNG at CSS scale). */
async function flameRows({ png, x0, x1, y0, y1, minRow }) {
  const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0);
  const left = Math.max(0, Math.floor(x0)), right = Math.min(bitmap.width, Math.ceil(x1));
  const top = Math.max(0, Math.floor(y0)), bottom = Math.min(bitmap.height, Math.ceil(y1));
  const data = ctx.getImageData(left, top, right - left, bottom - top).data;
  const width = right - left;
  let first = -1, last = -1, minX = Infinity, maxX = -Infinity, touching = false;
  for (let row = 0; row < bottom - top; row++) {
    let count = 0, rowMin = Infinity, rowMax = -Infinity;
    for (let col = 0; col < width; col++) {
      const i = (row * width + col) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
      // Flame: lit and warm, dim tongues included; smoke (grey) and the dark floor are excluded.
      if (r > 110 && r > g && r > 1.6 * b + 20) { count++; rowMin = Math.min(rowMin, col); rowMax = Math.max(rowMax, col); }
    }
    if (count >= minRow) {
      if (first < 0) first = row;
      last = row; minX = Math.min(minX, rowMin); maxX = Math.max(maxX, rowMax);
      if (rowMin === 0 || rowMax === width - 1) touching = true;
    }
  }
  bitmap.close();
  return first < 0 ? null : { top: top + first, bottom: top + last, left: left + minX, right: left + maxX, touchesSide: touching, touchesTop: first === 0 };
}

const quantile = (values, q) => { const s = [...values].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))]; };
const heightAt = (axis, row) => {
  // The axis rises on screen as h grows: first h whose projected row is above the flame top.
  for (const [h, y] of axis) if (y <= row) return h;
  return axis.at(-1)[0];
};

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const report = { lot: 'C169.4', base: BASE, browser: browser.version(), date: new Date().toISOString(), samples: SAMPLES, minRow: MIN_ROW,
  limits: 'Temps réel, flammes lues sur captures (pixels chauds, rangée d’au moins 6 pixels) ; étincelles isolées et fumée exclues.', runs: [] };
await mkdir(OUT, { recursive: true });
for (const run of RUNS) {
  const context = await browser.newContext({ viewport: { width: run.size[0], height: run.size[1] }, deviceScaleFactor: run.dpr, isMobile: run.mobile, hasTouch: run.mobile });
  await context.addInitScript(() => localStorage.setItem('flame-lab:render-profile:v1', 'balanced'));
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  await page.goto(`${BASE}?preset=bois&tier=M`);
  await page.addStyleTag({ content: '.c169-scene-only body * { visibility: hidden !important; } .c169-scene-only canvas { visibility: visible !important; }' });
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  if (run.view) await page.evaluate((pose) => window.__FLAME_CORE__.setCameraPose(pose), run.view(await page.evaluate(() => window.__FLAME_CORE__.getCameraPose())));
  await page.waitForTimeout(3000);
  const geo = await page.evaluate(geometry);
  const width = geo.woodX[1] - geo.woodX[0];
  const box = { x0: geo.woodX[0] - width, x1: geo.woodX[1] + width, y0: 0, y1: geo.barTop, minRow: MIN_ROW };
  const frames = [];
  for (let i = 0; i < SAMPLES; i++) {
    // The interface is hidden for the capture only (visibility keeps the layout and the framing).
    await page.evaluate(() => document.documentElement.classList.add('c169-scene-only'));
    const png = (await page.screenshot({ scale: 'css' })).toString('base64');
    await page.evaluate(() => document.documentElement.classList.remove('c169-scene-only'));
    const rows = await page.evaluate(flameRows, { ...box, png });
    if (rows) frames.push(rows);
    if (i === 0) await writeFile(join(OUT, `${run.id}.png`), Buffer.from(png, 'base64'));
    await page.waitForTimeout(250);
  }
  const tops = frames.map((f) => f.top);
  const entry = {
    id: run.id, size: run.size, camera: geo.camera, framingOffset: geo.framingOffset,
    woodWidth: geo.woodWidth, woodWidthWithRadius: geo.woodWidthWithRadius, woodRows: geo.woodRows,
    headerBottom: +geo.headerBottom.toFixed(1), barTop: +geo.barTop.toFixed(1), frames: frames.length,
    flameTop: tops.length ? { min: Math.min(...tops), p50: quantile(tops, 0.5), max: Math.max(...tops) } : null,
    flameTopHeight: tops.length ? { p50: heightAt(geo.axis, quantile(tops, 0.5)), max: heightAt(geo.axis, Math.min(...tops)) } : null,
    flameAboveHeader: frames.filter((f) => f.top < geo.headerBottom).length,
    flameTouchesTop: frames.filter((f) => f.touchesTop).length,
    gapUnderWoodPx: +(geo.barTop - geo.woodRows[1]).toFixed(1),
  };
  report.runs.push(entry);
  console.log(run.id, JSON.stringify({ wood: [entry.woodWidth, entry.woodWidthWithRadius], flameTop: entry.flameTop, flameH: entry.flameTopHeight,
    header: entry.headerBottom, bar: entry.barTop, aboveHeader: entry.flameAboveHeader, gap: entry.gapUnderWoodPx }));
  await context.close();
}

// Counter-checks: a saved camera is never reframed; turning the screen reframes an
// untouched camera on the hearth; once the user has moved it, a resize leaves it.
if (!args.only || args.only.split(',').includes('contre-epreuves')) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => localStorage.setItem('flame-lab:render-profile:v1', 'balanced'));
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  const ready = () => page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  const pose = () => page.evaluate(() => window.__FLAME_CORE__.getCameraPose());
  // 1 mm: the orbit damping still drifts by a tenth of a millimetre after the save.
  const same = (a, b) => a.fov === b.fov && [...a.position, ...a.target].every((v, i) => Math.abs(v - [...b.position, ...b.target][i]) < 1e-3);
  await page.goto(`${BASE}?preset=bois&tier=M`); await ready(); await page.waitForTimeout(500);
  const portrait = await pose();
  await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(800);
  const landscape = await pose();
  const turned = { portrait, landscape, reframed: !same(portrait, landscape),
    hearthKept: Math.abs(landscape.target[0] - portrait.target[0]) < 1e-9 && Math.abs(landscape.target[2] - portrait.target[2]) < 1e-9,
    woodWidth: (await page.evaluate(geometry)).woodWidthWithRadius };
  // Orbit with the right button; the camera is saved once damping settles.
  await page.mouse.move(420, 200); await page.mouse.down({ button: 'right' });
  await page.mouse.move(470, 210, { steps: 10 }); await page.mouse.up({ button: 'right' });
  await page.waitForFunction(() => localStorage.getItem('flame-studio:scene:v1:preset:bois') !== null, null, { timeout: 15000 });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('flame-studio:scene:v1:preset:bois')).document.camera);
  const moved = await pose();
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(800);
  const afterResize = await pose();
  await page.reload(); await ready(); await page.waitForTimeout(800);
  const reloaded = await pose();
  const gap = (a, b) => Math.max(...[...a.position, ...a.target].map((v, i) => Math.abs(v - [...b.position, ...b.target][i])));
  console.log('écarts', JSON.stringify({ savedShown: gap(saved, moved), movedResize: gap(moved, afterResize), savedReload: gap(saved, reloaded), entry: gap(landscape, moved) }));
  report.counterChecks = {
    rotation: turned,
    movedKeptOnResize: same(moved, afterResize),
    savedEqualsShown: same(saved, moved),
    savedRestoredAsIs: same(saved, reloaded),
  };
  console.log('contre-epreuves', JSON.stringify({ reframedOnRotation: turned.reframed, hearthKept: turned.hearthKept, woodLandscape: turned.woodWidth,
    movedKeptOnResize: report.counterChecks.movedKeptOnResize, savedEqualsShown: report.counterChecks.savedEqualsShown, savedRestoredAsIs: report.counterChecks.savedRestoredAsIs }));
  await context.close();
}
await browser.close();
await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`[C169.4] ${report.runs.length} cadrages, rapport ${join(OUT, 'report.json')}`);
