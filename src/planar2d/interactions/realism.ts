export type VolumeRealismModelId =
  | 'visual-vfx-v1'
  | 'surface-causal-v1'
  | 'reactive-volume-v1';

export type VolumeRealismCost = 'light' | 'recommended' | 'gpu-plus';

export type VolumeRealismCapability =
  | 'source-vfx'
  | 'visual-ignition'
  | 'visual-water'
  | 'visual-fuel'
  | 'surface-heating'
  | 'surface-pyrolysis'
  | 'surface-water'
  | 'surface-fuel-film'
  | 'surface-propagation'
  | 'gas-reaction'
  | 'reactive-water';

export type VolumeRealismFallbackReason =
  | 'surface-model-unavailable'
  | 'reactive-model-unavailable'
  | 'reactive-prerequisite-unavailable';

export interface VolumeRealismOption {
  id: VolumeRealismModelId;
  label: string;
  compactLabel: string;
  description: string;
  cost: VolumeRealismCost;
  costLabel: string;
  capabilities: readonly VolumeRealismCapability[];
}

export interface VolumeRealismAvailability {
  surfaceMaterial: boolean;
  reactiveVolume: boolean;
}

export interface VolumeRealismResolution {
  requested: VolumeRealismModelId;
  active: VolumeRealismModelId;
  fallbackReason: VolumeRealismFallbackReason | null;
  requestedCapabilities: readonly VolumeRealismCapability[];
  activeCapabilities: readonly VolumeRealismCapability[];
  unavailableCapabilities: readonly VolumeRealismCapability[];
  changeCost: 'uniform' | 'resource-reset';
}

const VISUAL_CAPABILITIES = [
  'source-vfx',
  'visual-ignition',
  'visual-water',
  'visual-fuel',
] as const satisfies readonly VolumeRealismCapability[];

const SURFACE_CAPABILITIES = [
  ...VISUAL_CAPABILITIES,
  'surface-heating',
  'surface-pyrolysis',
  'surface-water',
  'surface-fuel-film',
  'surface-propagation',
] as const satisfies readonly VolumeRealismCapability[];

const REACTIVE_CAPABILITIES = [
  ...SURFACE_CAPABILITIES,
  'gas-reaction',
  'reactive-water',
] as const satisfies readonly VolumeRealismCapability[];

export const VOLUME_REALISM_OPTIONS: readonly VolumeRealismOption[] = [
  {
    id: 'visual-vfx-v1',
    label: 'Visuel',
    compactLabel: 'Visuel',
    description: 'Interactions VFX et refroidissement visuel, sans extinction physique.',
    cost: 'light',
    costLabel: 'Léger',
    capabilities: VISUAL_CAPABILITIES,
  },
  {
    id: 'surface-causal-v1',
    label: 'Matériau',
    compactLabel: 'Matériau',
    description: 'Chauffe, humidité, pyrolyse, film combustible et carbonisation de surface.',
    cost: 'recommended',
    costLabel: 'Recommandé',
    capabilities: SURFACE_CAPABILITIES,
  },
  {
    id: 'reactive-volume-v1',
    label: 'Réactif',
    compactLabel: 'Réactif',
    description: 'Réaction globale fuel/O₂, vapeur et extinction causale sur les cas validés.',
    cost: 'gpu-plus',
    costLabel: 'Labo · GPU+',
    capabilities: REACTIVE_CAPABILITIES,
  },
] as const;

export const DEFAULT_VOLUME_REALISM: VolumeRealismModelId = 'visual-vfx-v1';

/**
 * Runtime availability for the current 0.6.6 engine. This is intentionally
 * separate from the requested scene value: unavailable tiers remain visible
 * and resolve to an explicit fallback instead of enabling placeholder physics.
 */
export const CURRENT_VOLUME_REALISM_AVAILABILITY: VolumeRealismAvailability = {
  surfaceMaterial: false,
  reactiveVolume: false,
};

const OPTION_BY_ID = new Map(
  VOLUME_REALISM_OPTIONS.map((option) => [option.id, option] as const),
);

export function isVolumeRealismModelId(value: unknown): value is VolumeRealismModelId {
  return typeof value === 'string' && OPTION_BY_ID.has(value as VolumeRealismModelId);
}

export function sanitizeVolumeRealismModelId(
  value: unknown,
  fallback: VolumeRealismModelId = DEFAULT_VOLUME_REALISM,
): VolumeRealismModelId {
  return isVolumeRealismModelId(value) ? value : fallback;
}

export function volumeRealismOption(id: VolumeRealismModelId): VolumeRealismOption {
  return OPTION_BY_ID.get(id) ?? VOLUME_REALISM_OPTIONS[0];
}

export function resolveVolumeRealism(
  requestedInput: unknown,
  availability: VolumeRealismAvailability = CURRENT_VOLUME_REALISM_AVAILABILITY,
): VolumeRealismResolution {
  const requested = sanitizeVolumeRealismModelId(requestedInput);
  let active: VolumeRealismModelId = requested;
  let fallbackReason: VolumeRealismFallbackReason | null = null;

  if (requested === 'surface-causal-v1' && !availability.surfaceMaterial) {
    active = DEFAULT_VOLUME_REALISM;
    fallbackReason = 'surface-model-unavailable';
  }

  if (requested === 'reactive-volume-v1') {
    if (!availability.surfaceMaterial) {
      active = DEFAULT_VOLUME_REALISM;
      fallbackReason = availability.reactiveVolume
        ? 'reactive-prerequisite-unavailable'
        : 'reactive-model-unavailable';
    } else if (!availability.reactiveVolume) {
      active = 'surface-causal-v1';
      fallbackReason = 'reactive-model-unavailable';
    }
  }

  const requestedCapabilities = volumeRealismOption(requested).capabilities;
  const activeCapabilities = volumeRealismOption(active).capabilities;
  const activeSet = new Set(activeCapabilities);
  const unavailableCapabilities = requestedCapabilities.filter(
    (capability) => !activeSet.has(capability),
  );

  return {
    requested,
    active,
    fallbackReason,
    requestedCapabilities,
    activeCapabilities,
    unavailableCapabilities,
    changeCost: requested === DEFAULT_VOLUME_REALISM ? 'uniform' : 'resource-reset',
  };
}

export function volumeRealismFallbackMessage(
  resolution: Pick<VolumeRealismResolution, 'requested' | 'active' | 'fallbackReason'>,
): string | null {
  if (!resolution.fallbackReason || resolution.requested === resolution.active) return null;
  const requested = volumeRealismOption(resolution.requested).label;
  const active = volumeRealismOption(resolution.active).label;
  if (resolution.fallbackReason === 'reactive-prerequisite-unavailable') {
    return `Demandé ${requested} · actif ${active} : le modèle Matériau requis est indisponible.`;
  }
  return `Demandé ${requested} · actif ${active} : ce moteur est encore indisponible.`;
}
