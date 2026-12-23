/**
 * C172: the studio opens on the logs that burn out, in the clearing. Which fire « Feu de bois » shows
 * is not part of the scene document: it lives in the address (`?foyer=`) and, once switched off by
 * hand, in one local mark. CPU only: also read by the preview bootstrap, before React and Three.
 */
import { requestedFoyer } from '../core/engine/select.ts';
import type { FoyerMode } from '../core/foyer.ts';
import type { SceneDocument } from '../core/persistence/sceneDocument.ts';

/** 'off' once the logs were switched off by hand; absent otherwise. */
export const WELCOME_FIRE_KEY = 'flame-lab:buches:v1';
/** Loading preview of the logs in their clearing (preparationPreview.ts). */
export const LOGS_PREVIEW = 'buches';

type Marks = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const marks = (storage?: Marks): Marks => storage ?? globalThis.localStorage;

/**
 * Fire of « Feu de bois » for this address. `?foyer=` wins. A link that names Bois, or carries a scene,
 * keeps the fire it was made with; the other engines only know the historical one. Any other opening gets the logs, unless they were switched off.
 */
export function openingFire(href: string, storage?: Marks): FoyerMode | null {
  const url = new URL(href), asked = requestedFoyer(url.search);
  if (asked) return asked;
  if (url.hash || url.searchParams.get('preset') === 'bois' || (url.searchParams.get('engine') ?? 'tsl') !== 'tsl') return null;
  try { return marks(storage).getItem(WELCOME_FIRE_KEY) === 'off' ? null : 'buches'; } catch { return 'buches'; }
}

/** Best effort: without storage the choice lasts as long as the tab. */
export function rememberWelcomeFire(on: boolean, storage?: Marks): void {
  try { if (on) marks(storage).removeItem(WELCOME_FIRE_KEY); else marks(storage).setItem(WELCOME_FIRE_KEY, 'off'); } catch { /* ignored */ }
}

/** The same address, naming the fire on screen: a reload or a shared link finds it again. */
export function urlWithFire(href: string, fire: FoyerMode | null): string {
  const url = new URL(href);
  if ((url.searchParams.get('foyer') ?? null) === fire) return href;
  if (fire) url.searchParams.set('foyer', fire); else url.searchParams.delete('foyer');
  return url.href;
}

/** Whether this document will open on the logs (moved pieces and the paddle keep the historical fire, FoyerSession). */
export const showsLogs = (document: Pick<SceneDocument, 'preset' | 'selectedTool' | 'paddleEquipped' | 'emitters' | 'obstacles'>, fire: FoyerMode | null): boolean =>
  Boolean(fire?.startsWith('buches')) && document.preset === 'bois' && document.selectedTool !== 'palette' && !document.paddleEquipped && !document.emitters && !document.obstacles;
