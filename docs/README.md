# Documentation Flame Lab

Point d'entrée documentaire du dépôt. Le [README racine](../README.md) décrit
le lancement Portly et les commandes courantes. La refonte Flame Core v2 est
la priorité produit ; les documents legacy conservent leurs chemins pour les
scripts d'archivage et leurs propres contrats de validation.

## Refonte

- [Bilan et architecture cible Flame Core v2](refonte/BILAN_ET_REFONTE_2026_10_17.md).
- [Briefs des lots et conditions de bascule](refonte/CODEX_BRIEFS.md).
- [Façade du cœur](../src/core/FlameCore.ts), [recettes](../src/core/presets.ts) et [qualité adaptative](../src/core/quality.ts).
- [Solveur TSL](../src/core/sim/FlameSolver.ts), [miroir CPU du modèle visuel](../src/core/sim/combustion.ts) et [multigrille de référence](../src/core/sim/multigrid.ts).
- [Rendu volumique](../src/core/render/FlameVolumeRenderer.ts) et [miroir CPU de l'émission visuelle](../src/core/render/flameShading.ts).
- [Outils visuels](../src/core/tools.ts), [obstacles statiques](../src/core/obstacles/README.md) et [persistance, partage, photo](../src/core/persistence/README.md).
- [Studio par défaut](../index.html), [banc `core.html`](../core.html) et [alias de partage `next.html`](../next.html).
- [Bascule C8 et vérifications](refonte/journal/C8.md).

Un seul renderer/device par page, aucune ressource GPU dans le state React,
aucun readback dans la boucle de frame et `dispose()` idempotent : voir les
[invariants et périmètres des lots](refonte/CODEX_BRIEFS.md).

## Cœur legacy

Ces références décrivent Volume3D, Planar2D et les études gelées sous [legacy.html](../legacy.html). Leurs
gates restent distinctes des critères de sortie de la refonte.

- [État machine](../project-status.json), [jalon 0.6](MILESTONE_0_6_ALPHA.md) et [roadmap legacy](ROADMAP_ACTIVE.md).
- [Runtime Volume3D](VOLUME3D_RUNTIME.md), [carte détaillée du legacy](REPOSITORY_MAP.md) et [domaine et métriques](VOLUME_DOMAIN_AND_METRICS.md).
- [Émetteurs et timeline](MULTI_EMITTER_TIMELINE.md), [import GLTF](GLTF_IMPORT_AND_SURFACE_EMITTER.md) et [collisions](SOLID_VOXELIZATION_AND_COLLISIONS.md).
- [Apertures partagées](SHARED_FACE_APERTURE_FIELDS.md), [quadrature contour](GEOMETRIC_CONTOUR_SOLVER_APERTURES.md), [volumes géométriques](GEOMETRIC_CELL_VOLUME_FRACTIONS.md) et [référence indépendante](GEOMETRIC_FACE_FRACTIONS_REFERENCE.md).
- [Projection de pression](FACE_APERTURE_PRESSURE_PROJECTION.md), [calibration et oracle CPU](APERTURE_CALIBRATION_AND_CPU_ORACLE.md) et [clipping de référence](FACE_TRIANGLE_CLIPPING_REFERENCE.md).
- [Redistribution RHS GPU](SMALL_CELL_GPU_RHS_REDISTRIBUTION.md), [diagnostic RHS](SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md), [convergence de pression](PRESSURE_CONVERGENCE_DIAGNOSTICS.md) et [oracle de redistribution d'état](SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md).
- [Solide rigide sélectionné](RIGID_MOVING_SOLIDS.md), [diagnostic de paroi mobile](RIGID_MOVING_WALL_DIAGNOSTICS.md) et [campagne scriptée](RIGID_MOTION_VALIDATION_CAMPAIGN.md).
- [Scènes et migrations](SCENE_SERIALIZATION_AND_PROFILE_MIGRATION.md), [bundles](SCENE_BUNDLE_FORMAT.md), [remapping conservatif](CONSERVATIVE_FIELD_MIGRATION.md) et [historique et assets](SCENE_HISTORY_AND_ASSET_GC.md).
- [Roadmap Planar2D et liquides](ROADMAP_FLAME_LAB_2D_2026_09_25.md) et [oracles CPU liquides](../scripts/liquids/reference/README.md).

## Études historiques

Les résultats datés gardent la portée, les limites et l'identité de leur source.
Ils ne constituent pas une validation du nouveau cœur.

- [Ancien README intégral et liens des études d'octobre](history/README_ETUDES_2026_10.md).
- [État détaillé avant la synthèse du 17 octobre](history/ETAT_PROJET_AVANT_SYNTHESE_2026_10_17.md).
- [Bilan de recherche du 14 octobre](BILAN_RECHERCHE_ET_ROADMAP_2026_10_14.md).
- [Plan fun et réalisme du 16 octobre](PLAN_CODEX_FUN_REALISME_2026_10_16.md) et [baseline du 17 octobre](BASELINE_FUN_REALISME_2026_10_17.md).
- [Anciens handoffs archivés](../archive/README.md) et [références tierces](../references/README.md).

## Validation

- `npm run test:core` → `core:check` : tests CPU du cœur, des outils, de la qualité, des obstacles et de la persistance.
- `npm run typecheck` : contrôle TypeScript ; `npm run docs:check` : contrats documentaires et liens locaux.
- `npm run check` → `validate:project` : chaîne complète conservée, cœur et legacy ; voir les [scripts npm](../package.json).
- [Protocole global](../VALIDATION.md), [validation legacy 0.6](VALIDATION_0_6_ALPHA.md) et [guide du jalon legacy](../START_HERE.md).
- [Baseline navigateur legacy](BROWSER_BASELINE_AUTOMATION.md), [reproductibilité](REPRODUCIBILITY.md), [provenance de build](BUILD_PROVENANCE.md) et [politique CI](CI_POLICY.md).
- [Changelog](../CHANGELOG.md) et [notices tierces](../THIRD_PARTY_NOTICES.md).

Les preuves dans `artifacts/` et `output/` sont locales et ignorées par git.
Dans les worktrees de refonte, ces dossiers sont des liens vers la copie
principale. Un artefact absent doit être signalé sans retirer son contrat.
Les mesures navigateur et GPU doivent être exécutées et rapportées séparément.
