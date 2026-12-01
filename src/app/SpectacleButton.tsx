export type SpectacleAction = { active: boolean; toggle: () => void };

export function SpectacleButton({ action, disabled, className }: {
  action?: SpectacleAction; disabled: boolean; className?: string;
}) {
  if (!action) return null;
  return <button type="button" disabled={disabled} data-spectacle-toggle className={className}
    aria-pressed={action.active} title={action.active ? 'Arrêter le spectacle (Échap)' : 'Jouer le spectacle'}
    onClick={action.toggle}>Spectacle</button>;
}
