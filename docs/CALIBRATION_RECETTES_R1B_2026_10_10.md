# Calibration par recette — R1b

10 octobre 2026. Sources runtime `c8177f894bc94b98…` ; Chrome 154 / Apple Metal.
Cette tranche compare des coefficients artistiques par recette, après le rejet
du réglage commun qui chauffait environ cinq fois plus la pièce. Les réglages
restent expérimentaux ; aucune valeur par défaut n’est promue.

## Coefficients fixés avant la campagne

| Recette | Durée lifetime, s | Fumée / s | Cible chaleur | Force chaleur / s | Expansion / s | Shredding / s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Nappe | 0,6 | 0,20 | 7,5 | 0,35 | 0,10 | 0,50 |
| Bois | 0,5 | 0,15 | 9 | 0,30 | 0,08 | 0,40 |
| Pièce | 0,35 | 0,08 | 8 | 0,03 | 0,03 | 0,25 |

Trois variantes : historique (champ désactivé), « fumée résiduelle » (durée et
fumée seules), « mouvement modéré » (tous les coefficients ci-dessus).
Les sources de la bibliothèque, leurs assets vérifiés, leur caméra et le
calendrier d’allumage restent identiques. L’optique lifetime, la reconstruction
quadratique et la profondeur camera-forward restent désactivées.

Critères artistiques préalables à 3 et 6 secondes, sur un même profil : somme
VFX de température entre 0,8 et 1,25 fois l’historique, somme de densité au plus
1,35 fois l’historique, hausse de pixels blancs au plus 0,5 point de pourcentage.
Lifetime nul à 12 s. Ce sont des limites de look dans ces fixtures, pas des
bilans d’énergie, ni des masses comparables entre différentes grilles.

## Campagne de champs et images

Méthode `guided-recipe-moderated-gains-v1`, Portly `tmp_8974e7f4`, exit 0,
02:59:10–03:02:09 UTC. Six couples (Nappe/Bois/Pièce × Safe/Équilibré), trois
variantes et six checkpoints 0/1/3/6/8/12 s : **108 PNG, 216 champs Float32**.
Tous les douze candidats passent les critères fixés. Les champs disponibles et
la scène sont restaurés exactement. La coupure à 6 s est un arrêt d’émission ;
la nappe termine son stock plus tôt, et aucun effet n’est présenté comme une
extinction physique.

[Rapport brut](../output/playwright/flame-recipe-calibration/roadmap-2026-10-10-r1/report.json),
SHA-256 `750fef00ebe1b30029549c0f837e8e5a271914ecffef2506dcd5fd8a8fd6d05f`.
Sources + fixtures `87a712e136a841a6ca2d7f31408ca66ce239150d9b09238c7cdea01b76a8d3d6`.
[Comparateur des trois variantes](../output/playwright/flame-recipe-calibration/roadmap-2026-10-10-r1/review.html).

Contrôle isolé `tmp_5e74e89d`, exit 0 : SHA-256 et dimensions des fichiers,
statistiques recalculées depuis les octets des champs, couleurs blanches
recalculées depuis les PNG, quatre violations de limites rejetées. Ce contrôle
CPU ne constitue pas une nouvelle exécution GPU.

## Campagne de coût

Les relevés utilisent le même pipeline de volume, deux sous-pas fixes par
frame réelle, cinq fenêtres alternées de 121 frames par variante. Chaque
fenêtre repart de la même recette à 3 s, avec un index de jitter fixé, et termine
à 5,016666… s. Les images et lectures des champs sont des phases explicites
aux fins de fenêtres ; aucune lecture n’est ajoutée à la boucle normale.

Les marqueurs indépendants encadrent les commandes de simulation et de rendu.
Leur intervalle peut inclure des gaps de soumission ; les timestamps groupés
Three restent des diagnostics. Les données de raf, coût et vitesse simulée
sont distinctes. Le protocole couvre une fixture Chrome de développement,
avec contrôles fixes : **pas React/UI, pas de catch-up adaptatif, pas de SLA
natif de l’app**.

Seuils préalables : rapport médian de queue au plus 1,10 ; Safe au moins
55 FPS et p95 au plus 20 ms, sans assouplissement. Balanced reste sans SLA
absolu. Une moyenne favorable ou une cadence plafonnée à 60 Hz ne suffit pas
à établir un gain GPU, particulièrement lorsque les fenêtres sont dispersées.

Le premier relevé r1 est exclu : une vérification d’archives avait été lancée
concurremment. Il s’est terminé avant la demande d’arrêt ; son rapport complet
et `EXCLUDED.json` sont conservés. r2 s’est arrêté sur une erreur de nom de
fonction dans le rapport, également conservée. r3 archive les champs, images
et timestamps mais pas les événements WebGPU de la fixture : il reste un
corpus préliminaire. Le relevé v3 ajoute l’archive explicite de ces événements
à chaque fenêtre. Les coefficients et seuils restent identiques entre les
rejeux ; aucun rejeu n’est motivé par l’obtention d’un PASS de coût.

## Relevé v3 terminé et limites d’interprétation

Portly `tmp_bde87d67`, exit 0, 03:36:51–03:43:25 UTC. **10 890 frames réelles**,
90 fenêtres et 90 PNG de fin de fenêtre ; 600 intervalles raf par mode/couple.
Tous les états de fin sont finis, à 5,016666… s, avec collision prête pour la
pièce ; tous les tableaux d’événements WebGPU sont vides. Marqueurs détruits,
compteurs mémoire Three inchangés et champs/scène restaurés dans les six cas.
Cela couvre les compteurs suivis, pas une mesure de VRAM ou une certification
scientifique. Les budgets de raymarch et de pression ne changent pas.

| Profil / scène | Variante | Rapport de queue | FPS fixture | p95 raf, ms | Seuil de coût v3 |
| --- | --- | ---: | ---: | ---: | --- |
| safe / nappe | smoke-tail | 0.967 | 60.01 | 18.4 | pass |
| safe / nappe | gentle | 1.092 | 59.99 | 18.4 | pass |
| safe / bois | smoke-tail | 1.095 | 60.02 | 18.3 | pass |
| safe / bois | gentle | 1.286 | 60.01 | 18.2 | no-go |
| safe / piece | smoke-tail | 0.937 | 60.01 | 18.2 | pass |
| safe / piece | gentle | 0.914 | 60.01 | 18.4 | pass |
| balanced / nappe | smoke-tail | 0.919 | 60.04 | 17.6 | pass |
| balanced / nappe | gentle | 1.989 | 58.28 | 18.5 | no-go |
| balanced / bois | smoke-tail | 0.560 | 60.02 | 17.6 | pass |
| balanced / bois | gentle | 0.165 | 57.74 | 18.7 | pass |
| balanced / piece | smoke-tail | 1.039 | 60.01 | 17.8 | pass |
| balanced / piece | gentle | 0.858 | 60.05 | 17.6 | pass |

La fumée seule passe le seuil sur ce relevé v3. Le mouvement reste **NO-GO sur
Bois Safe et Nappe Équilibré**. Sur Nappe Équilibré, sa vitesse simulée descend
à environ 0,971 fois le temps réel avec les deux sous-pas prescrits. Aucun
ralentissement de temps simulé n’est dissimulé derrière le compteur FPS.

**Pas de promotion automatique.** Le corpus v2 avait déjà des dépassements de
coût pour la fumée seule sur Bois/Pièce Safe. Ces résultats ne sont ni effacés,
ni remplacés par les PASS du dernier relevé. La variabilité est matérielle :
par exemple, les moyennes de queue du mouvement Bois Équilibré s’étendent de
0,46 à 1,40 ms dans le relevé v3. Les valeurs favorables sur certains candidats
ne prouvent donc pas une accélération attribuable à la variante. Elles restent
sans cause identifiée. Les sources de simulation sont inchangées, les états et
les captures sont reproductibles ; ce constat ne suffit pas à expliquer la
mesure temporelle. La stabilité doit être résolue avant une recommandation de
coût générale ou un passage par défaut.

[Rapport v3](../output/playwright/flame-recipe-cost/roadmap-2026-10-10-r4/report.json),
SHA-256 `d242d15be3e61bdece351215b95346c8f925a99e1f7a0a81530b5d936d29c7c8`.
Sources + fixtures `6217262717c57cb110bb0ac02d441715523f9753c1e9b87f7909272c8097a92e`.
Runtime `c8177f894bc94b98d1d562f22f3ae8ecafef7308b3e73e12ae1e1c9cda05ec42`,
identique avant/après. La source runtime correspond au build `7fe94561…`, mais
cette campagne charge les sources Vite ; elle n’atteste pas un renderer natif.

## Suite

Cette calibration supprime l’excès de chaleur observé dans la pièce, mais ne
qualifie pas encore un défaut commun, les autres cadrages ou l’app native.
Les variantes coûteuses restent refusées et les baisses de coût très dispersées
restent sans attribution. Le prochain diagnostic doit distinguer transport,
projection et rendu ; le code fait notamment deux passages successifs pour
les sorties et le vieillissement de la flamme. Une fusion de ces passages
peut être étudiée séparément, avec parité bit à bit, dispatches et rollback,
avant d’en déduire un gain ou de modifier le comportement courant.
