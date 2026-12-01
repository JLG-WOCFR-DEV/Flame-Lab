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

/** Pure: frames of a capture against the reference frames of each recipe, by simulated time. */
export function compareFingerprints(runs, baselines) {
  const rows = [];
  for (const run of runs) {
    const reference = new Map((baselines[run.id]?.frames ?? []).map((frame) => [frame.time, frame.image.sha256]));
    let identical = 0, different = 0, unreferenced = 0;
    for (const frame of run.frames) {
      const expected = reference.get(frame.time);
      if (expected === undefined) unreferenced += 1; else if (expected === frame.sha256) identical += 1; else different += 1;
    }
    const missing = [...reference.keys()].filter((time) => !run.frames.some((frame) => frame.time === time)).length;
    rows.push({ id: run.id, round: run.round, references: reference.size, identical, different, missing, unreferenced });
  }
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  const totals = { references: sum('references'), identical: sum('identical'), different: sum('different'), missing: sum('missing'), unreferenced: sum('unreferenced') };
  return { ok: rows.length > 0 && totals.references > 0 && totals.identical === totals.references && totals.different === 0 && totals.missing === 0, totals, rows };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, against: { type: 'string' } } });
  if (positionals.length !== 1) throw new Error('Usage : c127-recipes-identity.mjs <dossier-du-contrôle> [--against <autre-contrôle>] [--out identite.json]');
  const capture = JSON.parse(await readFile(join(resolve(positionals[0]), 'capture.json'), 'utf8'));
  const baselines = {};
  let against = null;
  if (values.against) {
    const other = JSON.parse(await readFile(join(resolve(values.against), 'capture.json'), 'utf8'));
    against = { capture: resolve(values.against), commit: other.commit, complete: other.complete, sourceUnchanged: other.sourceUnchanged };
    for (const run of other.runs) baselines[run.id] = { frames: run.frames.map((frame) => ({ time: frame.time, image: { sha256: frame.sha256 } })) };
  } else {
    for (const id of new Set(capture.runs.map((run) => run.id))) baselines[id] = JSON.parse(await readFile(new URL(`../../baselines/recipes/${id}.json`, import.meta.url), 'utf8'));
  }
  const result = { capture: resolve(positionals[0]), commit: capture.commit, complete: capture.complete, sourceUnchanged: capture.sourceUnchanged,
    against: against ?? 'baselines/recipes', ...compareFingerprints(capture.runs, baselines) };
  if (values.out) await writeFile(resolve(values.out), JSON.stringify(result, null, 1) + '\n');
  for (const row of result.rows) console.log(`${row.id} : ${row.identical}/${row.references} images identiques à l'octet, ${row.different} différentes, ${row.missing} manquantes (${row.unreferenced} sans référence)`);
  console.log(`${result.ok ? 'IDENTIQUE' : 'DIFFÉRENT'} : ${result.totals.identical}/${result.totals.references}`);
  if (!result.ok) process.exitCode = 1;
}
