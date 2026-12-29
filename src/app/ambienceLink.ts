/**
 * C204: what the « Ambiance » panel shows (décor, weather, lens, smoke, sheets) is not part of the
 * scene document. A shared link names it in its query, like the fire (welcomeFire.ts), so that the scene
 * opens as it was seen. Only choices made by hand are written: without them, the recipe decides.
 */
import { requestedFlameSheets, requestedLens, requestedSmokeLook } from '../core/engine/select.ts';
import { AMBIENCES, WEATHERS, type AmbienceId, type WeatherId } from '../core/render/ambience.ts';

export interface AmbienceChoices {
  readonly decor: AmbienceId | null;
  readonly weather: WeatherId;
  /** C244: false when the lens was taken off. */
  readonly lens: boolean;
  readonly smoke: boolean | null;
  readonly sheets: boolean | null;
}

const KEYS = ['decor', 'meteo', 'objectif', 'fumee', 'nappes'] as const;
const chosen = (query: 'off' | 'on' | null) => (query ? query === 'on' : null);
const word = (choice: boolean | null) => (choice === null ? null : choice ? 'on' : 'off');

/** Unknown values are ignored: the recipe decides. */
export function readAmbience(search: string): AmbienceChoices {
  const query = new URLSearchParams(search);
  return {
    decor: AMBIENCES.find(({ id }) => id === query.get('decor'))?.id ?? null,
    weather: WEATHERS.find(({ id }) => id === query.get('meteo'))?.id ?? 'aucune',
    lens: requestedLens(search) === 'on',
    smoke: chosen(requestedSmokeLook(search)), sheets: chosen(requestedFlameSheets(search)),
  };
}

/** The same address, naming these choices and no other. */
export function urlWithAmbience(href: string, choices: AmbienceChoices): string {
  const url = new URL(href);
  const values = [choices.decor, choices.weather === 'aucune' ? null : choices.weather, choices.lens ? null : 'off', word(choices.smoke), word(choices.sheets)];
  if (KEYS.every((key, i) => url.searchParams.get(key) === values[i])) return href;
  KEYS.forEach((key, i) => { const value = values[i]; if (value) url.searchParams.set(key, value); else url.searchParams.delete(key); });
  return url.href;
}

/** Whether this address already names an ambience: it then follows the panel, or a reload would undo it. */
export const namesAmbience = (href: string): boolean => { const { searchParams } = new URL(href); return KEYS.some((key) => searchParams.has(key)); };
