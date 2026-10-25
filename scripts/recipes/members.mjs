/** C47 ensemble members: in-memory vorticity perturbations, no recipe edit. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Chaotic recipes compared as ensembles (C46: Bois leaves its own TSL
// thresholds after a 0.25 % vorticity change). Others keep C46 parity.
export const ENSEMBLE_IDS = Object.freeze(['bois', 'torche', 'brasier']);
// S1 is the measured set (same δ for both engines); S2 interleaves it for the
// TSL-vs-TSL null control. Fixed before any capture.
export const ENSEMBLE_SETS = Object.freeze({
  S1: Object.freeze([-0.01, -0.0075, -0.005, -0.0025, 0.0025, 0.005, 0.0075, 0.01]),
  S2: Object.freeze([-0.00875, -0.00625, -0.00375, -0.00125, 0.00125, 0.00375, 0.00625, 0.00875]),
});
// Evaluated only; never written to src/core/presets.ts by this lot.
export const BOIS_CANDIDATES = Object.freeze({
  'vorticite-030': Object.freeze({ flow: Object.freeze({ vorticity: 0.3 }) }),
  'vorticite-025': Object.freeze({ flow: Object.freeze({ vorticity: 0.25 }) }),
  'dissipation-200': Object.freeze({ combustion: Object.freeze({ fuelDissipation: 2 }) }),
  'vorticite-030-dissipation-200': Object.freeze({ flow: Object.freeze({ vorticity: 0.3 }), combustion: Object.freeze({ fuelDissipation: 2 }) }),
});

// Resolved TS recipes, exported and drift-checked by rust:export.
const RESOLVED = JSON.parse(readFileSync(new URL('../../crates/flame-core/assets/recipes.json', import.meta.url), 'utf8')).recipes;
export function baseVorticity(id) {
  const recipe = RESOLVED.find((r) => r.id === id);
  assert.ok(recipe && Number.isFinite(recipe.flow.vorticity), `Vorticité de recette inconnue : ${id}`);
  return recipe.flow.vorticity;
}

export function memberLabel(set, index) {
  const delta = ENSEMBLE_SETS[set][index];
  return `${set}-${delta < 0 ? 'm' : 'p'}${(Math.abs(delta) * 100).toFixed(3)}%`;
}

/** Overrides for member `index` of `set`; the perturbation scales the candidate's vorticity. */
export function memberOverrides(id, set, index, candidate = null) {
  assert.ok(ENSEMBLE_IDS.includes(id), `Recette hors ensemble : ${id}`);
  const deltas = ENSEMBLE_SETS[set];
  assert.ok(deltas && Number.isInteger(index) && index >= 0 && index < deltas.length, 'Membre inconnu.');
  assert.ok(candidate === null || (id === 'bois' && BOIS_CANDIDATES[candidate]), 'Candidat réservé au Bois et à la liste figée.');
  const chosen = candidate ? BOIS_CANDIDATES[candidate] : {};
  const vorticity = (chosen.flow?.vorticity ?? baseVorticity(id)) * (1 + deltas[index]);
  return { ...structuredClone(chosen), flow: { ...chosen.flow, vorticity } };
}

/** Members for captureCampaign: one in-memory override per round and recipe. */
export function ensembleMembers(ids, set, candidate = null) {
  return ENSEMBLE_SETS[set].map((_, index) => ({ label: memberLabel(set, index),
    overridesById: Object.fromEntries(ids.map((id) => [id, memberOverrides(id, set, index, candidate)])) }));
}
