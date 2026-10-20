/** Lightweight reader of the existing fire-audio:v1 contract. No audio graph.
 * Keep this admission in parity with src/audio/fireAudio.ts (legacy is frozen).
 */
import type { FireAudioPreferences } from '../../audio/fireAudio.ts';
const KEY = 'flame-lab:fire-audio:v1';
export function loadPreferences(): FireAudioPreferences {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    if (value && typeof value === 'object' && 'muted' in value && typeof value.muted === 'boolean'
      && 'volume' in value && typeof value.volume === 'number' && Number.isFinite(value.volume)
      && value.volume >= 0 && value.volume <= 1) return { muted: value.muted, volume: value.volume };
  } catch { /* Blocked or corrupt storage keeps the existing defaults. */ }
  return { muted: false, volume: 0.3 };
}
export function savePreferences(preferences: FireAudioPreferences): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(preferences)); }
  catch { /* Session controls remain available. */ }
}
export const audioSuppressed = (search: string) => [...new URLSearchParams(search).keys()]
  .some((key) => /campaign|campagne|baseline|autorun/i.test(key));
