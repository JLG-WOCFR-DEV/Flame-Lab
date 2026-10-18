# Baseline finale fun et réalisme — 17 octobre 2026

Application Electron compilée, Apple Metal, **machine partagée** ; défaut « Nouvelle scène » et accueil Bois réellement ouverts par l’UI, quatre profils jetables isolés, viewport 1280 × 900/DPR 1, canvas 1279 × 852. Mode Auto conservé ; une fenêtre rAF de ≥10 s par cas après 3 s simulées, sans lecture de champ GPU pendant la mesure.

| Profil / scène | FPS médian | p95 (ms) | s simulées/s réelle | Mémoire nominale (Mio) | Ressources Three estimées (Mio) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fluide / défaut | 59,88 | 33,60 | 0,795 | 64,99 | 111,44 |
| Fluide / accueil | 59,88 | 34,10 | 0,755 | 64,99 | 112,59 |
| Équilibré / défaut | 29,94 | 82,90 | 0,428 | 126,61 | 177,39 |
| Équilibré / accueil | 30,03 | 83,10 | 0,447 | 126,61 | 177,52 |

**La cible absolue Fluide p95 ≤20 ms n’est pas atteinte sous cette charge.** Le build précédent présente aussi ce ralentissement : intervalles moyens défaut/accueil 19,944/20,679 ms contre 19,977/20,671 ms après correction, soit +0,164 %/−0,038 %. Seule la garde relative ≤10 % du plan passe ici. Équilibré est mesuré sans SLA ; variations moyennes +5,760 %/−4,079 %. Ces fenêtres consécutives ne prouvent pas un coût causal GPU isolé.

Budgets Auto publiés en fin de fenêtre : Fluide 34/30 pas et échelle 0,3276 ; Équilibré 32 pas et 0,546. L’échelle publiée est un budget, distinct de la résolution quantifiée de la passe ; les valeurs nominales 40/0,42 et 56/0,70 ne sont pas des budgets fixes de ces mesures. Les deux estimations mémoire couvrent des périmètres différents et ne mesurent pas la VRAM physique.

Accueil : allumage d’état à +2,385 s (Fluide) et +2,067 s (Équilibré) après le premier état prêt ; navigation → allumage 3,466/3,653 s. L’état prêt ne timestamp pas la première image présentée. Les deux captures à prêt +3 s, relues, montrent les premières plages de feu et des braises sur le bois ; elles ne promettent pas un grand feu établi en trois secondes.

Après chaque fenêtre, la baseline existante `runBaseline(teapot)` a été rejouée sans modifier sa fixture : quatre `conditional-go`, zéro erreur/runtime issue, restauration annoncée réussie des champs et scène auteur comparée avant/après. Les avertissements de framerate et de pénétration restent explicites ; le contrôle précédent comporte aussi un avertissement fumée dans le solide. Aucune qualification physique ou Windows/NVIDIA n’en découle.

La première exécution compilée conservait un disque opaque sous la source : refus visuel conservé malgré ses chiffres favorables. La [correction de présentation](./journal/PLAN_CODEX_5.1_SOURCE_MASQUEE.md) masque ce disque dès la création, sans modifier le shader ni la simulation ; les quatre images finales, deux accueils à +3 s et six paires A/A historiques ont été relus.

Preuves ignorées par git : `artifacts/plan-codex-2026-10-16/5.1/`. `native/visual-review.json` conserve le refus initial ; `native-final/report.json` conserve le premier échec de cadence après correction ; `source-disk/green/report.json` conserve aussi une fenêtre fixe hors seuil. `shared-load-before/report.json` reste `NO-GO` absolu ; `shared-load-after/report.json` et `final-review.json` ne passent qu’avec la garde relative du plan.

Source finale SHA-256 : `191b50ccf1bc0f15e80fcd7db44748e55d36d877f6351bfd4aa8129e158bd874` ; build `12fa78c54ca162df606990023b020c36683a58a94b43b982adac830868f300df`. Contrôle : source `fdc2dca1f620d2961a61bddab6533eacba84320fb596ba064acc40ffd5fbb442`, build `1a8ed435617a8e720cfc1ccf2acfd95f06c979fa32eda6ebc77acafa76691398`. Attestations renderer/source/outputs vérifiées avant et après chaque cas ; aucune preuve antérieure retaguée.

Portly : contrôle `tmp_459c0a5f` (129 s/code 1, refus absolu conservé), final `tmp_f52519ca` (141 s/code 0), relecteur indépendant `tmp_867317a5` (8 s/code 0). Son premier essai `tmp_2265c106` a refusé une hypothèse incorrecte de deux avertissements constants ; chaque liste réelle est désormais comparée exactement, sans retirer le warning framerate. Voir [note du lot 5.1](./journal/PLAN_CODEX_5.1.md).
