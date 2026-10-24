import { createSceneDocument, type SceneDocument, type SceneStorage } from '../core/persistence/index.ts';
import { scenePersistence } from '../core/persistence/client.ts';
import { PRESETS } from '../core/presets.ts';
import { GRID_TIERS } from '../core/sim/gridSpec.ts';
import { loadStartupTier } from './startupTier.ts';

/** CPU-only admission, also used by the lightweight preview bootstrap. */
export function readStudioScene(url: string, storage?: SceneStorage): { document: SceneDocument; message: string; startupTierEligible: boolean } {
  try {
    const linked = scenePersistence.readShared(url);
    if (linked) return { document: linked, message: '', startupTierEligible: false };
    const saved = scenePersistence.load(storage);
    if (!saved.ok) return { document: createSceneDocument(), message: `${saved.message} Scène par défaut chargée.`, startupTierEligible: false };
    const query = new URL(url).searchParams;
    // A tier detected on an earlier visit is reused, never re-detected.
    const previousStartupTier = saved.value === null && !query.has('tier') ? loadStartupTier(storage) : null;
    return { document: saved.value ?? createSceneDocument(
      PRESETS.find((p) => p.id === query.get('preset'))?.id ?? 'bois',
      GRID_TIERS.find((t) => t === query.get('tier')) ?? previousStartupTier ?? 'M',
    ), message: '', startupTierEligible: saved.value === null && !query.has('tier') && previousStartupTier === null };
  } catch (error) {
    return { document: createSceneDocument(), message: `${error instanceof Error ? error.message : 'Document illisible.'} Scène par défaut chargée.`, startupTierEligible: false };
  }
}
