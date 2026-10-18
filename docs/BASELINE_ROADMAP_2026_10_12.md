# Baseline native R0b — 12 octobre 2026

**Matrice 8×2/80 fenêtres PASS sur db3b/a188.** Campagne et relecture
indépendante chaînées sous Portly `tmp_25aa4332`, exit 0, terminées le
11 octobre à 23:02:12 UTC (12 octobre Europe/Paris). **97 JSON reçus,
93 611 intervalles rAF**, percentiles et comptes recalculés. Les 40 fenêtres
Safe passent individuellement les seuils inchangés 55 FPS / 20 ms. Aucun
rendererError ou deviceLost rapporté dans les 80 runs.

## Protocole et provenance

Electron 44.0.0 / Chromium 152.0.7977.54, macOS ARM64, Apple Metal 3 non fallback,
1600×1000 DPR 1. Application/profil utilisateur isolés par répétition, 5 s de
chauffe puis 20 s nominales mesurées, cinq répétitions par cellule. Qualité
fixe, adaptations désactivées, aucune variante diagnostique ou override.
Safe 64×64×128, 40 pas / 0,42 ; Équilibré 80×80×160, 56 pas / 0,7.
Ces budgets effectifs sont contrôlés dans les samples reçus.

Défaut uniquement, Filtre léger manuel non activé. Les preuves de filtre,
exports, intégration ou cinq profils gardent leur build antérieur : elles
ne sont pas transférées par cette matrice. La correction du
[contexte sans lampe](./VOLUME_SANS_LAMPE_R2_2026_10_12.md) reste la seule
modification runtime face à [64a3/6d4b](./BASELINE_ROADMAP_2026_10_11.md).

- Build : `db3b82f32f6de02cd888fb44c77cc564de61e5e5e3517c278446cc256daba4e6`.
- Sources : `a188e48c703b41c66e74839be6a2e070e71c5b4211f67ae87fe039f2641381c4`.
- Sorties : `398eac52089f5ce631972c4c0475192b23c048a584c64201f63d6c274f01126d`.
- Matrice : `validation-artifacts/interaction-performance-baseline/v3/db3b82f32f6de02c-398eac52089f5ce6/matrix.json`.
- SHA-256 matrice : `93c53335d6a69a444a248735504f5857f6ce9076107e87f312d9751a34355fb0`.
- Relecture : `artifacts/native-baseline-2026-10-12/campaign-r1/review.json`.
- SHA-256 relecture : `6eeba18a5df73651d341ad01e611c6bc0b394afbf861ca33eae0065c0e4d7d4d`.
- SHA-256 lecteur : `8c39924a2cbd1cf85d733c373b3a734dce8b3a4b181725fbe5e082cab9d9a99e`.

357 fichiers runtime et 60 sorties ; source/build/renderer attestés avant/après
chaque run. Le runtime est resté figé pendant toute la campagne. Les raw JSON
sont des artefacts locaux ignorés par Git.

## Résultats

P95 agrégés Safe 18,2–18,4 ms ; p95 des 40 fenêtres 18,1–18,5 ms. Les médianes
FPS viennent des samples HUD, distincts des listes rAF exactes. Le temps simulé
abandonné est la somme des cinq fenêtres nominales par cellule.

| Scénario | Safe FPS / p95 ms | Équilibré FPS / p95 ms | Temps abandonné Équilibré, s |
| --- | ---: | ---: | ---: |
| Volume vide | 59,95 / 18,3 | 59,95 / 18,3 | 0,163 |
| Émission immobile | 59,95 / 18,3 | 59,95 / 18,3 | 0,204 |
| Turbulence forte | 59,95 / 18,3 | 47,94 / 33,4 | 39,495 |
| Fumée résiduelle | 59,95 / 18,2 | 59,95 / 18,2 | 0,051 |
| Obstacle fermé | 59,95 / 18,4 | 58,02 / 18,4 | 3,206 |
| Rigide sélectionné | 59,95 / 18,3 | 58,85 / 18,4 | 2,323 |
| Huit émetteurs | 59,95 / 18,3 | 51,70 / 33,4 | 15,460 |
| Reset et changement de backend | 59,95 / 18,3 | 58,12 / 18,5 | 3,000 |

Équilibré reste sans SLA : turbulence et huit émetteurs ralentissent, tandis
qu’obstacle/rigide/reset présentent aussi des drops et un p99 proche de 33 ms.
Les variations face au run précédent ne prouvent pas un gain ou une régression
causés par la correction. La turbulence demande une vitesse 1,35 ; les autres
scénarios 1. Safe garde un résidu turbulent de 0,000423 s, zéro ailleurs.
Working set estimé 64,99 / 126,61 Mio : pas la VRAM pilote ni une preuve
exhaustive de fuite.

## Relecture, commandes et portée

Le lecteur `scripts/review-native-baseline-matrix.mjs` vérifie les 97 SHA-256,
les 80 séries complètes sans overflow ou chevauchement, les grilles/budgets et
les trois attestations, puis recalcule les percentiles run/agrégat/matrice,
les valeurs GPU résolues, drops et estimations mémoire. Son hash est scellé
avant/après. Les données GPU Three ne s’additionnent pas et ne certifient pas
un temps actif GPU pur. rAF est une cadence de callback, sans timestamp de
présentation écran ou preuve de latence de queue.

- Avant : correction/compilation [db3b/a188](./VOLUME_SANS_LAMPE_R2_2026_10_12.md),
  puis `tmp_09d43bfc`, docs/notices/package/provenance/intégrité, exit 0.
- Campagne/relecture/provenance : `tmp_25aa4332`, exit 0.
- Consolidation avant documents : `tmp_362d7f34`, exit 0 ; lecteur coût R2d,
  validate:project et build-provenance:check. Aucun nouveau build.

Cette gate ferme **R0b du défaut db3b/a188**. Elle ne ferme pas R0c Windows
11/Chrome/Edge/NVIDIA, la campagne numérique de paroi relative Windows,
les cinq profils complets, les options, les exports ou R2/R6/R7. Aucun readback
volumique par frame n’est ajouté. Toute nouvelle modification runtime exige
son propre rejeu. Le mandat R0–R7 reste actif.

Prochaine intention locale : qualification restante des exports et de
l’intégration sur ce build figé. Le [coût du jet ancré R2d](./COUT_JET_ANCRE_ECLAIRAGE_R2D_2026_10_12.md)
reste un diagnostic distinct à champs tenus, sans promotion du défaut.

Après consolidation : `tmp_0cd4cfa5`, validate:project et provenance, exit 0,
terminé le 11 octobre à 23:16:21 UTC. Runtime et build db3b/a188 inchangés.

Archive : `artifacts/native-baseline-2026-10-12/evidence-qualified-r1`,
130 fichiers hors index, dont les 97 JSON natifs et les deux rapports coût.
Elle référence les 357 sources a188 gelées dans `source-proof-r2` ; leur
fingerprint et les 763 hashes de cette archive de référence ont été revérifiés.
Index SHA-256 `13a8ac4b13853e34d36d03af785bbfff03adb9c5b64b035edc4c6f395d2403a6`,
job `tmp_a19a3959`, exit 0. Aucun paquet autonome ; copies document/statut
avant ajout du présent pointeur. Les données/protocoles archivés restent immuables.
