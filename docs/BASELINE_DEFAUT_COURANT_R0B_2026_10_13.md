# Baseline native du défaut courant — R0b

13 octobre 2026. **80 fenêtres/97 JSON/89871 intervalles rAF** reçus et relus sur ace9/6334. Les **40 fenêtres Safe** respectent les seuils inchangés (FPS médian HUD ≥ 55, rAF p95 ≤ 20 ms). Équilibré est mesuré sans SLA. P95 agrégés Safe : 18.0–18.7 ms.

| Scénario | Safe FPS médian HUD | Safe rAF p95 ms | Équilibré FPS médian HUD | Équilibré rAF p95 ms |
| --- | --- | --- | --- | --- |
| empty-volume | 60.0 | 18.0 | 56.1 | 33.2 |
| stationary-emission | 60.0 | 18.5 | 55.9 | 33.3 |
| strong-turbulence | 60.0 | 18.5 | 43.2 | 34.3 |
| residual-smoke | 60.0 | 18.7 | 56.3 | 32.9 |
| closed-obstacle | 60.0 | 18.6 | 53.6 | 33.4 |
| selected-rigid | 60.0 | 18.6 | 53.1 | 33.4 |
| eight-emitters | 60.0 | 18.6 | 45.9 | 34.0 |
| reset-backend-switch | 60.0 | 18.7 | 53.8 | 33.3 |

Huit scénarios × deux profils × cinq répétitions, 5 s de préchauffage et 20 s mesurées ; viewport natif visible 1600 × 1000, DPR 1. Échantillons de timestamp GPU, cadence rAF, temps simulé perdu et mémoire estimée relus par le lecteur indépendant. La mémoire estimée n'est pas la VRAM pilote ; les callbacks rAF ne certifient pas la présentation à l'écran ou un temps GPU actif pur. Machine partagée, [charge avant mesure](../artifacts/native-current-default-baseline-2026-10-13/operations/load-before.json), aucune exclusivité revendiquée.

Build **ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d**, sources **633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f**, sorties **e9536c517fb255db33b8c2fecbe5a5acf7a30048624a7e56e6267bc647667aa1**. Scène/autosave 9, configuration 1, bundle 2. Aucun runtime, défaut ou format modifié pendant les campagnes.

Campagne Portly tmp_2198b1e6 : exit 0, 2026-10-13T19:29:54.622Z–2026-10-13T20:12:25.527Z. [Relecture](../artifacts/native-current-default-baseline-2026-10-13/campaign-r1/review.json), lecteur SHA 8c39924a2cbd1cf85d733c373b3a734dce8b3a4b181725fbe5e082cab9d9a99e. Champs physiques, look et options actives ne sont pas qualifiés par cette matrice. Les [exports](./EXPORTS_DEFAUT_COURANT_R5_2026_10_13.md) et l'[intégration](./INTEGRATION_DEFAUT_COURANT_R5C_2026_10_13.md) ont leur preuve séparée. Windows/NVIDIA et R0–R7 restent ouverts. Archive après validation/intégrité : artifacts/native-current-default-baseline-2026-10-13/evidence-qualified-r1 ; référence au runtime/dist ace9/6334 conservé, paquet non autonome.
