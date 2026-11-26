#!/usr/bin/env node
/**
 * C76 image measures on look.mjs captures. Pure functions over decoded PNGs
 * (display-referred 8-bit values); no browser, no engine import.
 *
 *   sharpness  mean gradient magnitude of the luminance over the lit pixels of a
 *              zone, absolute and relative to their mean luminance.
 *   flicker    over consecutive frames: mean |I(t+1) − I(t)| (motion and flicker)
 *              and mean |I(t+1) − 2·I(t) + I(t−1)| (what does not move smoothly).
 *
 *   node scripts/recipes/sharpness.mjs <look-dir> [--zone x0,y0,x1,y1]
 */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PNG } from './analysis.mjs';
import { RECIPES } from './config.mjs';

export const LIT_FLOOR = 6; // 8-bit luminance below which a pixel is background
const luminance = (data, i) => 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];

/** Luminance plane of a zone [x0, y0, x1, y1), one float per pixel. */
export function plane(image, [x0, y0, x1, y1]) {
  assert.ok(x0 >= 1 && y0 >= 1 && x1 < image.width && y1 < image.height && x1 > x0 && y1 > y0, 'Zone hors image (marge de 1 px requise).');
  const width = x1 - x0 + 2, height = y1 - y0 + 2, out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out[y * width + x] = luminance(image.data, 4 * ((y0 - 1 + y) * image.width + x0 - 1 + x));
  return { data: out, width, height };
}

/** Mean central-difference gradient magnitude over lit pixels (the 1 px margin is not counted). */
export function sharpness(image, zone) {
  const { data, width, height } = plane(image, zone);
  let gradient = 0, light = 0, lit = 0;
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const p = y * width + x;
    if (data[p] < LIT_FLOOR) continue;
    gradient += Math.hypot((data[p + 1] - data[p - 1]) / 2, (data[p + width] - data[p - width]) / 2);
    light += data[p]; lit++;
  }
  return { lit, gradient: lit ? gradient / lit : 0, luminance: lit ? light / lit : 0, relative: light > 0 ? gradient / light : 0 };
}

/** Temporal measures over ≥ 3 consecutive frames; pixels lit in at least one frame. */
export function flicker(images, zone) {
  assert.ok(images.length >= 3, 'Trois images consécutives au moins.');
  const planes = images.map((image) => plane(image, zone).data), count = planes[0].length;
  let first = 0, second = 0, light = 0, lit = 0;
  for (let p = 0; p < count; p++) {
    let peak = 0, sum = 0, d1 = 0, d2 = 0;
    for (let t = 0; t < planes.length; t++) {
      const value = planes[t][p];
      peak = Math.max(peak, value); sum += value;
      if (t > 0) d1 += Math.abs(value - planes[t - 1][p]);
      if (t > 1) d2 += Math.abs(value - 2 * planes[t - 1][p] + planes[t - 2][p]);
    }
    if (peak < LIT_FLOOR) continue;
    first += d1 / (planes.length - 1); second += d2 / (planes.length - 2); light += sum / planes.length; lit++;
  }
  return { frames: planes.length, lit, firstDifference: lit ? first / lit : 0, secondDifference: lit ? second / lit : 0,
    luminance: lit ? light / lit : 0, relativeSecond: light > 0 ? second / light : 0 };
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { zone: { type: 'string' } } });
  assert.equal(positionals.length, 1, 'Dossier look.mjs requis.');
  const directory = resolve(positionals[0]), report = JSON.parse(await readFile(join(directory, 'look.json'), 'utf8'));
  const read = async (file) => PNG.sync.read(await readFile(join(directory, file)));
  const rows = [];
  for (const run of report.runs) {
    const zone = values.zone ? values.zone.split(',').map(Number) : RECIPES[run.id]?.roi ?? [1, 1, 1279, 899];
    if (report.mode === 'sequence') {
      const byVariant = Map.groupBy(run.frames, (f) => f.variant);
      for (const [variant, frames] of byVariant) {
        const images = await Promise.all(frames.sort((a, b) => a.frame - b.frame).map((f) => read(f.file)));
        const still = images.map((image) => sharpness(image, zone));
        rows.push({ id: run.id, quality: run.quality, variant, zone, ...flicker(images, zone),
          meanGradient: still.reduce((sum, s) => sum + s.gradient, 0) / still.length });
      }
    } else for (const frame of run.frames) rows.push({ id: run.id, quality: run.quality, time: frame.time, variant: frame.variant, zone, ...sharpness(await read(frame.file), zone) });
  }
  await writeFile(join(directory, 'sharpness.json'), JSON.stringify(rows, null, 2) + '\n');
  for (const row of rows) {
    console.log(report.mode === 'sequence'
      ? `${row.id} ${row.variant} (${row.quality.scale}) : gradient ${row.meanGradient.toFixed(3)}, Δ1 ${row.firstDifference.toFixed(3)}, Δ2 ${row.secondDifference.toFixed(3)}, luminance ${row.luminance.toFixed(2)}, ${row.frames} images`
      : `${row.id} ${row.time}s ${row.variant} (${row.quality.scale}) : gradient ${row.gradient.toFixed(3)}, relatif ${row.relative.toFixed(4)}, luminance ${row.luminance.toFixed(2)}, ${row.lit} px`);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`[sharpness] ${error.stack}`); process.exitCode = 1; });
}
