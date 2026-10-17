/**
 * Création starting points — named looks on top of existing VolumeControls.
 * Card stills are scripted WebGPU captures (`effect-library-preview-v2`), with
 * CSS radials as fallback. Never a per-frame GPU readback. Not Blast / not a
 * new solver. Clicking a card loads its complete scene with its own source.
 */

import type { VolumeControls } from '../types.ts';
import { EFFECT_RECIPE_FRAMING } from './effectRecipeFraming.ts';
import { CANDLE_RECIPE } from './candleRecipe.ts';
import { NEW_RECIPE_COLOR_RESPONSE, WOOD_COLOR_LOOK, WOOD_FIRE_SCENE_LOOK } from './flameColorPresets.ts';

export type EffectLibraryCategory = 'fire' | 'smoke';
export type EffectLibraryFilter = 'all' | EffectLibraryCategory;
export type EffectLibrarySpawn = 'none' | 'ground-flame';
export type EffectLibraryBase = 'default' | 'torche' | 'fumee';

export interface EffectLibraryPreview {
  core: string;
  mid: string;
  edge: string;
}

/** Scripted WebGPU canvas stills. CSS radial remains the loading/error fallback. */
export const EFFECT_LIBRARY_PREVIEW_CAPTURE = {
  method: 'effect-library-preview-v2',
  quality: 'safe',
  width: 640,
  height: 640,
  tileSize: 256,
  columns: 8,
  frameCount: 48,
  fps: 16,
  mimeType: 'image/webp',
} as const;

export function effectLibraryPreviewSrc(id: string): string {
  return `/effect-library/${id}.webp`;
}

export function effectLibraryAtlasSrc(id: string): string {
  return `/effect-library/${id}-atlas.webp`;
}

export interface EffectLibraryEntry {
  id: string;
  label: string;
  category: EffectLibraryCategory;
  hint: string;
  preview: EffectLibraryPreview;
  spawn: EffectLibrarySpawn;
  base: EffectLibraryBase;
  patch?: Partial<VolumeControls>;
}

export const EFFECT_LIBRARY_FILTERS: readonly { id: EffectLibraryFilter; label: string }[] = [
  { id: 'all', label: 'Tous' },
  { id: 'fire', label: 'Feu' },
  { id: 'smoke', label: 'Fumée' },
];

/** Reviewed at held 3/6s fields. Keep source dose separate from visual brightness. */
const LIBRARY_WARM_RAMP: Partial<VolumeControls> = {
  ...WOOD_COLOR_LOOK, fireColorMode: 'ramp', fireStartColor: '#fff6b8',
  fireMidColor: '#fff0b6', fireEndColor: '#ff941f',
  fireIntensity: 60, glowSpread: 5, emissionGamma: 1.6, volumeEmissionGain: 32,
  denoise: true, denoiseMode: 'bilateral', denoiseStrength: .1,
};

export const EFFECT_LIBRARY: readonly EffectLibraryEntry[] = [
  CANDLE_RECIPE,
  {
    id: 'torche',
    label: 'Torche',
    category: 'fire',
    hint: 'Flamme verticale et nerveuse',
    preview: { core: '#ffe7a8', mid: '#e85a10', edge: '#3a0c04' },
    spawn: 'ground-flame',
    base: 'torche',
    patch: { surfaceEmissionRate: 1.35, fireLifespan: 1.8, smokeDensity: 6.5,
      ...LIBRARY_WARM_RAMP, embers: .2, flameBlueStrength: .3, sootStrength: .2 },
  },
  {
    id: 'brasier',
    label: 'Brasier',
    category: 'fire',
    hint: 'Feu dense, intense et turbulent',
    preview: { core: '#fff4de', mid: '#ff6a1a', edge: '#4a0800' },
    spawn: 'ground-flame',
    base: 'torche',
    patch: {
      temperature: 12,
      surfaceEmissionRate: 1.6,
      fireLifespan: 1.1,
      buoyancy: 3.2,
      turbulence: 7.5,
      turbulenceFrequency: 3.5,
      ...LIBRARY_WARM_RAMP, emissionGamma: 1.8, volumeEmissionGain: 16,
    },
  },
  {
    id: 'foyer',
    label: 'Foyer',
    category: 'fire',
    hint: 'Feu compact, ancré au sol',
    preview: { core: '#ffd27a', mid: '#c44a12', edge: '#2a1208' },
    spawn: 'ground-flame',
    base: 'default',
    patch: { surfaceEmissionRate: 1.35, fireLifespan: 1.15, buoyancy: 5.5, windStrength: 1.5,
      ...WOOD_FIRE_SCENE_LOOK, fireIntensity: 24, keyLightIntensity: 65, teapotEmissive: 0 },
  },
  {
    id: 'braise',
    label: 'Braise',
    category: 'fire',
    hint: 'Peu de flamme, lueur basse',
    preview: { core: '#ffb070', mid: '#8a1c08', edge: '#140804' },
    spawn: 'ground-flame',
    base: 'default',
    patch: {
      ...NEW_RECIPE_COLOR_RESPONSE,
      temperature: 3.4,
      surfaceEmissionRate: 0.8,
      fireIntensity: 14,
      fireColorMode: 'blackbody',
      blackbodyTemperatureK: 3800,
      exposure: 1.35,
      fireLifespan: 0.55,
      smokeDensity: 5.5,
      smokeLifespan: 3.5,
      buoyancy: 2,
      windStrength: 0,
      turbulence: 2,
      turbulenceFrequency: 6.8,
      domainWidth: 5,
      domainHeight: 5,
      domainDepth: 5,
      bloom: false,
      bloomStrength: 0.035,
      pointLightIntensity: 1.4,
    },
  },
  {
    id: 'fumee-froide',
    label: 'Fumée froide',
    category: 'smoke',
    hint: 'Nappe sombre, collée au sol',
    preview: { core: '#d8dce4', mid: '#6a7380', edge: '#12141a' },
    spawn: 'ground-flame',
    base: 'fumee',
    patch: {
      ...NEW_RECIPE_COLOR_RESPONSE, bloom: false,
      surfaceEmissionRate: 1.85,
      temperature: 0.22,
      fireLifespan: 0.25,
      fireIntensity: 0,
      smokeDensity: 20,
      smokeLifespan: 18,
      smokeWeight: 0.46,
      buoyancy: 0.45,
      turbulence: 3.2,
      turbulenceFrequency: 4.6,
      windStrength: 3.4,
      velocityDamping: 0.42,
      shadowAmbient: 0.2,
      shadowAbsorption: 4.8,
      powderStrength: 0.12,
      exposure: 0.78,
      saturation: 0.62,
      showDomainBounds: false,
      showFloorGrid: false,
      showWorldAxes: false,
      domainWidth: 22,
      domainHeight: 8,
      domainDepth: 16,
    },
  },
  {
    id: 'panache',
    label: 'Panache',
    category: 'smoke',
    hint: 'Colonne étroite et haute',
    preview: { core: '#f2f0ea', mid: '#8b8680', edge: '#1a1816' },
    spawn: 'ground-flame',
    base: 'fumee',
    patch: {
      ...NEW_RECIPE_COLOR_RESPONSE, bloom: false,
      sootStrength: .8,
      smokeDensity: 19,
      surfaceEmissionRate: 2.5,
      smokeLifespan: 22,
      buoyancy: 6,
      temperature: 6,
      fireLifespan: 0.28,
      fireIntensity: 0,
      smokeWeight: 0,
      turbulence: 0.25,
      turbulenceFrequency: 1.5,
      windStrength: 0,
      velocityDamping: 0.45,
      shadowAmbient: 0.42,
      shadowAbsorption: 1.15,
      powderStrength: 0.8,
      exposure: 1.4,
      saturation: 0.7,
      showDomainBounds: false,
      showFloorGrid: false,
      showWorldAxes: false,
      domainWidth: 10,
      domainHeight: 16,
      domainDepth: 10,
    },
  },
];

export function isEffectLibraryFilter(value: unknown): value is EffectLibraryFilter {
  return value === 'all' || value === 'fire' || value === 'smoke';
}

export function filterEffectLibrary(
  entries: readonly EffectLibraryEntry[],
  filter: EffectLibraryFilter,
  query = '',
): EffectLibraryEntry[] {
  const needle = query.trim().toLocaleLowerCase('fr-FR');
  return entries.filter((entry) => {
    if (filter !== 'all' && entry.category !== filter) return false;
    if (!needle) return true;
    return [entry.id, entry.label, entry.hint, entry.category]
      .join(' ')
      .toLocaleLowerCase('fr-FR')
      .includes(needle);
  });
}

export function effectLibraryPreviewStyle(preview: EffectLibraryPreview): string {
  return [
    'radial-gradient(120% 90% at 50% 108%,',
    `${preview.core} 0%,`,
    `${preview.mid} 36%,`,
    `${preview.edge} 68%,`,
    '#070709 100%)',
  ].join(' ');
}

export function resolveEffectLibraryControls(
  entry: EffectLibraryEntry,
  bases: Record<EffectLibraryBase, VolumeControls>,
): VolumeControls {
  // Runtime addition; posters keep their attested pre-embers capture until lot 3.3.
  const embers = entry.id === 'torche' ? .2 : entry.id === 'foyer' || entry.id === 'brasier' ? .6 : 0;
  return { ...bases[entry.base], ...entry.patch, ...EFFECT_RECIPE_FRAMING[entry.id]?.controls,
    showDomainBounds: false, studioScale: entry.id === 'panache' ? 4 : 2, isolateVolumeBackground: true,
    flickerAmount: entry.patch?.flickerAmount ?? (entry.category === 'fire' ? 1 : 0), pointLightIntensity: entry.category === 'fire' ? 8 : 0,
    embers: entry.patch?.embers ?? embers };
}
