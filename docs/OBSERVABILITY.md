# Observabilité — Flame Lab 0.6.6-alpha.3

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

## Métriques par frame

Le runtime suit sans readback volumique :

- FPS ;
- frametime rAF (`frameIntervalMs` / p50 / p95) — intervalle mural entre callbacks, distinct du CPU frame et **d’un timestamp de présentation écran** ;
- temps CPU frame courant, p50 et p95 ;
- temps CPU simulation ;
- temps CPU rendu/soumission ;
- sous-pas et dispatches ;
- temps simulé abandonné ;
- frames en surcharge ;
- taille du canvas et DPR.

Lorsque `timestamp-query` est disponible, Three.js fournit des agrégats compute et render résolus à basse fréquence. Ils ne sont pas nécessairement alignés sur la même présentation.

Le HUD publie aussi `gpuResources`, un registre CPU borné dérivé de
`renderer.info.memory` : RT, textures, buffers, mémoire courante et pic, créations /
destructions observées et demandes de resize avec leur raison. Sa couverture est
explicitement `Three-managed` ; il ne conserve aucune référence GPU et n’inclut
pas encore les textures/buffers créés directement par le solveur WebGPU Planar2D.

## HUD de profilage (viewport)

Un HUD collapsible en haut à droite du viewport affiche :

- FPS wall-clock, chip **FT** (frametime rAF p50) et chips CPU / GPU (GPU Volume3D : max(compute, render)) ;
- chip **bottleneck** (stable / GPU render / GPU compute / CPU sim / surcharge) ;
- jauge de budget frame 60 Hz (16,7 ms) colorée stable / limite / surcharge ;
- détail expandé : p50/p95 CPU, sim/render, timestamps GPU, **Hybrid CPU/GPU**
  (mode, rétention qualité, sub cap), ray/pression/scale effectif→demandé,
  dispatches, émission frame, surcharge, adaptateur ;
- bloc **conseil** : headline + 3 recommandations + leviers (module
  `performanceAdvisor` / `flame-lab-performance-advice-v1`) ;
- actions **Copier JSON** / **Télécharger** (snapshot machine-readable v2).

Quand une vue diagnostic remplace le rendu final, une légende commune Planar2D /
Volume3D reste affichée dans la zone basse du viewport. Elle précise l’unité, la
plage, le zéro, le seuil de saturation et la source du champ. Sous 760 px, ces
cinq cellules deviennent une rangée horizontale scrollable pour ne jamais
recouvrir le titre ou le sélecteur de backend.

Le panneau **Rendu** expose aussi une préférence locale de fond, partagée par les
deux backends : cinq couleurs prédéfinies, un sélecteur libre et les motifs
Aucun/Grille/Points/Damier. Volume3D met à jour le fond Three à chaud. Planar2D
convertit la couleur sRGB en RGB linéaire et l’écrit dans le buffer uniforme
existant du compose ; aucun bind group, dispatch, texture ou readback n’est
ajouté. Les motifs sont une surcouche CSS décorative et ignorée par l’accessibilité.

Le détail contient aussi une **session de profilage** explicitement démarrée par
l’utilisateur (`flame-lab-performance-session-v1`) :

- buffer borné à 600 fenêtres métriques publiées ;
- repères manuels et repères automatiques lors des changements de backend,
  profil, phase ou budget effectif ;
- agrégats p05/p50/p95/max des fenêtres FPS, CPU et GPU ;
- deltas de frames en surcharge et de temps simulé abandonné, conservés même
  lorsque le début du buffer est tronqué ;
- copie et export JSON ; dernier rapport arrêté disponible via
  `window.__FLAME_LAB_PERFORMANCE_SESSION__` ;
- pendant cette session uniquement, `exact-raf-intervals-v1` enregistre chaque
  intervalle rAF réellement rendu dans un buffer CPU borné, hors React state :
  overflow, onglet caché ou changement de backend invalident une gate exacte.
  Les campagnes F1/V3 schéma 3 lisent cette série ; les rapports v2 restent des
  percentiles de fenêtres HUD ~2 Hz. Un intervalle rAF n’est pas un timestamp
  GPU ni une latence de geste.

Pendant l’enregistrement uniquement, la session active aussi un profiler CPU
opt-in :

- registre borné à 200 événements structurels (backend, profil, contrôles à
  rebuild, opérations scène, diagnostics et erreurs device) ;
- scopes User Timing autour de `simulation + soumission` et `rendu +
  postprocess` pour Planar2D et Volume3D ;
- 2 400 durées brutes au maximum, synthétisées par scope en p50/p95/max ;
- nettoyage immédiat des `PerformanceMark` et `PerformanceMeasure` après chaque
  scope afin de ne pas remplir le timeline navigateur ;
- événements récents inclus dans `dumpDebugSnapshot()` et corrélés au rapport
  arrêté.

Le bloc **Comparer A/B** charge deux exports JSON v1 (8 Mio maximum chacun) ou
réutilise la session courante. A est la référence et B la candidate. Il expose
les valeurs A→B, le delta absolu B−A et le delta relatif pour FPS p05, CPU
frame/simulation/rendu p95, GPU compute/rendu p95 et temps simulé perdu.

Chaque nouveau rapport publie aussi le contexte capturé au démarrage : version
de l’application, navigateur, identité d’adaptateur, backend, profil, grille,
viewport/DPR et empreinte non sécuritaire du scénario/réglages. Une différence
de backend, profil, adaptateur, grille, viewport ou scénario rend la comparaison
**incompatible** et masque les deltas. Un ancien rapport sans contexte enrichi
reste lisible, mais son résultat est marqué **indicatif**. Une variation de plus
de ±3 % est une tendance visuelle, pas un test statistique ni un SLA.

### Baselines locales versionnées

Le comparateur conserve, sur action utilisateur, des répétitions validées dans
une base IndexedDB dédiée `flame-lab-performance-baselines`. Cette base est
distincte de `flame-lab-scene-assets` : elle ne contient ni document de scène,
ni asset importé, ni ressource GPU. Les enregistrements, résumés et exports sont
versionnés :

```text
flame-lab-local-performance-baseline-record-v1
flame-lab-local-performance-baseline-summary-v1
flame-lab-local-performance-baseline-export-v1
```

Chaque rapport stocké ou relu passe par `parsePerformanceSessionReport`. Le
parseur reconstruit un clone strict et rejette corruption, valeurs non finies et
versions futures avant tout calcul. La clé de bibliothèque conserve exactement :

```text
adapterKey + userAgent + backend + profil + grille + viewport/DPR + scenarioKey
```

Le `userAgent` n’est ni normalisé ni réduit : un navigateur divergent est un
contexte divergent et reste non comparable. Les répétitions d’un même contexte
sont ensuite séparées par version d’application.

Une médiane de version reste visible avec moins de cinq rapports, mais elle est
marquée **sans verdict**. La comparaison locale n’est éligible qu’avec au moins
**5 répétitions validées pour A et 5 pour B**. Même alors, le résultat est décrit
comme une tendance ou une **régression possible**, jamais comme une
significativité statistique ou un SLA multi-GPU.

Le stockage est borné par un LRU à 48 rapports et 24 Mio. Export et suppression
d’une version sont des actions explicites. Si IndexedDB est bloqué ou si son
quota est atteint, les nouveaux rapports validés restent dans un fallback mémoire
pour la session courante et l’interface affiche le motif ; elle ne prétend pas
qu’ils sont persistés. Ce chemin réutilise uniquement les rapports CPU déjà
publiés et n’ajoute aucun readback, timestamp GPU ou travail par frame.

Le smoke navigateur du **2026-08-11** a exercé le stockage réel sur Apple Metal :
ajout d'une répétition, relecture après navigation/rechargement, export puis
suppression explicite. La base a retrouvé zéro entrée après suppression. Le test
de fallback quota reste synthétique et déterministe ; aucun quota utilisateur
réel n'a été volontairement saturé.

Une fenêtre de session est un agrégat runtime basse fréquence, pas une frame
brute. La session réutilise exclusivement les métriques déjà publiées : elle ne
déclenche ni timestamp GPU supplémentaire, ni readback volumique, ni ressource
de simulation dans React state. Hors enregistrement, le wrapper User Timing
exécute directement l’opération sans créer de mark, de measure ou d’échantillon.

### Capture ponctuelle des groupes GPU Volume3D

Les actions **Capturer un sous-pas** et **Médiane ×3** sont disponibles
uniquement en Volume3D, simulation active et avec `timestamp-query`. Elles
fractionnent volontairement un seul sous-pas en groupes `maintenance`,
`advection + divergence`, `pression`, `projection + scalaires`, `émission` et
`coarse density occupancy` (id timestamp dédié), puis résolvent leurs UID via
le backend Three r185. Méthode : `three-r185-compute-group-capture-v2`. Cette
lecture est ponctuelle et déclenchée par l’utilisateur ; aucun mapping ni query
supplémentaire n’est exécuté par frame.

Le rapport v2 publie parts relatives (`shareOfCaptured`), ms/dispatch, goulot,
résidu frame (`frameResidualComputeMs`), part du sous-pas dans le compute frame,
contexte (grille, pression effective, hybrid, ray/scale) et export JSON. La
médiane ×3 agrège trois sous-pas indépendants (spread max−min par groupe). Les
durées de groupe servent à attribuer le coût, pas à établir une baseline FPS. Le
total compute/render reste celui de la frame résolue. Raymarch, ombre volumique,
débruitage et bloom restent agrégés car `PostProcessing` r185 ne publie pas de
labels publics stables permettant de les rattacher sans modifier le moteur.

Détail : [`docs/GPU_TIMESTAMP_PROFILING.md`](./GPU_TIMESTAMP_PROFILING.md).

Planar2D publie les mêmes compteurs CPU/FPS (grille 512²) et, lorsque
`timestamp-query` est disponible, des durées GPU compute/render comparables :

- compute : deux marqueurs entourent chaque soumission MAC de la frame
  échantillonnée, puis leurs durées sont sommées ;
- render : résolution du dernier frame Three r185 ;
- cadence : au plus une résolution toutes les 500 ms, sans mapping par frame ;
- fallback : `unavailable` si la feature manque, `error` si la query échoue.

Les deux compute passes marqueurs et la soumission de résolution n’existent que
sur la frame échantillonnée ; elles ne doivent pas être assimilées au coût
normal de chaque frame.

L’horloge Planar2D publie le temps fixe **demandé** par le CPU avec
`simulationTimeMethod = cpu-requested-fixed-step-v1`. Le champ
`integratedSimulationSeconds` reste explicitement `null` : le temps effectivement
intégré après clamp CFL GPU n’est pas mesuré. Le remplir exigerait une nouvelle
preuve ponctuelle ou basse fréquence ; aucun readback GPU par frame n’est ajouté
pour donner l’illusion d’une horloge exacte.

Le smoke fonctionnel T3 du **2026-08-11** sur Apple Metal a exercé le preset
**Fumée**, l'accès direct **Performance**, la timestamp-query compute/rendu et
une soumission par frame observée. Le temps demandé progressait tandis que
`integratedSimulationSeconds` restait correctement `null`. L'aperçu masqué
suspendant son rAF natif, un shim limité à la page a été utilisé : les durées
observées (compute p50/p95 ≈ 3,4/6,2 ms ; rendu p50/p95 ≈ 5,1/12,3 ms) confirment
le chemin de mesure, mais ne sont pas une baseline native.

## API navigateur — santé et snapshot perf

Sans readback GPU, depuis la console :

```js
const api = window.__FLAME_LAB_TEST_API__;
api.getRuntimeHealth();          // flame-lab-runtime-health-v3 (+ advice)
api.getPerformanceSnapshot();    // flame-lab-performance-snapshot-v2 (+ advice)
api.downloadPerformanceSnapshot();
api.dumpDebugSnapshot();         // triage agent + 40 événements runtime récents
```

`getRuntimeHealth` reste la sonde légère entre campagnes (ready, busy, FPS, CPU/GPU
p95, page/secureContext, adapter, **bottleneck**, **advice**, hints).  
`getPerformanceSnapshot` reflète le HUD (budget frame, health, p50/p95, adapter,
**`qualityProfile`**, **`advice`** : ombres, cheap sampling, denoise/bloom, dpr).  
Le rapport de session complète ce snapshot instantané lorsqu’il faut expliquer
une période comportant une interaction, un changement de profil ou une campagne.
Métriques d’émission : `emittedSampleWork`, `activeEmitterSlots`, `resolveDispatched`
(debug théière / seed slot). Aucune de ces API n’invente un SLA 60 Hz multi-GPU ;
le budget 16,7 ms est un repère d’affichage. L’advice est **heuristique** pour la
fenêtre capturée.

Observation interactive Safe (Metal, 2026-08-05) :
`validation-artifacts/LATEST_MACOS_INTERACTIVE_PERF.json` — GPU render p95 ~46→~20 ms,
FPS ~60 headless ; pas une certification multi-plateforme.

Cartographie domaine / leviers : [`docs/STATE_OF_THE_ART_VOLUME_FIRE.md`](./STATE_OF_THE_ART_VOLUME_FIRE.md).

## Reconstruction collision

Le moteur distingue :

```text
extraction triangle soup
hash SHA-256
restauration cache
voxelisation Worker
publication CPU des textures
temps total
```

Les métriques incluent aussi le nombre de triangles, de tests candidats, de voxels, de composantes, le risque de fuite et les statistiques du cache LRU.

## Apertures de face et volumes de cellule

Le rapport expose :

- mode demandé ;
- mode actif ;
- méthode ;
- fallback et raison ;
- supersampling ou scanlines ;
- tests géométriques ;
- faces ouvertes, partielles et fermées ;
- ouverture moyenne ;
- fraction fluide moyenne ;
- petites cellules ;
- désaccords de symétrie.

Lorsque `geometric-cutcell` est demandé, le rapport ajoute :

- fiabilité de la reconstruction volumique ;
- tests triangle/cellule ;
- cellules partielles, incohérentes ou clampées ;
- écart axial moyen et maximal ;
- erreur de volume global ;
- correction éventuelle de l’orientation.

## Référence géométrique active

La référence utilisateur produit un rapport autonome `schemaVersion: 2` avec :

- métriques des contours ;
- comparaison à la reconstruction SDF ;
- comparaison au champ RGBA8 actif ;
- mode demandé et actif ;
- fallback ;
- avertissements de fiabilité.

Le résultat devient obsolète si la révision collision, le mode demandé, le mode actif ou la méthode changent.

L’API navigateur étroite utilise `apiVersion: 10` et expose l’exécution ainsi que le téléchargement du dernier rapport.

## Étude conservative des petites cellules

L’action utilisateur produit un rapport autonome schema 1 sans readback GPU supplémentaire. Elle utilise la copie CPU du champ `packedApertures` courant et expose :

- cellules sous le seuil ;
- voisinages résolus ou non résolus ;
- taille et recouvrement des voisinages ;
- erreur de masse du clamp ;
- erreur de masse de la redistribution ;
- ratios de pic et de variation ;
- erreur sur un état constant ;
- respect des bornes ;
- durée CPU et avertissements.

Le résultat devient obsolète si la révision collision, le mode demandé, le mode actif ou la méthode d’aperture changent. Il s’agit d’un oracle CPU distinct ; le clamp reste le mode GPU par défaut et la redistribution RHS à un anneau reste expérimentale et opt-in.

## Diagnostic runtime du RHS GPU

L’action **Valider le RHS GPU** produit un rapport autonome schema 1. Elle suspend la simulation, sauvegarde la pression, puis rejoue clamp et redistribution à partir de la même vitesse pré-projection.

Cinq textures `RGBA16F` sont lues ponctuellement :

```text
RHS brut
divergence clamp
pression clamp
divergence redistribuée
pression redistribuée
```

Le rapport expose :

- conservation globale du RHS extensif ;
- erreur GPU / miroir CPU à un anneau ;
- résidus de pression globaux et petites cellules ;
- ratios redistribué/clamp ;
- volume total lu ;
- temps CPU total et par chemin ;
- géométrie runtime rééchantillonnée selon `threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1`.

Le résultat devient obsolète si la révision collision, la méthode d’aperture, les seuils, la force de redistribution ou les itérations de pression changent. Aucune lecture n’est exécutée par frame.

## Convergence de pression

L’action **Balayer Jacobi** produit un rapport autonome `schemaVersion: 1` à partir d’un état pré-projection unique. Le diagnostic conserve le même RHS, la même divergence, la même géométrie et le même warm start de pression pour tous les budgets.

Le rapport expose :

- budgets demandés et effectifs ;
- résidus `L1`, `L2` et `L∞` ;
- résidus restreints aux petites cellules ;
- ratios depuis le premier point et depuis le point précédent ;
- variation de pression après retrait de la jauge additive ;
- plancher de résidu ;
- hausses non monotones ;
- premier retour décroissant ;
- recommandation heuristique ;
- nombre et volume des readbacks ;
- temps CPU du setup et des chemins de pression.

Le résultat devient obsolète après modification de la révision collision, du mode ou de la méthode d’aperture, de la stabilisation, du seuil de fraction fluide ou du temps simulé. Aucun readback n’est exécuté par frame.

## Diagnostic relatif à la paroi mobile

L’action **Mesurer flux relatif** produit un rapport autonome `schemaVersion: 1` avec la méthode `warped-reference-sdf-relative-moving-wall-flux-v1`.

Trois readbacks `RGBA16F` sont réalisés uniquement à la demande :

```text
velocity
smoke + temperature + age
divergence
```

Le rapport distingue :

- flux absolu `u · n` ;
- flux relatif `(u - u_wall) · n` ;
- pénétration relative et aire d’interface échantillonnée ;
- vitesse RMS et maximale de la paroi ;
- fumée, température et vitesse relative dans le solide warpé ;
- divergence globale et à l’interface ;
- pose de référence, pose courante, couplage et glissement ;
- `sampleStride` lorsque le diagnostic sous-échantillonne la grille.

Le rapport devient obsolète après changement de pose de référence, révision collision, profil, backend ou génération runtime. Aucun readback n’est effectué par frame.

## Validation collision

Un readback ponctuel déclenché par l’utilisateur mesure :

- flux normal entrant et sortant ;
- ratio de pénétration ;
- fumée, température et vitesse dans le solide ;
- divergence globale et d’interface ;
- reconstructions 1/10/50 et cache.

Ce diagnostic est fondé sur l’interface SDF échantillonnée. Il ne constitue pas une intégrale cut-cell conservative.

## Baseline navigateur

Les campagnes Quick, Standard, Stress et Soak produisent :

- environnement et capacités ;
- métriques CPU/GPU ;
- validation collision ;
- stabilité de la révision ;
- capture PNG et SHA-256 ;
- restauration de scène ;
- classification GO, GO conditionnel ou NO-GO.

## Rapport JSON schema 25

Le rapport général utilise `schemaVersion: 25` et inclut :

- environnement, profil, domaine et capacités ;
- scène multi-émetteurs ;
- persistance et migration ;
- trois champs collision ;
- apertures partagées et fallback ;
- validation collision ;
- baseline ;
- calibration ;
- référence géométrique ;
- étude conservative des petites cellules ;
- diagnostic runtime clamp/redistribution du RHS GPU ;
- diagnostic de convergence de pression ;
- diagnostic relatif à la paroi mobile ;
- mode, force et seuil de la redistribution GPU du RHS ;
- limites d’interprétation.

Aucune télémétrie distante n’est envoyée.

## Mouvement rigide sélectionné

Le rapport `schemaVersion: 25` expose :

- mode demandé et état actif ;
- `reference-field-rigid-warp-moving-wall-v1` ;
- `warped-sdf-face-fraction-v1` ;
- émetteur et révision de référence ;
- vitesses linéaire et angulaire ;
- clamps cinématiques ;
- couplage de paroi ;
- raison de fallback.

Ces métriques ne nécessitent aucun readback volumique. Elles décrivent l'état CPU/uniform du runtime, pas une preuve de non-pénétration GPU. Le diagnostic utilisateur séparé ajoute les trois readbacks ponctuels et mesure le flux relatif sans modifier la boucle par frame.

## Campagne scriptée de mouvement rigide

L'action **Lancer la trajectoire** produit un rapport autonome `schemaVersion: 1` avec la méthode `scripted-relative-wall-trajectory-campaign-v1`. Elle résume pénétration relative, flux entrant, fumée dans le solide, divergence, vitesse de paroi, erreur de suivi, FPS, coûts CPU et timestamps GPU disponibles. Les readbacks sont ponctuels. Le rapport runtime `schemaVersion: 25` peut embarquer le dernier résultat ; l'API navigateur `apiVersion: 10` publie `__FLAME_LAB_RIGID_MOTION_CAMPAIGN_RESULT__`.
