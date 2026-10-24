# Documentation Flame Lab

Point d'entrée documentaire du dépôt. Le [README racine](../README.md) décrit
le lancement Portly et les commandes courantes. La refonte Flame Core v2 est
la priorité produit ; les documents legacy conservent leurs chemins pour les
scripts d'archivage et leurs propres contrats de validation.

- [Mise à jour des dépendances du 23 octobre 2026 et TypeScript 7.1 bêta](DEPENDENCY_UPDATE_2026_10_23.md).
- [Effect : persistance des scènes, autosauvegarde et partage](EFFECT_PERSISTENCE_2026_10_24.md).
- [Effect : photo PNG et ressources des campagnes navigateur](EFFECT_CAPTURE_CAMPAIGNS_2026_10_23.md).
- [Effect : scopes des décors et Workers, libération asynchrone du cœur](EFFECT_DECORS_WORKERS_2026_10_23.md).

## Refonte

- [Bilan et architecture cible Flame Core v2](refonte/BILAN_ET_REFONTE_2026_10_17.md), complété par les [qualifications consolidées (§7)](refonte/BILAN_ET_REFONTE_2026_10_17.md#7-qualification-du-19-octobre-vague-6-et-c25).
- [Briefs des lots et conditions de bascule](refonte/CODEX_BRIEFS.md).
- [Façade du cœur](../src/core/FlameCore.ts), [recettes](../src/core/presets.ts) et [qualité adaptative](../src/core/quality.ts).
- [Solveur TSL](../src/core/sim/FlameSolver.ts), [miroir CPU du modèle visuel](../src/core/sim/combustion.ts) et [multigrille de référence](../src/core/sim/multigrid.ts).
- [Rendu volumique](../src/core/render/FlameVolumeRenderer.ts) et [miroir CPU de l'émission visuelle](../src/core/render/flameShading.ts).
- [Outils visuels](../src/core/tools.ts), [obstacles statiques](../src/core/obstacles/README.md) et [persistance, partage, photo](../src/core/persistence/README.md).
- [Studio par défaut](../index.html), [banc `core.html`](../core.html) et [alias de partage `next.html`](../next.html).
- [Bascule C8 et vérifications](refonte/journal/C8.md).

Le studio `/` est le défaut ; le banc sert aux mesures ponctuelles.
Version active **0.7.0-alpha.1** depuis le 19 octobre 2026, après accord
utilisateur ([C26](refonte/journal/C26.md)).
La [PR #1](https://github.com/JLG-WOCFR-DEV/Flame-Lab/pull/1) est fusionnée depuis
le 18 octobre (état vérifié le 19 octobre, contrairement au brief C19).
La [PR #2](https://github.com/JLG-WOCFR-DEV/Flame-Lab/pull/2) est **fusionnée**
depuis le 20 octobre à 06:41:02 UTC (`b9aed89`), sur accord de l’utilisateur.

Un seul renderer/device par page, aucune ressource GPU dans le state React,
aucun readback dans la boucle de frame et `dispose()` idempotent : voir les
[invariants et périmètres des lots](refonte/CODEX_BRIEFS.md).

## Journaux des lots

C1–C28 et R1–R8 sont intégrés au 20 octobre. C1–C18 et R1–R8 formaient
la base de C19 ; C19–C28 ont été intégrés ensuite. Chaque ligne conserve
la portée vérifiée dans son lot ; les qualifications ultérieures sont au §7 du bilan.
Les lots sans journal dédié renvoient à une [synthèse rétrospective sourcée](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md),
avec leurs rapports finaux locaux et leurs commits de fusion.

- [C1](refonte/journal/C1.md) — Préchauffage, aperçu et qualité adaptative : livré ; démarrage simulé froid <2 s et p95 non garantis.
- [C2](refonte/journal/C2.md) — Six recettes visuelles : livrées, planches relues ; accord utilisateur ultérieur consigné dans C8.
- [C3](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c3) — Studio React : livré, contrôles CPU/navigateur et build multipage déclarés PASS ; tactile réel non vérifié.
- [C4](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c4) — Outils visuels et sessions temporelles : livrés, CPU/typage PASS ; GPU non vérifié dans le lot.
- [C5](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c5) — Obstacles statiques en Worker : livrés, tests et démonstration GLB PASS ; pénétration GPU quantitative non vérifiée.
- [C6](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c6) — Document v1, autosave, partage et photo : livrés, CPU et essais navigateur PASS ; raccord produit ultérieur C9.
- [C7](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c7) — Documentation et alias npm : livrés, documentation/validation PASS ; aucun essai GPU.
- [C8](refonte/journal/C8.md) — Bascule du studio par défaut : livrée après accord utilisateur ; builds, captures et parcours Electron PASS.
- [C9](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c9) — Intégration persistance/photo/cadrage et explosion : livrée, parcours navigateur PASS ; performance non mesurée.
- [C10](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c10) — Son du studio : livré, tests et parcours Chrome PASS ; timbre subjectif non vérifié.
- [C11](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c11) — Scènes décorées : livrées, parcours WebGPU PASS ; contact fumée/plafond non confirmé dans le lot.
- [C12](refonte/journal/C12.md) — Baseline six recettes S/M/L : campagne valide ; objectifs M non atteints sur toute la matrice.
- [C13](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c13) — Hotte et conduit : livrés, fumée observée en S/M ; performance non mesurée.
- [C14](refonte/journal/C14.md) — Stabilité temporelle : second essai livré et contrôlé ; grain réduit, cadence complète non mesurée.
- [C15](refonte/journal/C15.md) — Aperçu animé au démarrage : livré, cible visuelle <2 s observée ; simulation <2 s non garantie.
- [C16](refonte/journal/C16.md) — Buffers CPU réutilisés : livré ; zéro allocation global non acquis, gain causal du p95 non démontré.
- [C17](refonte/journal/C17.md) — Diagnostic GPU et défaut Bois à l’échelle 0,5 : livrés ; seuil atteint dans les deux fenêtres finales Bois, pas de garantie globale.
- [C18](refonte/journal/C18.md) — Saut d’espace vide : livré ; performance et fidélité contrôlées sur trois recettes M à qualité figée.
- [C19](refonte/journal/C19.md) — Consolidation documentaire C1–C18/R1–R8 : livrée, contrôles verts ; aucune nouvelle mesure GPU.
- [C20](refonte/journal/C20.md) — Premier lancement et tactile : livrés, choix initial S/M et parcours Chrome mobile émulé PASS ; appareil mobile réel non vérifié.
- [C21](refonte/journal/C21.md) — Matrice du studio adaptatif : qualifiée, six recettes M, 48/48 fenêtres et scénarios d’interaction PASS sur le Mac M4 partagé.
- [C22](refonte/journal/C22.md) — Détection image de la flamme simulée : qualifiée avant C25, 72/72 sous 2 s selon le masque 20 % ; ne désigne pas le tout premier pixel lumineux.
- [C23](refonte/journal/C23.md) — Planche Bougie M/L, Bois et Torche : livrée et inspectée ; jugement utilisateur clos après C25, sans verdict artistique déduit des indicateurs.
- [C24](refonte/journal/C24.md) — Liens profonds et menus Electron natif : qualifiés en développement, 19/19 cas PASS ; LaunchServices et app empaquetée signée non vérifiés.
- [C25](refonte/journal/C25.md) — Retouche de Bois/Torche : rendu accepté par l’utilisateur, fluidité remesurée PASS ; délai C22 de Bois dépassé à cette étape, repris par C27.
- [C26](refonte/journal/C26.md) — Version 0.7.0-alpha.1 : active après accord utilisateur ; contrôles PASS, preuves et formats historiques conservés.
- [C27](refonte/journal/C27.md) — Prise du feu de Bois : livrée, 12/12 sous 2 s selon C22 et 4/4 fenêtres studio PASS ; nouvelle planche non rejugée par l’utilisateur.
- [C28](refonte/journal/C28.md) — Navigateurs macOS : Edge/WebKit Playwright qualifiés pour démarrage, rendu et fluidité sur trois recettes M, réserves sur le délai de Bois ; Firefox/Safari réel non qualifiés ; message sans WebGPU PASS.
- [R1](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r1) — Reset en pause et tests app dans la validation : corrigés, régression CPU PASS ; navigateur non exécuté.
- [R2](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r2) — Pause conservée après reconstruction/réessai : corrigée, tests PASS ; WebGPU natif non vérifié.
- [R3](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r3) — Simulation figée avec rendu actif en pause : corrigée, tests PASS ; navigateur non exécuté.
- [R4](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r4) — Liens profonds `flame-lab://` : livrés, smoke Electron PASS ; ouverture système de l’app empaquetée non vérifiée.
- [R5](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r5) — Query stricte des partages : corrigée, routage simulé PASS ; Electron natif non lancé.
- [R6](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r6) — Recette/réglages/caméra conservés en quittant une scène : corrigés, régression PASS ; navigateur non exécuté.
- [R7](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r7) — Alias, logo et banc sous CSP Electron : corrigés, build et navigation Electron PASS.
- [R8](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r8) — Liens profonds en développement : corrigés, routage simulé PASS ; Electron natif non lancé.

[C29 — sources et contrôles de cette consolidation documentaire](refonte/journal/C29.md).
Les R6/R7 ci-dessus sont des correctifs de refonte, distincts du couplage causal
historique R6/R7 encore ouvert dans le legacy.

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
