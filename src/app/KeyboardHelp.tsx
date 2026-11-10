import { CARRIED_TOOL, TOOLS } from '../core/tools.ts';
import { SPELLS, type SpellId } from '../core/spells/grimoire.ts';

const SPELL_GESTURES: Record<SpellId, string> = {
  boule: 'appui maintenu puis relâché', mur: 'trait droit', cercle: 'boucle fermée', tourbillon: 'spirale', souffle: 'balayage court et vif', etouffement: 'double appui',
};
import { Icon } from './Icon.tsx';
import { useStudioDialog } from './useStudioDialog.ts';

export function KeyboardHelp({ open, onClose, shortcutsEnabled, onShortcutsChange, firstPerson = false, grimoire = false }: { open: boolean; onClose: () => void; shortcutsEnabled: boolean; onShortcutsChange: (enabled: boolean) => void; firstPerson?: boolean; grimoire?: boolean }) {
  const dialog = useStudioDialog(open);
  return <dialog ref={dialog} id="keyboard-help" className="keyboard-help" aria-labelledby="keyboard-help-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="expert-header"><h2 id="keyboard-help-title">Utiliser le studio au clavier</h2>
      <button type="button" className="icon-button" aria-label="Fermer l’aide clavier" onClick={onClose} autoFocus><Icon name="close" /></button>
    </header>
    <div className="keyboard-help-body">
      <p><kbd>Tab</kbd> et <kbd>Maj + Tab</kbd> parcourent les commandes. Le lien « Aller à la scène » donne accès à la scène interactive.</p>
      <ul>{(firstPerson ? [...TOOLS, CARRIED_TOOL] : TOOLS).map((entry, index) => <li key={entry.id}><kbd>{index + 1}</kbd> {entry.id === 'none' && firstPerson ? 'Regard' : entry.label} — {entry.id === 'none' && firstPerson ? 'Regarder et marcher sans outil.' : entry.hint}</li>)}</ul>
      {firstPerson && <p>Vue subjective : le pointeur oriente le regard. <kbd>↑</kbd> ou <kbd>Z</kbd> (<kbd>W</kbd> en QWERTY) avance, <kbd>↓</kbd> ou <kbd>S</kbd> recule, <kbd>←</kbd> <kbd>→</kbd> ou <kbd>Q</kbd> <kbd>D</kbd> (<kbd>A</kbd> <kbd>D</kbd>) tournent, <kbd>Page préc.</kbd> et <kbd>Page suiv.</kbd> lèvent ou baissent le regard. Les murs arrêtent la marche. Avec le Lance porté, maintenez <kbd>Espace</kbd> ou le bouton pour projeter le gaz, qui s’allume à la veilleuse de la buse ; <kbd>V</kbd> allume ou éteint la veilleuse. La jauge montre le réservoir visuel.</p>}
      {grimoire && <><p><kbd>G</kbd> ouvre ou ferme le Grimoire. Grimoire ouvert, les touches des outils se reposent et <kbd>1</kbd> à <kbd>6</kbd> lancent les sorts là où vise le pointeur, ou la visée des <kbd>flèches</kbd> si elles ont bougé en dernier. Les boutons du panneau font de même.</p>
        <ul>{SPELLS.map((spell, index) => <li key={spell.id}><kbd>{index + 1}</kbd> {spell.label} — geste : {SPELL_GESTURES[spell.id]}. {spell.hint}</li>)}</ul>
        <p>Un geste non reconnu ou ambigu ne lance rien et le dit. Un sort refusé (recharge, places, deux sorts actifs) l’annonce aussi.</p></>}
      <p>{firstPerson ? 'Hors vue subjective, les' : 'Dans la scène, les'} <kbd>flèches</kbd> déplacent la visée. Maintenez <kbd>Espace</kbd> pour agir, puis relâchez pour arrêter l’outil. Étincelle et Explosion produisent un tir visuel par appui.</p>
      <p>Avec Orbite, les <kbd>flèches</kbd> déplacent la caméra ; <kbd>Maj + flèches</kbd> la font tourner. <kbd>+</kbd> et <kbd>−</kbd> permettent de zoomer.</p>
      <p><kbd>P</kbd> met en pause ou reprend l’animation. <kbd>?</kbd> ouvre cette aide. <kbd>Échap</kbd> ferme un dialogue, les outils supplémentaires ou le lien de partage.</p>
      <p>Les raccourcis du studio sont inactifs pendant la saisie et dans les dialogues. Les réglages utilisent les flèches de leurs curseurs.</p>
      <button type="button" className="reset-button" aria-label="Raccourcis à une touche" aria-pressed={shortcutsEnabled} onClick={() => onShortcutsChange(!shortcutsEnabled)}>{shortcutsEnabled ? 'Désactiver les raccourcis à une touche' : 'Activer les raccourcis à une touche'}</button>
      <p>Tous les effets sont visuels. La visée est annoncée en pourcentage de la scène.</p>
    </div>
  </dialog>;
}
