#!/usr/bin/env node
/** C32: summarize valid alternating C22 pairs without attributing causality. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { stats } from './first-pixel-analysis.mjs';
const directory = resolve(process.argv[2] ?? 'artifacts/refonte/C32/campaign-paired');
const report = JSON.parse(await readFile(resolve(directory, 'campaign.json'), 'utf8'));
assert.ok(!report.invalidated && report.endedAt, 'A completed valid campaign is required.');
assert.equal(report.runs.length, 36);
assert.ok(report.runs.every((r) => r.analysis.valid));
const groups = [];
for (const preset of report.presets) for (const mode of ['cold', 'warm']) {
  const cases = report.runs.filter((r) => r.preset === preset && r.mode === mode);
  const variants = {};
  for (const variant of ['before', 'after']) {
    const runs = cases.filter((r) => r.variant === variant);
    assert.equal(runs.length, 3);
    variants[variant] = { firstRaf: stats(runs.map((r) => r.analysis.firstRafMs)),
      navigation: stats(runs.map((r) => r.analysis.navigationMs)),
      fromFirstRaf: stats(runs.map((r) => r.analysis.fromFirstRafMs)),
      meets: runs.filter((r) => r.analysis.meetsCriterion).length };
  }
  const pairs = [1, 2, 3].map((round) => {
    const before = cases.find((r) => r.round === round && r.variant === 'before');
    const after = cases.find((r) => r.round === round && r.variant === 'after');
    assert.ok(before && after);
    return { round, before: before.id, after: after.id,
      navigationDeltaMs: after.analysis.navigationMs - before.analysis.navigationMs,
      fromFirstRafDeltaMs: after.analysis.fromFirstRafMs - before.analysis.fromFirstRafMs,
      firstRafDeltaMs: after.analysis.firstRafMs - before.analysis.firstRafMs };
  });
  groups.push({ preset, mode, ...variants, pairs,
    pairedNavigationDelta: stats(pairs.map((p) => p.navigationDeltaMs)),
    pairedFromFirstRafDelta: stats(pairs.map((p) => p.fromFirstRafDeltaMs)) });
}
const format = (s) => `${s.median.toFixed(1)} [${s.min.toFixed(1)}–${s.max.toFixed(1)}]`;
const lines = ['# C32 — paires observées', '', 'Millisecondes : médiane [min–max], trois répétitions. Δ = après − avant. Aucun effet causal déduit.', '',
  '| Recette | Cache | rAF → seuil avant | rAF → seuil après | Δ apparié | <2 s avant/après |',
  '| --- | --- | ---: | ---: | ---: | ---: |'];
for (const g of groups) lines.push(`| ${g.preset} | ${g.mode} | ${format(g.before.fromFirstRaf)} | ${format(g.after.fromFirstRaf)} | ${format(g.pairedFromFirstRafDelta)} | ${g.before.meets}/3 · ${g.after.meets}/3 |`);
lines.push('', '| Recette | Cache | Navigation → seuil avant | Navigation → seuil après | Navigation → premier rAF avant | Navigation → premier rAF après |',
  '| --- | --- | ---: | ---: | ---: | ---: |');
for (const g of groups) lines.push(`| ${g.preset} | ${g.mode} | ${format(g.before.navigation)} | ${format(g.after.navigation)} | ${format(g.before.firstRaf)} | ${format(g.after.firstRaf)} |`);
await writeFile(resolve(directory, 'comparison.json'), JSON.stringify({ groups }, null, 2) + '\n');
await writeFile(resolve(directory, 'comparison.md'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
