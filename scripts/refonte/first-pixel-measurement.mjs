/** C22 unchanged image detector; shared by historical and paired campaigns. */
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DETECTOR,detectorFor,PNG,referenceMask,coverage,firstStable} from './first-pixel-analysis.mjs';
const VIEWPORT={width:1280,height:900};
const json=v=>JSON.stringify(v,null,2)+'\n';
// Visibility preserves layout, framing and preview loading/animation logic.
const CSS = `html, body { background: #0b0b0e !important; }
body * { visibility: hidden !important; }
canvas#stage, canvas#flame-viewport { visibility: visible !important; }
[data-flame-preview], [data-flame-preview] *, #preview { visibility: hidden !important; }`;
export function initObserver() {
  const raw = window.__C22__ = { timeOrigin: performance.timeOrigin, firstRafMs: null, firstRafCallbackMs: null,
    visibility: [{ atMs: performance.now(), state: document.visibilityState }], referenceTimerMs: null };
  requestAnimationFrame((t) => { raw.firstRafMs = t; raw.firstRafCallbackMs = performance.now(); });
  document.addEventListener('visibilitychange', () => raw.visibility.push({ atMs: performance.now(), state: document.visibilityState }));
  setTimeout(() => { raw.referenceTimerMs = performance.now(); }, Math.max(0, 10000 - performance.now()));
}
export async function capture(page, cdp, url, directory, mode) {
  await mkdir(join(directory, 'frames'), { recursive: true });
  const frames = [], writes = [], errors = [], consoleErrors = [];
  const onError = (e) => errors.push(e.message);
  const onConsole = (e) => { if (e.type() === 'error') consoleErrors.push(e.text()); };
  page.on('pageerror', onError); page.on('console', onConsole);
  let frameError;
  const onFrame = ({ data, metadata, sessionId }) => {
    // ACK immediately. No image decoding or application calls in this handler.
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch((e) => { frameError = e.message; });
    const file = `frames/${String(frames.length).padStart(5, '0')}.png`;
    frames.push({ file, metadata, receivedEpochMs: Date.now() });
    writes.push(writeFile(join(directory, file), Buffer.from(data, 'base64')));
  };
  cdp.on('Page.screencastFrame', onFrame);
  let raw;
  try {
    await cdp.send('Page.startScreencast', { format: 'png', maxWidth: 1280, maxHeight: 900, everyNthFrame: 1 });
    if (mode === 'cold') await page.goto(url, { waitUntil: 'commit', timeout: 30000 });
    else await page.reload({ waitUntil: 'commit', timeout: 30000 });
    // At "commit" the parser may not have created <head> yet: wait for it (1 ms polling) before injecting.
    await page.waitForFunction(() => document.head !== null, null, { polling: 1, timeout: 30000 });
    await page.addStyleTag({ content: CSS });
    const styleInjectedMs = await page.evaluate(() => performance.now());
    // All startup images come from CDP, including the reference around 10 s.
    const now = await page.evaluate(() => performance.now());
    await page.waitForTimeout(Math.max(0, 11000 - now));
    raw = await page.evaluate(() => {
      const core = window.__FLAME_CORE__;
      const canvas = document.querySelector('#flame-viewport, #stage');
      return { observer: window.__C22__, endedMs: performance.now(), visibility: document.visibilityState,
        viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio }, userAgent: navigator.userAgent,
        canvas: canvas && { width: canvas.width, height: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight },
        previews: [...document.querySelectorAll('[data-flame-preview], #preview')].map((e) => ({ visibility: getComputedStyle(e).visibility })),
        core: core && { engine: core.engineId ?? (core.renderer?.isWebGPURenderer === true ? 'tsl' : null), preset: core.presetId, tier: core.gridTier, running: core.isRunning, paused: core.isPaused,
          startupTimings: core.startupTimings, startupPreparationMs: core.startupPreparationMs,
          simulationTime: core.solverForTools.simulationTime, quality: structuredClone(core.quality) },
        entries: performance.getEntries().filter((e) => ['mark', 'measure', 'navigation', 'paint', 'resource'].includes(e.entryType)).map((e) => e.toJSON()) };
    });
    raw.styleInjectedMs = styleInjectedMs;
  } finally {
    await cdp.send('Page.stopScreencast');
    cdp.off('Page.screencastFrame', onFrame);
    await Promise.all(writes);
    page.off('pageerror', onError); page.off('console', onConsole);
  }
  assert.ok(raw?.observer, 'Observateur initial absent.');
  raw.frames = frames.map((f) => ({ ...f, navigationMs: f.metadata.timestamp * 1000 - raw.observer.timeOrigin }));
  Object.assign(raw, { url, mode, errors, consoleErrors, frameError });
  await writeFile(join(directory, 'raw.json'), json(raw));
  return raw;
}
export async function analyze(directory, raw) {
  const frames = raw.frames.filter((f) => f.navigationMs >= raw.styleInjectedMs && Number.isFinite(f.navigationMs));
  const reference = frames.reduce((a, b) => Math.abs(a.navigationMs - DETECTOR.referenceMs) <= Math.abs(b.navigationMs - DETECTOR.referenceMs) ? a : b);
  const ref = PNG.sync.read(await readFile(join(directory, reference.file)));
  const preset = new URL(raw.url).searchParams.get('preset');
  const surface = new URL(raw.url).pathname === '/core.html' ? 'bench' : 'studio';
  // Fixed calibration ROIs exclude warm props/ground. They never use startup markers.
  const ceilings = { bougie: 350, bois: 410, torche: 540, brasier: 570, lance: 470, fumee: 560 };
  const roi = [0, 0, 1280, Math.min(900, ceilings[preset] + (surface === 'bench' ? 166 : 0))];
  const detector = detectorFor(preset);
  const mask = referenceMask(ref, detector, roi);
  const reasons = [];
  const requestedEngine = new URL(raw.url).searchParams.get('engine');
  if (requestedEngine && raw.core?.engine !== requestedEngine) reasons.push('Moteur instancié différent du moteur demandé.');
  if (Math.abs(reference.navigationMs - DETECTOR.referenceMs) > DETECTOR.referenceToleranceMs) reasons.push('Référence trop éloignée de 10 s.');
  if (!Number.isFinite(raw.observer.firstRafMs)) reasons.push('Premier rAF absent.');
  if (mask.length < DETECTOR.minimumMaskPixels) reasons.push('Masque chaud insuffisant.');
  if (raw.visibility !== 'visible' || raw.observer.visibility.some((e) => e.state !== 'visible')) reasons.push('Onglet masqué.');
  if (raw.errors.length || raw.consoleErrors.length || raw.frameError) reasons.push('Erreur page/capture.');
  if (!raw.core?.running || raw.core.paused || raw.core.simulationTime <= 0) reasons.push('Simulation inactive.');
  if (JSON.stringify(raw.viewport) !== JSON.stringify({ ...VIEWPORT, dpr: 1 }) || ref.width !== 1280 || ref.height !== 900) reasons.push('Viewport/DPR incorrect.');
  if (raw.previews.some((p) => p.visibility !== 'hidden')) reasons.push('Aperçu non masqué.');
  if (raw.styleInjectedMs >= (raw.entries.find((e) => e.name === 'flame-preview:first-visible')?.startTime ?? Infinity)) reasons.push('Style injecté trop tard.');
  let stable = 0;
  for (const frame of frames) {
    const image = PNG.sync.read(await readFile(join(directory, frame.file)));
    assert.equal(image.width, ref.width); assert.equal(image.height, ref.height);
    frame.coverage = coverage(image, mask, detector);
    stable = frame.coverage >= DETECTOR.coverage ? stable + 1 : 0;
    if (stable >= DETECTOR.stableFrames) break;
  }
  const i = firstStable(frames, detector), selected = i === null ? null : frames[i], previous = i > 0 ? frames[i - 1] : null;
  if (i === null) reasons.push('Aucune séquence stable de trois images.');
  if (selected && (!previous || previous.coverage >= DETECTOR.coverage)) reasons.push('Transition sans image précédente négative.');
  await writeFile(join(directory, 'reference.png'), await readFile(join(directory, reference.file)));
  const maskImage = new PNG({ width: ref.width, height: ref.height });
  for (const offset of mask) maskImage.data.set([255, 255, 255, 255], offset);
  await writeFile(join(directory, 'mask.png'), PNG.sync.write(maskImage));
  if (selected) {
    await writeFile(join(directory, 'selected.png'), await readFile(join(directory, selected.file)));
    if (previous) await writeFile(join(directory, 'previous.png'), await readFile(join(directory, previous.file)));
  }
  const result = { valid: !reasons.length, reasons, detector, roi, maskPixels: mask.length,
    reference: { file: reference.file, navigationMs: reference.navigationMs },
    firstRafMs: raw.observer.firstRafMs, selected, previous,
    confirmation: i === null ? null : frames[i + DETECTOR.stableFrames - 1],
    navigationMs: selected?.navigationMs ?? null,
    fromFirstRafMs: selected ? selected.navigationMs - raw.observer.firstRafMs : null,
    meetsCriterion: !reasons.length && selected.navigationMs - raw.observer.firstRafMs < 2000,
    frameCount: frames.length, frames: frames.map(({ file, navigationMs, coverage }) => ({ file, navigationMs, coverage })),
    markers: raw.entries.filter((e) => e.entryType === 'mark' && /flame-preview|preview-hidden/.test(e.name)) };
  await writeFile(join(directory, 'analysis.json'), json(result));
  return result;
}
