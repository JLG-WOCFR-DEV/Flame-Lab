import { CARRIED_TOOL, HANDHELD_TOOL, TOOLS } from '../core/tools.ts';
import { SPELLS } from '../core/spells/grimoire.ts';
import { Icon } from './Icon.tsx';
import { useStudioDialog } from './useStudioDialog.ts';

export function KeyboardHelp({ open, onClose, shortcutsEnabled, onShortcutsChange, firstPerson = false, armed = false, grimoire = false, paddleAvailable = false, onFirstSteps }: { open: boolean; onClose: () => void; shortcutsEnabled: boolean; onShortcutsChange: (enabled: boolean) => void; firstPerson?: boolean; armed?: boolean; grimoire?: boolean; paddleAvailable?: boolean; onFirstSteps?: () => void }) {
  const dialog = useStudioDialog(open);
  return <dialog ref={dialog} id="keyboard-help" className="keyboard-help" aria-labelledby="keyboard-help-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="expert-header"><h2 id="keyboard-help-title">Utiliser le studio au clavier</h2>
      <button type="button" className="icon-button" aria-label="Fermer l’aide clavier" onClick={onClose} autoFocus><Icon name="close" /></button>
    </header>
    <div className="keyboard-help-body">
      {onFirstSteps && <button type="button" className="surface first-steps-again" onClick={onFirstSteps}>Revoir les premiers pas</button>}
      <p><kbd>Tab</kbd> et <kbd>Maj + Tab</kbd> parcourent les commandes. Le lien « Aller à la scène » donne accès à la scène interactive.</p>
      <ul>{(firstPerson ? [...TOOLS, CARRIED_TOOL] : armed ? [...TOOLS, HANDHELD_TOOL] : TOOLS).map((entry, index) => <li key={entry.id}><kbd>{index + 1}</kbd> {entry.id === 'none' ? (firstPerson ? 'Regard' : 'Sans outil') : entry.label} — {entry.id === 'none' && firstPerson ? 'Regarder et marcher sans outil.' : entry.hint}</li>)}</ul>
      {firstPerson && <p>Vue subjective : le pointeur oriente le regard. <kbd>↑</kbd> ou <kbd>Z</kbd> (<kbd>W</kbd> en QWERTY) avance, <kbd>↓</kbd> ou <kbd>S</kbd> recule, <kbd>←</kbd> <kbd>→</kbd> ou <kbd>Q</kbd> <kbd>D</kbd> (<kbd>A</kbd> <kbd>D</kbd>) tournent, <kbd>Page préc.</kbd> et <kbd>Page suiv.</kbd> lèvent ou baissent le regard. Les murs arrêtent la marche. Avec le Lance porté, maintenez <kbd>Espace</kbd> ou le bouton pour projeter le gaz, qui s’allume à la veilleuse de la buse ; <kbd>V</kbd> allume ou éteint la veilleuse. La jauge montre le réservoir visuel.</p>}
      {armed && <p>Lance en main : le jet tombe sous le pointeur, qu’on déplace aussi avec les <kbd>flèches</kbd>. Maintenez <kbd>Espace</kbd> ou le bouton pour tirer, relâchez pour couper. En pause, on tourne autour de l’image figée ; un autre outil, ou aucun, rend la caméra libre.</p>}
      {!firstPerson && <p><kbd>B</kbd> ajoute une bûche quand les « Bûches qui se consument » sont activées (Ambiance, Feu de bois), ou rallume le feu une fois le foyer froid. Le bouton à l’allumette, à côté, prépare un feu à allumer : la même touche craque alors l’allumette. Sur la Bougie, elle souffle la flamme, puis la rallume. Sur la Cabane, elle lance le sauvetage : éteignez tout avec l’arrosoir avant que la cabane ne soit perdue.</p>}
      {!firstPerson && <p><kbd>X</kbd> fait détoner une boule de feu visuelle dans le foyer (aussi dans le panneau Pyro).</p>}
      {grimoire && <><p><kbd>G</kbd> ouvre ou ferme les Sorts. Sorts ouverts, les touches des outils se reposent et <kbd>1</kbd> à <kbd>6</kbd> lancent les sorts vers la cible ; les six boutons font de même. Un clic dans la scène, ou les <kbd>flèches</kbd>, déplacent la cible ; glisser avec le bouton droit fait tourner la vue.</p>
        <ul>{SPELLS.map((spell, index) => <li key={spell.id}><kbd>{index + 1}</kbd> {spell.label} — {spell.hint}</li>)}</ul>
        <p>Un sort qui se recharge l’indique sur son bouton. Un nouveau sort remplace le plus ancien quand la place manque.</p></>}
      <p>{firstPerson ? 'Hors vue subjective, les' : 'Dans la scène, les'} <kbd>flèches</kbd> déplacent la visée. Maintenez <kbd>Espace</kbd> pour agir, puis relâchez pour arrêter l’outil. Étincelle et Explosion produisent un tir visuel par appui.</p>
      {!firstPerson && <p>Clic gauche pour agir. Glissez avec le bouton droit pour tourner autour de la scène, avec la molette enfoncée pour déplacer la vue. Faites rouler la molette pour zoomer.</p>}
      <p>Sans outil, les <kbd>flèches</kbd> déplacent la caméra ; <kbd>Maj + flèches</kbd> la font tourner. <kbd>+</kbd> et <kbd>−</kbd> permettent de zoomer.</p>
      {paddleAvailable && <p>Palette active, placez le focus sur la scène. Les <kbd>flèches</kbd> déplacent la lame,
        <kbd>Page haut</kbd> et <kbd>Page bas</kbd> règlent la profondeur, <kbd>Q</kbd> et <kbd>E</kbd> l’inclinent.
        <kbd>Maj + flèches</kbd> tourne la caméra et <kbd>Échap</kbd> lâche la palette.</p>}
      <p><kbd>H</kbd> masque ou affiche les panneaux du studio. <kbd>P</kbd> met en pause ou reprend l’animation. <kbd>?</kbd> ouvre cette aide. <kbd>J</kbd> lance ou arrête Pyro-VJ, le feu piloté par le micro ou une piste ; choisir un outil, le vent ou le Spectacle l’arrête aussi. <kbd>Échap</kbd> ferme un dialogue, les outils supplémentaires ou le lien de partage.</p>
      <p><kbd>Cmd</kbd> ou <kbd>Ctrl + Z</kbd> annule le dernier réglage de cette recette ; <kbd>Cmd</kbd> ou <kbd>Ctrl + Maj + Z</kbd>, ou <kbd>Ctrl + Y</kbd>, le rétablit. Les boutons ↶ et ↷ font de même. Annuler revient sur les réglages, le vent, la grille, le domaine, les outils et la caméra posée, pas sur la simulation : feu éteint, eau versée et palette déplacée restent. Un glissement, ou une touche maintenue, forme un seul pas ; chaque clic en forme un. Dans un champ de texte, ces touches gardent leur rôle habituel ; elles sont inactives tant que cette aide ou la planche est ouverte.</p>
      <p>Les raccourcis à une touche sont inactifs pendant la saisie et dans les dialogues. Les réglages utilisent les flèches de leurs curseurs.</p>
      <button type="button" className="reset-button" aria-label="Raccourcis à une touche" aria-pressed={shortcutsEnabled} onClick={() => onShortcutsChange(!shortcutsEnabled)}>{shortcutsEnabled ? 'Désactiver les raccourcis à une touche' : 'Activer les raccourcis à une touche'}</button>
      <p>Tous les effets sont visuels. La visée est annoncée en pourcentage de la scène.</p>
    </div>
  </dialog>;
}
