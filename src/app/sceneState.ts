import { validateSceneDocument, type SceneDocument } from '../core/persistence/index.ts';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import { DEFAULT_RENDER } from '../core/render/flameShading.ts';
import { resolveProfileRenderPatch } from '../core/renderProfiles.ts';
import { getPreset } from '../core/presets.ts';
import { parameterId, parametersFromPreset, PARAMETERS, type ParameterDescriptor } from './parameters.ts';
import { DEFAULT_COMBUSTION } from '../core/sim/combustion.ts';
import { DEFAULT_FLOW } from '../core/sim/FlameSolver.ts';
import { studioRenderOverrides } from './studioProfiles.ts';
import { cameraPosesEqual } from './sceneCamera.ts';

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

/** Drop only the authored override. Recipe values can sit between slider steps. */
export function resetSceneParameter(core: FlameEngine, document: SceneDocument, descriptor: ParameterDescriptor) {
  const section = { ...document[descriptor.section] };
  Reflect.deleteProperty(section, descriptor.key);
  const next = validateSceneDocument({ ...document, [descriptor.section]: section });
  const preset = getPreset(next.preset);
  let value = parametersFromPreset(preset)[parameterId(descriptor)];
  if (descriptor.section === 'render' && core.renderProfile && core.renderProfile !== 'approx' && core.renderProfile !== 'balanced') {
    const patch = resolveProfileRenderPatch(core.renderProfile, { ...DEFAULT_RENDER, ...preset.render }, preset.id);
    value = patch[descriptor.key] ?? value;
  }
  core.applyOverrides({ [descriptor.section]: { [descriptor.key]: value } });
  return next;
}

/**
 * C123: apply to a live core only the settings that differ between two
 * documents of the same recipe (undo/redo). An absent override returns to the
 * recipe value, or to the render profile value like resetSceneParameter.
 */
export function applySceneDelta(core: FlameEngine, from: SceneDocument, to: SceneDocument) {
  const preset = getPreset(to.preset);
  const profile = core.renderProfile ?? 'balanced';
  const look = { ...DEFAULT_RENDER, ...preset.render };
  const base: Record<'combustion' | 'flow' | 'render', Record<string, unknown>> = {
    combustion: { ...DEFAULT_COMBUSTION, ...preset.combustion }, flow: { ...DEFAULT_FLOW, ...preset.flow },
    render: profile === 'balanced' || profile === 'approx' ? look : { ...look, ...resolveProfileRenderPatch(profile, look, preset.id) },
  };
  const target = { combustion: to.combustion, flow: to.flow, render: studioRenderOverrides(to, profile) } as Record<string, Record<string, unknown>>;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const patch: Record<string, Record<string, unknown>> = {};
  for (const section of ['combustion', 'flow', 'render'] as const) {
    const before = from[section] as Record<string, unknown>, after = to[section] as Record<string, unknown>;
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (same(before[key], after[key])) continue;
      const value = target[section][key] ?? base[section][key];
      if (value !== undefined) (patch[section] ??= {})[key] = value;
    }
  }
  if (Object.keys(patch).length) core.applyOverrides(patch);
  if (!same(from.gust, to.gust)) core.setGust?.(to.gust);
  if (!same(from.toolRadii, to.toolRadii) && core.toolRadiusScales) core.toolRadiusScales = { ...to.toolRadii };
  if ((from.carriedPilot ?? true) !== (to.carriedPilot ?? true)) core.setCarriedPilot?.(to.carriedPilot ?? true);
  if (!cameraPosesEqual(from.camera, to.camera)) core.setCameraPose(to.camera);
}

/** Centre the remaining usable area; include the dock's bottom inset/gaps. */
export function framingOffset(viewportHeight: number, bottomTop: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0 || !Number.isFinite(bottomTop)) return 0;
  return Math.min(0.3, Math.max(0, (viewportHeight - bottomTop) / (2 * viewportHeight)));
}
