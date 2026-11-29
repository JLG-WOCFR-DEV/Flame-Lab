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

function storedStudioProfile(): RenderProfileId | null {
  try {
    const saved = localStorage.getItem(PROFILE_KEY);
    return isRenderProfileId(saved) ? saved : null;
  } catch { return null; }
}

/** Only an unpinned first visit with the default engine can acquire a profile preference. */
export function canDetectStudioProfile(engine: EngineId, url: URL): boolean {
  return engine === 'tsl' && !url.search && !url.hash && storedStudioProfile() === null;
}

export function initialStudioProfile(engine: EngineId, search: string): RenderProfileId {
  const pinned = new URLSearchParams(search).has('engine');
  if (pinned && engine === 'approx') return 'approx';
  if (pinned && engine === 'wasm') return 'balanced';
  const saved = storedStudioProfile();
  if (saved && !(pinned && saved === 'approx')) return saved;
  return engine === 'approx' ? 'approx' : 'balanced';
}

export function saveStudioProfile(profile: RenderProfileId, href: string) {
  try { localStorage.setItem(PROFILE_KEY, profile); } catch { /* Keep the session selection. */ }
  const url = new URL(href);
  const pinned = url.searchParams.get('engine');
  const selected = studioEngineForProfile(pinned === 'wasm' ? 'wasm' : 'tsl', profile);
  if (pinned !== null && selected !== pinned) {
    url.searchParams.set('engine', selected);
    return url.href;
  }
  return null;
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
  const managed = resolveProfileRenderPatch(profile, base, document.preset);
  const overrides = { ...document.render };
  for (const key of Object.keys(managed) as (keyof typeof managed)[]) {
    if (overrides[key] === base[key]) delete overrides[key];
  }
  return overrides;
}

export function applyStudioScene(core: FlameEngine, document: SceneDocument) {
  if (core.toolRadiusScales) core.toolRadiusScales = { ...document.toolRadii };
  core.setCarriedPilot?.(document.carriedPilot ?? true);
  core.setGust?.(document.gust);
  core.applyOverrides({ ...document, render: studioRenderOverrides(document, core.renderProfile ?? 'balanced') });
}
