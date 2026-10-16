# Baseline du défaut après intégration du lissage — R0b

12 octobre 2026. Le défaut **bf4c/fe60** passe la matrice native 8×2, cinq répétitions : **80 fenêtres / 97 JSON / 93835 intervalles rAF**, relus indépendamment. Les **40 fenêtres Safe** respectent les seuils inchangés 55 FPS p50 / 20 ms rAF p95. Équilibré reste mesuré sans SLA. Le lissage reste désactivé par défaut ; sa [qualification manuelle](./QUALIFICATION_NATIVE_LISSAGE_EMISSION_R2_2026_10_12.md) garde sa portée distincte.

## Résultats

| Scénario | Safe FPS p50 / p95 rAF ms | Équilibré FPS p50 / p95 rAF ms | Temps simulé abandonné Équilibré, s |
| --- | ---: | ---: | ---: |
| Volume vide | 59.94 / 18.20 | 59.95 / 18.20 | 0.039 |
| Émission immobile | 59.95 / 18.30 | 59.77 / 18.00 | 1.229 |
| Turbulence forte | 59.95 / 18.30 | 47.52 / 33.40 | 40.885 |
| Fumée résiduelle | 59.94 / 18.20 | 59.94 / 18.20 | 0.052 |
| Obstacle fermé | 59.94 / 18.30 | 59.94 / 18.10 | 0.304 |
| Rigide sélectionné | 59.95 / 18.20 | 59.94 / 18.20 | 0.296 |
| Huit émetteurs | 59.95 / 18.20 | 51.32 / 33.40 | 16.023 |
| Reset et changement de backend | 59.95 / 18.20 | 59.94 / 18.30 | 0.119 |

Safe p95 agrégé **18.2–18.3 ms** ; fenêtres individuelles **17.2–18.4 ms**. Aucun rendererError ni deviceLost rapporté dans les 80 fenêtres. Les FPS proviennent des samples HUD, les percentiles rAF de leurs séries exactes ; ces métriques restent distinctes.

## Protocole et identité

Application Electron visible, **1600×1000 / DPR 1**, profils fixes et adaptation désactivée. Chaque répétition utilise un profil utilisateur temporaire indépendant. Chauffe cinq secondes puis vingt secondes nominales de mesure ; fumée résiduelle préparée huit secondes avant coupure. Les fixtures incluent leurs réglages et transformations propres. Aucun override expérimental, Filtre léger, lissage actif ou cache d’éclairage ajouté. Sources/build/renderer sont attestés avant et après les répétitions ; moteur et protocoles restent figés. L’orchestrateur interdit l’écrasement des reçus et s’arrête sur échec.

Build **bf4ca0f30b77e9d71fb08c69d3a407b751c77f7a7d0a2e8971d25b2d149d76ad**, sources **fe60252d60eccd22ee69970a7410785ad89f9c45d7c2af3a09fbcb287da3218f** (360 fichiers), sorties **d03903832683113eac9b34700bc1ae3462f6e6a9102fe988d53b5e05cc7da463** (61 fichiers hors manifeste).

Campagne/relecture **tmp_769bb948**, exit 0, 2026-10-12T20:38:21.806Z–2026-10-12T21:17:44.891Z. Validation préalable du projet et provenance passent dans le même job avant les mesures. Le lecteur vérifie les **97 SHA**, les séries complètes sans chevauchement ni overflow, les grilles/budgets et attestations, puis recalcule les percentiles GPU/rAF, drops et estimations mémoire. Tous les seuils individuels Safe passent.

- Matrice : `validation-artifacts/interaction-performance-baseline/v3/bf4ca0f30b77e9d7-d03903832683113e/matrix.json`, SHA-256 **13e995088109f0217c1a1e335ae499e64d484b32d36422c97cd851acb82189f4**.
- Relecture : `artifacts/native-emission-baseline-2026-10-12/campaign-r1/review.json`, SHA-256 **cfc48181f7cf9c8fd888d50deef89b3d5937447dfe97245c810b824256a10e1d**.
- Lecteur : SHA-256 **8c39924a2cbd1cf85d733c373b3a734dce8b3a4b181725fbe5e082cab9d9a99e**.

## Portée et conservation

Cette preuve qualifie **R0b du défaut sur ce build**. rAF mesure les callbacks, pas la présentation à l’écran. Les temps GPU Three résolus ne s’additionnent pas et ne prouvent pas du temps GPU actif pur. Le working set est une estimation, pas la VRAM pilote ni une preuve exhaustive de fuite. La rotation selected-rigid locale ne qualifie pas la gate Windows 11/Chrome/Edge/NVIDIA.

Les autres profils, options, cycle visuel complet, exports/SDK courants, cache natif et modèle physique restent ouverts. La baseline c9f0/4465 reste historique ; le mandat R0–R7 demeure ouvert.

Archive prévue après validation documentaire et intégrité : `artifacts/native-emission-baseline-2026-10-12/evidence-qualified-r1`. Runtime/dist inclus par référence à l’archive bf4c/fe60 `artifacts/emission-option-native-2026-10-12/evidence-qualified-r1` et revérifiés ; paquet non autonome. Reçu d’archivage : `operations/archive-result.json`.
