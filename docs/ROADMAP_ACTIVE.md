# Roadmap active — Flame Lab

Version active : `0.7.0-alpha.1`. Produit par défaut : **studio Flame Core v2**, après accord utilisateur et fusion C13. [Bascule C8](./refonte/journal/C8.md). Le legacy est gelé sous `legacy.html`.

Version active depuis le 19 octobre 2026, après accord utilisateur : [C26](./refonte/journal/C26.md). Commits locaux sans push ni GitHub Action.

## Livraison historique du legacy au 17 octobre

| Phase | État et prochaine vérification |
| --- | --- |
| 0 — Sauvegarde | État initial sauvegardé ; études R2 grain/déplacement gelées sauf hypothèse nouvelle. |
| 1 — Premier wow | Préférence qualité, transition avec aperçu, accueil Bois, barre et Simple/Expert livrés. Accueil courant mesuré depuis l’état prêt, images à +3 s relues ; première image non instrumentée. |
| 2 — Réalisme | Moyenne du volume, couleurs A/B, AgX/halo, lumière au temps simulé et braises livrés. Détail conservé en Expert sans promotion, choix utilisateur confirmé. Warp facultatif refusé, retiré. |
| 3 — Échelle | Six recettes et trois scènes recadrées ; hauteurs contrôlées avec exceptions utilisateur Braise/Fumée froide/Nappe épuisée. Bougie retenue par l’utilisateur et médias régénérés. |
| 4 — Fun | Neuf lots livrés dans leurs portées : Lance, Allumette, consommation, eau/vapeur, souffle, explosion, son, défis, photo/clip. VFX prescrits, sans revendication de physique. |
| 5 — Finition | [Baseline défaut/accueil](./BASELINE_FUN_REALISME_2026_10_17.md) publiée : garde relative Fluide PASS, p95 absolu hors seuil sous charge. Synthèse achevée ; version proposée sans application. |

Les preuves courantes, refus et rollbacks sont dans [les notes du plan](./journal/PLAN_CODEX_2.3_COEURS_CHAUDS.md) et `project-status.json.validation`. Les archives détaillées restent [consultables](./history/ROADMAP_AVANT_SYNTHESE_2026_10_17.md) ; elles ne qualifient aucun build ultérieur. Les mesures locales portent la mention « machine partagée » et ne donnent pas un coût GPU causal isolé.

La proposition legacy `0.6.7-alpha.1` (« look et jouets ») reste historique. La version produit courante est `0.7.0-alpha.1`, activée après accord utilisateur.

## Socle et gates conservés

- Prochaine gate du legacy, qui ne bloque plus le produit Flame Core v2 : `0.6.6-browser-scripted-rigid-motion-campaign-validation`, sur Windows 11 / Chrome/Edge / NVIDIA ; aucune preuve Apple Metal ne la clôt. R6/R7 restent conditionnés par les preuves de couplage causal.
- Solide sélectionné : `reference-field-rigid-warp-moving-wall-v1`, apertures `warped-sdf-face-fraction-v1`, frontière relative `v + omega × (x-c)` ; diagnostic `warped-reference-sdf-relative-moving-wall-flux-v1`. Aucun voxel rebuild ni readback volumique par frame.
- Apertures : `geometric-supersampled`, `geometric-contour`, `geometric-cutcell` gardent leurs domaines de validité, fallback SDF et limites ; `shared-face-boolean-union-divergence-volume-v2` reste une référence géométrique, pas une union booléenne 3D générale.
- Petites cellules : clamp par défaut ; `redistribute-rhs` (`open-face-weighted-pressure-rhs-gather-v1`) et `redistribute-rhs-ownership` (`csr-ownership-weighted-pressure-rhs-gather-v1`) opt-in ; garde `clamp-one-ring-csr-ownership-gpu-divergence-parity-v2` conservée.
- Oracles CPU : `open-face-priority-overlapping-neighborhood-v1` et `equal-ownership-weighted-state-redistribution-v1` ne certifient pas l’exécution GPU. Sweep pression `same-rhs-same-warm-start-jacobi-iteration-sweep-v1`, budgets 2 / 4 / 6 / 8 / 12 / 16, déclenchement explicite.
- Rapport runtime `schemaVersion: 25`, document/autosave 11, configuration 1, bundle 2, API navigateur 10 ; anciennes scènes conservées par défauts neutres et migrations. [Contrat de sérialisation](./SCENE_SERIALIZATION_AND_PROFILE_MIGRATION.md).
- Deux backends gelés ensemble dans le legacy : Volume3D alpha et Planar2D v0.3. [Roadmap liquide 2D](./ROADMAP_FLAME_LAB_2D_2026_09_25.md) distincte de la validation GPU 3D.

Les investigations de multirésolution, transport, sparse et Slang restent conditionnelles à leurs diagnostics et gates ; ce plan visuel ne les promeut pas.
