import { TSL_ONLY_PRESETS, type EngineId } from '../core/engine/select.ts';
import type { PresetId } from '../core/presets.ts';
import type { RenderProfileId } from '../core/renderProfiles.ts';
import { spectacleScore } from './studioSpectacle.ts';

export type ActionId =
  | 'buches'
  | 'papier'
  | 'arrosoir'
  | 'souffle'
  | 'export-photo'
  | 'export-clip'
  | 'export-sheet'
  | 'palette'
  | 'pyro'
  | 'workshop'
  | 'spectacle'
  | 'grimoire';

export type CapabilityState = 'available' | 'simplified' | 'unavailable';

export interface ActionCapability {
  readonly action: ActionId;
  readonly state: CapabilityState;
  readonly reason?: string;
}

export interface StudioCapabilityContext {
  readonly engine: EngineId;
  readonly preset: PresetId;
  readonly profile: RenderProfileId;
  readonly phase: 'loading' | 'warming' | 'ready' | 'error';
  readonly hasPositions: boolean;
  readonly paddleActive: boolean;
  readonly exporting: boolean;
  readonly firstPerson: boolean;
  readonly paperEnabled: boolean;
  readonly paperSheets: number;
  readonly mediaRecorderAvailable?: boolean;
}

export const ACTION_IDS: readonly ActionId[] = [
  'buches',
  'papier',
  'arrosoir',
  'souffle',
  'export-photo',
  'export-clip',
  'export-sheet',
  'palette',
  'pyro',
  'workshop',
  'spectacle',
  'grimoire',
];

const available = (action: ActionId): ActionCapability => ({ action, state: 'available' });
const simplified = (action: ActionId, reason: string): ActionCapability => ({ action, state: 'simplified', reason });
const unavailable = (action: ActionId, reason: string): ActionCapability => ({ action, state: 'unavailable', reason });

/** Pure capability table shared by studio buttons, keyboard shortcuts and execution guards. */
export function resolveActionCapability(action: ActionId, ctx: StudioCapabilityContext): ActionCapability {
  if (ctx.phase !== 'ready') {
    return unavailable(
      action,
      ctx.phase === 'error' ? 'Le studio n’a pas pu démarrer.' : 'Préparation de la scène en cours.',
    );
  }
  switch (action) {
    case 'buches':
      if (ctx.engine !== 'tsl') return unavailable(action, 'Les bûches qui se consument requièrent le moteur TSL.');
      if (ctx.preset !== 'bois') return unavailable(action, 'Disponible uniquement sur la recette Feu de bois.');
      if (ctx.hasPositions) return unavailable(action, 'Indisponible lorsque des éléments de la scène sont déplacés.');
      if (ctx.paddleActive) return unavailable(action, 'Rangez la palette pour activer les bûches.');
      if (ctx.exporting) return unavailable(action, 'Export en cours.');
      return available(action);

    case 'papier':
      if (ctx.engine !== 'tsl') return unavailable(action, 'La feuille de papier requiert le moteur TSL.');
      if (!ctx.paperEnabled) return unavailable(action, 'Essai papier désactivé (ajoutez ?papier=on).');
      if (ctx.preset !== 'bois') return unavailable(action, 'Disponible uniquement sur la recette Feu de bois.');
      if (ctx.exporting) return unavailable(action, 'Export en cours.');
      if (ctx.paperSheets >= 3) return unavailable(action, 'Trois feuilles sont déjà dans le feu.');
      return available(action);

    case 'arrosoir':
      if (ctx.engine === 'tsl') return available(action);
      // Basique (approx) supports every recipe; never inherit TSL_ONLY_PRESETS.
      if (ctx.engine === 'approx') return simplified(action, 'Arrosage approximé sur le moteur Basique.');
      if (TSL_ONLY_PRESETS.has(ctx.preset)) return unavailable(action, 'Recette non portée dans le moteur wasm.');
      return simplified(action, 'Arrosage simplifié sur le moteur wasm.');

    case 'souffle':
      if (ctx.engine === 'tsl') return available(action);
      // Basique (approx) supports every recipe; never inherit TSL_ONLY_PRESETS.
      if (ctx.engine === 'approx') return simplified(action, 'Souffle approximé sur le moteur Basique.');
      if (TSL_ONLY_PRESETS.has(ctx.preset)) return unavailable(action, 'Recette non portée dans le moteur wasm.');
      return available(action);

    case 'export-photo':
      if (ctx.exporting) return unavailable(action, 'Export en cours.');
      return available(action);

    case 'export-clip':
      if (ctx.exporting) return unavailable(action, 'Export en cours.');
      if (ctx.mediaRecorderAvailable === false) return unavailable(action, 'Enregistrement WebM indisponible sur ce navigateur.');
      return available(action);

    case 'export-sheet':
      if (ctx.engine !== 'tsl') return unavailable(action, 'La planche requiert le moteur TSL.');
      if (ctx.exporting) return unavailable(action, 'Export en cours.');
      return available(action);

    case 'palette':
      if (ctx.engine !== 'tsl') return unavailable(action, 'La palette requiert le moteur TSL.');
      if (ctx.exporting) return unavailable(action, 'Export en cours.');
      return available(action);

    case 'pyro':
      if (ctx.engine !== 'tsl') return unavailable(action, 'La pyrotechnie requiert le moteur TSL.');
      if (ctx.firstPerson) return unavailable(action, 'Pyrotechnie indisponible en vue subjective.');
      if (ctx.exporting) return unavailable(action, 'Export en cours.');
      return available(action);

    case 'workshop':
      if (ctx.engine !== 'tsl') return unavailable(action, 'L’atelier requiert le moteur TSL.');
      if (ctx.firstPerson) return unavailable(action, 'Atelier indisponible en vue subjective.');
      if (ctx.exporting) return unavailable(action, 'Export en cours.');
      return available(action);

    case 'spectacle':
      if (ctx.engine === 'wasm') return unavailable(action, 'Le spectacle n’est pas disponible sur le moteur wasm.');
      if (!spectacleScore(ctx.preset, ctx.paddleActive)) return unavailable(action, 'Aucun spectacle défini pour cette recette.');
      if (ctx.exporting) return unavailable(action, 'Export en cours.');
      return ctx.engine === 'approx'
        ? simplified(action, 'Spectacle simplifié sur le moteur Basique.')
        : available(action);

    case 'grimoire':
      if (ctx.engine === 'wasm') return unavailable(action, 'Les sorts ne sont pas disponibles sur le moteur wasm.');
      if (ctx.firstPerson) return unavailable(action, 'Les sorts sont indisponibles en vue subjective.');
      if (ctx.exporting) return unavailable(action, 'Export en cours.');
      return ctx.engine === 'approx'
        ? simplified(action, 'Sorts simplifiés sur le moteur Basique.')
        : available(action);
  }
}

export function resolveAllActionCapabilities(ctx: StudioCapabilityContext): Record<ActionId, ActionCapability> {
  const result = {} as Record<ActionId, ActionCapability>;
  for (const action of ACTION_IDS) result[action] = resolveActionCapability(action, ctx);
  return result;
}
