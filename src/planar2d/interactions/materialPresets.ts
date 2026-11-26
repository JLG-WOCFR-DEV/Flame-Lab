export type SurfaceMaterialPresetId =
  | 'non-combustible-v1'
  | 'wood-v1'
  | 'fabric-v1'
  | 'simplified-plastic-v1'
  | 'custom-v1';

export interface SurfaceMaterialCoefficients {
  /** Reduced heat storage. Higher values warm more slowly. */
  heatCapacity: number;
  /** Relaxation toward ambient, in 1/s of simulated time. */
  thermalLossPerSecond: number;
  /** Reduced temperature at which solid pyrolysis can start. */
  ignitionThreshold: number;
  /** Maximum reduced solid-fuel conversion rate, in 1/s. */
  pyrolysisRatePerSecond: number;
  /** Fraction of consumed solid fuel becoming monotone char. */
  charYield: number;
  /** Relative moisture barrier applied to solid pyrolysis. */
  moistureBarrier: number;
  /** Reduced evaporation threshold. */
  evaporationThreshold: number;
  /** Maximum relative moisture evaporation rate, in 1/s. */
  evaporationRatePerSecond: number;
  /** Reduced temperature removed per unit of water deposited/evaporated. */
  waterCooling: number;
  /** Reduced heat released per unit of consumed solid fuel. */
  solidHeatRelease: number;
  /** Reduced heat released per unit of consumed liquid fuel. */
  liquidHeatRelease: number;
  /** Maximum liquid film consumption rate, in 1/s. */
  liquidFuelBurnRatePerSecond: number;
  /** Reduced ignition threshold for a liquid film. */
  liquidFuelIgnitionThreshold: number;
  /** Author default solid fuel fraction. */
  initialSolidFuel: number;
  /** Author default relative moisture. */
  initialMoisture: number;
}

export interface SurfaceMaterialPreset {
  id: SurfaceMaterialPresetId;
  label: string;
  description: string;
  combustible: boolean;
  calibrated: false;
  coefficients: SurfaceMaterialCoefficients;
}

export type SurfaceMaterialCoefficientOverrideKey = Exclude<
  keyof SurfaceMaterialCoefficients,
  'initialSolidFuel' | 'initialMoisture'
>;

export type SurfaceMaterialOverrides = Partial<
  Pick<SurfaceMaterialCoefficients, SurfaceMaterialCoefficientOverrideKey>
>;

/** Author state only. Runtime sample fields and GPU resources never belong here. */
export interface SurfaceMaterialAuthorState {
  presetId: SurfaceMaterialPresetId;
  overrides: SurfaceMaterialOverrides;
  initialFuelLoad: number;
  initialMoisture: number;
}

export const MAX_SURFACE_MATERIAL_OVERRIDE_INPUT_KEYS = 32;

const SURFACE_MATERIAL_OVERRIDE_KEYS = [
  'heatCapacity',
  'thermalLossPerSecond',
  'ignitionThreshold',
  'pyrolysisRatePerSecond',
  'charYield',
  'moistureBarrier',
  'evaporationThreshold',
  'evaporationRatePerSecond',
  'waterCooling',
  'solidHeatRelease',
  'liquidHeatRelease',
  'liquidFuelBurnRatePerSecond',
  'liquidFuelIgnitionThreshold',
] as const satisfies readonly SurfaceMaterialCoefficientOverrideKey[];

const NON_COMBUSTIBLE: SurfaceMaterialCoefficients = {
  heatCapacity: 1.6,
  thermalLossPerSecond: 0.5,
  ignitionThreshold: 1,
  pyrolysisRatePerSecond: 0,
  charYield: 0,
  moistureBarrier: 1,
  evaporationThreshold: 0.55,
  evaporationRatePerSecond: 0.22,
  waterCooling: 0.7,
  solidHeatRelease: 0,
  liquidHeatRelease: 0.48,
  liquidFuelBurnRatePerSecond: 0.34,
  liquidFuelIgnitionThreshold: 0.62,
  initialSolidFuel: 0,
  initialMoisture: 0,
};

export const SURFACE_MATERIAL_PRESETS: readonly SurfaceMaterialPreset[] = [
  {
    id: 'non-combustible-v1',
    label: 'Non combustible',
    description: 'La surface stocke et perd de la chaleur mais ne produit aucune pyrolyse solide. Un film combustible déposé reste distinct.',
    combustible: false,
    calibrated: false,
    coefficients: NON_COMBUSTIBLE,
  },
  {
    id: 'wood-v1',
    label: 'Bois',
    description: 'Réponse réduite relativement lente, carbonisation visible et barrière humide marquée.',
    combustible: true,
    calibrated: false,
    coefficients: {
      heatCapacity: 1.05,
      thermalLossPerSecond: 0.24,
      ignitionThreshold: 0.48,
      pyrolysisRatePerSecond: 0.28,
      charYield: 0.55,
      moistureBarrier: 0.88,
      evaporationThreshold: 0.46,
      evaporationRatePerSecond: 0.16,
      waterCooling: 0.9,
      solidHeatRelease: 0.36,
      liquidHeatRelease: 0.52,
      liquidFuelBurnRatePerSecond: 0.32,
      liquidFuelIgnitionThreshold: 0.58,
      initialSolidFuel: 0.92,
      initialMoisture: 0.12,
    },
  },
  {
    id: 'fabric-v1',
    label: 'Tissu',
    description: 'Faible inertie réduite, chauffe et consommation rapides, résidu carbonisé limité.',
    combustible: true,
    calibrated: false,
    coefficients: {
      heatCapacity: 0.62,
      thermalLossPerSecond: 0.38,
      ignitionThreshold: 0.4,
      pyrolysisRatePerSecond: 0.52,
      charYield: 0.28,
      moistureBarrier: 0.94,
      evaporationThreshold: 0.43,
      evaporationRatePerSecond: 0.24,
      waterCooling: 1.05,
      solidHeatRelease: 0.3,
      liquidHeatRelease: 0.52,
      liquidFuelBurnRatePerSecond: 0.36,
      liquidFuelIgnitionThreshold: 0.55,
      initialSolidFuel: 0.78,
      initialMoisture: 0.08,
    },
  },
  {
    id: 'simplified-plastic-v1',
    label: 'Plastique simplifié',
    description: 'Modèle VFX réduit à seuil plus haut, film persistant et faible résidu carbonisé.',
    combustible: true,
    calibrated: false,
    coefficients: {
      heatCapacity: 0.86,
      thermalLossPerSecond: 0.18,
      ignitionThreshold: 0.58,
      pyrolysisRatePerSecond: 0.38,
      charYield: 0.12,
      moistureBarrier: 0.72,
      evaporationThreshold: 0.5,
      evaporationRatePerSecond: 0.18,
      waterCooling: 0.78,
      solidHeatRelease: 0.44,
      liquidHeatRelease: 0.56,
      liquidFuelBurnRatePerSecond: 0.3,
      liquidFuelIgnitionThreshold: 0.6,
      initialSolidFuel: 0.88,
      initialMoisture: 0.02,
    },
  },
  {
    id: 'custom-v1',
    label: 'Personnalisé',
    description: 'Point de départ neutre destiné à des coefficients auteur bornés et explicitement non calibrés.',
    combustible: true,
    calibrated: false,
    coefficients: {
      heatCapacity: 1,
      thermalLossPerSecond: 0.3,
      ignitionThreshold: 0.5,
      pyrolysisRatePerSecond: 0.3,
      charYield: 0.35,
      moistureBarrier: 0.85,
      evaporationThreshold: 0.48,
      evaporationRatePerSecond: 0.2,
      waterCooling: 0.85,
      solidHeatRelease: 0.35,
      liquidHeatRelease: 0.52,
      liquidFuelBurnRatePerSecond: 0.32,
      liquidFuelIgnitionThreshold: 0.58,
      initialSolidFuel: 0.8,
      initialMoisture: 0.1,
    },
  },
] as const;

const PRESET_BY_ID = new Map(
  SURFACE_MATERIAL_PRESETS.map((preset) => [preset.id, preset] as const),
);

export const DEFAULT_SURFACE_MATERIAL_PRESET_ID: SurfaceMaterialPresetId = 'wood-v1';

export function isSurfaceMaterialPresetId(value: unknown): value is SurfaceMaterialPresetId {
  return typeof value === 'string' && PRESET_BY_ID.has(value as SurfaceMaterialPresetId);
}

export function surfaceMaterialPreset(id: SurfaceMaterialPresetId): SurfaceMaterialPreset {
  return PRESET_BY_ID.get(id) ?? PRESET_BY_ID.get(DEFAULT_SURFACE_MATERIAL_PRESET_ID)!;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function sanitizeSurfaceMaterialCoefficients(
  input: Partial<SurfaceMaterialCoefficients> | null | undefined,
  fallbackPresetId: SurfaceMaterialPresetId = DEFAULT_SURFACE_MATERIAL_PRESET_ID,
): SurfaceMaterialCoefficients {
  const fallback = surfaceMaterialPreset(fallbackPresetId).coefficients;
  return {
    heatCapacity: clamp(finiteOr(input?.heatCapacity, fallback.heatCapacity), 0.1, 5),
    thermalLossPerSecond: clamp(finiteOr(input?.thermalLossPerSecond, fallback.thermalLossPerSecond), 0, 4),
    ignitionThreshold: clamp(finiteOr(input?.ignitionThreshold, fallback.ignitionThreshold), 0, 1),
    pyrolysisRatePerSecond: clamp(finiteOr(input?.pyrolysisRatePerSecond, fallback.pyrolysisRatePerSecond), 0, 4),
    charYield: clamp(finiteOr(input?.charYield, fallback.charYield), 0, 1),
    moistureBarrier: clamp(finiteOr(input?.moistureBarrier, fallback.moistureBarrier), 0, 1),
    evaporationThreshold: clamp(finiteOr(input?.evaporationThreshold, fallback.evaporationThreshold), 0, 1),
    evaporationRatePerSecond: clamp(finiteOr(input?.evaporationRatePerSecond, fallback.evaporationRatePerSecond), 0, 4),
    waterCooling: clamp(finiteOr(input?.waterCooling, fallback.waterCooling), 0, 4),
    solidHeatRelease: clamp(finiteOr(input?.solidHeatRelease, fallback.solidHeatRelease), 0, 4),
    liquidHeatRelease: clamp(finiteOr(input?.liquidHeatRelease, fallback.liquidHeatRelease), 0, 4),
    liquidFuelBurnRatePerSecond: clamp(finiteOr(input?.liquidFuelBurnRatePerSecond, fallback.liquidFuelBurnRatePerSecond), 0, 4),
    liquidFuelIgnitionThreshold: clamp(finiteOr(input?.liquidFuelIgnitionThreshold, fallback.liquidFuelIgnitionThreshold), 0, 1),
    initialSolidFuel: clamp(finiteOr(input?.initialSolidFuel, fallback.initialSolidFuel), 0, 1),
    initialMoisture: clamp(finiteOr(input?.initialMoisture, fallback.initialMoisture), 0, 1),
  };
}

export function createSurfaceMaterialAuthorState(
  presetId: SurfaceMaterialPresetId = DEFAULT_SURFACE_MATERIAL_PRESET_ID,
): SurfaceMaterialAuthorState {
  const preset = surfaceMaterialPreset(presetId);
  return {
    presetId: preset.id,
    overrides: {},
    initialFuelLoad: preset.coefficients.initialSolidFuel,
    initialMoisture: preset.coefficients.initialMoisture,
  };
}

function sanitizeSurfaceMaterialOverrides(
  value: unknown,
  presetId: SurfaceMaterialPresetId,
): SurfaceMaterialOverrides {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length > MAX_SURFACE_MATERIAL_OVERRIDE_INPUT_KEYS) return {};
  const sanitized = sanitizeSurfaceMaterialCoefficients(
    record as Partial<SurfaceMaterialCoefficients>,
    presetId,
  );
  const overrides: SurfaceMaterialOverrides = {};
  for (const key of SURFACE_MATERIAL_OVERRIDE_KEYS) {
    if (typeof record[key] === 'number' && Number.isFinite(record[key])) {
      overrides[key] = sanitized[key];
    }
  }
  return overrides;
}

const INERT_SOLID_AUTHOR_OVERRIDE_KEYS = [
  'ignitionThreshold',
  'pyrolysisRatePerSecond',
  'charYield',
  'solidHeatRelease',
] as const satisfies readonly SurfaceMaterialCoefficientOverrideKey[];

export function surfaceMaterialAllowsCombustibleSolid(
  presetId: SurfaceMaterialPresetId,
): boolean {
  return surfaceMaterialPreset(presetId).combustible;
}

export function applyInertSolidAuthorInvariant(
  state: SurfaceMaterialAuthorState,
): SurfaceMaterialAuthorState {
  if (surfaceMaterialAllowsCombustibleSolid(state.presetId)) return state;
  const overrides: SurfaceMaterialOverrides = { ...state.overrides };
  for (const key of INERT_SOLID_AUTHOR_OVERRIDE_KEYS) {
    delete overrides[key];
  }
  return {
    ...state,
    initialFuelLoad: 0,
    overrides,
  };
}

/**
 * Sanitize a full document value or a partial author patch. Changing preset
 * resets unspecified values to that preset; regular patches retain the
 * existing sanitized state supplied as fallback. Non-combustible author
 * state cannot carry solid fuel or solid-pyrolysis overrides.
 */
export function sanitizeSurfaceMaterialAuthorState(
  value: unknown,
  fallbackInput?: SurfaceMaterialAuthorState,
): SurfaceMaterialAuthorState {
  const fallback = fallbackInput
    ? sanitizeSurfaceMaterialAuthorState(fallbackInput)
    : createSurfaceMaterialAuthorState();
  const record = typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const presetId = isSurfaceMaterialPresetId(record.presetId)
    ? record.presetId
    : fallback.presetId;
  const base = presetId === fallback.presetId
    ? fallback
    : createSurfaceMaterialAuthorState(presetId);
  const overrides = Object.prototype.hasOwnProperty.call(record, 'overrides')
    ? sanitizeSurfaceMaterialOverrides(record.overrides, presetId)
    : { ...base.overrides };
  return applyInertSolidAuthorInvariant({
    presetId,
    overrides,
    initialFuelLoad: clamp(
      finiteOr(record.initialFuelLoad, base.initialFuelLoad),
      0,
      1,
    ),
    initialMoisture: clamp(
      finiteOr(record.initialMoisture, base.initialMoisture),
      0,
      1,
    ),
  });
}

export function resolveSurfaceMaterialCoefficients(
  authorState: SurfaceMaterialAuthorState,
): SurfaceMaterialCoefficients {
  const state = sanitizeSurfaceMaterialAuthorState(authorState);
  const preset = surfaceMaterialPreset(state.presetId);
  const resolved = sanitizeSurfaceMaterialCoefficients({
    ...preset.coefficients,
    ...state.overrides,
    initialSolidFuel: state.initialFuelLoad,
    initialMoisture: state.initialMoisture,
  }, state.presetId);
  if (preset.combustible) return resolved;
  return {
    ...resolved,
    initialSolidFuel: 0,
    pyrolysisRatePerSecond: 0,
    solidHeatRelease: 0,
    charYield: 0,
  };
}
