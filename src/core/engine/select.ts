import { FOYER_MODES, type FoyerMode } from '../foyer.ts';

/** Query wins; the development preference is deliberately outside scene v1. */
export type EngineId = 'tsl' | 'wasm' | 'approx';
export const ENGINE_PREFERENCE = 'flame-core:engine';

/** C52: recipes with combustible solids exist in TSL only (no WGSL port yet); C62 score, C66 first-person view, C68 spell arena. */
export const TSL_ONLY_PRESETS: ReadonlySet<string> = new Set(['cabane', 'festival', 'couloir', 'arene', 'tornade', 'chalumeau', 'explosion', 'jet']);

/** Typed refusal of a recipe the wasm engine does not run. */
export class EngineRecipeError extends Error {
  readonly preset: string;
  constructor(preset: string) {
    super(`Recette « ${preset} » non portée dans le moteur wasm : utiliser le moteur TSL.`);
    this.name = 'EngineRecipeError';
    this.preset = preset;
  }
}

/** The wasm engine calls this before any device or recipe work. */
export function assertWasmRecipe(preset: string): void {
  if (TSL_ONLY_PRESETS.has(preset)) throw new EngineRecipeError(preset);
}

export function selectEngine(search: string, development = false, preference?: () => string | null, preset?: string): EngineId {
  const wanted = requestedEngine(search, development, preference);
  // A TSL-only recipe falls back to TSL instead of failing at startup.
  if (wanted === 'wasm' && preset !== undefined && TSL_ONLY_PRESETS.has(preset)) {
    console.info(new EngineRecipeError(preset).message);
    return 'tsl';
  }
  return wanted;
}

/** C125: which light the fire casts on the scene (FlameCore.setFireLightModel). */
export type FireLightChoice = 'point' | 'field';

/**
 * C125: `?fireLight=point` asks for the CPU point light of before the light
 * field, `?fireLight=field` forces the field (also in Fluide); anything else,
 * or no parameter, leaves the choice to the render profile and the recipe.
 * Read once, when the engine is created; no interface, not saved in a scene.
 */
export function requestedFireLight(search: string): FireLightChoice | null {
  const query = new URLSearchParams(search).get('fireLight');
  return query === 'point' || query === 'field' ? query : null;
}

/** C126: forced state of the heat haze (FlameCore.setHeatHazeMode). */
export type HeatHazeChoice = 'off' | 'on';

/**
 * C126: `?heatHaze=off` draws no heat haze, `?heatHaze=on` forces it in the
 * profiles that have none (Fluide, Équilibré); anything else, or no parameter,
 * leaves the choice to the render profile and the recipe. Read once, when the
 * engine is created; no interface, not saved in a scene, dropped from shared links.
 */
export function requestedHeatHaze(search: string): HeatHazeChoice | null {
  const query = new URLSearchParams(search).get('heatHaze');
  return query === 'off' || query === 'on' ? query : null;
}

/** C127: forced source of the detail noise of the raymarch (FlameCore.setDetailNoise). */
export type DetailNoiseChoice = 'volume' | 'lattice';

/**
 * C127: `?detailNoise=volume` reads the detail noise in the 64³ volume in every
 * profile (the kernel of before this lot: rollback, A/B benches), `?detailNoise=lattice`
 * reads it in the lattices in every profile; anything else, or no parameter, leaves
 * the choice to the render profile. Read once, when the engine is created; no
 * interface, not saved in a scene.
 */
export function requestedDetailNoise(search: string): DetailNoiseChoice | null {
  const query = new URLSearchParams(search).get('detailNoise');
  return query === 'volume' || query === 'lattice' ? query : null;
}

/**
 * C167: `?detailFlow=on` carries the detail noise of the raymarch along the local
 * velocity (two-phase flowmap, render/detailFlow.ts) instead of the uniform rise;
 * `?detailFlow=off` or no parameter keeps the march of before. Read once, when the
 * engine is created; no interface, not saved in a scene.
 */
export function requestedDetailFlow(search: string): 'off' | 'on' | null {
  const query = new URLSearchParams(search).get('detailFlow');
  return query === 'off' || query === 'on' ? query : null;
}

/**
 * C178: `?fumee=on` sculpts the smoke (cold rim light, occluded ambient, torn edges,
 * render/smokeLook.ts); `?fumee=off` keeps the image of before; without it, the recipe decides
 * (Fumée and Explosion sculpt their smoke). Read once,
 * when the engine is created; not saved in a scene.
 */
export function requestedSmokeLook(search: string): 'off' | 'on' | null {
  const query = new URLSearchParams(search).get('fumee');
  return query === 'off' || query === 'on' ? query : null;
}

/**
 * C188: `?nappes=on` draws the fire as thin luminous sheets (render/flameSheets.ts); `?nappes=off`
 * keeps the image of before; without it, the recipe decides (only the logs that burn out).
 * Read once, when the engine is created; not saved in a scene.
 */
export function requestedFlameSheets(search: string): 'off' | 'on' | null {
  const query = new URLSearchParams(search).get('nappes');
  return query === 'off' || query === 'on' ? query : null;
}

/**
 * C244: `?objectif=off` draws the studio without its lens (core/lens.ts): everything sharp, no grain, one exposure.
 * Without it the studio films through the lens. Read once, when the engine is created; the button changes it.
 */
export function requestedLens(search: string): 'off' | 'on' {
  return new URLSearchParams(search).get('objectif') === 'off' ? 'off' : 'on';
}

/**
 * `?hdr=on` asks for the HDR canvas on any screen, `?hdr=off` keeps the SDR one; without it, the screen decides
 * (render/hdrOutput.ts). Read once, when the engine is created; not saved in a scene.
 */
export function requestedHdr(search: string): 'off' | 'on' | null {
  const query = new URLSearchParams(search).get('hdr');
  return query === 'off' || query === 'on' ? query : null;
}

/**
 * C170.3: `?jet=bec|arrosoir` chooses how the water travels to the aim: the
 * spout kept after the A/B (default) or `arrosoir`, rollback to the vertical pour.
 * Read once, when the engine is created; no interface, not saved in a scene.
 */
export function requestedWaterJet(search: string): 'bec' | 'arrosoir' | null {
  const query = new URLSearchParams(search).get('jet');
  return query === 'bec' || query === 'arrosoir' ? query : null;
}

/**
 * C171.1: `?foyer=temoin|temoin-froid` replaces Bois by a development variant
 * (foyer.ts). Read once, when the engine is created; not saved in a scene.
 */
export function requestedFoyer(search: string): FoyerMode | null {
  const query = new URLSearchParams(search).get('foyer');
  return FOYER_MODES.find((mode) => mode === query) ?? null;
}

/**
 * C187: `?bois=c171` draws the logs that burn on their own wood as before this lot
 * (no coal bed, no stones); `?bois=c187` or no parameter keeps the new look.
 * Read once, when the engine is created; no interface, not saved in a scene.
 */
export function requestedWoodLook(search: string): 'c171' | 'c187' | null {
  const query = new URLSearchParams(search).get('bois');
  return query === 'c171' || query === 'c187' ? query : null;
}

/**
 * F01 trial: `?papier=on` lets the studio throw a sheet of paper in the Bois fire.
 * No parameter: nothing is created. Read once, not saved in a scene.
 */
export function requestedPaper(search: string): 'on' | null {
  return new URLSearchParams(search).get('papier') === 'on' ? 'on' : null;
}

function requestedEngine(search: string, development: boolean, preference?: () => string | null): EngineId {
  const query = new URLSearchParams(search).get('engine');
  if (query !== null) {
    if (query === 'wasm') return 'wasm';
    if (query === 'approx') return 'approx';
    return 'tsl';
  }
  if (development) {
    try {
      const saved = preference?.();
      if (saved === 'wasm') return 'wasm';
      if (saved === 'approx') return 'approx';
    } catch { /* Private storage: TSL default. */ }
  }
  return 'tsl';
}
