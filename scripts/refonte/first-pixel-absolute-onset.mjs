#!/usr/bin/env node
/** Supplemental C22 check, NOT the imposed 20 % metric: first frame, stable over
 * three captures, with at least `minimum` warm pixels inside the C22 recipe ROI.
 * Independent of the 10 s reference, so a taller mature flame cannot delay it.
 * Reads existing compositor PNGs only.
 * Usage: node scripts/refonte/first-pixel-absolute-onset.mjs <campaign dir> [preset] [minimum=150]
 */
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PNG, detectorFor, warm, stats } from './first-pixel-analysis.mjs';

const dir = resolve(process.argv[2] ?? 'artifacts/refonte/C22/production');
const only = process.argv[3], minimum = Number(process.argv[4] ?? 150);
// Same fixed ceilings as the C22 analysis (studio; bench adds 166 px).
const ceilings = { bougie: 350, bois: 410, torche: 540, brasier: 570, lance: 470, fumee: 560 };
const groups = new Map();
for (const name of (await readdir(dir)).sort()) {
  let raw;
  try { raw = JSON.parse(await readFile(join(dir, name, 'raw.json'), 'utf8')); } catch { continue; }
  const url = new URL(raw.url), preset = url.searchParams.get('preset');
  if (only && preset !== only) continue;
  const surface = url.pathname === '/core.html' ? 'bench' : 'studio';
  const roi = [0, 0, 1280, Math.min(900, ceilings[preset] + (surface === 'bench' ? 166 : 0))];
  const detector = detectorFor(preset), streak = [];
  let onset = null;
  for (const f of raw.frames.filter((f) => f.navigationMs >= raw.styleInjectedMs)) {
    const image = PNG.sync.read(await readFile(join(dir, name, f.file)));
    let pixels = 0;
    for (let y = roi[1]; y < roi[3]; y++) for (let x = roi[0]; x < roi[2]; x++) if (warm(image.data, (y * image.width + x) * 4, detector)) pixels++;
    streak.push(pixels >= minimum ? f : null);
    if (streak.length >= 3 && streak.slice(-3).every(Boolean)) { onset = streak.at(-3); break; }
  }
  const fromFirstRaf = onset ? onset.navigationMs - raw.observer.firstRafMs : null;
  console.log(`${name}\t${onset ? onset.navigationMs.toFixed(1) : '—'} ms nav\t${fromFirstRaf?.toFixed(1) ?? '—'} ms rAF\t${onset?.file ?? ''}`);
  const key = `${preset} ${surface} ${raw.mode}`;
  groups.set(key, [...(groups.get(key) ?? []), fromFirstRaf]);
}
for (const [key, values] of groups) {
  const s = stats(values);
  console.log(`${key}\tmédiane ${s?.median.toFixed(1)} [${s?.min.toFixed(1)}–${s?.max.toFixed(1)}] ms après le 1er rAF (n=${s?.count}/${values.length}, seuil ${minimum} px)`);
}
