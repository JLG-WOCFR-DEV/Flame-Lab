import { SHEET_STEPS_PER_SECOND } from '../core/persistence/flipbook.ts';

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

/** Sentence of the end of a sheet, from the simulated steps actually run. */
export function sheetOutcome(kind: 'done' | 'cancelled' | 'failed', steps: number, details = ''): string {
  const moved = steps > 0 ? ` Le feu a avancé de ${number.format(steps / SHEET_STEPS_PER_SECOND)} s.` : '';
  if (kind === 'done') return `${details}${moved}`;
  return `${kind === 'cancelled' ? 'Planche annulée.' : details}${moved}`;
}
