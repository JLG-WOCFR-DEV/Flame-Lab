import type { VolumeControls } from '../types';

export const VOLUME_FLOOR_Y = 0.8;

export const VOLUME_DOMAIN_LIMITS = {
  width: { min: 6, max: 32 },
  height: { min: 6, max: 32 },
  depth: { min: 8, max: 48 },
  centerX: { min: -12, max: 12 },
  centerZ: { min: -18, max: 18 },
  bottomOffset: { min: 0, max: 8 },
} as const;

export type VolumeDomainFields = Pick<
  VolumeControls,
  | 'domainWidth'
  | 'domainHeight'
  | 'domainDepth'
  | 'domainCenterX'
  | 'domainCenterZ'
  | 'domainBottomOffset'
  | 'showDomainBounds'
>;

export interface SanitizedVolumeDomain {
  width: number;
  height: number;
  depth: number;
  centerX: number;
  centerY: number;
  centerZ: number;
  bottomY: number;
  bottomOffset: number;
  diagonal: number;
}

export interface VolumeDomainPresetDefinition {
  label: string;
  description: string;
  values: VolumeDomainFields;
}

function clampFinite(value: number, minimum: number, maximum: number, fallback: number): number {
  const finite = Number.isFinite(value) ? value : fallback;
  return Math.min(maximum, Math.max(minimum, finite));
}

export const VOLUME_DOMAIN_PRESETS = {
  compact: {
    label: 'Compact',
    description: 'Petit foyer et GPU modestes.',
    values: {
      domainWidth: 8,
      domainHeight: 8,
      domainDepth: 14,
      domainCenterX: 0,
      domainCenterZ: 0,
      domainBottomOffset: 0,
      showDomainBounds: true,
    },
  },
  standard: {
    label: 'Standard',
    description: 'Parité historique de la scène Three.js.',
    values: {
      domainWidth: 12,
      domainHeight: 12,
      domainDepth: 24,
      domainCenterX: 0,
      domainCenterZ: 0,
      domainBottomOffset: 0,
      showDomainBounds: true,
    },
  },
  wide: {
    label: 'Large',
    description: 'Propagation latérale et plusieurs sources futures.',
    values: {
      domainWidth: 20,
      domainHeight: 10,
      domainDepth: 20,
      domainCenterX: 0,
      domainCenterZ: 0,
      domainBottomOffset: 0,
      showDomainBounds: true,
    },
  },
  tall: {
    label: 'Haut',
    description: 'Panaches verticaux longs.',
    values: {
      domainWidth: 10,
      domainHeight: 20,
      domainDepth: 12,
      domainCenterX: 0,
      domainCenterZ: 0,
      domainBottomOffset: 0,
      showDomainBounds: true,
    },
  },
} as const satisfies Record<string, VolumeDomainPresetDefinition>;

export function sanitizeVolumeDomain(
  controls: Pick<
    VolumeControls,
    | 'domainWidth'
    | 'domainHeight'
    | 'domainDepth'
    | 'domainCenterX'
    | 'domainCenterZ'
    | 'domainBottomOffset'
  >,
): SanitizedVolumeDomain {
  const standard = VOLUME_DOMAIN_PRESETS.standard.values;
  const width = clampFinite(
    controls.domainWidth,
    VOLUME_DOMAIN_LIMITS.width.min,
    VOLUME_DOMAIN_LIMITS.width.max,
    standard.domainWidth,
  );
  const height = clampFinite(
    controls.domainHeight,
    VOLUME_DOMAIN_LIMITS.height.min,
    VOLUME_DOMAIN_LIMITS.height.max,
    standard.domainHeight,
  );
  const depth = clampFinite(
    controls.domainDepth,
    VOLUME_DOMAIN_LIMITS.depth.min,
    VOLUME_DOMAIN_LIMITS.depth.max,
    standard.domainDepth,
  );
  const centerX = clampFinite(
    controls.domainCenterX,
    VOLUME_DOMAIN_LIMITS.centerX.min,
    VOLUME_DOMAIN_LIMITS.centerX.max,
    standard.domainCenterX,
  );
  const centerZ = clampFinite(
    controls.domainCenterZ,
    VOLUME_DOMAIN_LIMITS.centerZ.min,
    VOLUME_DOMAIN_LIMITS.centerZ.max,
    standard.domainCenterZ,
  );
  const bottomOffset = clampFinite(
    controls.domainBottomOffset,
    VOLUME_DOMAIN_LIMITS.bottomOffset.min,
    VOLUME_DOMAIN_LIMITS.bottomOffset.max,
    standard.domainBottomOffset,
  );
  const bottomY = VOLUME_FLOOR_Y + bottomOffset;
  const centerY = bottomY + height * 0.5;

  return {
    width,
    height,
    depth,
    centerX,
    centerY,
    centerZ,
    bottomY,
    bottomOffset,
    diagonal: Math.hypot(width, height, depth),
  };
}

export function fitVolumeDomainToEmitterBounds(
  boundsSize: readonly [number, number, number],
  boundsCenter: readonly [number, number, number] = [0, 0, 0],
): VolumeDomainFields {
  const width = clampFinite(
    Math.max(8, boundsSize[0] + 4),
    VOLUME_DOMAIN_LIMITS.width.min,
    VOLUME_DOMAIN_LIMITS.width.max,
    12,
  );
  const height = clampFinite(
    Math.max(10, boundsSize[1] + 10),
    VOLUME_DOMAIN_LIMITS.height.min,
    VOLUME_DOMAIN_LIMITS.height.max,
    12,
  );
  const depth = clampFinite(
    Math.max(10, boundsSize[2] + 6),
    VOLUME_DOMAIN_LIMITS.depth.min,
    VOLUME_DOMAIN_LIMITS.depth.max,
    24,
  );

  const centerX = clampFinite(
    boundsCenter[0],
    VOLUME_DOMAIN_LIMITS.centerX.min,
    VOLUME_DOMAIN_LIMITS.centerX.max,
    0,
  );
  const centerZ = clampFinite(
    boundsCenter[2],
    VOLUME_DOMAIN_LIMITS.centerZ.min,
    VOLUME_DOMAIN_LIMITS.centerZ.max,
    0,
  );
  const emitterMinimumY = Number.isFinite(boundsCenter[1])
    ? boundsCenter[1] - Math.max(0, boundsSize[1]) * 0.5
    : VOLUME_FLOOR_Y;
  const bottomOffset = clampFinite(
    emitterMinimumY - VOLUME_FLOOR_Y - 0.5,
    VOLUME_DOMAIN_LIMITS.bottomOffset.min,
    VOLUME_DOMAIN_LIMITS.bottomOffset.max,
    0,
  );

  return {
    domainWidth: Math.round(width * 10) / 10,
    domainHeight: Math.round(height * 10) / 10,
    domainDepth: Math.round(depth * 10) / 10,
    domainCenterX: Math.round(centerX * 10) / 10,
    domainCenterZ: Math.round(centerZ * 10) / 10,
    domainBottomOffset: Math.round(bottomOffset * 10) / 10,
    showDomainBounds: true,
  };
}
