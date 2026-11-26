import { SCENE_PARAMETER_LIMITS, type SceneDocument } from '../core/persistence/sceneDocument.ts';
import { getPreset, type FlamePreset, type PresetId } from '../core/presets.ts';
import { DEFAULT_FLOW } from '../core/sim/FlameSolver.ts';
import { PARAMETERS, parameterId, parametersFromPreset, type ParameterId, type ParameterValues } from './parameters.ts';

export const SIMPLE_CONTROLS = [
  { id: 'size', label: 'Taille' },
  { id: 'liveliness', label: 'Nervosité' },
  { id: 'smoke', label: 'Fumée' },
  { id: 'color', label: 'Couleur' },
  { id: 'wind', label: 'Vent' },
] as const;

export type SimpleControlId = typeof SIMPLE_CONTROLS[number]['id'];
export type SimpleControlPositions = Record<SimpleControlId, number | null>;
export type SimplePatch = Partial<Pick<SceneDocument, 'combustion' | 'flow' | 'render'>>;
type Endpoints = (base: number) => [low: number, high: number];

export const SIMPLE_CONTROL_LIMIT = 100;

const parameterLimits = new Map(PARAMETERS.map((descriptor) => {
  const limit = descriptor.section === 'combustion' ? SCENE_PARAMETER_LIMITS.combustion[descriptor.key]
    : descriptor.section === 'flow' ? SCENE_PARAMETER_LIMITS.flow[descriptor.key]
      : SCENE_PARAMETER_LIMITS.render[descriptor.key];
  return [parameterId(descriptor), {
    min: Math.max(descriptor.min, limit.min), max: Math.min(descriptor.max, limit.max),
  }];
}));

function fromRecipe(base: number, [low, high]: [number, number], position: number,
  { min, max }: { min: number; max: number }): number {
  if (position === 0) return base;
  const end = position < 0 ? low : high;
  const boundedEnd = Math.max(min, Math.min(max, end));
  if (Math.abs(position) === SIMPLE_CONTROL_LIMIT) return boundedEnd;
  return base + (boundedEnd - base) * Math.abs(position / SIMPLE_CONTROL_LIMIT);
}

function patchFor(preset: FlamePreset, baseValues: ParameterValues, id: SimpleControlId, position: number): SimplePatch {
  const scalar = (key: ParameterId, endpoints: Endpoints) => {
    const base = baseValues[key];
    return fromRecipe(base, endpoints(base), position, parameterLimits.get(key)!);
  };
  switch (id) {
    case 'size': return {
      combustion: {
        heatRelease: scalar('combustion.heatRelease', (base) => [base * 0.72, base * 1.30]),
        linearCooling: scalar('combustion.linearCooling', (base) => [base * 1.50, base * 0.72]),
        expansion: scalar('combustion.expansion', (base) => [base * 0.50, base + 0.20]),
      },
      flow: { buoyancy: scalar('flow.buoyancy', (base) => [base * 0.55, base * 1.35]) },
    };
    case 'liveliness': return {
      flow: {
        turbulence: scalar('flow.turbulence', (base) => [base * 0.10, base * 1.75]),
        vorticity: scalar('flow.vorticity', (base) => [base * 0.20, base * 1.75]),
      },
    };
    case 'smoke': return {
      combustion: {
        sootYield: scalar('combustion.sootYield', (base) => [0, base * 2 + 0.08]),
        sootDissipation: scalar('combustion.sootDissipation', (base) => [base * 2, base * 0.55]),
      },
      render: { sootExtinction: scalar('render.sootExtinction', (base) => [base * 0.35, base * 1.25]) },
    };
    case 'color': return {
      render: {
        kelvinBase: scalar('render.kelvinBase', (base) => [Math.min(base, 550), 3000]),
        kelvinPerHeat: scalar('render.kelvinPerHeat', (base) => [base * 0.75, Math.max(base, 1700)]),
      },
    };
    case 'wind': {
      const [x, y, z] = preset.flow.wind ?? DEFAULT_FLOW.wind;
      const scaled = Math.min(2.5 * preset.worldHeight, 0.5 * baseValues['flow.buoyancy']);
      // Au-delà de ce plafond, le vent rabat la flamme du Brasier sur sa nappe.
      const amplitude = preset.id === 'brasier' ? Math.min(scaled, 0.8) : scaled;
      return { flow: { wind: [
        fromRecipe(x, [x - amplitude, x + amplitude], position, SCENE_PARAMETER_LIMITS.flow.wind), y, z,
      ] } };
    }
  }
}

export function simpleControlPatch(presetId: PresetId, id: SimpleControlId, value: number): SimplePatch {
  if (!Number.isFinite(value)) throw new RangeError('Position de curseur finie requise.');
  const position = Math.max(-SIMPLE_CONTROL_LIMIT, Math.min(SIMPLE_CONTROL_LIMIT, Math.round(value)));
  const preset = getPreset(presetId);
  return patchFor(preset, parametersFromPreset(preset), id, position);
}

export function sceneWithSimplePatch(document: SceneDocument, patch: SimplePatch): SceneDocument {
  return { ...document,
    combustion: { ...document.combustion, ...patch.combustion },
    flow: { ...document.flow, ...patch.flow },
    render: { ...document.render, ...patch.render },
  };
}

export function effectiveSimplePatch(document: SceneDocument, id: SimpleControlId): SimplePatch {
  const center = simpleControlPatch(document.preset, id, 0);
  return Object.fromEntries((['combustion', 'flow', 'render'] as const).flatMap((section) => {
    if (!center[section]) return [];
    const overrides: Record<string, unknown> = document[section];
    const fields = Object.entries(center[section]).map(([key, base]) => [key, overrides[key] ?? base]);
    return [[section, Object.fromEntries(fields)]];
  }));
}

function sameNumber(expected: number, actual: unknown): boolean {
  // Un aller-retour Expert peut arrondir le résultat à quelques ULP de la courbe.
  return typeof actual === 'number'
    && Math.abs(expected - actual) <= 4 * Number.EPSILON * Math.max(Math.abs(expected), Math.abs(actual));
}

function matches(document: SceneDocument, base: SimplePatch, candidate: SimplePatch): boolean {
  return (['combustion', 'flow', 'render'] as const).every((section) => {
    const overrides: Record<string, unknown> = document[section];
    const defaults: Record<string, unknown> = base[section] ?? {};
    return Object.entries(candidate[section] ?? {}).every(([key, value]) => {
      const actual = overrides[key] ?? defaults[key];
      return Array.isArray(value)
        ? Array.isArray(actual) && value.every((coordinate, index) => sameNumber(coordinate, actual[index]))
        : sameNumber(value, actual);
    });
  });
}

/** Infer canonical positions from the effective v1 values, including recipe defaults. */
export function simpleControlPositions(document: SceneDocument): SimpleControlPositions {
  const preset = getPreset(document.preset);
  const values = parametersFromPreset(preset);
  const findPosition = (id: SimpleControlId) => {
    const center = patchFor(preset, values, id, 0);
    if (matches(document, center, center)) return 0;
    for (let distance = 1; distance <= SIMPLE_CONTROL_LIMIT; distance++) {
      if (matches(document, center, patchFor(preset, values, id, distance))) return distance;
      if (matches(document, center, patchFor(preset, values, id, -distance))) return -distance;
    }
    return null;
  };
  return {
    size: findPosition('size'), liveliness: findPosition('liveliness'), smoke: findPosition('smoke'),
    color: findPosition('color'), wind: findPosition('wind'),
  };
}
