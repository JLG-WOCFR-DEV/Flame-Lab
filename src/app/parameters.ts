import { DEFAULT_COMBUSTION, type CombustionParams } from '../core/sim/combustion.ts';
import { DEFAULT_FLOW, type FlowParams } from '../core/sim/FlameSolver.ts';
import { DEFAULT_RENDER, type FlameRenderParams } from '../core/render/flameShading.ts';
import type { FlamePreset } from '../core/presets.ts';

type NumericKey<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];
type Descriptor<S extends string, P> = {
  section: S; key: NumericKey<P>; label: string; min: number; max: number;
  step: number; unit: string; group: 'Combustion' | 'Flux' | 'Rendu';
};
export type ParameterDescriptor = Descriptor<'combustion', CombustionParams>
  | Descriptor<'flow', FlowParams> | Descriptor<'render', FlameRenderParams>;

const combustion = (key: NumericKey<CombustionParams>, label: string, min: number, max: number, step: number, unit = ''): ParameterDescriptor =>
  ({ section: 'combustion', key, label, min, max, step, unit, group: 'Combustion' });
const flow = (key: NumericKey<FlowParams>, label: string, min: number, max: number, step: number, unit = ''): ParameterDescriptor =>
  ({ section: 'flow', key, label, min, max, step, unit, group: 'Flux' });
const render = (key: NumericKey<FlameRenderParams>, label: string, min: number, max: number, step: number, unit = ''): ParameterDescriptor =>
  ({ section: 'render', key, label, min, max, step, unit, group: 'Rendu' });

/** Visual controls only. lightSteps is compiled into the core, so is not exposed. */
export const PARAMETERS: readonly ParameterDescriptor[] = [
  combustion('burnRate', 'Vitesse de réaction visuelle', 0, 80, 0.5),
  combustion('ignitionHeat', 'Seuil d’allumage visuel', 0, 4, 0.01),
  combustion('ignitionWidth', 'Douceur de l’allumage', 0.01, 2, 0.01),
  combustion('heatRelease', 'Chaleur visuelle', 0, 6, 0.05),
  combustion('sootYield', 'Production de suie', 0, 3, 0.01),
  combustion('radiativeCooling', 'Refroidissement radiatif visuel', 0, 8, 0.05),
  combustion('linearCooling', 'Refroidissement diffus', 0, 12, 0.05),
  combustion('sootOxidation', 'Effacement de la suie chaude', 0, 60, 0.5),
  combustion('sootOxidationHeat', 'Seuil de suie chaude', 0, 4, 0.01),
  combustion('sootOxidationFuelCut', 'Seuil de mélange visuel', 0.01, 4, 0.01),
  combustion('sootDissipation', 'Dissipation de la suie', 0, 8, 0.01),
  combustion('fuelDissipation', 'Dissipation du gaz visuel', 0, 8, 0.01),
  combustion('expansion', 'Expansion', 0, 4, 0.05),
  flow('buoyancy', 'Élévation', 0, 15, 0.1),
  flow('sootWeight', 'Poids de la fumée', 0, 3, 0.01),
  flow('vorticity', 'Tourbillons', 0, 2, 0.005),
  flow('vorticityFlameBoost', 'Tourbillons dans la flamme', 0, 5, 0.05),
  flow('turbulence', 'Turbulence', 0, 20, 0.025),
  flow('turbulenceScale', 'Fréquence de turbulence', 0.1, 60, 0.1),
  flow('turbulenceRise', 'Montée de la turbulence', 0, 4, 0.01),
  flow('drag', 'Amortissement', 0, 5, 0.01),
  render('exposure', 'Luminosité', 0, 12, 0.05),
  render('kelvinBase', 'Teinte de base', 300, 3000, 10, 'K visuels'),
  render('kelvinPerHeat', 'Variation de teinte', 100, 2000, 10, 'K visuels'),
  render('heatFloor', 'Seuil de lueur', 0, 3, 0.01),
  render('emissionGamma', 'Contraste de la flamme', 0.5, 5, 0.05),
  render('gasGlow', 'Lueur du gaz', 0, 25, 0.05),
  render('blueStrength', 'Intensité de la base bleue', 0, 15, 0.01),
  render('blueSootCut', 'Visibilité de la base bleue', 0.01, 2, 0.01),
  render('sootExtinction', 'Opacité de la fumée', 0, 60, 0.5),
  render('smokeAlbedo', 'Éclat de la fumée', 0, 1, 0.01),
  render('anisotropy', 'Diffusion de lumière', -0.9, 0.9, 0.01),
  render('raySteps', 'Précision des rayons', 48, 128, 8, 'pas'),
  render('detailAmplitude', 'Détail des langues', 0, 3, 0.05),
  render('detailScale', 'Fréquence du détail', 0.5, 80, 0.5),
  render('detailRise', 'Montée du détail', 0, 4, 0.01),
  render('renderScale', 'Échelle de rendu', 0.5, 1, 0.05, '×'),
  render('bloomStrength', 'Halo', 0, 2, 0.05),
  render('bloomRadius', 'Rayon du halo', 0, 1, 0.01),
  render('bloomThreshold', 'Seuil du halo', 0, 3, 0.05),
];

export type ParameterId = `${ParameterDescriptor['section']}.${ParameterDescriptor['key']}`;
export type ParameterValues = Readonly<Record<string, number>>;
export const parameterId = (descriptor: ParameterDescriptor): ParameterId => `${descriptor.section}.${descriptor.key}`;

const searchText = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export function filterParameters(group: ParameterDescriptor['group'], query: string) {
  const text = searchText(query);
  return PARAMETERS.filter((entry) => text ? searchText(`${entry.group} ${entry.label}`).includes(text) : entry.group === group);
}

export function boundParameter(descriptor: ParameterDescriptor, value: number): number {
  if (!Number.isFinite(value)) throw new RangeError('Valeur finie requise.');
  const clamped = Math.max(descriptor.min, Math.min(descriptor.max, value));
  const snapped = descriptor.min + Math.round((clamped - descriptor.min) / descriptor.step) * descriptor.step;
  return Number(Math.max(descriptor.min, Math.min(descriptor.max, snapped)).toFixed(6));
}

export function parametersFromPreset(preset: FlamePreset): ParameterValues {
  const sources = {
    combustion: { ...DEFAULT_COMBUSTION, ...preset.combustion },
    flow: { ...DEFAULT_FLOW, ...preset.flow },
    render: { ...DEFAULT_RENDER, ...preset.render },
  };
  return Object.fromEntries(PARAMETERS.map((d) => [parameterId(d),
    d.section === 'combustion' ? sources.combustion[d.key]
      : d.section === 'flow' ? sources.flow[d.key] : sources.render[d.key],
  ]));
}

function checkedValues(input: unknown): ParameterValues {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Paramètres invalides.');
  const values = input as Record<string, unknown>;
  if (Object.keys(values).length !== PARAMETERS.length) throw new TypeError('Liste de paramètres incomplète ou inconnue.');
  return Object.fromEntries(PARAMETERS.map((d) => {
    const id = parameterId(d);
    if (!Object.hasOwn(values, id) || typeof values[id] !== 'number') throw new TypeError(`Paramètre invalide : ${id}`);
    const value = values[id];
    // Serialization preserves recipe values exactly; UI input alone is snapped.
    if (!Number.isFinite(value) || value < d.min || value > d.max) throw new RangeError(`Hors bornes : ${id}`);
    return [id, value];
  }));
}

export function serializeParameters(values: ParameterValues): string {
  return JSON.stringify({ version: 1, values: checkedValues(values) });
}

export function deserializeParameters(json: string): ParameterValues {
  const parsed: unknown = JSON.parse(json);
  if (!parsed || typeof parsed !== 'object' || !('version' in parsed) || parsed.version !== 1 || !('values' in parsed)) {
    throw new TypeError('Version de paramètres inconnue.');
  }
  return checkedValues(parsed.values);
}

export interface ParameterTarget {
  setCombustion(patch: Partial<CombustionParams>): void;
  setFlow(patch: Partial<FlowParams>): void;
  setRenderParams(patch: Partial<FlameRenderParams>): void;
}

export function applyParameter(target: ParameterTarget, descriptor: ParameterDescriptor, value: number): number {
  const bounded = boundParameter(descriptor, value);
  if (descriptor.section === 'combustion') target.setCombustion({ [descriptor.key]: bounded });
  else if (descriptor.section === 'flow') target.setFlow({ [descriptor.key]: bounded });
  else target.setRenderParams({ [descriptor.key]: bounded });
  return bounded;
}
