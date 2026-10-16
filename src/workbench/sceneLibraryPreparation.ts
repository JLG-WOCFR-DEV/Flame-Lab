import type { VolumeFloorFilmSource } from '../types.ts';
import { sanitizeFloorFilmSource } from '../interactions/floorFilmSource.ts';
import type { SceneLibraryEntry } from './sceneLibrary.ts';

/** Existing serialized author intent; a draft is applied only by explicit cold preparation. */
export interface SceneLibraryPreparation { floorFilmSource?: VolumeFloorFilmSource }

export function resolveSceneLibraryPreparation(entry: SceneLibraryEntry, preparation?: SceneLibraryPreparation): SceneLibraryEntry {
  if (!preparation?.floorFilmSource) return entry;
  if (entry.id !== 'nappe') throw new Error('Ces réglages concernent la nappe de carburant.');
  return { ...entry, floorFilmSource: sanitizeFloorFilmSource(preparation.floorFilmSource) };
}

export function floorFilmIgnitionPlacement(source: VolumeFloorFilmSource): 'edge' | 'center' | 'custom' {
  const [x, z] = source.ignitionOffset;
  return x === 0 && z === 0 ? 'center' : x === -.7 && z === 0 ? 'edge' : 'custom';
}
