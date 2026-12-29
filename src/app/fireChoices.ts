import type { SceneDocument } from '../core/persistence/sceneDocument.ts';
import { getPreset, type PresetId } from '../core/presets.ts';
import { AIR_OXYGEN } from '../core/sim/fireLaws.ts';
import { DEFAULT_FLOW } from '../core/sim/FlameSolver.ts';
import { DEFAULT_RENDER } from '../core/render/flameShading.ts';
import type { SimplePatch } from './simpleControls.ts';

export interface FireChoice { readonly id: string; readonly label: string; readonly patch: SimplePatch }

/** C249: the air around the fire (core/sim/fireLaws.ts gives what it does). 4 000 m: 61.6 kPa in the standard atmosphere. */
export const AIR_CHOICES: readonly FireChoice[] = [
  ['normal', 'Air normal · 21 % d’oxygène', AIR_OXYGEN, 1],
  ['confine', 'Pièce fermée · 16 %', 16, 1],
  ['epuise', 'Air épuisé · 11 %, le feu s’éteint', 11, 1],
  ['enrichi', 'Air enrichi · 30 %', 30, 1],
  ['montagne', 'Montagne · 4 000 m', AIR_OXYGEN, 0.608],
].map(([id, label, oxygen, pressure]) => ({ id, label, patch: { flow: { oxygen, pressure } } }) as FireChoice);

/**
 * C249: what burns in the bed of the Brasier. Gas: the flow that gives the height of Heskestad's law for the heat of the
 * fuel (NISTIR 6546: 2 400, 400 and 340 kW/m²; the gas burner is set at 1 200). Soot: against 37 mg/g for heptane
 * (SFPE Handbook); natural gas measures none but its flame is yellow, so a little is kept for the light.
 */
const POOL_FUELS = [
  { id: 'essence', label: 'Essence', gasFlow: 1, gasSoot: 1, oxygenLimit: DEFAULT_FLOW.oxygenLimit, blue: undefined },
  { id: 'gaz', label: 'Gaz naturel', gasFlow: 0.53, gasSoot: 0.1, oxygenLimit: 12, blue: 3 },
  { id: 'alcool', label: 'Alcool', gasFlow: 0.21, gasSoot: 0.22, oxygenLimit: 10.5, blue: 3 },
  { id: 'methanol', label: 'Méthanol', gasFlow: 0.18, gasSoot: 0, oxygenLimit: 10, blue: 6 },
] as const;

export function fuelChoices(preset: PresetId): readonly FireChoice[] {
  if (preset !== 'brasier') return [];
  const own = getPreset(preset).render.blueStrength ?? DEFAULT_RENDER.blueStrength;
  return POOL_FUELS.map(({ id, label, gasFlow, gasSoot, oxygenLimit, blue }) => ({ id, label,
    patch: { flow: { gasFlow, gasSoot, oxygenLimit }, render: { blueStrength: blue ?? own } } }));
}

/** The choice the scene is on, null when its values were set by hand. */
export function currentChoice(document: SceneDocument, choices: readonly FireChoice[]): string | null {
  const recipe = getPreset(document.preset), flow = { ...DEFAULT_FLOW, ...recipe.flow, ...document.flow };
  return choices.find(({ patch }) => Object.entries(patch.flow ?? {}).every(([key, value]) => flow[key as keyof typeof flow] === value))?.id ?? null;
}
