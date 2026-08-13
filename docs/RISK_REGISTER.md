# Registre des risques

Échelle : probabilité `Faible/Moyenne/Élevée`, impact `Modéré/Élevé/Critique`.

| ID | Risque | Prob. | Impact | Déclencheur observable | Mitigation | Décision/owner |
|---|---|---|---|---|---|---|
| R-01 | installation npm ou versions indisponibles | Moyenne | Critique | `npm install`/build échoue | versions exactes, lockfile revu, CI `npm ci` | runtime alpha |
| R-02 | interop même `GPUDevice` fragile avec Three.js | Moyenne | Critique | textures non partageables, renderer crée un autre device | spike minimal, adaptateur isolé, version pinée | architecture |
| R-03 | régression WebGPU spécifique à r185 | Moyenne | Élevé | validation shader/renderer sur un navigateur | tests Chrome/Safari, patch local documenté, évaluer r186 après A2 | ADR |
| R-04 | backend Slang WGSL produit un shader invalide | Moyenne | Élevé | `getCompilationInfo()` ou pipeline échoue | compiler au build, artefact versionné, CI multi-browser | shaders |
| R-05 | mémoire 3D excessive | Élevée | Critique | allocation échoue, device lost, tab tué | profils Safe→Ultra, estimation mémoire, allocation test | performance |
| R-06 | coût de raymarch dominant | Élevée | Élevé | render GPU > budget | resolution scale, steps, denoise adaptatif, temporal | rendu |
| R-07 | pression Jacobi insuffisante | Élevée | Modéré/Élevé | divergence élevée, volume « gonfle » | métrique divergence, profils itérations, multigrille futur | simulation |
| R-08 | port de parité et refactor mélangés | Élevée | Élevé | impossible de localiser une différence visuelle | PR séparées, snapshots, copie upstream immuable | processus |
| R-09 | émission dépendante de la tessellation | Certain upstream | Élevé produit | modèles différents émettent à débit incohérent | `AreaWeightedSurfaceEmitter` après parité | A3 |
| R-10 | fumée traverse les objets | Certain upstream | Élevé produit | absence de champ solide | primitives puis voxel/SDF | A4 |
| R-11 | « extinction » marketing non causale | Moyenne | Élevé confiance | bouton coupe seulement température | terminologie, diagnostics fuel/O₂/chaleur | produit |
| R-12 | UI masque le viewport et devient « slop » | Moyenne | Modéré | panneaux flottants permanents, texte partout | workbench spec, contextualité, Base UI/StyleX | UI |
| R-13 | React provoque re-renders/allocations par frame | Moyenne | Élevé | Profiler, GC, stutter | moteur impératif, refs, store à fréquence réduite | frontend |
| R-14 | lifecycle incomplet | Élevée | Critique | reset/switch augmente mémoire ou erreurs GPU | registre ressources, tests stress, dispose idempotent | runtime |
| R-15 | device lost non récupéré | Moyenne | Élevé | écran figé/noir | état sérialisable, reconstruction explicite | runtime |
| R-16 | API privée Three.js introduite | Moyenne | Élevé | upgrade casse silencieusement | interdiction par défaut, adaptateur + ADR + test version | architecture |
| R-17 | code GPL/AGPL/sans licence copié | Faible/Moyenne | Critique | audit provenance incomplet | allowlist, notices checker, revue licence | legal |
| R-18 | CI donne un faux sentiment de compatibilité GPU | Élevée | Élevé | tests headless sans GPU réel | distinguer static/build/runtime, matrice matériel | QA |
| R-19 | benchmark non déterministe | Élevée | Modéré | résultats très variables | seed, warmup, durée fixe, presets versionnés | performance |
| R-20 | propagation sur UV impossible sur certains GLB | Moyenne | Élevé | UV absentes/chevauchées | graphe de triangles ou volume solide comme alternative | A6 |
| R-21 | voxelisation de mesh ouvert ambiguë | Élevée | Élevé | intérieur/extérieur instable | diagnostic, modes shell/solid, exigence watertight optionnelle | A4 |
| R-22 | obstacles dynamiques trop coûteux | Élevée | Élevé | voxel/SDF rebuild par frame | fréquence réduite, primitives, narrow band, cache | A4/A7 |
| R-23 | tableau de chimie trop volumineux | Moyenne | Élevé | LUT mémoire/bande passante | dimensions réduites, compression, offline profiles | B2 |
| R-24 | backend 2D et 3D divergent en UX | Élevée | Modéré | paramètres incohérents | CommonParameters + panneaux spécifiques | produit |
| R-25 | mise à niveau Three.js prématurée | Moyenne | Élevé | changement TSL/Inspector/VolumeNodeMaterial | pin r185 jusqu’à parité/modularisation | dépendances |
| R-26 | ressource GPU acquise après cleanup asynchrone | Faible après mitigation, à tester | Critique | mount/unmount rapide laisse device/renderer sans teardown | `DisposableScope` late-dispose + test StrictMode | runtime alpha |
| R-27 | temps affiché différent du temps effectif CFL | Élevée quand clamp actif | Élevé scientifique | compteur CPU avance plus vite que l’intégration shader | horloges distinctes, buffer de temps GPU, readback diagnostic faible fréquence | observabilité/Track B |

## Risques bloquants avant promotion beta

1. R-01 : installation, lockfile et build ;
2. R-02 : identité du GPUDevice partagé ;
3. R-04 : compilation shader réelle ;
4. R-14/R-26 : lifecycle et acquisitions tardives ;
5. R-17 : provenance ;
6. baseline performance Volume3D.

## Risques bloquants avant import GLB

1. R-09 : émission par aire ;
2. R-20 : stratégie propagation future ;
3. R-21 : meshes ouverts ;
4. taille/complexité maximale des assets ;
5. politique locale des fichiers.

## Format d’ajout d’un risque

```text
ID
description falsifiable
probabilité
impact
signal observable
prévention
mitigation
fallback
owner/jalon
date de revue
```

Un risque ne doit pas être supprimé parce qu’il a été mitigé ; le marquer `closed` avec preuve et date.
