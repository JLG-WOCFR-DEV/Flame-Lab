import { Icon } from './Icon.tsx';

export type SpectacleAction = { active: boolean; toggle: () => void };

/** The recipe's show. Icon only in the action bar; icon and word in the extra tools menu. */
export function SpectacleButton({ action, disabled, className, iconOnly = false }: {
  action?: SpectacleAction; disabled: boolean; className?: string; iconOnly?: boolean;
}) {
  if (!action) return null;
  return <button type="button" disabled={disabled} data-spectacle-toggle className={className} aria-label="Spectacle"
    aria-pressed={action.active} title={action.active ? 'Arrêter le spectacle (Échap)' : 'Jouer le spectacle : vent, rafales et outils sur une partition'}
    onClick={action.toggle}><Icon name="spectacle" size={iconOnly ? 18 : 20} />{!iconOnly && <span>Spectacle</span>}</button>;
}
