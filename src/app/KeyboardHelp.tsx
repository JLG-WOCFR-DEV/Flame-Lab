import { TOOLS } from '../core/tools.ts';
import { Icon } from './Icon.tsx';
import { useStudioDialog } from './useStudioDialog.ts';

export function KeyboardHelp({ open, onClose, shortcutsEnabled, onShortcutsChange }: { open: boolean; onClose: () => void; shortcutsEnabled: boolean; onShortcutsChange: (enabled: boolean) => void }) {
  const dialog = useStudioDialog(open);
  return <dialog ref={dialog} id="keyboard-help" className="keyboard-help" aria-labelledby="keyboard-help-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="expert-header"><h2 id="keyboard-help-title">Utiliser le studio au clavier</h2>
      <button type="button" className="icon-button" aria-label="Fermer l’aide clavier" onClick={onClose} autoFocus><Icon name="close" /></button>
    </header>
    <div className="keyboard-help-body">
      <p><kbd>Tab</kbd> et <kbd>Maj + Tab</kbd> parcourent les commandes. Le lien « Aller à la scène » donne accès à la scène interactive.</p>
      <ul>{TOOLS.map((entry, index) => <li key={entry.id}><kbd>{index + 1}</kbd> {entry.label} — {entry.hint}</li>)}</ul>
      <p>Dans la scène, les <kbd>flèches</kbd> déplacent la visée. Maintenez <kbd>Espace</kbd> pour agir, puis relâchez pour arrêter l’outil. Étincelle et Explosion produisent un tir visuel par appui.</p>
      <p>Avec Orbite, les <kbd>flèches</kbd> déplacent la caméra ; <kbd>Maj + flèches</kbd> la font tourner. <kbd>+</kbd> et <kbd>−</kbd> permettent de zoomer.</p>
      <p><kbd>P</kbd> met en pause ou reprend l’animation. <kbd>?</kbd> ouvre cette aide. <kbd>Échap</kbd> ferme un dialogue, les outils supplémentaires ou le lien de partage.</p>
      <p>Les raccourcis du studio sont inactifs pendant la saisie et dans les dialogues. Les réglages utilisent les flèches de leurs curseurs.</p>
      <button type="button" className="reset-button" aria-label="Raccourcis à une touche" aria-pressed={shortcutsEnabled} onClick={() => onShortcutsChange(!shortcutsEnabled)}>{shortcutsEnabled ? 'Désactiver les raccourcis à une touche' : 'Activer les raccourcis à une touche'}</button>
      <p>Tous les effets sont visuels. La visée est annoncée en pourcentage de la scène.</p>
    </div>
  </dialog>;
}
