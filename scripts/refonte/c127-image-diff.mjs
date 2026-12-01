// C127: per-channel differences between look.mjs captures (8-bit RGB), whole image and lit pixels.
// Pure functions over decoded PNGs; the command line reads a look directory.
//
//   node scripts/refonte/c127-image-diff.mjs <dossier-look> --ref <libellé> --against <libellé,…>
//        [--out ecarts.json] [--verdict] [--amplified <dossier> --gain 32]
//
// Libellés sans préfixe de profil (« volume », « treillis », « 1oct ») : chaque profil présent est comparé.
// --verdict juge l'équivalence du noyau livré (equivalenceVerdict) et rend le code 1 s'il la refuse.
// --amplified écrit pour chaque comparaison l'image des écarts multipliés par --gain.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { PNG } from '../recipes/analysis.mjs';

/** 8-bit luminance above which a pixel counts as lit (sharpness.mjs uses the same floor). */
export const LIT_FLOOR = 6;
const luminance = (data, i) => 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];

/**
 * Mean and largest absolute difference per channel, and the channels more than 2/255 apart, over the
 * whole image and over the pixels lit in either image.
 */
export function compareImages(a, b) {
  if (a.width !== b.width || a.height !== b.height) throw new Error('Images de tailles différentes.');
  let sum = 0, over2 = 0, max = 0, litSum = 0, lit = 0, litOver2 = 0;
  const pixels = a.width * a.height;
  for (let p = 0; p < pixels; p += 1) {
    const i = 4 * p, isLit = luminance(a.data, i) > LIT_FLOOR || luminance(b.data, i) > LIT_FLOOR;
    for (let c = 0; c < 3; c += 1) {
      const d = Math.abs(a.data[i + c] - b.data[i + c]);
      sum += d; if (d > 2) over2 += 1; if (d > max) max = d;
      if (isLit) { litSum += d; lit += 1; if (d > 2) litOver2 += 1; }
    }
  }
  return { mean: sum / (3 * pixels), litMean: lit ? litSum / lit : 0, over2, litOver2, max, channels: 3 * pixels, litChannels: lit };
}

/** |a − b| per channel, multiplied by `gain` and clamped: where two captures differ, for a sheet. */
export function differenceImage(a, b, gain) {
  if (a.width !== b.width || a.height !== b.height) throw new Error('Images de tailles différentes.');
  const out = new PNG({ width: a.width, height: a.height });
  for (let i = 0; i < a.data.length; i += 4) {
    for (let c = 0; c < 3; c += 1) out.data[i + c] = Math.min(255, Math.abs(a.data[i + c] - b.data[i + c]) * gain);
    out.data[i + 3] = 255;
  }
  return out;
}

/**
 * C127: what « same image » means for the detail noise read in its lattices, per capture (recipe,
 * instant, profile), against the two octaves read in the 64³ volume on the same field and jitter phase.
 * Measured on 1 December 2026 (journal C127): lit mean 0.006 to 0.025/255, at most 2 channels beyond
 * 2/255, maximum 3/255; without the second octave 0.16 to 0.62/255.
 */
export const EQUIVALENCE = Object.freeze({
  /** Labels of the look variants (c127-look-specs.mjs). */
  reference: 'volume', repeat: 'volume-bis', candidate: 'treillis', withoutOctave: '1oct',
  /** Mean difference over the lit pixels, on 255. */
  litMean: 0.05,
  /** Largest difference of one channel, on 255. */
  max: 6,
  /** Channels more than 2/255 apart. */
  over2: 32,
  /** The candidate is at least this many times nearer the reference than the image without the second octave… */
  ratio: 10,
  /** …which must itself differ by this much (lit mean, on 255): otherwise the capture shows no second octave to compare. */
  contrast: 0.05,
});

/**
 * Pure verdict over the rows of the comparison (reference « volume » against « volume-bis », « treillis »
 * and « 1oct »). Every capture must hold the three rows; the reference must repeat to the bit; the
 * candidate must stay within the bounds and RATIO times nearer than the image without the octave.
 * `expected` (captures, optional) refuses a comparison that silently covers fewer captures.
 */
export function equivalenceVerdict(rows, { expected = null } = {}) {
  const failures = [], groups = new Map();
  for (const row of rows ?? []) {
    const key = `${row.id} ${row.time} s ${row.profile}`;
    if (!groups.has(key)) groups.set(key, {});
    groups.get(key)[row.against] = row;
  }
  if (groups.size === 0) failures.push('aucune capture comparée');
  if (expected !== null && groups.size !== expected) failures.push(`${groups.size} captures comparées au lieu de ${expected}`);
  const finite = (row) => [row.litMean, row.max, row.over2].every((value) => Number.isFinite(value) && value >= 0);
  for (const [key, group] of groups) {
    const repeat = group[EQUIVALENCE.repeat], candidate = group[EQUIVALENCE.candidate], without = group[EQUIVALENCE.withoutOctave];
    if (!repeat || !candidate || !without) { failures.push(`${key} : comparaison incomplète (volume-bis, treillis et 1oct requis)`); continue; }
    if (![repeat, candidate, without].every(finite)) { failures.push(`${key} : mesure non finie`); continue; }
    if (!(repeat.max === 0 && repeat.identical === true)) failures.push(`${key} : la référence ne se répète pas au bit près (maximum ${repeat.max}/255)`);
    if (!(without.litMean >= EQUIVALENCE.contrast)) failures.push(`${key} : la seconde octave ne se voit pas dans cette capture (${without.litMean}/255 sans elle)`);
    if (!(candidate.litMean <= EQUIVALENCE.litMean)) failures.push(`${key} : écart moyen des pixels éclairés ${candidate.litMean}/255 > ${EQUIVALENCE.litMean}`);
    if (!(candidate.max <= EQUIVALENCE.max)) failures.push(`${key} : écart maximal ${candidate.max}/255 > ${EQUIVALENCE.max}`);
    if (!(candidate.over2 <= EQUIVALENCE.over2)) failures.push(`${key} : ${candidate.over2} canaux au-delà de 2/255 > ${EQUIVALENCE.over2}`);
    if (!(candidate.litMean * EQUIVALENCE.ratio <= without.litMean)) failures.push(`${key} : seulement ${(without.litMean / candidate.litMean).toFixed(1)} fois plus proche que sans la seconde octave (< ${EQUIVALENCE.ratio})`);
  }
  return { ok: failures.length === 0, captures: groups.size, failures };
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { ref: { type: 'string' }, against: { type: 'string' }, out: { type: 'string' },
    verdict: { type: 'boolean', default: false }, amplified: { type: 'string' }, gain: { type: 'string', default: '32' } } });
  if (positionals.length !== 1 || !values.ref || !values.against) throw new Error('Usage : c127-image-diff.mjs <dossier-look> --ref <libellé> --against <libellé,…> [--out …] [--verdict] [--amplified <dossier>]');
  const dir = resolve(positionals[0]);
  const look = JSON.parse(await readFile(join(dir, 'look.json'), 'utf8'));
  if (look.complete !== true) throw new Error('Captures incomplètes (look.json).');
  const read = async (file) => PNG.sync.read(await readFile(join(dir, file)));
  if (values.amplified) await mkdir(resolve(values.amplified), { recursive: true });
  const rows = [];
  for (const run of look.runs) {
    const profiles = [...new Set(run.frames.map((f) => f.variant.split('-')[0]))];
    for (const time of [...new Set(run.frames.map((f) => f.time))]) for (const profile of profiles) {
      const frame = (label) => run.frames.find((f) => f.time === time && f.variant === `${profile}-${label}`);
      const reference = frame(values.ref);
      if (!reference) continue;
      const refImage = await read(reference.file);
      for (const label of values.against.split(',')) {
        const other = frame(label);
        if (!other) continue;
        const otherImage = await read(other.file);
        const d = compareImages(refImage, otherImage);
        rows.push({ id: run.id, time, profile, ref: values.ref, against: label, mean: +d.mean.toFixed(4), litMean: +d.litMean.toFixed(4),
          over2: d.over2, litOver2: d.litOver2, max: d.max, channels: d.channels, litChannels: d.litChannels, identical: reference.sha256 === other.sha256,
          detailNoise: [reference.params?.detailNoise ?? null, other.params?.detailNoise ?? null], detailOctaves: [reference.params?.detailOctaves ?? null, other.params?.detailOctaves ?? null] });
        if (values.amplified) {
          await writeFile(join(resolve(values.amplified), `${run.id}-${String(time).replace('.', '_')}s-${profile}-${values.ref}-${label}-x${values.gain}.png`),
            PNG.sync.write(differenceImage(refImage, otherImage, Number(values.gain))));
        }
      }
    }
  }
  const verdict = values.verdict ? equivalenceVerdict(rows) : null;
  if (values.out) await writeFile(resolve(values.out), JSON.stringify({ look: dir, commit: look.commit, browser: look.browser, bounds: values.verdict ? EQUIVALENCE : undefined, verdict, rows }, null, 1) + '\n');
  console.log('| Recette | Instant | Profil | Comparé à « ' + values.ref + ' » | Moyenne /255 | Pixels éclairés /255 | Canaux > 2 | Maximum |');
  console.log('| --- | ---: | --- | --- | ---: | ---: | ---: | ---: |');
  for (const r of rows) console.log(`| ${r.id} | ${r.time} s | ${r.profile} | ${r.against} | ${r.mean.toFixed(4)} | ${r.litMean.toFixed(4)} | ${r.over2} | ${r.max} |`);
  if (verdict) {
    console.log(verdict.ok ? `Équivalence tenue sur ${verdict.captures} captures.` : `Équivalence REFUSÉE :\n- ${verdict.failures.join('\n- ')}`);
    if (!verdict.ok) process.exitCode = 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
