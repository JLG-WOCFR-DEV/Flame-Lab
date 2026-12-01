// C127: per-channel differences between look.mjs captures (8-bit RGB), whole image and lit pixels.
// Pure functions over decoded PNGs; the command line reads a look directory.
//
//   node scripts/refonte/c127-image-diff.mjs <dossier-look> --ref <libellé> --against <libellé,…>
//        [--out ecarts.json] [--verdict] [--amplified <dossier> --gain 32]
//   node scripts/refonte/c127-image-diff.mjs --campaign <racine> [--out equivalence.json]
//        toutes les spécifications d'images du lot, chacune dans <racine>/images-<spécification> :
//        il en manque une, ou une capture, et le verdict est refusé.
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

/** Key of one capture in the verdict: recipe, simulated instant, profile. */
export const captureKey = ({ id, time, profile }) => `${id} ${time} s ${profile}`;

/** What each row must have compared: source of the detail noise and octaves of the reference and of the other image. */
const COMPARED = {
  [EQUIVALENCE.repeat]: { detailNoise: ['volume', 'volume'], detailOctaves: [2, 2] },
  [EQUIVALENCE.candidate]: { detailNoise: ['volume', 'lattice'], detailOctaves: [2, 2] },
  [EQUIVALENCE.withoutOctave]: { detailNoise: ['volume', 'volume'], detailOctaves: [2, 1] },
};

/**
 * Pure verdict over the rows of the comparison (reference « volume » against « volume-bis », « treillis »
 * and « 1oct »). `expected` is required: the keys (captureKey) of every capture the comparison must hold;
 * a capture that is missing, or one that was not expected, refuses the whole. Every capture must hold the
 * three rows, and each row must say what it really compared: the candidate read the lattices, the two
 * others the volume, with the octaves of their label (a « candidate » that reads the volume again agrees
 * to the bit and proves nothing). The reference must repeat to the bit; the candidate must stay within
 * the bounds and RATIO times nearer than the image without the octave.
 */
export function equivalenceVerdict(rows, { expected } = {}) {
  const failures = [], groups = new Map();
  for (const row of rows ?? []) {
    const key = captureKey(row);
    if (!groups.has(key)) groups.set(key, {});
    if (groups.get(key)[row.against]) failures.push(`${key} : comparaison « ${row.against} » en double`);
    groups.get(key)[row.against] = row;
  }
  if (!Array.isArray(expected) || expected.length === 0) failures.push('liste des captures attendues absente : aucun verdict sans elle');
  else {
    if (new Set(expected).size !== expected.length) failures.push('captures attendues en double');
    for (const key of expected) if (!groups.has(key)) failures.push(`${key} : capture attendue absente`);
    for (const key of groups.keys()) if (!expected.includes(key)) failures.push(`${key} : capture inattendue`);
  }
  if (groups.size === 0) failures.push('aucune capture comparée');
  const finite = (row) => [row.litMean, row.max, row.over2].every((value) => Number.isFinite(value) && value >= 0);
  const same = (a, b) => Array.isArray(a) && a.length === b.length && a.every((value, i) => value === b[i]);
  for (const [key, group] of groups) {
    const repeat = group[EQUIVALENCE.repeat], candidate = group[EQUIVALENCE.candidate], without = group[EQUIVALENCE.withoutOctave];
    if (!repeat || !candidate || !without) { failures.push(`${key} : comparaison incomplète (volume-bis, treillis et 1oct requis)`); continue; }
    if (![repeat, candidate, without].every(finite)) { failures.push(`${key} : mesure non finie`); continue; }
    let sourced = true;
    for (const [label, wanted] of Object.entries(COMPARED)) {
      const row = group[label];
      if (!same(row.detailNoise, wanted.detailNoise)) { sourced = false; failures.push(`${key} : « ${label} » a lu ${JSON.stringify(row.detailNoise ?? null)} au lieu de ${JSON.stringify(wanted.detailNoise)}`); }
      if (!same(row.detailOctaves, wanted.detailOctaves)) { sourced = false; failures.push(`${key} : « ${label} » a ${JSON.stringify(row.detailOctaves ?? null)} octaves au lieu de ${JSON.stringify(wanted.detailOctaves)}`); }
    }
    if (!sourced) continue;
    if (!(repeat.max === 0 && repeat.identical === true)) failures.push(`${key} : la référence ne se répète pas au bit près (maximum ${repeat.max}/255)`);
    if (!(without.litMean >= EQUIVALENCE.contrast)) failures.push(`${key} : la seconde octave ne se voit pas dans cette capture (${without.litMean}/255 sans elle)`);
    if (!(candidate.litMean <= EQUIVALENCE.litMean)) failures.push(`${key} : écart moyen des pixels éclairés ${candidate.litMean}/255 > ${EQUIVALENCE.litMean}`);
    if (!(candidate.max <= EQUIVALENCE.max)) failures.push(`${key} : écart maximal ${candidate.max}/255 > ${EQUIVALENCE.max}`);
    if (!(candidate.over2 <= EQUIVALENCE.over2)) failures.push(`${key} : ${candidate.over2} canaux au-delà de 2/255 > ${EQUIVALENCE.over2}`);
    if (!(candidate.litMean * EQUIVALENCE.ratio <= without.litMean)) failures.push(`${key} : seulement ${(without.litMean / candidate.litMean).toFixed(1)} fois plus proche que sans la seconde octave (< ${EQUIVALENCE.ratio})`);
  }
  return { ok: failures.length === 0, captures: groups.size, failures };
}

/**
 * Verdict of a whole campaign: `perSpec` maps each look specification to its verdict (or null when its
 * captures are absent), `specNames` lists every specification the campaign must hold. One missing or
 * refused specification refuses the campaign.
 */
export function campaignVerdict(perSpec, specNames) {
  const failures = [];
  if (!Array.isArray(specNames) || specNames.length === 0) failures.push('liste des spécifications attendues absente');
  for (const name of specNames ?? []) {
    const one = perSpec?.[name];
    if (!one) failures.push(`${name} : captures absentes`);
    else if (one.ok !== true) failures.push(...(one.failures?.length ? one.failures : ['verdict absent']).map((failure) => `${name} : ${failure}`));
  }
  for (const name of Object.keys(perSpec ?? {})) if (!(specNames ?? []).includes(name)) failures.push(`${name} : spécification inattendue`);
  const captures = Object.values(perSpec ?? {}).reduce((total, one) => total + (one?.captures ?? 0), 0);
  return { ok: failures.length === 0, specifications: (specNames ?? []).length, captures, failures };
}

/** Rows of one look directory against its reference variant, and the captures its own specification announces. */
async function compareLook(dir, ref, against, { amplified = null, gain = 32 } = {}) {
  const look = JSON.parse(await readFile(join(dir, 'look.json'), 'utf8'));
  if (look.complete !== true) throw new Error(`Captures incomplètes (${join(dir, 'look.json')}).`);
  const read = async (file) => PNG.sync.read(await readFile(join(dir, file)));
  if (amplified) await mkdir(amplified, { recursive: true });
  const rows = [];
  const profiles = [...new Set(look.spec.variants.map((variant) => variant.label.split('-')[0]))];
  const expected = look.spec.ids.flatMap((id) => look.spec.times.flatMap((time) => profiles.map((profile) => captureKey({ id, time, profile }))));
  for (const run of look.runs) {
    for (const time of [...new Set(run.frames.map((f) => f.time))]) for (const profile of profiles) {
      const frame = (label) => run.frames.find((f) => f.time === time && f.variant === `${profile}-${label}`);
      const reference = frame(ref);
      if (!reference) continue;
      const refImage = await read(reference.file);
      for (const label of against) {
        const other = frame(label);
        if (!other) continue;
        const otherImage = await read(other.file);
        const d = compareImages(refImage, otherImage);
        rows.push({ id: run.id, time, profile, ref, against: label, mean: +d.mean.toFixed(4), litMean: +d.litMean.toFixed(4),
          over2: d.over2, litOver2: d.litOver2, max: d.max, channels: d.channels, litChannels: d.litChannels, identical: reference.sha256 === other.sha256,
          detailNoise: [reference.params?.detailNoise ?? null, other.params?.detailNoise ?? null], detailOctaves: [reference.params?.detailOctaves ?? null, other.params?.detailOctaves ?? null],
          renderTimeOffset: [reference.params?.renderTimeOffset ?? 0, other.params?.renderTimeOffset ?? 0] });
        if (amplified) await writeFile(join(amplified, `${run.id}-${String(time).replace('.', '_')}s-${profile}-${ref}-${label}-x${gain}.png`), PNG.sync.write(differenceImage(refImage, otherImage, gain)));
      }
    }
  }
  return { look, rows, expected };
}

const table = (ref, rows) => {
  console.log('| Recette | Instant | Profil | Comparé à « ' + ref + ' » | Moyenne /255 | Pixels éclairés /255 | Canaux > 2 | Maximum |');
  console.log('| --- | ---: | --- | --- | ---: | ---: | ---: | ---: |');
  for (const r of rows) console.log(`| ${r.id} | ${r.time} s | ${r.profile} | ${r.against} | ${r.mean.toFixed(4)} | ${r.litMean.toFixed(4)} | ${r.over2} | ${r.max} |`);
};

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { ref: { type: 'string' }, against: { type: 'string' }, out: { type: 'string' },
    verdict: { type: 'boolean', default: false }, amplified: { type: 'string' }, gain: { type: 'string', default: '32' }, campaign: { type: 'boolean', default: false } } });
  if (values.campaign) {
    // Every image specification of the lot (c127-look-specs.mjs), each in <racine>/images-<spécification>.
    if (positionals.length !== 1) throw new Error('Usage : c127-image-diff.mjs --campaign <racine> [--out equivalence.json]');
    const root = resolve(positionals[0]);
    const { imageSpecNames } = await import('./c127-look-specs.mjs');
    const names = imageSpecNames(), perSpec = {}, detail = {};
    for (const name of names) {
      let compared;
      try { compared = await compareLook(join(root, `images-${name}`), EQUIVALENCE.reference, [EQUIVALENCE.repeat, EQUIVALENCE.candidate, EQUIVALENCE.withoutOctave]); }
      catch (error) { console.log(`${name} : ${error.message}`); perSpec[name] = null; continue; }
      perSpec[name] = equivalenceVerdict(compared.rows, { expected: compared.expected });
      detail[name] = { commit: compared.look.commit, dirty: compared.look.dirty, renderTimeOffset: compared.look.spec.renderTimeOffset ?? 0, rows: compared.rows };
      console.log(`\n${name}${compared.look.spec.renderTimeOffset ? ` (temps de rendu + ${compared.look.spec.renderTimeOffset} s)` : ''}`); table(EQUIVALENCE.reference, compared.rows);
    }
    const verdict = campaignVerdict(perSpec, names);
    if (values.out) await writeFile(resolve(values.out), JSON.stringify({ root, bounds: EQUIVALENCE, verdict, perSpec, detail }, null, 1) + '\n');
    console.log(verdict.ok ? `\nÉquivalence tenue : ${verdict.captures} captures, ${verdict.specifications} spécifications.` : `\nÉquivalence REFUSÉE :\n- ${verdict.failures.join('\n- ')}`);
    if (!verdict.ok) process.exitCode = 1;
    return;
  }
  if (positionals.length !== 1 || !values.ref || !values.against) throw new Error('Usage : c127-image-diff.mjs <dossier-look> --ref <libellé> --against <libellé,…> [--out …] [--verdict] [--amplified <dossier>]');
  const dir = resolve(positionals[0]);
  const { look, rows, expected } = await compareLook(dir, values.ref, values.against.split(','), { amplified: values.amplified ? resolve(values.amplified) : null, gain: Number(values.gain) });
  const verdict = values.verdict ? equivalenceVerdict(rows, { expected }) : null;
  if (values.out) await writeFile(resolve(values.out), JSON.stringify({ look: dir, commit: look.commit, browser: look.browser, bounds: values.verdict ? EQUIVALENCE : undefined, expected: values.verdict ? expected : undefined, verdict, rows }, null, 1) + '\n');
  table(values.ref, rows);
  if (verdict) {
    console.log(verdict.ok ? `Équivalence tenue sur ${verdict.captures} captures.` : `Équivalence REFUSÉE :\n- ${verdict.failures.join('\n- ')}`);
    if (!verdict.ok) process.exitCode = 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
