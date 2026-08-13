# Profilage GPU par timestamp queries

## Feature gate

`timestamp-query` est facultative. Le runtime :

1. vérifie `adapter.features` ;
2. tente de demander un device avec la feature lorsqu’elle existe ;
3. retente sans cette feature si un navigateur ou pilote l’annonce mais rejette la demande ;
4. construit le snapshot depuis `device.features` et `device.limits` ;
5. active `trackTimestamp` dans `WebGPURenderer` seulement si le device final expose la feature.

L’application reste fonctionnelle sans cette feature et ne conserve qu’un seul `GPUDevice` actif.

## Résolution basse fréquence

Three.js gère deux pools :

```text
compute
render
```

Flame Lab appelle `resolveTimestampsAsync()` pour les deux pools environ toutes les 250 ms (Volume3D) / 500 ms (Planar2D). Ce rythme limite l’accumulation de query pairs lorsque la simulation utilise de nombreux dispatches : la résolution reste diagnostique, jamais par frame.

## Valeurs HUD continues

```text
frametime rAF courant / p50 / p95 (intervalle affichage, pas le travail CPU)
GPU compute courant / p50 / p95
GPU render courant / p50 / p95
nombre de résolutions enregistrées
état unavailable / warming / active / error
```

Les valeurs compute et render sont des agrégats de pools. Elles ne décrivent pas nécessairement exactement la même image présentée et ne doivent pas être additionnées comme un profil de pass parfaitement synchronisé.

## Capture ponctuelle des groupes (Volume3D v2)

Méthode machine-readable : `three-r185-compute-group-capture-v2` (`schemaVersion: 2`).

Sur action utilisateur uniquement, le moteur fractionne **un seul sous-pas** en soumissions timestampées :

| id | Groupe | `GPU_COMPUTE_GROUP_IDS` |
|---|---|---|
| `maintenance` | clear timeline / reset pression | `9_100_001` |
| `advection` | advection + divergence | `9_100_002` |
| `pressure` | itérations Jacobi (budget hybride) | `9_100_003` |
| `projection` | projection + advection scalaires | `9_100_004` |
| `emission` | samples surface + resolve | `9_100_005` |
| `occupancy` | coarse density max-pool 4³ | `9_100_006` (dédié) |

Le batch non-capturé continue d’utiliser l’id agrégé `simulation` (`9_100_000`). L’occupancy **ne réutilise plus** cet id lors d’une capture.

### Rapport v2

Chaque rapport enrichit les groupes avec :

- `durationMs`, `dispatches`, `shareOfCaptured`, `msPerDispatch` ;
- `sampleSpreadMs` (max − min) en mode médiane multi-échantillon ;
- `capturedGroupMs`, `frameResidualComputeMs`, `substepShareOfFrameCompute` ;
- `bottleneckGroupId` ;
- `context` (qualité, grille, pression effective, hybrid, ray/scale, canvas, adaptateur) ;
- `captureMode` : `single` | `multi-sample-median`.

`frameResidualComputeMs = max(0, totalComputeMs − capturedGroupMs)` n’est **pas** un trou de groupes manquants : il inclut d’autres sous-pas de la frame, du compute hors capture et l’overhead de split. Les durées de groupe servent à l’**attribution**, pas à une baseline FPS.

### Médiane ×3

Le panneau propose une capture médiane de 3 sous-pas indépendants (plafond 5). Chaque échantillon reste une capture split-submit ; l’agrégat calcule la médiane par groupe et pour les totaux frame. Aucun readback n’est ajouté à la boucle par frame.

### Planar2D (C5)

Action utilisateur uniquement, distincte du HUD basse fréquence :

- source : query-pairs WebGPU natives (`webgpu-timestamp-query-native`) ;
- échantillonnage : `requestAnimationFrame` du viewport (pas `resolveTimestampsAsync` Three comme baseline) ;
- défaut : médiane de **5** frames ;
- export JSON : même bouton / `flame-lab-gpu-pass-median5-…json` ;
- `totalRenderMs = 0` : le pool render Three n’est pas une baseline 2D.

### Export

Le bouton **Exporter JSON** écrit un fichier
`flame-lab-gpu-pass-{single|medianN}-{ISO}.json` via le téléchargement local déjà utilisé par les snapshots perf.

## Comportement en erreur

- `unavailable` : feature absente ;
- `warming` : feature active mais aucune mesure exploitable ;
- `active` : au moins une durée finie a été enregistrée ;
- `error` : la résolution a rejeté ; les métriques CPU restent valides et les nouvelles résolutions sont suspendues jusqu’au prochain reset.

## Coût et limites

La résolution implique une copie et un mapping interne à Three.js. Elle est réservée au diagnostic, asynchrone et basse fréquence. Un futur mode production pourra désactiver `trackTimestamp` entièrement.

Raymarch, ombre volumique, débruitage et bloom restent agrégés dans le pool **render** : `PostProcessing` r185 ne publie pas de labels publics stables pour les décomposer sans modifier Three.

La validation multi-navigateurs doit vérifier :

- absence de dépassement du pool ;
- absence de stutter visible lors de la résolution ;
- valeurs plausibles et stables ;
- teardown correct avec une résolution en attente ;
- comportement après device loss ;
- occupancy mesurée sous l’id dédié (pas confondue avec le batch simulation).

## Cohérence du lifecycle

Chaque résolution capture une génération de profiling. Un reset ou un teardown incrémente cette génération : une promesse GPU terminée tardivement ne peut donc pas réinjecter des mesures obsolètes dans le nouvel état.
