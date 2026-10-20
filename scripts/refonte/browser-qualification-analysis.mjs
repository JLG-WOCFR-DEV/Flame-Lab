/** C28: conservative verdicts and the C22 image rule, independent of app markers. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DETECTOR, PNG, referenceMask, coverage, firstStable } from './first-pixel-analysis.mjs';

export const PRESETS = ['bois', 'torche', 'bougie'];
export const VIEWPORT = { width: 1280, height: 900 };
export const CAPTURE_CSS = `html, body { background: #0b0b0e !important; }
body * { visibility: hidden !important; }
canvas#flame-viewport { visibility: visible !important; }
[data-flame-preview], [data-flame-preview] * { visibility: hidden !important; }`;
export const json = (v) => JSON.stringify(v, (_k, v) => typeof v === 'number' && !Number.isFinite(v) ? String(v) : v, 2) + '\n';

export function verdict(browser) {
  if (browser.launchError || !browser.runs?.length) return 'non qualifié (automatisation indisponible)';
  const complete = PRESETS.every((p) => browser.runs.some((r) => r.preset === p));
  if (complete && browser.runs.every((r) => r.studio?.phase === 'error' && !r.studio?.core?.running)) return 'non pris en charge';
  if (complete && browser.runs.every((r) => r.studio?.phase === 'ready' && r.firstPixel?.valid
    && r.performance?.valid && r.performance?.meetsCriterion && !r.errors?.length
    && !r.console?.some((e) => e.type === 'error'))) return 'pris en charge';
  return 'partiellement pris en charge';
}

export async function analyzeImages(directory, raw) {
  const frames = raw.frames.filter((f) => Number.isFinite(f.navigationMs) && f.navigationMs >= raw.styleInjectedMs);
  if (!frames.length) return { valid: false, reasons: ['Aucune image exploitable.'] };
  const reference = frames.reduce((a, b) => Math.abs(a.navigationMs - 10000) <= Math.abs(b.navigationMs - 10000) ? a : b);
  const ref = PNG.sync.read(await readFile(join(directory, reference.file)));
  const roi = [0, 0, 1280, { bois: 410, torche: 540, bougie: 350 }[raw.preset]];
  const mask = referenceMask(ref, DETECTOR, roi), reasons = [];
  if (Math.abs(reference.navigationMs - 10000) > DETECTOR.referenceToleranceMs) reasons.push('Référence éloignée de 10 s (>250 ms).');
  if (mask.length < DETECTOR.minimumMaskPixels) reasons.push('Masque chaud insuffisant.');
  if (raw.viewport?.width !== 1280 || raw.viewport?.height !== 900 || raw.viewport?.dpr !== 1) reasons.push('Viewport/DPR incorrect.');
  if (!Number.isFinite(raw.observer?.firstRafMs)) reasons.push('Premier rAF absent.');
  if (raw.observer?.visibility?.some((e) => e.state !== 'visible')) reasons.push('Onglet masqué.');
  if (raw.previews?.some((p) => p !== 'hidden')) reasons.push('Aperçu non masqué.');
  const preview = raw.entries?.find((e) => e.name === 'flame-preview:first-visible');
  if (preview && raw.styleInjectedMs >= preview.startTime) reasons.push('Style injecté après aperçu.');
  if (raw.errors?.length || raw.console?.some((e) => e.type === 'error') || raw.captureError) reasons.push('Erreur page/console/capture.');
  if (!raw.core?.running || raw.phase !== 'ready') reasons.push('Studio non prêt.');
  let stable = 0;
  for (const frame of frames) {
    const im = PNG.sync.read(await readFile(join(directory, frame.file)));
    assert.equal(im.width, ref.width); assert.equal(im.height, ref.height);
    frame.coverage = coverage(im, mask);
    stable = frame.coverage >= DETECTOR.coverage ? stable + 1 : 0;
    if (stable >= DETECTOR.stableFrames) break;
  }
  const i = firstStable(frames), selected = i === null ? null : frames[i];
  const previous = i > 0 ? frames[i - 1] : null;
  if (!selected) reasons.push('Aucune séquence stable de trois captures.');
  if (selected && !previous) reasons.push('Borne précédente absente.');
  const maskImage = new PNG({ width: ref.width, height: ref.height });
  for (const offset of mask) maskImage.data.set([255, 255, 255, 255], offset);
  await writeFile(join(directory, 'mask.png'), PNG.sync.write(maskImage));
  for (const [name, frame] of Object.entries({ reference, selected, previous })) {
    if (frame) await writeFile(join(directory, `${name}.png`), await readFile(join(directory, frame.file)));
  }
  return { valid: !reasons.length, reasons, method: raw.method, detector: DETECTOR, roi, maskPixels: mask.length,
    reference, selected, previous, confirmation: i === null ? null : frames[i + 2],
    navigationMs: selected?.navigationMs ?? null,
    fromFirstRafMs: selected ? selected.navigationMs - raw.observer.firstRafMs : null,
    // Screenshots carry a time interval, never a fictitious compositor timestamp.
    onsetBoundsMs: selected && previous ? [previous.beforeMs ?? previous.navigationMs, selected.afterMs ?? selected.navigationMs] : null,
    meetsFirstPixelCriterion: !reasons.length && (selected.afterMs ?? selected.navigationMs) - raw.observer.firstRafMs < 2000,
    frameCount: frames.length, frames };
}
