import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import { ENGINE_PREFERENCE, selectEngine, type EngineId } from '../core/engine/select.ts';
import type { SceneDocument } from '../core/persistence/sceneDocument.ts';
import { getPreset } from '../core/presets.ts';
import { DEFAULT_RENDER } from '../core/render/flameShading.ts';
import { isRenderProfileId, resolveProfileRenderPatch, type RenderProfileId } from '../core/renderProfiles.ts';

const PROFILE_KEY = 'flame-lab:render-profile:v1';

export function requestedStudioEngine(preset: string) {
  return selectEngine(location.search, import.meta.env?.DEV, () => localStorage.getItem(ENGINE_PREFERENCE), preset);
}

export function initialStudioProfile(engine: EngineId, search: string): RenderProfileId {
  if (engine === 'approx') return 'approx';
  try {
    const saved = localStorage.getItem(PROFILE_KEY);
    if (isRenderProfileId(saved) && (saved !== 'approx' || !new URLSearchParams(search).has('engine'))
      && (engine !== 'wasm' || saved === 'approx')) return saved;
  } catch { /* Storage may be unavailable. */ }
  return 'balanced';
}

export function saveStudioProfile(profile: RenderProfileId) {
  try { localStorage.setItem(PROFILE_KEY, profile); } catch { /* Keep the session selection. */ }
}

/** An explicit Studio selection can leave a pinned approximate or frozen wasm engine. */
export function studioEngineForProfile(requested: EngineId, profile?: RenderProfileId): EngineId {
  if (profile === undefined) return requested;
  if (profile === 'approx') return 'approx';
  return requested === 'wasm' && profile === 'balanced' ? 'wasm' : 'tsl';
}

/** Scene v1 materializes recipe defaults. Keep deliberate edits and leave profile defaults active. */
export function studioRenderOverrides(document: SceneDocument, profile: RenderProfileId) {
  if (profile === 'balanced' || profile === 'approx') return document.render;
  const base = { ...DEFAULT_RENDER, ...getPreset(document.preset).render };
  const managed = resolveProfileRenderPatch(profile, base);
  const overrides = { ...document.render };
  for (const key of Object.keys(managed) as (keyof typeof managed)[]) {
    if (overrides[key] === base[key]) delete overrides[key];
  }
  return overrides;
}

export function applyStudioScene(core: FlameEngine, document: SceneDocument) {
  core.applyOverrides({ ...document, render: studioRenderOverrides(document, core.renderProfile ?? 'balanced') });
}
