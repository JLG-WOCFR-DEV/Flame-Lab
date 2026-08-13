/**
 * Session-persisted look A/B slots. CPU fingerprints only — no GPU, no scene.
 */

import {
  parseLookSnapshot,
  type LookSnapshot,
} from '../diagnostics/lookSnapshot';

export const LOOK_SLOTS_STORAGE_KEY = 'flame-lab-look-slots-v1';
export const LOOK_SLOTS_CHANGE_EVENT = 'flame-lab-look-slots';

export interface LookSlotsState {
  a: LookSnapshot | null;
  b: LookSnapshot | null;
}

const EMPTY: LookSlotsState = { a: null, b: null };

export function loadLookSlots(): LookSlotsState {
  if (typeof window === 'undefined') return { ...EMPTY };
  try {
    const raw = window.localStorage.getItem(LOOK_SLOTS_STORAGE_KEY);
    if (!raw) return { ...EMPTY };
    const parsed = JSON.parse(raw) as Partial<LookSlotsState>;
    return {
      a: parseLookSnapshot(parsed.a) ,
      b: parseLookSnapshot(parsed.b),
    };
  } catch {
    return { ...EMPTY };
  }
}

export function saveLookSlots(slots: LookSlotsState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOOK_SLOTS_STORAGE_KEY, JSON.stringify({
      a: slots.a,
      b: slots.b,
    }));
    window.dispatchEvent(new Event(LOOK_SLOTS_CHANGE_EVENT));
  } catch {
    // Quota / private mode — slots stay in memory.
  }
}
