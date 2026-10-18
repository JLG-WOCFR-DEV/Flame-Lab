# Lot 5.1 — Baseline de production — 17 octobre 2026

- [Page de mesures](../BASELINE_FUN_REALISME_2026_10_17.md) : défaut et accueil réels, Fluide/Équilibré, fenêtres ≥10 s, mémoire nominale et ressources Three séparées ; machine partagée, Auto conservé.
- Source `191b50ccf1bc0f15e80fcd7db44748e55d36d877f6351bfd4aa8129e158bd874`, build `12fa78c54ca162df606990023b020c36683a58a94b43b982adac830868f300df` ; attestations froides avant/après chaque cas.
- Fluide : 59,88 fps médians, p95 33,6/34,1 ms, horloge 0,795/0,755. Cible absolue 20 ms manquée ; garde relative du plan seule admise : moyennes +0,164 %/−0,038 % face au build précédent sous charge.
- Équilibré : 29,94/30,03 fps, p95 82,9/83,1 ms, horloge 0,428/0,447 ; sans SLA. Pas de coût causal isolé ni de mémoire VRAM mesurée.
- Quatre fixtures natives existantes `conditional-go`, restaurations annoncées réussies, scène auteur comparée, zéro erreur/runtime issue ; avertissements framerate/pénétration conservés. Windows/R6/R7 inchangés.
- Accueils à prêt +3 s relus ; allumage d’état +2,385/+2,067 s après prêt, navigation +3,466/+3,653 s ; pas de timestamp de première image. Disque opaque corrigé, six A/A historiques exactes.
- Refus initial d’image, première cadence rouge, fenêtre fixe rouge et contrôle `NO-GO` conservés ; `5.1/final-review.json` PASS_RELATIVE_GUARD, pas un GO absolu. Rollback runtime vers `23e1fdc`, sans changer les fixtures.
- Portly `tmp_f52519ca` 141 s/code 0 ; lecteur `tmp_867317a5` 8 s/code 0 après vérification exacte des warnings variables. Validation projet/types/build/Doctor et parcours natifs : `tmp_e2c04af8` 369 s/code 0.
- Clôture : `validate:project` interrompu par la limite Portly 8 min/code 143 (`tmp_90f19989`), sans assertion en échec ; reprise complète au contrôle statique 61 puis contrôles paquet/docs/notices/upstream/intégrité, TypeScript et lecteur PASS (`tmp_61e43506`, 130 s/code 0). Aucun contrôle prévu retiré.
