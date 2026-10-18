# Matrice native du déplacement visuel borné

14 octobre 2026, Europe/Paris. La borne de quatre cellules est exercée dans seize sessions natives froides : Torche/Jet × Safe/Équilibré × SL/MC × durée de vie off/on. **192 PNG/96 A/A, 32 retours exacts et 224 paires de hashes canoniques passent la relecture.** Les seize planches montrent un look mitigé ; le grain Safe persiste. Aucune promotion du défaut. Le prototype est retiré et ace9/6334 restauré exactement.

## Protocole et preuves

Le [pilote natif](./PILOTE_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) a fixé le raccord et son contrat. Cette matrice rejoue ses octets R3 : source a3edfbbd170e0021e85175ba353eea1e9ffe63d3e47c126b024a5d268ae6f3b8, build 8acd211643ded1f1bb0b89945ee436a05abc6e80a0dd6a111b25bd6f0b2d85fa, sorties 64b50a48cbcc202cb5bf261266e4b5c95c5a18900f077c0057bf423357163e27. Aucune recompilation ou nouvelle loi de simulation dans cette tranche. Le renderer chargé est attesté dans chaque session, avant et après les prises.

Chaque session utilise son dossier utilisateur temporaire, les recettes/contrôles natifs et un moteur neuf. Canvas 879 × 779, viewport 1280 × 900, DPR 1. L’horloge atteint chaque cible de 3/6 s avec la tolérance native documentée de 0,6 s. Sur une même pause, original, borné et retour utilisent les mêmes champs et caméra, avec deux prises A/A chacun. Les cohortes ont leurs propres temps observés et états simulés ; aucun état identique n’est revendiqué entre transports.

**32 pauses, 941 359 104 valeurs Float32 contrôlées finies** et hachées dans les snapshots explicites avant/après. Champs : velocityA/B, dyeA/B, flameA/B/source. Les scalar R32F restent bruts dans le lecteur diagnostique ; le chemin historique garde sa promotion half. Sept buffers temporaires sont détruits par action. Aucune lecture volumique par frame ; payloads bruts non conservés, tout l’état GPU non qualifié.

Identité du sampler installé, objets optique/scattering/émission, restauration du sampler et de sa cache key vérifiées. Caméra, dimensions et document de contrôles restent identiques après chaque comparaison. Toutes les reprises avancent avec la borne active, puis reviennent à l’original ; elles ne constituent pas des vidéos continues ou une mesure de coût.

| Profil | Recette | Transport | Vie | Pause cible 3 s, observée | Pause cible 6 s, observée | Reprise simulée, s |
| --- | --- | --- | --- | --- | --- | --- |
| Safe | Torche | SL | off | 3,150 | 6,317 | 1,167 |
| Safe | Torche | SL | on | 3,133 | 6,233 | 1,150 |
| Safe | Torche | MC | off | 3,317 | 6,350 | 1,017 |
| Safe | Torche | MC | on | 3,250 | 6,333 | 1,100 |
| Safe | Jet | SL | off | 3,300 | 6,433 | 1,100 |
| Safe | Jet | SL | on | 3,283 | 6,400 | 1,117 |
| Safe | Jet | MC | off | 3,300 | 6,400 | 1,083 |
| Safe | Jet | MC | on | 3,283 | 6,383 | 1,050 |
| Équilibré | Torche | SL | off | 3,217 | 6,283 | 1,317 |
| Équilibré | Torche | SL | on | 3,117 | 6,417 | 1,450 |
| Équilibré | Torche | MC | off | 3,125 | 6,133 | 1,092 |
| Équilibré | Torche | MC | on | 3,283 | 6,208 | 1,133 |
| Équilibré | Jet | SL | off | 3,283 | 6,117 | 1,317 |
| Équilibré | Jet | SL | on | 3,100 | 6,167 | 1,200 |
| Équilibré | Jet | MC | off | 3,100 | 6,408 | 1,175 |
| Équilibré | Jet | MC | on | 3,433 | 6,117 | 1,033 |

## Relecture du look

Les seize planches ont été vues. Jet gagne souvent un corps plus plein et moins strié, mais les fins filaments et certaines langues sont adoucis. Torche SL sans durée de vie change modérément ; avec durée de vie, le panache rouge devient plus long et la silhouette change nettement. Les structures globales de MC demeurent, avec luminosité et détail modifiés. Équilibré paraît plus doux dans ces images ; grain et bandes Safe restent visibles.

![Torche Équilibré MC avec durée de vie](../artifacts/bounded-warp-native-matrix-2026-10-14/matrix-r1/balanced-torche-maccormack-life-comparison.png)

![Jet Safe MC avec durée de vie](../artifacts/bounded-warp-native-matrix-2026-10-14/matrix-r1/safe-animated-jet-maccormack-life-comparison.png)

Le look reste mitigé. Les prises figées ne qualifient ni fluidité perceptuelle continue, ni coût, ni extinction physique.

## Validation, restauration et décision

Prévalidation tmp_4af59a96, réactivation du build figé tmp_99b1d447, matrice/lecteur tmp_b514dd25, planches tmp_c33bd08b : sorties 0. Rapport passant sans erreur navigateur/moteur ; toutes les cohortes attendues sont présentes. Restauration tmp_75dbf53f, sortie 0 : quatre fichiers source/notices restaurés, module du probe retiré, 62 fichiers dist restaurés. Sources 633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f, build ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d et sorties e9536c517fb255db33b8c2fecbe5a5acf7a30048624a7e56e6267bc647667aa1 retrouvés exactement. Formats scène/autosave 9, configuration 1, bundle 2 et API habituelle v10 conservés ; probe v3 temporaire seulement.

Reçus : [matrice](../artifacts/bounded-warp-native-matrix-2026-10-14/matrix-r1/report.json), [relecture](../artifacts/bounded-warp-native-matrix-2026-10-14/matrix-r1/review.json), [planches](../artifacts/bounded-warp-native-matrix-2026-10-14/matrix-r1/boards.json), [réactivation](../artifacts/bounded-warp-native-matrix-2026-10-14/operations/active-prototype.json), [restauration](../artifacts/bounded-warp-native-matrix-2026-10-14/operations/restored-baseline.json). Validation finale et archive sont consignées dans les opérations ; leurs résultats terminaux font foi.

La matrice qualifie ce raccord et ses retours dans la portée décrite, sans promotion. Suite R2 : cycles natifs normaux puis coût natif du même prototype figé. Le [coût QA](./MOUVEMENT_ET_COUT_DEPLACEMENT_BORNE_R2_2026_10_14.md) ne devient pas une baseline native. Exports/SDK du candidat, physique et gate Windows/NVIDIA restent ouverts ; le mandat R0–R7 continue.
