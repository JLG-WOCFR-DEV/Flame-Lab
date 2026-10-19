import { createSceneDocument, loadAutosave, readSceneFromUrl, type SceneDocument, type SceneStorage } from '../core/persistence/index.ts';
import { PRESETS } from '../core/presets.ts';
import { GRID_TIERS } from '../core/sim/gridSpec.ts';

/** CPU-only admission, also used by the lightweight preview bootstrap. */
export function readStudioScene(url: string, storage?: SceneStorage): { document: SceneDocument; message: string; startupTierEligible: boolean } {
  try {
    const linked = readSceneFromUrl(url);
    if (linked) return { document: linked, message: '', startupTierEligible: false };
    const saved = loadAutosave(storage);
    if (!saved.ok) return { document: createSceneDocument(), message: `${saved.message} Scène par défaut chargée.`, startupTierEligible: false };
    const query = new URL(url).searchParams;
    return { document: saved.value ?? createSceneDocument(
      PRESETS.find((p) => p.id === query.get('preset'))?.id ?? 'bois',
      GRID_TIERS.find((t) => t === query.get('tier')) ?? 'M',
    ), message: '', startupTierEligible: saved.value === null && !query.has('tier') };
  } catch (error) {
    return { document: createSceneDocument(), message: `${error instanceof Error ? error.message : 'Document illisible.'} Scène par défaut chargée.`, startupTierEligible: false };
  }
}
