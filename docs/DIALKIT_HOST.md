# DialKit — couche hôte Flame Lab

DialKit **1.4.3** est un chrome pointer / authoring. Ce n’est pas le contrat clavier, ni un second scrollport, ni une carte flottante.

## Trois fichiers, un ordre

| Couche | Fichier | Rôle |
|---|---|---|
| Vendor | `dialkit/styles.css` | chrome DialKit tel quel |
| App | `src/styles.css` | workbench, viewport, `.panel-shell` |
| Hôte | `src/styles/dialkit-host.css` | aplatir DialKit, overlay a11y, pas de scroll imbriqué |

Chargement unique dans `src/main.tsx` (vendor → app → hôte). Les panneaux Volume / Planar **n’importent plus** le CSS vendor.

Rollback : réinjecter les règles dans `styles.css` et remettre `import 'dialkit/styles.css'` sur les deux panneaux.

## Contrats

- un slider DialKit = un `input[type=range]` natif (`DialKitAccessibleSliderLayer`) ;
- `.panel-shell` est le seul scroll vertical du panneau ;
- un select ouvert ne doit pas figer `.panel-shell__scroll` ;
- dropdown borné : `max-height: min(240px, 40vh)`, `overflow-y: auto` ;
- labels FR : piste valeur fixe (`right: 88px`, valeur `6.5ch`) ;
- dossiers Fluide/Rendu : `_collapsed` pour l’accordéon ; action `réinit` par dossier ;
- Création Rendu : `budgetRendu` masqué (curseur Fichier + paliers manuels) ; `feuEtCouleur` ouvert ;
- Fluide : `émission` ouvert, `dynamique` replié. Pas de kicker « Fluide et émission ».

`npm run controls:check` et `npm run responsive-layout:check` lisent **les deux** feuilles.

## Commentaires dans le code

- `src/styles/dialkit-host.css` — en-tête des invariants ;
- `PlanarDialBridge` / `VolumeDialBridge` — DialKit = pointer only ;
- `volumeDialConfig.ts` — config / snapshot / apply purs (le bridge React reste mince) ;
- `ControlPrimitives.DialKitAccessibleSliderLayer` — overlay focus.

Ce document ne décrit pas une baseline de perf ni un changement de solveur.
