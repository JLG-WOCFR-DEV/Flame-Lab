# Baseline native du build alpha — 12 octobre 2026

Le défaut c9f0/4465 passe la matrice native 8×2, cinq répétitions : **80 fenêtres**, **97 JSON** et **94 260 intervalles rAF** relus indépendamment. Les 40 fenêtres Safe respectent les seuils inchangés 55 FPS / 20 ms. Équilibré reste mesuré sans SLA.

## Protocole et résultats

Application native visible, 1600×1000 DPR 1, profils fixes, cinq secondes de chauffe puis vingt secondes nominales. Source/build/renderer attestés avant et après chaque répétition ; aucun override, Filtre léger ou cache expérimental. Les mêmes fichiers de protocole restent inchangés pendant la campagne.

| Scénario | Safe FPS / p95 ms | Équilibré FPS / p95 ms | Temps abandonné Équilibré, s |
| --- | ---: | ---: | ---: |
| Volume vide | 59.95 / 18.20 | 59.95 / 18.30 | 0.021 |
| Émission immobile | 59.95 / 18.20 | 59.95 / 18.30 | 0.120 |
| Turbulence forte | 59.95 / 18.40 | 48.62 / 33.40 | 37.197 |
| Fumée résiduelle | 59.95 / 18.30 | 59.95 / 18.30 | 0.049 |
| Obstacle fermé | 59.95 / 18.20 | 59.95 / 18.30 | 0.117 |
| Rigide sélectionné | 59.95 / 18.20 | 59.94 / 18.20 | 0.162 |
| Huit émetteurs | 59.95 / 18.10 | 52.86 / 33.40 | 12.726 |
| Reset et changement de backend | 59.95 / 18.20 | 59.95 / 18.20 | 0.092 |

Safe p95 agrégé 18.1–18.4 ms ; fenêtres 17.9–18.4 ms. Les FPS sont calculés à partir des samples HUD, distincts des intervalles rAF exacts. Aucun rendererError ou deviceLost rapporté dans les 80 fenêtres.

## Identité et portée

Build `c9f0a78e5079bc0e76758addbda71e77d90cbf84eb9f247809e719cb26225ca0`, sources `44658c3cadf09bb288e77435af9c536103d54048fc6dcc3a1e5d786a93cfa577` (358 fichiers), sorties `5b3b4c2b0bd5afb5158b63bdf10f5920236e1c9cca133a7843529c684dddbe89` (61 fichiers).

La relecture vérifie 97 SHA, les 80 séries complètes sans chevauchement/overflow, les grilles et budgets, les trois attestations, puis recalcule les percentiles, les valeurs GPU résolues, les drops et les estimations mémoire. Les temps GPU Three ne s’additionnent pas et ne prouvent pas du temps actif GPU pur. rAF mesure les callbacks, pas la présentation écran ; le working set est une estimation, pas la VRAM pilote ou une preuve exhaustive de fuite.

Cette preuve qualifie R0b du défaut courant. Elle ne certifie pas les cinq profils complets, les options, tous les exports, le modèle physique ou Windows 11/Chrome/Edge/NVIDIA. Les preuves db3b/a188 restent historiques, attachées à leur build. Le mandat R0–R7 demeure ouvert.

Campagne/relecture : `tmp_bfa847dc`, exit 0, 2026-10-12T06:00:50Z–2026-10-12T06:43:10Z. Validation préalable et provenance passent dans ce même job avant les mesures.

- Matrice : `validation-artifacts/interaction-performance-baseline/v3/c9f0a78e5079bc0e-5b3b4c2b0bd5afb5/matrix.json`, SHA-256 875c63e5eee6fd367f9a5b9cef52e784b0097867be31c064aec39000f94c55fd.
- Revue : `artifacts/native-alpha-baseline-2026-10-12/campaign-r1/review.json`, SHA-256 d77176efd24415afa0e724b1c1234c4ef4b35c763214f55e2efbbef0428bf599.
- Lecteur : SHA-256 8c39924a2cbd1cf85d733c373b3a734dce8b3a4b181725fbe5e082cab9d9a99e.

La qualification native des exports a ensuite reçu et relu sept recettes sur
cinq profils : 35 couples, 315 téléchargements et 1 440 PNG de séquence.
Sa portée reste distincte de cette baseline : voir les
[exports alpha natifs](./EXPORTS_ALPHA_NATIFS_5_PROFILS_R5_2026_10_12.md).

Archive vérifiée : `artifacts/native-alpha-baseline-2026-10-12/evidence-qualified-r1`, 116 fichiers hors index, dont les 97 JSON reçus.
Index SHA-256 652daec8e0fe7375bf09843254ba8557579bad5b770ac86e99acde0ab560e5a0, job tmp_0a36073f, exit 0.
Les 2 597 fichiers de la référence source sont revérifiés ; runtime inclus
par référence, paquet non autonome, copies documentaires avant ce pointeur.

Consolidation des pointeurs : tmp_80638dc2, exit 0, 2026-10-12T06:57:42Z.
Docs/provenance/intégrité passent, 1 083 fichiers source vérifiés.
