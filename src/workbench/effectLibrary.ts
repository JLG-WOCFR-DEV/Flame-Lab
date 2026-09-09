/**
 * Création starting points — named looks on top of existing VolumeControls.
 * Card stills are scripted WebGPU captures (`effect-library-preview-v1`), with
 * CSS radials as fallback. Never a per-frame GPU readback. Not Blast / not a
 * new solver. Clicking a card is applyPreset + optional ground flame if empty.
 */

import type { VolumeControls } from '../types.ts';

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
  method: 'effect-library-preview-v1',
  quality: 'safe',
  simulatedSeconds: 2,
  smokeSimulatedSeconds: 8,
  width: 192,
  height: 108,
  mimeType: 'image/webp',
} as const;

export function effectLibraryPreviewSrc(id: string): string {
  return `/effect-library/${id}.webp`;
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

export const EFFECT_LIBRARY: readonly EffectLibraryEntry[] = [
  {
    id: 'torche',
    label: 'Torche',
    category: 'fire',
    hint: 'Jet chaud, panache court',
    preview: { core: '#ffe7a8', mid: '#e85a10', edge: '#3a0c04' },
    spawn: 'ground-flame',
    base: 'torche',
  },
  {
    id: 'brasier',
    label: 'Brasier',
    category: 'fire',
    hint: 'Plus de chaleur et de bloom',
    preview: { core: '#fff4de', mid: '#ff6a1a', edge: '#4a0800' },
    spawn: 'ground-flame',
    base: 'torche',
    patch: {
      temperature: 12.4,
      fireIntensity: 48,
      glowSpread: 4.4,
      bloomStrength: 0.09,
      exposure: 1.42,
      fireColorMode: 'blackbody',
      blackbodyTemperatureK: 2100,
    },
  },
  {
    id: 'foyer',
    label: 'Foyer',
    category: 'fire',
    hint: 'Départ équilibré, flamme au sol',
    preview: { core: '#ffd27a', mid: '#c44a12', edge: '#2a1208' },
    spawn: 'ground-flame',
    base: 'default',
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
      temperature: 3.4,
      fireIntensity: 9,
      fireLifespan: 0.55,
      smokeDensity: 13.5,
      smokeLifespan: 6.5,
      buoyancy: 3.2,
      bloom: true,
      bloomStrength: 0.035,
      pointLightIntensity: 1.4,
    },
  },
  {
    id: 'fumee-froide',
    label: 'Fumée froide',
    category: 'smoke',
    hint: 'Suie dense, presque sans feu',
    preview: { core: '#d8dce4', mid: '#6a7380', edge: '#12141a' },
    spawn: 'ground-flame',
    base: 'fumee',
  },
  {
    id: 'panache',
    label: 'Panache',
    category: 'smoke',
    hint: 'Colonne haute, durée longue',
    preview: { core: '#f2f0ea', mid: '#8b8680', edge: '#1a1816' },
    spawn: 'ground-flame',
    base: 'fumee',
    patch: {
      smokeDensity: 18.4,
      smokeLifespan: 12,
      buoyancy: 4.4,
      turbulence: 2.6,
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
  return { ...bases[entry.base], ...entry.patch };
}
