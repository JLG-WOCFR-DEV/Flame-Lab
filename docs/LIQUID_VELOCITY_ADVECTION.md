# Advection des vitesses MAC liquides

Date : 27 septembre 2026. Statut : **variante expérimentale implémentée,
non qualifiée par cette revue de source**. Cette tranche met en œuvre la
[proposition de comparaison](./LIQUID_NEXT_VISUAL_STEP_2026_09_27.md).
Elle vise à comparer l'amortissement numérique du mouvement déjà présent ;
aucun gain visuel, coût temporel GPU ou résultat physique n'est établi ici.

## Sélection et rollback

| Identifiant | Portée | Sélection |
| --- | --- | --- |
| `semi-lagrangian-v1` | Chemin existant, modèles et grilles déjà supportés | Défaut |
| `maccormack-bounded-v1` | `reactive-v1`, exactement 64 × 48 | Option explicite, expérimentale |

`LiquidGpuSolver.create(..., { velocityAdvection })` valide cette option avant
l'allocation GPU. Le réglage ne fait pas partie de la scène sérialisée.
Le snapshot explicite publie la variante effectivement créée dans
`velocityAdvection` ; le réglage CPU seul ne constitue pas une preuve du mode
actif sur le GPU.

L'API navigateur `setVelocityAdvection(mode)` exige la pause et l'absence de
diagnostic en cours. Elle invalide immédiatement la disponibilité de l'ancien
solveur, annule les commandes/pas en attente et réinitialise les champs depuis
la scène logique. Attendre la nouvelle disponibilité, puis capturer un bilan
explicite confirmant la variante, zéro pas et zéro temps avant de rejouer les
commandes. Un appel immédiat à `step` ou `diagnostic` pendant ce changement est
refusé ; `waitUntilReady` peut aussi rejeter pendant l'invalidation transitoire.

La campagne thermique accepte
`--velocity-advection maccormack-bounded-v1`, conserve le choix dans son rapport
et vérifie le mode actif aux checkpoints. Pour revenir au chemin existant,
sélectionner `semi-lagrangian-v1` en pause, attendre la réinitialisation et
rejouer le scénario. Aucune conversion des champs en cours n'est effectuée.
Une scène incompatible avec la variante expérimentale est refusée explicitement.

## Équations réellement implémentées

Les vitesses sont stockées sur une grille MAC :
`U[i,j]` à `(i dx, (j + 1/2) dy)` et
`V[i,j]` à `((i + 1/2) dx, j dy)`.
Les tableaux `U0/V0` sont l'état validé au début du sous-pas. Ils restent
inchangés jusqu'au commit et servent d'advecteur à toutes les passes.
`dt` est le même pas gelé que pour l'injection, les forces et les transports.

Notons `B_U` et `B_V` les interpolations bilinéaires dans les coordonnées
d'indices de chaque composante. Les départs, avec un pas signé `s`, sont :

```text
p_U(i,j,s) = (i - s U0[i,j]/dx,
              j - s B_V(V0, i-1/2, j+1/2)/dy)
p_V(i,j,s) = (i - s B_U(U0, i+1/2, j-1/2)/dx,
              j - s V0[i,j]/dy)
```

Pour chaque composante `q` :

```text
F[i,j] = B_q(q0, p_q(i,j,+dt))
R[i,j] = B_q(F,  p_q(i,j,-dt))
C[i,j] = F[i,j] + (q0[i,j] - R[i,j])/2
q_adv[i,j] = clamp(C[i,j], min(D), max(D))
```

`D` contient les quatre valeurs de `q0` du stencil bilinéaire au départ avant
`p_q(i,j,+dt)`. La correction est appliquée directement à `F` ; aucune nouvelle
advection du champ corrigé n'est ajoutée. Le calcul est en `f32` WGSL.
Les noms du schéma ne remplacent pas ces équations : aucune garantie générale
d'ordre, de précision ou de conservation ne résulte du seul nom MacCormack.

Les samplers avant utilisent exactement le clamp aux limites de la grille
du chemin semi-lagrangien existant. Les faces bloquées sont remises à zéro.
Une face U est bloquée aux côtés ou si l'une de ses cellules voisines est
solide. Une face V est bloquée au fond ou au contact d'une cellule solide ;
la face haute reste ouverte.

## Bornage et repli aux frontières

La correction exige des stencils déclarés fiables : coordonnées finies dans
la grille, quatre faces donneuses non bloquées, quatre valeurs finies, et
indice supérieur du stencil en y strictement inférieur à `H-1`. Cette dernière
règle exclut volontairement une bande autour du haut ouvert. Même un donneur
de poids bilinéaire nul est contrôlé ; le repli est donc conservateur dans
son étendue spatiale.

Le contrôle avant inclut aussi le stencil de la composante croisée qui
construit l'advecteur. Le contrôle retour vérifie ses quatre donneurs `F`,
puis recalcule le contrôle avant de chacun de ces donneurs. Il évite ainsi
de corriger à partir d'une prédiction dont le stencil était douteux.

Si le retour est douteux, `R` prend la valeur `q0` : le terme de correction
s'annule. Si le stencil avant local est douteux, la sortie conserve `F`.
Ces deux cas fournissent le repli semi-lagrangien sans troisième masque
de scratch. Sur un retour douteux mais un départ avant fiable, le code
applique encore le clamp des donneurs à `F`, ce qui peut retirer un écart
d'arrondi aux extrema.

Les coordonnées sont contrôlées avant les conversions en indices des
samplers. Un résultat non fini dans les passes avant, retour ou correction
déclenche `M_flag |= 2049` et invalide le candidat. Un stencil non fiable
est un motif de repli ; une valeur non finie détectée dans le chemin calculé
est un motif de rejet transactionnel.

Ces règles portent sur des stencils discrets. Elles ne calculent pas une
intersection continue entre une caractéristique et un solide. Le repli
garde les limites connues de l'interpolation clampée d'origine ; il ne
constitue pas un traitement exact des collisions ni du bord ouvert.

## Forces et transaction

Le chemin expérimental exécute successivement `macForwardU/V`,
`macReverseU/V`, puis `macCorrectU/V`. Les forces sont appliquées une seule
fois dans `macCorrectV`, après le bornage :

1. gravité réduite du même facteur de densité que `advectV` ;
2. accélération thermique existante, avec les mêmes contrôles et coefficients ;
3. impulsion de versement existante `min(value, -0.5)` quand les conditions
   d'acceptation locale et de poids de source sont satisfaites.

Ces opérations reprennent l'ordre du chemin existant ; il n'y a aucune force
dans les passes avant ou retour. Le code de forces est actuellement reproduit
dans `macCorrectV` : toute évolution ultérieure doit maintenir sa parité avec
`advectV`.

Les passes pression, projection, transport PLIC, diagnostics de fractions,
réparation de flux, thermique et commit restent celles du solveur existant.
La variante écrit seulement les candidats `U1/V1` avant projection. Le contrôle
du CFL projeté et de la divergence garde son autorité ; les seuils ne sont
pas élargis pour accepter la correction. Une tentative invalide ne valide
ni les champs candidats ni leur temps simulé.

Le bornage concerne chaque composante advectée avant forces et projection.
Il ne borne pas la vitesse projetée, ne prouve pas le respect du CFL final
et ne conserve ni la quantité de mouvement ni l'énergie cinétique. Une
moindre dissipation peut augmenter l'énergie, modifier le mélange, changer
la consommation indirectement ou provoquer davantage de rejets numériques.

## Coût et lifecycle

| Ressource | Chemin par défaut | Variante expérimentale |
| --- | ---: | ---: |
| Dispatches advection + forces par sous-pas | 2 | 6 |
| Champs MAC de scratch supplémentaires | 0 | 4 : `F_U`, `F_V`, `R_U`, `R_V` |
| Octets supplémentaires à 64 × 48 | 0 | 50 176 |
| Workgroups advection + forces à 64 × 48 | 98 | 294 |

Les quatre champs sont deux paires MAC, allouées dans le slab après les
champs thermiques. Les offsets des champs existants restent inchangés.
À 64 × 48 : `UN=3120`, `VN=3136`, `stride=3136`, donc
`4 champs × 3136 valeurs × 4 octets = 50 176 octets`, soit 49 Kio.
Chaque passe emploie 49 workgroups de 64 invocations. Le recomptage des
stencils fiables ajoute aussi des lectures et du calcul ; les nombres de
dispatches et d'octets ne mesurent pas le temps GPU réel.

Le scratch est alloué seulement pour la variante expérimentale, une fois
à la création. Il suit la destruction du slab lors de `dispose` et des
échecs de création. Le scope du viewport détruit également le solveur quand
une initialisation asynchrone se termine après annulation. Il n'y a ni
allocation de scratch par frame, ni binding supplémentaire, ni second
device, ni readback supplémentaire dans la boucle de simulation.

## Preuves et limites de cette livraison

Cette note repose sur la lecture de
[LiquidVelocityAdvection.ts](../src/liquids/shaders/LiquidVelocityAdvection.ts),
[LiquidKernels.ts](../src/liquids/shaders/LiquidKernels.ts),
[LiquidGpuSolver.ts](../src/liquids/LiquidGpuSolver.ts) et du raccordement de
l'API navigateur. La revue documentaire et numérique a écrit l'oracle ciblé
sans l'exécuter elle-même. Les exécutions ci-dessous ont été réalisées par
l'intégration principale via Portly, puis leurs artefacts ont été relus.
`validate:project` et le contrôle TypeScript ont réussi sur cette intégration,
y compris après l'outil de parité. La
[synthèse d'intégration](../artifacts/liquids/advection-2026-09-27/RESULTATS.md)
regroupe les rapports et leurs limites.

| Exécution | Résultat enregistré | Portée |
| --- | --- | --- |
| [Campagne corrigée](../artifacts/liquids/advection-2026-09-27/corrected/report.json) | 224/224 | Chauffe 5 000 W sur 240 pas, puis 360 pas sans allumeur ; bilans numériques, mode actif et stabilité en pause |
| [Eau](../artifacts/liquids/advection-2026-09-27/water/report.json) | 345/345 | Contrôles de la campagne avec eau |
| [Témoin sans eau](../artifacts/liquids/advection-2026-09-27/control/report.json) | 344/344 | Contrôle correspondant sans versement d'eau |
| [Comparateur eau/témoin](../artifacts/liquids/advection-2026-09-27/water-control.json) | 22/22 après contrôle final | Cohérence des deux campagnes ; aucune certification générale d'extinction |
| [Oracle CPU](../artifacts/liquids/velocity-advection-review.json) | 18/18 | Opérateur d'advection f64 isolé, cas analytiques et replis |
| [Accord CPU/GPU ciblé](../artifacts/liquids/advection-2026-09-27/parity-fixed/report.json) | 126/126, 8 cas | Passes de production avant/retour/correction, tolérance f32 fixée ; détails et premier échec conservés ci-dessous |
| [Replays décalés du chemin par défaut](../artifacts/liquids/advection-mirror-2026-09-27/summary.json) | 657/657, 30 replays | Symétrie de métriques au temps cible 1,5 s, uniquement `semi-lagrangian-v1` |

La campagne corrigée atteint `1,5241023302 s` à 240 pas et
`2,8952326775 s` à 600 pas. Ces succès établissent les contrôles décrits par
les rapports pour leurs scènes et lancements. Ils ne démontrent pas un gain
visuel. Le même nombre de sous-pas dans deux variantes ne garantit pas le
même temps simulé : une telle comparaison ne suffit pas à conclure sur
l'amortissement. Les séquences d'arrêt d'allumeur ne prouvent pas une
extinction physique.

### Oracle de transport contrôlé

[`velocity-advection-review.mjs`](../scripts/liquids/reference/velocity-advection-review.mjs)
reprend les équations, le décalage MAC, les stencils et les replis. Il compare
une translation et une rotation prescrites de sondes U/V à leur solution
analytique, puis un cisaillement `U(y), V=constante` auto-advecté à sa translation
exacte dans une région intérieure. Les deux premiers cas séparent volontairement
les sondes de l'advecteur analytique : ils isolent l'erreur de transport et
ne reproduisent pas le couplage vitesse/pression du runtime.

Le seuil fixé avant exécution est une réduction d'au moins 10 % de l'erreur
L2 pour chaque comparaison et une norme quadratique des sondes plus proche
de l'exact. Résultats à temps égal dans chaque cas CPU :

| Cas CPU | Temps | Erreur L2 relative semi-lagrangienne | Erreur L2 relative corrigée | Rapport corrigée/référence |
| --- | ---: | ---: | ---: | ---: |
| Translation prescrite | 0,8 s | 0,161640 | 0,026516 | 0,164042 |
| Rotation solide prescrite | 1 s | 0,195839 | 0,035108 | 0,179271 |
| Cisaillement auto-advecté | 0,6 s | 0,026850 | 0,005888 | 0,219292 |

La norme quadratique divisée par celle de la solution exacte passe
respectivement de `0,7865` à `0,9967`, de `0,7335` à `0,9939`, et de `0,9894`
à `0,9983`. Cela étaye une moindre dissipation de cet opérateur sur ces
profils contrôlés. La norme des sondes ne constitue pas une mesure de
l'énergie mécanique du mélange à densité variable.

Les cas constant, solide, haut ouvert, profil discontinu et entrée non finie
contrôlent aussi les replis et les extrema. Le cas solide/haut a observé
126 replis près du solide et 384 près du haut, avec écart nul au chemin
semi-lagrangien sur les faces de repli. Le profil discontinu active le
limiteur sur 166 faces ; la violation maximale des bornes donneurs est nulle.
Les calculs CPU utilisent des doubles JavaScript ; ils ne certifient pas
l'arrondi `f32`, le lowering de `mix`, les FMA ni les buffers GPU.

### Comparaison à un temps cible commun

Le [rapport A/B](../artifacts/liquids/advection-time-2026-09-27/comparison.json)
compare le même allumeur centré et les mêmes sources au temps cible `1,5 s`.
Chaque métrique scalaire est interpolée entre deux replays ayant des nombres
de pas adjacents qui encadrent la cible ; aucun état GPU n'est créé par
interpolation des champs. Les captures proviennent du replay le plus proche,
à `1,5008482933 s` pour la référence et `1,4992781878 s` pour la variante.
Leurs écarts à la cible sont donc respectivement `+0,848 ms` et `−0,722 ms`.

| Métrique interpolée à 1,5 s | Semi-lagrangien | Corrigé |
| --- | ---: | ---: |
| Centre vertical pondéré par l'énergie sensible gazeuse | 0,516492 m | 0,542946 m |
| Largeur RMS horizontale avec la même pondération | 0,122990 m | 0,121156 m |
| Moyenne de la vitesse centrée au carré | 0,187900 m²/s² | 0,250172 m²/s² |
| Aire des cellules gazeuses à au moins 600 K | 0,042969 m² | 0,046875 m² |

Sur ce seul instant, le mouvement est plus intense et le centre thermique
plus haut ; la largeur horizontale mesurée est légèrement plus faible.
La moyenne de vitesse au carré n'est pas l'énergie cinétique intégrée du
mélange à densité variable. Ni la persistance temporelle du mouvement ni
un élargissement visuel général ne découlent de ces scalaires.

Les replays d'allumeur décalé d'une maille sur la référence donnent, à
`1,5 s`, des centres x gauche/droite `0,9721227621 m` et `1,0278772220 m`,
avec résidu de réflexion `−1,596e-8 m`. Le mode corrigé a ensuite le même
écart d'une maille dans
`artifacts/liquids/advection-mirror-corrected-2026-09-28/` : résidu
`1,07e-8 m`.

Les quatre temps 0,5 s, 1 s, 1,5 s et 2 s sont dans
`artifacts/liquids/advection-times-2026-09-28/`. La vitesse au carré du
transport corrigé dépasse la référence jusqu'à 1,5 s, puis passe en dessous
à 2 s. La largeur horizontale ne grandit pas de façon stable. Les replays
décentrés du mode corrigé sont dans
`artifacts/liquids/advection-mirror-corrected-2026-09-28/`. Le surcoût
local des passes de transport, hors sous-pas complet, est mesuré dans
`artifacts/liquids/advection-cost-2026-09-28/` : médianes 0,0132 ms et
0,0691 ms, rapport 5,23, sur Apple Metal 3. Ce n'est pas une décision
d'activation. L'accord CPU/GPU ciblé ci-dessous porte
sur un pas d'advection isolé et une tolérance déclarée ; il ne transforme
pas l'oracle f64 en parité bit à bit du solveur couplé.

La symétrie peut persister. Cette tranche n'ajoute ni turbulence, ni diffusion
moléculaire, ni expansion low-Mach, ni film liquide sous-maille. Une flamme
plus large ou plus animée demeure une hypothèse à examiner avec les champs
et les captures de la comparaison, pas un résultat de cette implémentation.

## Outil de parité ciblée CPU/GPU

**126/126 contrôles réussis sur huit fixtures après correction de deux
exigences du harness ; l'essai initial reste conservé.**
[`run-liquid-velocity-parity.mjs`](../scripts/liquids/run-liquid-velocity-parity.mjs)
met en œuvre le protocole ci-dessous. Aucun changement
du shader de production n'est nécessaire pour isoler ses six passes. Le
snapshot public de `LiquidGpuSolver` expose les vitesses validées mais pas
son slab privé ni les quatre champs temporaires ; le protocole utilisera
une page autonome de validation, sans montage React, et un seul GPUDevice
pour l'ensemble des fixtures. Il n'ajoutera aucun readback au runtime normal.

### Assemblage et initialisation

La page importe les générateurs TypeScript servis par le serveur géré par
Portly et concatène exactement les mêmes cinq fragments que le solveur :
`liquidComputeWgsl(..., true)`, `liquidThermalWgsl(...)`,
`liquidThermalForcesWgsl({ ambientK: 293.15 })`,
`liquidThermalForceSamplingWgsl()`, puis
`liquidVelocityAdvectionWgsl(stride, scratchFieldOffset)`.
Le SHA-256 des sources et du WGSL assemblé est enregistré avant toute mesure.

Utiliser 64 × 48, `dx=dy=1/32 m`, profondeur 0,1 m, `stride=3136`, les offsets
exportés `LIQUID_FIELDS`, `THERMAL_FIELDS`, `LIQUID_META` et `THERMAL_META`.
Le layout reste celui de production : slab en stockage lecture/écriture,
meta atomique en stockage lecture/écriture, commandes en stockage lecture.
Créer uniquement les pipelines des initialisations et des entrées mesurées,
avec les tailles de dispatch existantes. Consigner les erreurs de compilation,
les error scopes, les erreurs non capturées et la perte éventuelle de device.

Pour chaque fixture, réinitialiser le slab et les métadonnées, puis écrire
les seeds U/V en `Float32Array` et les mêmes bits dans le miroir CPU. Les
faces bloquées du seed valent zéro. Les fractions eau/fuel initiales valent
zéro, les températures initiales valent `293.15 K`, `commandCount=0`,
`halt=flag=pressureFailure=0`. Fixer un `dt` représentable en f32, par exemple
`1/256 s`, partagé par les deux chemins et assez petit pour un déplacement
inférieur à une maille sur ces seeds bornés.

Exécuter les initialisations de production `th_initialize`, `inject` sans
commande, puis `th_prepare`. L'air a une capacité thermique non nulle dans
les cellules ouvertes et une énergie sensible nulle à la température de
référence. Mathématiquement, `rho=AIR`, le facteur de gravité et la poussée
thermique sont zéro, et aucune impulsion de versement n'est appliquée.
`macCorrectV` est exécuté intégralement. Les arrondis du shader complet
peuvent laisser un très petit résidu de force, décrit ci-dessous.
Le protocole ne remplace aucun helper thermique par un stub.

### Passes observées et lecture explicite

Exécuter les six entrées `macForwardU/V`, `macReverseU/V`, `macCorrectU/V`
dans l'ordre de production. Ne pas exécuter pression, projection, transport
de phase, chimie ou commit : les candidats à comparer sont `U1/V1` avant
projection. Le CPU doit utiliser `advector=q0`, contrairement aux deux cas
de sondes sous écoulement prescrit de l'oracle d'amortissement.

Après les six dispatches, copier `MAC_FU/FV`, `MAC_RU/RV`, `U1/V1`, les
métadonnées et `U0/V0` dans un staging, puis faire un seul `mapAsync` à la fin
de la fixture explicitement demandée. Les scratchs avant/retour ne sont pas
écrasés par la correction : aucun readback intermédiaire n'est nécessaire.
Comparer les longueurs réelles `UN/VN`, en distinguant le padding du stride.
Vérifier aussi les bits inchangés de U0/V0, les faces bloquées nulles et
l'absence de flag d'erreur. Détruire staging et ressources dans un `finally`,
attendre le travail soumis avant de détruire le device.

L'outil ajoute un contrôle du chemin `advectU/V` avec exactement les mêmes seeds et
initialisation. Il est soumis avant le chemin corrigé en sauvegardant
ses U1/V1 par copie GPU dans le staging entre deux compute passes. La lecture
CPU demeure unique à la fin. Cela vérifie le repli contre le vrai chemin de
référence et permet d'isoler une erreur commune au miroir.

### Fixtures et seuils fixés avant exécution

Les huit fixtures sont : état nul ; translation constante intérieure avec
frontières réelles ; cisaillement lisse `U(y), V=constante` ; variation lisse
bidimensionnelle ; rotation avec advecteur U0/V0 ; profil discontinu signé ;
obstacle aligné et haut ouvert avec sorties et entrées dans une même fixture ;
pas de temps nul. Les profils sont bornés à 1 m/s et
évitent les sous-normaux. Les cas doivent activer une correction non nulle,
un clamp d'extremum et des replis ; un succès obtenu uniquement sur des
champs nuls ou des faces sans correction serait insuffisant.

Le miroir est extrait dans
[`velocity-advection-operator.mjs`](../scripts/liquids/reference/velocity-advection-operator.mjs),
importable sans lancer sa campagne ni écrire un artefact. Il expose ses
sorties avant/retour/correction. L'oracle initial et son rapport sont archivés
dans [`cpu-before-parity/`](../artifacts/liquids/advection-2026-09-27/cpu-before-parity/).
Les cas et seuils de l'oracle d'amortissement ne sont pas changés par cette
extraction d'outil de validation. Le calcul
de référence part des mêmes seeds et paramètres quantifiés en f32, puis
évalue les opérations en f64. Un second miroir avec `Math.fround` par opération
peut aider au diagnostic, mais ne garantit pas le même lowering de `mix`
ni les mêmes contractions FMA que le GPU.

Pour cette première comparaison à un seul pas sur ces amplitudes et cette
grille, la borne par face est fixée avant exécution :

```text
abs(gpu - cpu) <= 1e-5 m/s + 2e-5 * max(abs(gpu), abs(cpu))
```

Cette borne est un seuil d'accord numérique proposé, pas un théorème de
précision WGSL. L'outil enregistre pour chacun des six champs le maximum absolu,
l'erreur RMS, les quantiles, le nombre de dépassements et leurs coordonnées.
Il ne fixe pas de verdict sur un nombre d'ULP : près de zéro, celui-ci
peut être grand sans erreur physique notable. Les faces bloquées et les
seeds inchangés exigent en plus les égalités exactes attendues.

### Premier essai conservé et corrections de l'outil

Le [premier rapport](../artifacts/liquids/advection-2026-09-27/parity/report.json)
échoue à 124/126 contrôles ; son état complet est aussi archivé dans
[`parity-initial-failure/`](../artifacts/liquids/advection-2026-09-27/parity-initial-failure/).
Les comparaisons des huit champs par fixture respectent toutes la tolérance.
Les deux échecs concernent des exigences annexes du harness :

- Cas nul : les champs avant/retour et U corrigé sont exactement nuls ;
  V corrigé vaut `5,243825929e-10 m/s` sur les faces ouvertes, exactement
  comme le V du chemin semi-lagrangien de production. Ce résidu commun
  relève du calcul des forces en f32, sans différence observée entre
  les variantes. Sa décomposition exacte entre opérations n'a pas été
  instrumentée. L'exigence d'identité exacte de V est remplacée par trois
  contrôles conjoints : scratch et U nuls exactement, V corrigé identique
  au V de référence, et résidu inférieur à `16 × 2^-24 × 19,62 × dt`.
  Cette tolérance est un budget prudent de contrôle, pas une borne
  d'erreur démontrée à partir de tout le graphe opératoire WGSL.
- Rotation affine : la correction maximale, `4,768371582e-7 m/s`, est
  inférieure au seuil de couverture `1e-6 m/s`. Le cas est rendu plus
  discriminant avec `omega=0,8 s^-1` et `dt=1/128 s`, en conservant les
  plafonds de vitesse et de CFL. Le seuil de couverture n'est pas abaissé.

Le pas nul conserve son exigence d'identité exacte. Aucun shader runtime
ni seuil d'accord CPU/GPU n'est changé par ces corrections du harness.

Le [second rapport](../artifacts/liquids/advection-2026-09-27/parity-fixed/report.json)
passe 126/126 contrôles sur l'adaptateur Apple Metal 3 annoncé, sans erreur
de compilation, error scope, erreur non capturée ou perte de device.
Un seul device et huit lectures explicites finales sont comptabilisés.
L'écart absolu maximal des champs comparés est `1,729417220e-6 m/s`, dans
le retour U du profil discontinu. Le cas de rotation renforcé produit une
correction maximale de `1,496076584e-5 m/s`, au-dessus du seuil maintenu.
Les seeds U0/V0 sont inchangés bit à bit et les faces bloquées sont nulles.
Cet accord est borné par les tolérances annoncées ; il n'est pas une identité
générale entre calculs f64 et f32. L'oracle CPU extrait a également été
réexécuté avec ses 18 contrôles inchangés, tous réussis.

Une difficulté réelle est la décision de stencil près d'un entier : la
quantification f32 peut déplacer une coordonnée de part et d'autre d'un
`floor`, donc modifier le masque de confiance. Le rapport actuel conserve
les tableaux bruts pour diagnostiquer ces écarts ; il ne prouve pas une
marge uniforme à tous les seuils de stencil. Les cas exactement sur un
seuil méritent une extension dédiée. Un dépassement n'autorise pas à élargir silencieusement la
tolérance : conserver la preuve, examiner les traces et les décisions,
puis corriger l'outil ou expliquer la limite.

Il n'y a pas d'obstacle identifié à ce protocole. Il vérifie l'accord
sur un pas entre les champs du shader de production et le miroir choisi.
Il ne démontre ni la convergence à long terme, ni la fidélité physique,
ni la parité du solveur complet avec projection et combustion.
