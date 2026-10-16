import type { VolumeControls } from '../types.ts';

/** Artistic colour only. Selecting a colour never resets the user's intensity. */
export const FLAME_COLOR_PRESETS = [
  { id: 'candle', label: 'Bougie', patch: { embers: 0, flickerAmount: 1, fireColorMode: 'blackbody', blackbodyTemperatureK: 2400,
    emissionGamma: 2.6, flameBlueStrength: 1, sootStrength: .1, fireHue: 0, saturation: 1 } },
  { id: 'wood', label: 'Feu de bois', patch: { embers: .6, flickerAmount: 1, fireColorMode: 'blackbody', blackbodyTemperatureK: 2600,
    emissionGamma: 2.4, flameBlueStrength: 0, sootStrength: .5, fireHue: 0, saturation: 1 } },
  { id: 'hydrocarbon', label: 'Hydrocarbure', patch: { embers: 0, flickerAmount: 1, fireColorMode: 'blackbody', blackbodyTemperatureK: 2200,
    emissionGamma: 2, flameBlueStrength: 0, sootStrength: 1, fireHue: 0, saturation: 1 } },
] as const satisfies readonly { id: string; label: string; patch: Partial<VolumeControls> }[];

export const WOOD_COLOR_LOOK = FLAME_COLOR_PRESETS[1].patch;
export const TORCH_COLOR_LOOK = { ...WOOD_COLOR_LOOK, embers: .2, flameBlueStrength: .3, sootStrength: .2 } as const;
