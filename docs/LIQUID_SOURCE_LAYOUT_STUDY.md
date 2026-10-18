# Étude bornée de disposition de l’allumeur

## Question et protocole

Mesurer si la localisation horizontale du chauffage contribue à la colonne
étroite observée dans le petit bac. Aucun élargissement ni gain visuel n’est
présumé. Cette étude conserve la nouvelle scène physique décrite dans
`LIQUID_RESOLVED_FUEL_STUDY.md` : 5 mL, domaine 0,32 × 0,24 × 0,025 m,
64 × 48, huit cellules initiales de fuel et bac intérieur de 40 mm.

Deux replays depuis le même état initial, même source runtime, mode
`semi-lagrangian-v1`, thermique `reactive-v1`, sans eau :

| Paramètre | Centrale | Élargie |
| --- | --- | --- |
| Puissance totale demandée | 100 W | 100 W |
| Nombre de commandes | 1 | 4 simultanées |
| Puissance par commande | 100 W | 25 W |
| Centre horizontal | 0,160 m | 0,150 ; 0,156666667 ; 0,163333333 ; 0,170 m |
| Hauteur de chaque centre | 0,0325 m | 0,0325 m |
| Rayon de chaque commande | 0,010 m | 0,010 m |
| `igniterSpread` | 0 | 0,020 m |
| Temps cible | 5 s simulées | 5 s simulées |

Les positions élargies suivent exactement `centre − spread/2 + k*spread/3`,
pour k=0..3, avec identifiants distincts. Le moteur accepte déjà plusieurs
commandes ; ni forme de noyau, chimie, solveur, ni garde numérique ne changent
entre les deux dispositions. Les campagnes finales emploient toutes deux
la correction préalable du retrait gazeux décrite dans le
[diagnostic](../artifacts/liquids/source-layout-2026-09-27/DIAGNOSTIC.md).
Le spread est un paramètre du protocole de campagne, pas une modification
du document de scène. Le rollback est une commande centrale, spread zéro.

## Pourquoi ne pas simplement porter le rayon à 4 cm ?

Le noyau existant a `sigma=max(radius/2,0,7*max(dx,dy))`, un support radial
de `3*sigma`, puis une normalisation sur les cellules non solides. Le solide
est exclu du dépôt, mais il n’occulte pas les cellules situées derrière lui.
À rayon 4 cm, le support atteint 6 cm : il chauffe de l’air sous le fond et
hors du bac. Il ne constitue donc pas une variation horizontale isolée.

Calcul géométrique initial en double précision, avant réserve runtime de
deux ppm et avant évolution des fractions :

| Support | Cellules chauffées | Fuel | Air sous le fond y<0,02 m | Air latéral hors bac, y≥0,02 m |
| --- | ---: | ---: | ---: | ---: |
| Centrale r=1 cm | 22 | 25,8798 W | 0 W | 0 W |
| Centrale r=1,3 cm | 38 | 25,5394 W | 2,1240 W | 0 W |
| Centrale r=2 cm | 92 | 19,8273 W | 11,4748 W | 0,8495 W |
| Centrale r=4 cm | 358 | 7,8672 W | 25,2983 W | 17,8135 W |
| Quatre sources proposées | 32 | 25,8008 W | 0 W | 0 W |

La variante retenue chauffe directement les huit colonnes du fuel. Leur
puissance initiale, de gauche à droite, est approximativement
`[0,854; 2,804; 4,402; 4,841; 4,841; 4,402; 2,804; 0,854] W`, contre
`[0; 0,454; 3,358; 9,128; 9,128; 3,358; 0,454; 0] W` au centre.
Le partage initial fuel/gaz diffère de 0,079 W, soit 0,079 point de la
puissance totale. La largeur change aussi les gradients et le pic de
température ; il serait incorrect d’en déduire un effet de largeur pure.
La normalisation séparée des quatre noyaux et les arrondis f32 restent
d’autres différences. Ces calculs ne certifient pas l’exponentielle WGSL.

## Comparateur offline

`scripts/liquids/compare-liquid-source-layouts.mjs` lit deux rapports
`flame-lab-liquid-advection-time-comparison-v1` déjà produits :

```sh
node scripts/liquids/compare-liquid-source-layouts.mjs \
  --central /chemin/central/comparison.json \
  --spread /chemin/spread/comparison.json \
  --out /chemin/nouveau-dossier
```

Il n’ouvre ni navigateur ni GPU et ne lance aucun processus. Il exige un
dossier de sortie neuf, conserve les échecs dans `comparison.json` et produit
`comparison.html`. Les images existantes sont référencées par chemins relatifs.

Les contrôles couvrent les rapports amont PASS, le protocole explicite, les
hashes runtime/fixture identiques, les rapports enfants inchangés, les
hashes des fichiers de snapshots, leur temps et nombre de sous-pas et leur
empreinte f32 reconstruite. Les captures doivent appartenir au checkpoint
de même temps, sous-pas et champs. Leurs empreintes sont enregistrées au
moment de cette comparaison ; ce ne sont pas des signatures historiques.
Les fixtures et chemins d’artefacts doivent rester accessibles.

Chaque disposition possède deux replays aux budgets de sous-pas adjacents
qui encadrent 5 s. Les métriques sont calculées séparément sur leurs champs,
puis interpolées linéairement à 5 s. Aucun champ, profil spatial ou pixel
n’est interpolé. Les images choisies appartiennent à l’endpoint le plus
proche, avec temps réel et écart à 5 s affichés.

L’énergie livrée du ledger doit satisfaire
`abs(E_igniter − 100*t) <= 1e-4*(100*t)` pour chaque endpoint et le scalaire
interpolé à 5 s. Cette tolérance de contrôle couvre notamment la réserve de
deux ppm ; elle n’est pas une preuve générale de borne d’arrondi.

## Mesures et interprétation

Le rapport fournit :

- tous les ledgers thermiques, dont énergie injectée, fuel brûlé/évaporé,
  pertes, énergie et espèces sortantes ; inventaires vapeur et énergie gaz ;
- masse, énergie sensible, température moyenne massique, extrema et effectif
  du fuel total, des cellules `alphaF>0,95`, des traces `0<alphaF<0,001`, et
  des traces de température reconstruite supérieure à 1000 K ; les parts
  massique et énergétique accompagnent les maxima, sans supprimer les traces ;
- profils transverses complets d’énergie gaz, vapeur et température gaz sur
  les lignes contenant y=0,045/0,065/0,105 m. La convention prend la ligne
  supérieure à une frontière exacte : indices 9/13/21, centres réels
  0,0475/0,0675/0,1075 m ;
- somme, centre horizontal et largeur RMS de chaque profil pondéré par
  énergie gazeuse ou masse de vapeur. Un support nul produit `null`, jamais
  une largeur physique zéro ;
- nombre de cellules éligibles à la réaction : gaz ≥600 K et stocks vapeur
  et oxygène positifs ; pente globale du ledger brûlé entre les endpoints.

Le snapshot n’exporte pas la masse brûlée par cellule. Les produits ont été
transportés ; ils ne constituent pas une carte de réaction. L’éligibilité
reste une indication instantanée, sensible aux traces. La pente du ledger
entre deux replays est une estimation globale sur un très court intervalle,
pas une mesure locale. Les capacités du gaz reprennent les coefficients du
modèle : vapeur fuel 2000, O2 918, produits 1500, vapeur eau 1860, inerte
1040 J/(kg·K), avec référence 293,15 K.

Le comparateur ne certifie pas de préférence visuelle. Examiner les deltas
de largeur avec les supports totaux, la température, la combustion et les
sorties hautes. Un panache plus large mais plus froid ou moins réactif reste
un résultat à rapporter. Une extinction, une absence de flamme, une largeur
inchangée ou un effet limité aux traces restent recevables. Les extrema et
comptages interpolés sont des estimations scalaires ; ils ne décrivent pas
un champ réalisable à exactement 5 s. Une comparaison isolée ne prouve ni
convergence, ni précision physique, ni turbulence résolue.

## État de validation

À la création de cette tranche : lecture de sources et calculs statiques
seulement. Aucun run navigateur, test du comparateur ou validation de projet
n’a été exécuté par son auteur. Les campagnes et validations effectivement
exécutées doivent être référencées dans leurs artefacts, sans transformer
les calculs initiaux en résultats GPU.

## Résultat intégré du 27 septembre 2026

Les deux recherches à 5 s et le comparateur offline sont terminés avec succès.
Les échecs initiaux ont conduit à une correction préalable du retrait gazeux,
commune aux deux campagnes finales. Voir les
[résultats, preuves GPU et limites](../artifacts/liquids/source-layout-2026-09-27/RESULTATS.md).
Source centrale conservée ; aucune amélioration de silhouette Fire-X démontrée.
