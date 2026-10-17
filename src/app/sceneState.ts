import { createSceneDocument, loadAutosave, readSceneFromUrl, validateSceneDocument,
  type SceneDocument, type SceneStorage } from '../core/persistence/index.ts';
import { getPreset, PRESETS } from '../core/presets.ts';
import { GRID_TIERS } from '../core/sim/gridSpec.ts';
import { parameterId, parametersFromPreset, PARAMETERS, type ParameterDescriptor } from './parameters.ts';

/** Admission is CPU-only and precedes even the first renderer creation. */
export function readStudioScene(url: string, storage?: SceneStorage): { document: SceneDocument; message: string } {
  try {
    const linked = readSceneFromUrl(url);
    if (linked) return { document: linked, message: '' };
    const saved = loadAutosave(storage);
    if (!saved.ok) return { document: createSceneDocument(), message: `${saved.message} Scène par défaut chargée.` };
    const query = new URL(url).searchParams;
    return { document: saved.value ?? createSceneDocument(
      PRESETS.find((p) => p.id === query.get('preset'))?.id ?? 'bois',
      GRID_TIERS.find((t) => t === query.get('tier')) ?? 'M',
    ), message: '' };
  } catch (error) {
    return { document: createSceneDocument(), message: `${error instanceof Error ? error.message : 'Document illisible.'} Scène par défaut chargée.` };
  }
}

export function parametersFromScene(document: SceneDocument) {
  const values = { ...parametersFromPreset(getPreset(document.preset)) };
  for (const descriptor of PARAMETERS) {
    const value = (document[descriptor.section] as Record<string, unknown>)[descriptor.key];
    if (typeof value === 'number') values[parameterId(descriptor)] = value;
  }
  return values;
}

export function sceneWithParameter(document: SceneDocument, descriptor: ParameterDescriptor, value: number): SceneDocument {
  return validateSceneDocument({ ...document,
    [descriptor.section]: { ...document[descriptor.section], [descriptor.key]: value },
  });
}

/** Centre the remaining usable area; include the dock's bottom inset/gaps. */
export function framingOffset(viewportHeight: number, bottomTop: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0 || !Number.isFinite(bottomTop)) return 0;
  return Math.min(0.3, Math.max(0, (viewportHeight - bottomTop) / (2 * viewportHeight)));
}
