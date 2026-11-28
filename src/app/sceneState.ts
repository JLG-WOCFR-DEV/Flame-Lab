import { parseSceneDocument, serializeSceneDocument, validateSceneDocument, type SceneDocument, type SceneStorage } from '../core/persistence/index.ts';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import { DEFAULT_RENDER } from '../core/render/flameShading.ts';
import { resolveProfileRenderPatch } from '../core/renderProfiles.ts';
import { getPreset, presetSupportsPaddle, type PresetId } from '../core/presets.ts';
import { parameterId, parametersFromPreset, PARAMETERS, type ParameterDescriptor } from './parameters.ts';

export { readStudioScene } from './startupScene.ts';

const displacedSceneKey = (preset: PresetId) => `flame-studio:palette:scene:v1:${preset}`;

export function loadDisplacedScene(preset: PresetId, storage?: SceneStorage) {
  if (presetSupportsPaddle(getPreset(preset))) return null;
  try {
    const json = (storage ?? localStorage).getItem(displacedSceneKey(preset));
    if (json === null) return null;
    const document = parseSceneDocument(json);
    return document.preset === preset ? { document, snapshot: json } : null;
  } catch {
    return null;
  }
}

/** An extra v1 document, independent of the active scene's existing autosave. */
export function saveDisplacedScene(preset: PresetId, document: SceneDocument | null, storage?: SceneStorage): boolean {
  if (presetSupportsPaddle(getPreset(preset)) || (document && document.preset !== preset)) return false;
  try {
    const local = storage ?? localStorage;
    const key = displacedSceneKey(preset);
    if (document) local.setItem(key, serializeSceneDocument(document));
    else local.removeItem(key);
    return true;
  } catch {
    // The studio keeps its in-memory copy when local storage is unavailable.
    return false;
  }
}

/** Consume the exact stored value read before rebuilding the scene. */
export function clearRestoredDisplacedScene(preset: PresetId, snapshot: string, storage?: SceneStorage): void {
  try {
    const local = storage ?? localStorage;
    const key = displacedSceneKey(preset);
    if (local.getItem(key) === snapshot) local.removeItem(key);
  } catch {
    // A failed cleanup leaves the displaced copy available for a later restore.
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

/** Drop only the authored override. Recipe values can sit between slider steps. */
export function resetSceneParameter(core: FlameEngine, document: SceneDocument, descriptor: ParameterDescriptor) {
  const section = { ...document[descriptor.section] };
  Reflect.deleteProperty(section, descriptor.key);
  const next = validateSceneDocument({ ...document, [descriptor.section]: section });
  const preset = getPreset(next.preset);
  let value = parametersFromPreset(preset)[parameterId(descriptor)];
  if (descriptor.section === 'render' && core.renderProfile && core.renderProfile !== 'approx' && core.renderProfile !== 'balanced') {
    const patch = resolveProfileRenderPatch(core.renderProfile, { ...DEFAULT_RENDER, ...preset.render });
    value = patch[descriptor.key] ?? value;
  }
  core.applyOverrides({ [descriptor.section]: { [descriptor.key]: value } });
  return next;
}

/** Centre the remaining usable area; include the dock's bottom inset/gaps. */
export function framingOffset(viewportHeight: number, bottomTop: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0 || !Number.isFinite(bottomTop)) return 0;
  return Math.min(0.3, Math.max(0, (viewportHeight - bottomTop) / (2 * viewportHeight)));
}
