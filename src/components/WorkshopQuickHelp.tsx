import type { OnboardingWorkshop } from './WorkbenchOnboarding';

/** Task help for the two planar workshops; no simulation commands or readbacks. */
export function WorkshopQuickHelp({ workshop }: { workshop: Exclude<OnboardingWorkshop, 'volume'> }) {
  if (workshop === 'flame') {
    return <>
      <section className="workbench-help__section">
        <h3>Régler la flamme</h3>
        <p>Le panneau règle la flamme 2D. Création garde les commandes essentielles ; Labo ouvre les réglages du solveur et les diagnostics.</p>
        <p>Espace met en pause ou reprend la simulation. Réinitialiser vide les champs et conserve les réglages.</p>
      </section>
      <section className="workbench-help__section">
        <h3>Observer et exporter</h3>
        <p>Zoomez dans le viewport, puis utilisez Cadrage par défaut pour retrouver la vue de départ. Le bouton caméra enregistre un PNG de la vue affichée.</p>
        <p>Flamme 2D et Liquides partagent le backend Planar2D, mais leurs champs sont distincts. Changer d’atelier redémarre les champs à partir de la configuration conservée.</p>
      </section>
    </>;
  }
  return <>
    <section className="workbench-help__section">
      <h3>Verser dans le bac</h3>
      <p>Choisissez Eau ou Carburant, puis maintenez le pointeur dans le bac. Réglez le débit et le rayon dans le panneau.</p>
      <p>Au clavier, placez le focus sur le bac : les flèches déplacent la cible, Espace ou Entrée verse. Hors du bac et des contrôles, Espace bascule la pause.</p>
      <p>L’exemple Carburant dans un bac · 5 mL est présenté avant application, en pause. Son modèle thermique est expérimental.</p>
    </section>
    <section className="workbench-help__section">
      <h3>Observer le même état</h3>
      <p>Pause arrête la simulation ; Pas avance une étape. Visuel et Diagnostic changent seulement l’affichage.</p>
      <p>Dans Fichiers et bilan, Capturer le bilan mesure les champs sur demande. Le résultat reste figé jusqu’à une nouvelle capture ; ouvrir le panneau ne déclenche aucune mesure.</p>
    </section>
    <section className="workbench-help__section">
      <h3>Conserver la configuration</h3>
      <p>Exporter scène sauvegarde les conditions initiales et les réglages, pas l’état courant du liquide. Importer scène propose un aperçu avant application.</p>
      <p>Réinitialiser le bac restaure cette configuration. Changer la grille ou le modèle réinitialise aussi les champs. Quitter Liquides conserve la configuration, mais les champs redémarrent au retour.</p>
    </section>
    <aside className="workbench-help__limits">
      <h3>Un modèle expérimental</h3>
      <p>Le mode froid ne simule pas de combustion. Chaleur et combustion ajoute un modèle thermique réduit, avec un allumeur ; il ne reproduit pas un incendie réel.</p>
      <p>Les réglages de performance et les mesures du volume 3D ne qualifient pas ce bac. Les presets 2D de flamme ne s’appliquent pas aux liquides.</p>
    </aside>
  </>;
}
