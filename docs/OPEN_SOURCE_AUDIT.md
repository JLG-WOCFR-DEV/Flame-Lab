# Audit open source — Flame Lab

Ce document distingue code intégrable, source d’inspiration et outil de validation. Toute intégration effective doit être re-vérifiée au moment du fetch.

## Matrice

| Projet | Usage potentiel | Licence observée | Décision actuelle |
|---|---|---|---|
| Three.js `webgpu_volume_fire` r185 | backend volumétrique initial | MIT | intégrer/pinner avec notice |
| `three-fluid-fx` | référence 2D WebGPU/TSL, BFECC, heat distortion | MIT | étudier, copier seulement si utile |
| `THREE.Fire` | feu procédural et LOD | MIT | candidat backend léger |
| Plume | braises, étincelles, particules GPU | MIT, projet pré-1.0 | évaluer après A2 |
| Incendium | multigrille/volume WebGPU optimisé | MIT | référence technique, extraction prudente |
| Roquefort | solveur volumétrique avancé | AGPL-3.0 | ne pas copier sans choix AGPL |
| Andrew Chan fire simulation | référence pédagogique 2D | aucune licence explicite observée | concepts seulement |
| Cantera | thermochimie/table generation | BSD | outil hors ligne futur |
| FDS | validation incendie/LES | licence projet à vérifier par version | outil externe, pas runtime |
| PeleLMeX | low-Mach réactif/AMR | BSD-3-Clause | référence/validation externe |
| Mantaflow | fluides graphics/research | Apache-2.0 | référence algorithmique |
| Jet/CubbyFlow | architecture solveurs fluides | MIT | référence/tests |
| PhiFlow | PDE différentiables | MIT | R&D inverse/ML éventuelle |
| Taichi | prototype GPU Python | Apache-2.0 | outil de prototypage éventuel |

## Three.js r185 : contenu réutilisable

Référence pinée :

```text
repository: https://github.com/mrdoob/three.js
tag: r185
file: examples/webgpu_volume_fire.html
license: MIT
```

Le fichier fournit une base proche de la cible visuelle :

- texture 3D de simulation ;
- velocity/density-temperature-age ping-pong ;
- advection ;
- curl noise/turbulence ;
- flottabilité ;
- divergence, Jacobi et projection ;
- émission à partir de la théière ;
- ray marching via `VolumeNodeMaterial` ;
- éclairage/ombres ;
- débruitage/bloom ;
- Inspector et sorties de diagnostic.

### Politique de copie

Lors de l’intégration :

1. récupérer depuis le tag exact ;
2. conserver la licence MIT ;
3. enregistrer SHA-256 ;
4. noter la date et le fichier source ;
5. identifier les sections copiées/modifiées ;
6. ne pas supprimer les notices d’auteur ;
7. mettre à jour `THIRD_PARTY_NOTICES.md` ;
8. éviter de prétendre que la physique upstream a été écrite localement.

## `three-fluid-fx`

Usage possible :

- backend 2D simplifié ;
- référence d’intégration Three.js/TSL ;
- BFECC ;
- flowmaps ;
- distorsion thermique ;
- exemple React/R3F si une migration est décidée plus tard.

Limites :

- 2D ;
- VFX, pas CFD scientifique ;
- ne remplace pas automatiquement le solveur MAC v0.3 ;
- évaluer formats, bindings et maintenance avant copie.

Décision : ne pas remplacer le backend actuel sans benchmark et comparaison fonctionnelle.

## `THREE.Fire`

Usage possible :

- niveau de détail distant ;
- mobile ;
- nombreuses petites flammes ;
- preview rapide avant chargement du volume.

Limites : feu procédural/raymarché, pas simulation fluide volumétrique complète.

Décision : candidat `ProceduralLOD`, non prioritaire avant A2.

## Plume

Usage possible :

- étincelles ;
- braises ;
- cendres ;
- fumée particulaire secondaire ;
- soft particles ;
- collision SDF ;
- lumière pilotée par particules.

Risques :

- API pré-1.0 ;
- coût d’intégration et dépendance supplémentaire ;
- vérifier WebGPU/Three.js versions exactes.

Décision : spike séparé après stabilisation du volume.

## Incendium et Roquefort

Incendium est une référence MIT intéressante pour :

- multigrille 3D ;
- Gauss–Seidel rouge-noir ;
- volumes WebGPU ;
- optimisation de demoscene.

Le code peut être compact, fortement couplé et peu documenté. Extraire des idées ou des morceaux isolés avec tests.

Roquefort est sous AGPL-3.0. Ne pas copier son code dans un produit qui n’a pas explicitement adopté cette licence. Les idées algorithmiques documentées restent étudiables ; toute réutilisation de code exige une décision juridique/produit.

## Dépôts sans licence

Un dépôt public sans fichier de licence n’accorde pas automatiquement le droit de copier ou redistribuer. Utiliser seulement :

- les explications ;
- les équations ;
- les références bibliographiques ;
- une réimplémentation indépendante.

Andrew Chan reste une excellente ressource pédagogique, mais son code ne doit pas être copié tant que la licence n’est pas clarifiée.

## Outils scientifiques externes

### Cantera

Usage : génération hors ligne de tables thermochimiques, flammes 1D, vitesse de flamme, counterflow et extinction.

Ne pas embarquer une chimie détaillée complète dans chaque voxel web en temps réel. Préférer LUT/table flamelet.

### FDS

Usage : cas de référence chaleur/fumée/panache/incendie. Ne pas présenter une comparaison qualitative comme validation exhaustive.

### PeleLMeX

Usage : données/références low-Mach multi-espèces sur cas contrôlés. Coût HPC, pas runtime navigateur.

## Format obligatoire de notice

Ajouter une entrée de ce type :

```text
Project: <nom>
Repository: <URL>
Tag/commit: <révision>
Fetched: <date ISO>
Source files: <liste>
License: <licence>
SHA-256: <hash>
Local modifications:
- <description>
```

Pour les fichiers copiés, conserver également les en-têtes applicables.

## Références

- `references/upstream/threejs-r185/FETCH_INSTRUCTIONS.md`
- `THIRD_PARTY_NOTICES.md`
- `HANDOFF_COPILOT.md`
- `docs/DECISION_LOG.md`
