import { Icon } from './Icon.tsx';

export type SpectacleAction = { active: boolean; toggle: () => void };

/** The recipe's show: an icon of the action bar. */
export function SpectacleButton({ action, disabled, className }: {
  action?: SpectacleAction; disabled: boolean; className?: string;
}) {
  if (!action) return null;
  return <button type="button" disabled={disabled} data-spectacle-toggle className={className} aria-label="Spectacle"
    aria-pressed={action.active} title={action.active ? 'Arrêter le spectacle (Échap)' : 'Jouer le spectacle : vent, rafales et outils sur une partition'}
    onClick={action.toggle}><Icon name="spectacle" size={18} /></button>;
}
