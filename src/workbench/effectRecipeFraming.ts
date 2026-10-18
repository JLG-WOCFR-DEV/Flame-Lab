import type { VolumeControls } from '../types.ts';

/** New library selections only. Saved scenes keep their authored controls. */
export const EFFECT_RECIPE_FRAMING: Record<string, { reference?: 'wood' | 'torch' | 'candle'; referenceSize?: number; controls: Partial<VolumeControls> }> = {
  bougie: { reference: 'candle', controls: {} },
  torche: { reference: 'torch', controls: { domainWidth: 6, domainHeight: 6, domainDepth: 8,
    buoyancy: 2.8, fireLifespan: .85, windStrength: .6, turbulence: 2.2, showEmitterMeshes: true } },
  brasier: { reference: 'wood', controls: { domainWidth: 8, domainHeight: 6, domainDepth: 10,
    buoyancy: 4.3, fireLifespan: .85, showEmitterMeshes: true, windStrength: 0 } },
  foyer: { reference: 'wood', referenceSize: 2.4, controls: { domainWidth: 8, domainHeight: 6, domainDepth: 10,
    temperature: 12, smokeDensity: 8, surfaceEmissionRate: 1.8,
    buoyancy: 3.3, fireLifespan: .7, turbulence: 4, showEmitterMeshes: true, windStrength: 0 } },
  braise: { controls: { domainWidth: 6, domainHeight: 6, domainDepth: 8, buoyancy: 2.2, fireLifespan: .75 } },
  'fumee-froide': { controls: {} },
  panache: { controls: { buoyancy: 2.3, smokeLifespan: 6 } },
};
