import type { VolumeControls } from '../types.ts';

/** Display contrast reviewed for new recipes; serialized defaults stay neutral. */
export const NEW_RECIPE_COLOR_RESPONSE = {
  toneMapper: 'agx', toneLut: 1, bloomStrength: .05, bloomThreshold: .6,
} as const;

/** Artistic colour and brightness. Source intensity and quality stay authored. */
export const FLAME_COLOR_PRESETS = [
  { id: 'candle', label: 'Bougie', patch: { ...NEW_RECIPE_COLOR_RESPONSE, embers: 0, flickerAmount: 1, fireColorMode: 'blackbody', blackbodyTemperatureK: 2400,
    emissionGamma: 2.6, flameBlueStrength: 1, sootStrength: .1, fireHue: 0, saturation: 1 } },
  { id: 'wood', label: 'Feu de bois', patch: { embers: .6, flickerAmount: 1, fireColorMode: 'blackbody', blackbodyTemperatureK: 4500,
    emissionGamma: 2.4, flameBlueStrength: 0, sootStrength: .5, fireHue: 0, saturation: 1,
    glowSpread: 4.2, volumeEmissionGain: 4, toneMapper: 'agx', toneLut: 1, exposure: 1.05,
    bloom: true, bloomStrength: .05, bloomThreshold: .6 } },
  { id: 'hydrocarbon', label: 'Hydrocarbure', patch: { ...NEW_RECIPE_COLOR_RESPONSE, embers: 0, flickerAmount: 1, fireColorMode: 'blackbody', blackbodyTemperatureK: 2200,
    emissionGamma: 2, flameBlueStrength: 0, sootStrength: 1, fireHue: 0, saturation: 1 } },
] as const satisfies readonly { id: string; label: string; patch: Partial<VolumeControls> }[];

export const WOOD_COLOR_LOOK = FLAME_COLOR_PRESETS[1].patch;
/** Reviewed on the finite wood recipes; source dose and intensity stay authored. */
export const WOOD_FIRE_SCENE_LOOK = { ...WOOD_COLOR_LOOK, glowSpread: 5, volumeEmissionGain: 8 } as const;
export const TORCH_COLOR_LOOK = { ...WOOD_COLOR_LOOK, embers: .2, flameBlueStrength: .3, sootStrength: .2 } as const;
