import { createSceneDocument, readSceneFromUrl, type SceneStorage } from '../core/persistence/index.ts';
import { PRESETS } from '../core/presets.ts';
import { GRID_TIERS } from '../core/sim/gridSpec.ts';
import { createSceneSaves, type SceneSaveView } from './sceneSaves.ts';
import { admitStudioScene, getStudioScene } from './scenes/catalogue.ts';
import { loadStartupTier } from './startupTier.ts';

/** CPU-only admission, also used by the lightweight preview bootstrap. */
export function readStudioScene(url: string, storage?: SceneStorage, options?: {
  entryState?: unknown;
  saves?: ReturnType<typeof createSceneSaves>;
}): ReturnType<typeof admitStudioScene> & { startupTierEligible: boolean; slot?: SceneSaveView } {
  try {
    const linked = readSceneFromUrl(url);
    if (linked) {
      const admitted = admitStudioScene(url, linked);
      const slot = options?.saves?.inspect(admitted.document.preset, admitted.scene, admitted.document);
      return { ...admitted, ...(slot && { slot }), startupTierEligible: false };
    }
    const query = new URL(url).searchParams;
    const scene = getStudioScene(query.get('scene'));
    const preset = scene?.preset ?? PRESETS.find((p) => p.id === query.get('preset'))?.id;
    const saves = options?.saves ?? createSceneSaves(storage, options?.entryState);
    const saved = preset ? saves.inspect(preset, scene) : saves.inspectLatest();
    const slot = options?.saves ? { slot: saved } : {};
    // A tier detected on an earlier visit is reused, never re-detected.
    const eligible = !saved.document && !saved.message && !query.has('tier');
    const previousStartupTier = eligible ? loadStartupTier(storage) : null;
    const fallback = saved.document ?? createSceneDocument(preset,
      GRID_TIERS.find((t) => t === query.get('tier')) ?? previousStartupTier ?? 'M');
    const admitted = saved.document && scene ? { document: saved.document, scene, message: '' } : admitStudioScene(url, fallback);
    return { ...admitted, ...slot, message: [!options?.saves && saved.message &&
      (saved.document ? saved.message : `${saved.message} Scène par défaut chargée.`), admitted.message].filter(Boolean).join(' '),
      startupTierEligible: eligible && previousStartupTier === null };
  } catch (error) {
    return { document: createSceneDocument(), scene: null, message: `${error instanceof Error ? error.message : 'Document illisible.'} Scène par défaut chargée.`, startupTierEligible: false };
  }
}
