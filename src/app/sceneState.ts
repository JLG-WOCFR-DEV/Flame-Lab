import { validateSceneDocument, type SceneDocument } from '../core/persistence/index.ts';
import { getPreset } from '../core/presets.ts';
import { parameterId, parametersFromPreset, PARAMETERS, type ParameterDescriptor } from './parameters.ts';

export { readStudioScene } from './startupScene.ts';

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
