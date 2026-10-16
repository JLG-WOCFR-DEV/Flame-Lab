import type { EffectLibraryEntry } from './effectLibrary';

/** Proposed wick scene. Library adoption waits for native reference review. */
export const CANDLE_RECIPE: EffectLibraryEntry = {
  id: 'bougie', label: 'Bougie', category: 'fire', base: 'default', spawn: 'ground-flame',
  hint: 'Petite flamme VFX sur une mèche',
  preview: { core: '#fff2c8', mid: '#f0a340', edge: '#142950' },
  patch: { miniatureDomain: true, domainWidth: 2, domainHeight: 3, domainDepth: 2.5, buoyancy: .7,
    volumeEmissionGain: 32, studioAmbient: .05,
    turbulence: .3, turbulenceFrequency: 3, windStrength: 0, velocityDamping: .7,
    temperature: 12, smokeDensity: .8, surfaceEmissionRate: 2, surfaceSampleCount: 512,
    surfaceJitter: .01, surfaceNormalOffset: .025, fireLifespan: .8, smokeLifespan: 2,
    fireIntensity: 60, glowSpread: 5, fireColorMode: 'ramp', blackbodyTemperatureK: 4500,
    fireStartColor: '#fff6b8', fireMidColor: '#fff0b6', fireEndColor: '#ff941f', fireHue: 0,
    emissionGamma: 2.6, flameBlueStrength: 1, flameDetail: .25, sootStrength: .2,
    embers: 0, flickerAmount: .6, toneMapper: 'agx', bloom: false, exposure: 1.2,
    keyLightIntensity: .3, showEmitterMeshes: true },
};
