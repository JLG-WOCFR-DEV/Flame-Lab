/**
 * Opt-in volume shadow casting, independent of the quality profile.
 * 'auto' keeps Safe/Balanced off and Cinéma on. Not a shadow-step budget.
 */

import type { VolumeControls } from '../types';

export type VolumeShadowsMode = VolumeControls['volumeShadows'];

export function sanitizeVolumeShadowsMode(value: unknown): VolumeShadowsMode {
  return value === 'off' || value === 'on' ? value : 'auto';
}

export function resolveVolumeShadowsEnabled(
  mode: VolumeShadowsMode | undefined,
  profileShadowsEnabled: boolean,
): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return profileShadowsEnabled;
}
