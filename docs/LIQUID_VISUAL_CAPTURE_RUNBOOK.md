# Guide — captures visuelles liquides

Proposition de **Grok Expert**, relue et intégrée par Codex le 27 septembre 2026.
[Conversation source](https://grok.com/c/08020e91-7ecc-40fb-8751-696dd43026c1).

Le générateur `scripts/liquids/create-liquid-visual-sheet.mjs` assemble les
rapports et PNG existants dans une galerie HTML hors ligne. Il ne capture rien.
2D et 3D restent ensemble. Grille 128 thermique, réallumage, épuisement et
Windows/3D sont des gates distinctes.

## Trois outils, trois rôles

| Outil | Rôle | Limite |
| --- | --- | --- |
| Planche HTML | Lecture côte à côte des PNG listés et présents | Pas une preuve physique ou un comparateur scientifique |
| `compare-liquid-water-control.mjs` | Comparaison numérique déjà en place | Ne juge pas l’image |
| Mesure de performance du rendu | Travail futur | Coût GPU dédié non mesuré |

Les campagnes du **26 septembre** rapportent eau 335/335, témoin 334/334,
comparateur 18/18, interactions 126/126 ; validation projet, TypeScript et build
avaient réussi. Ce sont des résultats historiques, pas de nouvelles campagnes.
Voir [la validation navigateur](./LIQUID_BROWSER_VALIDATION.md).

## Checkpoints et captures disponibles

Inventaire relu dans `artifacts/liquids/visual-2026-09-26/water-fixed/report.json`
et `control-fixed/report.json`. Un PNG n’est disponible que s’il figure dans
`screenshots[]` et existe sur disque. Les chemins relatifs sont résolus depuis
le répertoire du rapport ; les chemins absolus sont acceptés sur la machine
qui héberge les fichiers.

| Checkpoint | Eau | Témoin | Modes disponibles |
| --- | --- | --- | --- |
| `initial` | Checkpoint, sans PNG | Checkpoint, sans PNG | Aucun |
| `heated` | `heated.png`, `display-visual.png`, `display-diagnostic.png` | Même liste | Visuel et Diagnostic |
| `igniter-off` | `igniter-off.png` | `igniter-off.png` | Visuel |
| intervention | `water-added.png` | `water-free-control.png` | Visuel |
| `after-water` | `after-water.png` | `after-water.png` | Visuel |
| `pause-stable` | Checkpoint, sans PNG | Checkpoint, sans PNG | Aucun |

Reporter `time`, `steps`, `fieldSha256`, mode et provenance de campagne pour
chaque capture. Les deux modes chauffés possèdent leurs propres checkpoints
`display-visual` et `display-diagnostic` ; aucun mélange eau/témoin n’est permis
pour chercher une image manquante ou sa légende.

La paire chauffée documentée est à **1,6388670206 s**, **240 sous-pas**, grille
**64 × 48**, fixture carburant **5 mL**. Le maximum thermique enregistré est
2019,45 K ; ce n’est pas une température de couleur. L’allumeur a fourni de
l’énergie pendant la phase `heated`.

Après intervention, les durées divergent malgré les mêmes sous-pas. La planche
présente les deux horloges ; elle ne prouve pas une comparaison à temps égal.
La concordance des hashes et bilans affichés ne relit pas les snapshots bruts.

## Produire la galerie existante

Depuis la racine du dépôt, employer les rapports corrigés :

```sh
node scripts/liquids/create-liquid-visual-sheet.mjs \
  --water artifacts/liquids/visual-2026-09-26/water-fixed/report.json \
  --control artifacts/liquids/visual-2026-09-26/control-fixed/report.json \
  --out artifacts/liquids/visual-2026-09-26/visual-sheet.html
```

Sur ce projet, exécuter cette commande bornée via `portly temp`, puis lire son
résultat avec `portly wait`, conformément aux règles de processus du dépôt.
`--help` décrit la CLI. `--force` autorise uniquement le remplacement d’un
HTML portant l’identifiant de ce générateur, jamais d’un HTML quelconque.
Une sortie existante sans `--force`, un lien symbolique ou partagé, une entrée
protégée ou une extension autre que `.html` sont refusés.

Ouvrir le HTML depuis le disque. Les liens et images sont relatifs au HTML,
sans CDN ni serveur nécessaire ; conserver les dossiers des PNG à leurs places.
Cliquer sur une capture ouvre son PNG original. Le bouton Retour du navigateur
ramène à la galerie. La navigation par ancres et les liens sont accessibles au
clavier ; la feuille d’impression conserve les légendes et limites.

Le générateur accepte le schéma `flame-lab-liquid-thermal-campaign-v1`.
JSON incomplet, horloge invalide ou labels de checkpoint répétés : refus clair.
Checkpoint absent, PNG absent ou non listé : case signalée, aucune image inventée.
Pour les PNG de phase, le mode Visuel est déduit du parcours actuel
`--compare-display` ; sans ce drapeau, le mode est affiché « non renseigné ».

## Procédure future — compléter les paires au repos

**Cette série complète n’a pas été exécutée.** Le runner actuel applique
`--compare-display` uniquement à `heated`. Ce guide n’ajoute pas d’option
`--capture-diagnostic` et ne modifie aucun runner.

1. Atteindre le checkpoint voulu ; confirmer `getState().paused === true`.
2. Capturer explicitement le bilan : `time`, `steps`, champs et bilans.
   `fieldSha256` est calculé par le runner sur les champs relus ; ce n’est pas
   une propriété fournie directement par `diagnostic()`.
3. Choisir le mode, attendre sa prise en compte par l’interface puis plusieurs
   frames natives de rendu, en gardant la simulation en pause.
4. Prendre le PNG et noter son mode, checkpoint, horloge, sous-pas et hash.
5. Basculer dans l’autre mode sans reset, pas unique, reprise ou commande.
6. Attendre le rendu, prendre le second PNG puis un bilan explicite.
7. Exiger strictement les mêmes horloge, sous-pas, hash et bilans. Sinon la
   paire est invalide. La stabilité des champs ne certifie pas seule celle des pixels.
8. Conserver les prises supplémentaires dans un **nouvel artefact** avec leur
   provenance. Ne pas éditer un `report.json` de campagne validée pour lui
   attribuer des captures faites plus tard.

Le générateur accepte désormais un [manifeste explicite v1](./LIQUID_VISUAL_CAPTURE_MANIFEST.md)
via `--captures`. Chaque entrée désigne un PNG présent et listé dans le rapport
du même rôle, ainsi que les time/steps/hash exacts de son checkpoint. Ce format
associe les prises ; il ne les produit pas. Le runner reste à étendre pour
réaliser la série complète. Renommer un PNG ne prouve pas son mode ni son état.

Un manifeste de dix captures historiques est disponible :

```sh
node scripts/liquids/create-liquid-visual-sheet.mjs \
  --water artifacts/liquids/visual-2026-09-26/water-fixed/report.json \
  --control artifacts/liquids/visual-2026-09-26/control-fixed/report.json \
  --captures artifacts/liquids/capture-manifest-2026-09-27/captures.json \
  --out artifacts/liquids/capture-manifest-2026-09-27/visual-sheet.html
```

Les captures absentes restent signalées. Employer la [grille de revue](./LIQUID_VISUAL_REVIEW_GRID.md)
pour consigner les observations, sans les convertir en conclusions physiques.

## Légende type

```text
{campagne} · {mode} · {checkpoint} · grille {nx} × {ny}
t = {time} s · k = {steps} sous-pas · SHA-256 = {fieldSha256}
```

Une luminosité résiduelle peut provenir du gaz chaud sans combustion active.
Consulter `burnedFuel` et les intervalles du rapport. Le voile est visuel : il
ne prouve ni condensation ni suie. Fire-X reste une référence qualitative.

## Données encore nécessaires

- Les PNG des deux modes aux phases absentes, avec preuves d’état figé.
- Une revue visuelle de la série complète et de sa stabilité en pause.
- Des mesures GPU du rendu si une qualification de performance est souhaitée.

L’intégration du générateur n’étend aucune validation physique du solveur.
