// C127: are the PNG of a recipes:check run the very bytes of the references (baselines/recipes)?
// The C37 verdict compares measures within tolerances; this compares the fingerprints of the images.
//
//   node scripts/refonte/c127-recipes-identity.mjs <dossier-du-contrôle> [--against <autre-contrôle>] [--out identite.json]
//
// --against compare aux images d'un autre contrôle (celui du commit parent) au lieu des références :
// des références plus anciennes que le parent ne disent rien du lot.
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

/**
 * Pure: frames of a capture against the reference frames of each recipe, by simulated time.
 * `expectedIds` is required: every recipe of the control, each captured exactly once. A recipe that is
 * missing, captured twice, unexpected or without reference refuses the comparison, as does a capture
 * (or the capture compared with) that is incomplete or whose sources moved while it ran.
 */
export function compareFingerprints(runs, baselines, { expectedIds, complete = true, sourceUnchanged = true, against = null } = {}) {
  const rows = [], failures = [];
  if (!Array.isArray(expectedIds) || expectedIds.length === 0) failures.push('liste des recettes attendues absente');
  if (complete !== true) failures.push('contrôle incomplet');
  if (sourceUnchanged !== true) failures.push('sources modifiées pendant le contrôle');
  if (against && against.complete !== true) failures.push('contrôle de comparaison incomplet');
  if (against && against.sourceUnchanged !== true) failures.push('sources modifiées pendant le contrôle de comparaison');
  for (const run of runs ?? []) {
    const reference = new Map((baselines?.[run.id]?.frames ?? []).map((frame) => [frame.time, frame.image.sha256]));
    let identical = 0, different = 0, unreferenced = 0;
    for (const frame of run.frames) {
      const expected = reference.get(frame.time);
      if (expected === undefined) unreferenced += 1; else if (expected === frame.sha256) identical += 1; else different += 1;
    }
    const missing = [...reference.keys()].filter((time) => !run.frames.some((frame) => frame.time === time)).length;
    rows.push({ id: run.id, round: run.round, references: reference.size, identical, different, missing, unreferenced });
  }
  for (const id of expectedIds ?? []) {
    const found = rows.filter((row) => row.id === id);
    if (found.length !== 1) failures.push(`${id} : ${found.length} capture(s) au lieu d'une`);
    else if (found[0].references === 0) failures.push(`${id} : aucune image de référence`);
  }
  for (const row of rows) if (!(expectedIds ?? []).includes(row.id)) failures.push(`${row.id} : recette inattendue`);
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  const totals = { references: sum('references'), identical: sum('identical'), different: sum('different'), missing: sum('missing'), unreferenced: sum('unreferenced') };
  if (totals.different > 0) failures.push(`${totals.different} image(s) différente(s)`);
  if (totals.missing > 0) failures.push(`${totals.missing} image(s) de référence non capturée(s)`);
  return { ok: failures.length === 0 && totals.references > 0 && totals.identical === totals.references, recipes: rows.length, totals, failures, rows };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, against: { type: 'string' } } });
  if (positionals.length !== 1) throw new Error('Usage : c127-recipes-identity.mjs <dossier-du-contrôle> [--against <autre-contrôle>] [--out identite.json]');
  const { IDS } = await import('../recipes/config.mjs');
  const capture = JSON.parse(await readFile(join(resolve(positionals[0]), 'capture.json'), 'utf8'));
  const baselines = {};
  let against = null;
  if (values.against) {
    const other = JSON.parse(await readFile(join(resolve(values.against), 'capture.json'), 'utf8'));
    against = { capture: resolve(values.against), commit: other.commit, complete: other.complete, sourceUnchanged: other.sourceUnchanged };
    for (const run of other.runs) {
      if (baselines[run.id]) throw new Error(`Contrôle de comparaison : recette ${run.id} capturée deux fois.`);
      baselines[run.id] = { frames: run.frames.map((frame) => ({ time: frame.time, image: { sha256: frame.sha256 } })) };
    }
  } else {
    for (const id of IDS) baselines[id] = JSON.parse(await readFile(new URL(`../../baselines/recipes/${id}.json`, import.meta.url), 'utf8'));
  }
  const result = { capture: resolve(positionals[0]), commit: capture.commit, complete: capture.complete, sourceUnchanged: capture.sourceUnchanged,
    against: against ?? 'baselines/recipes', expectedIds: IDS,
    ...compareFingerprints(capture.runs, baselines, { expectedIds: IDS, complete: capture.complete, sourceUnchanged: capture.sourceUnchanged, against }) };
  if (values.out) await writeFile(resolve(values.out), JSON.stringify(result, null, 1) + '\n');
  for (const row of result.rows) console.log(`${row.id} : ${row.identical}/${row.references} images identiques à l'octet, ${row.different} différentes, ${row.missing} manquantes (${row.unreferenced} sans référence)`);
  console.log(result.ok ? `IDENTIQUE : ${result.totals.identical}/${result.totals.references}, ${result.recipes} recettes sur ${IDS.length}` : `REFUSÉ : ${result.totals.identical}/${result.totals.references} ; ${result.failures.join(' ; ')}`);
  if (!result.ok) process.exitCode = 1;
}
