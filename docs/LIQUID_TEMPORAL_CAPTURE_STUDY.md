# Captures temporelles du laboratoire liquide

**Intégration du 27 septembre :** sept instants effectivement capturés dans le
[petit bac](../artifacts/liquids/resolved-fuel-2026-09-27/RESULTATS.md).
`create-liquid-temporal-sheet.mjs --report <rapport> --out <planche.html>`
assemble les paires enregistrées d'une campagne réussie et refuse un rapport
échoué ou des métadonnées de checkpoint incohérentes.

La campagne `scripts/liquids/run-liquid-thermal-campaign.mjs` peut conserver
plusieurs états pendant **une seule** phase de chauffe à sous-pas explicites.
Chaque état utilise la même scène, le même mode d'advection et la même commande
d'allumage maintenue. Le total `--heat-steps` et les intervalles de bilan
`initial → heated` restent ceux de la campagne existante. Les lectures GPU
sont limitées aux checkpoints demandés et aux phases explicites habituelles ;
aucune lecture n'est ajoutée à la boucle par frame.

```sh
node scripts/liquids/run-liquid-thermal-campaign.mjs \
  --url http://127.0.0.1:5199/ \
  --fixture scripts/liquids/fixtures/finite-fuel-5ml.json \
  --explicit-substeps --heat-steps 192 --off-steps 2 \
  --water-steps 0 --quench-steps 0 --relight-steps 0 \
  --heated-checkpoints 24,48,96,192 \
  --igniter-x 1 --igniter-y 0.18 --igniter-radius 0.12 \
  --compare-display \
  --out artifacts/liquids/temporal-example
```

Le serveur doit déjà tourner sous Portly. `--heated-checkpoints` exige
`--explicit-substeps` et accepte entre un et huit entiers strictement croissants
dans `[1, heat-steps]`. La campagne exécute les sous-pas jusqu'à chaque point
intermédiaire, pause, lit l'état une fois, prend les captures Diagnostic et
Visuel, vérifie que l'horloge, l'empreinte des champs et les deux ledgers sont
identiques avant et après le changement de mode d'affichage, puis poursuit
avec **la même** commande d'allumage. Si la liste inclut `heat-steps`, le
checkpoint final garde le label `heated` et sa paire d'images habituelle ;
aucun second état final n'est créé.
Chaque point demandé produit trois snapshots explicites : l'état de phase,
un contrôle Diagnostic et un contrôle Visuel. Le plafond de huit points borne
ainsi le nombre de points temporels, pas le nombre total de lectures ; les
checkpoints habituels `initial`, `igniter-off` et `pause-stable` restent séparés.

`--max-phase-steps` est réservé à `--explicit-substeps`. Il vaut 1 200 par
défaut, peut monter jusqu'à 12 000 et borne séparément chaque budget de phase
(`heat`, `off`, `water`, `quench`, `relight`). Sans cette option, les budgets et
les rapports historiques gardent leur plafond de 1 200. Le délai mural
`--phase-timeout-ms` reste borné à 600 000 ms **par segment** ; un long rejeu
peut donc échouer explicitement sans être présenté comme une fin physique.

La géométrie exploratoire proposée pour une future fixture de 5 mL est un
domaine `0,32 × 0,24 m`, profondeur `0,025 m`, grille `64 × 48` ; le rectangle
de fuel `x=0,14`, `y=0,025`, largeur `0,04`, hauteur `0,005 m` couvre huit
colonnes et une rangée. Un essai d'allumeur peut employer `x=0,16`,
`y=0,0325 m`, rayon `0,01 m`, puissance `100 W`. Ces valeurs sont des
paramètres de campagne, pas une nouvelle loi physique. Exemple après création
et validation de cette fixture :

```sh
node scripts/liquids/run-liquid-thermal-campaign.mjs \
  --url http://127.0.0.1:5199/ --fixture <nouvelle-fixture.json> \
  --explicit-substeps --max-phase-steps 6000 \
  --heat-steps 6000 --off-steps 1200 \
  --water-steps 0 --quench-steps 0 --relight-steps 0 \
  --heated-checkpoints 750,1500,3000,6000 \
  --igniter-x 0.16 --igniter-y 0.0325 --igniter-radius 0.01 \
  --watts 100 --out artifacts/liquids/temporal-small-basin
```

La fixture et les résultats restent à établir. Ni combustion, ni durée simulée
de cinq secondes, ni silhouette particulière ne sont promises par ces valeurs.

Pour un point intermédiaire `N=24`, les fichiers sont `heated-step-0024.json`,
`heated-step-0024.png`, `heated-step-0024-display-diagnostic.png` et
`heated-step-0024-display-visual.png`, avec snapshots de contrôle correspondant
aux deux affichages. Le rapport donne les chemins, les sous-pas, le temps
simulé et l'empreinte des champs dans `heatedCaptures`. Les fichiers historiques
`heated.json`, `display-diagnostic.png`, `display-visual.png` et leurs labels
restent inchangés à la fin de la chauffe. Le rapport archive la source du
runner et de la fixture, puis vérifie leurs hashes en fin d'exécution.

## Positions et tailles des commandes

Les paramètres de lancement `--igniter-x`, `--igniter-y` et
`--igniter-radius` valent respectivement `1`, `0,18` et `0,12` m par défaut.
Pour l'eau, `--water-x`, `--water-y` et `--water-radius` valent `1`, `0,35`
et `0,12` m. Les coordonnées actives doivent être finies et appartenir au
domaine de la fixture ; les rayons doivent être dans `[0,005 ; 0,25]` m, comme
les commandes du produit. Les paramètres d'eau sont vérifiés lorsqu'une
commande d'eau est exécutée ou lorsque l'un d'eux est fourni explicitement.
Cela permet d'étudier une petite fixture sans eau, même si la position d'eau
historique se trouve hors de son domaine. La configuration et les positions
retenues figurent dans `report.json`.

## Lecture des captures

Les points de la liste sont des **indices de sous-pas**, pas des temps
simulés fixés. Le `dt` gelé à chaque sous-pas peut varier avec le CFL : les
temps réels doivent être lus dans les snapshots avant toute comparaison de
deux campagnes. Une séquence de captures montre l'évolution du modèle réduit
et du rendu ; elle ne certifie ni turbulence physique, ni similarité à Fire-X,
ni conservation de quantité de mouvement ou d'énergie mécanique. Une flamme
plus large peut venir d'une autre géométrie, d'une source de chaleur différente
ou du seuil visuel, à distinguer dans l'interprétation.

**État à la création de cette note :** code et méthode préparés. Aucune
campagne temporelle, capture ou mesure de performance exécutée ici ; les
résultats devront être rapportés depuis les futurs `report.json` et snapshots.
