# Limite de déplacement sur Torche/Jet — matrice R2

14 octobre 2026, Europe/Paris. La limite 4 cellules passe une matrice de 32 états, avec parité du sampler sans limite et rollback exacts. Les planches montrent un corps de Jet plus plein et moins strié, mais un adoucissement de certaines langues et une luminosité modifiée. **Le candidat est retenu pour mouvement et coût ; look final et promotion du défaut restent ouverts.** Runtime ace9/6334 conservé.

## Couverture réellement reçue

Deux recettes Torche/Jet × Safe/Équilibré × semi-lagrangien/MacCormack × durée de vie off/on × 3/6 s : **16 parcours, 32 états**. Les transports et états de vie ont leurs propres champs ; seule la comparaison original/copie/limite/retour dans un état utilise des champs identiques.

Chrome/Apple Metal, viewport 1 280 × 900, DPR 1, scène 879 × 779. Safe : grille 64 × 64 × 128, 40 pas, volume 369 × 327. Équilibré : grille 80 × 80 × 160, 56 pas, volume 615 × 545. Chaque état compare son budget courant et 128 pas. La vie active reste neutre : durée 1 s, chaleur/fumée/expansion/shredding additionnels nuls ; optique 0,9/4 linéaire. Le cache classique est off.

Le [sampler du pilote](./PILOTE_DEPLACEMENT_BORNE_CELLULES_R2_2026_10_14.md) est utilisé sans modification. Il borne la plus grande composante du déplacement dans la grille à quatre cellules, avec facteur commun avant le clamp de boîte. Aucun modèle de combustion ou de collision changé.

## Preuves

- **512 PNG/256 A/A**, 64 couples miroir/original et **64 retours exacts**.
- **32 références à 128 pas exactes**, issues de la campagne de transports antérieure ; sept paires de hashes par état, soit **224 paires**.
- **125 952 positions GPU**, 47 978 gates actifs, 96 paires de payloads exacts sur trois plans par état. Les coordonnées, samplers et optique sont relus depuis le véritable shader.
- **61 931 520 valeurs Float32 finies** de champs de sélection reçues : dyeA décodé lorsque la vie est off, flameA lorsque la vie est on. Le CPU recalcule chaque maximum de masse positive par plan et les plans voisins. Ce ne sont pas les bits natifs RGBA16F conservés.
- 96 passes/attributs de probes explicitement détruits ; les 16 devices sont détruits après drainage des queries.

La copie sans limite est exacte sur les quatre composantes de chaque sample et tous les pixels. Erreur CPU maximale de coordonnées : **9,53674 × 10⁻⁶ cellule**, borne fixée à 2 × 10⁻⁴. Déplacement borné maximal observé : **4,000000954 cellules**, dans cette tolérance. L’original atteint jusqu’à 38,7188 cellules aux positions sélectionnées. Le lecteur confirme aussi requested/effective/material, les tailles de cibles, les états optiques, caméra/temps et hashes avant/après.

Ces observations ne certifient pas tous les rayons, tout l’état GPU, une paroi mobile, le coût ou une physique validée.

## Relecture des huit planches

Chaque planche place SL off, SL on, MC off et MC on en lignes ; 3 s original/limite et 6 s original/limite en colonnes. Toutes les planches ont été relues, aux deux budgets.

| Groupe | Budget courant | 128 pas |
| --- | --- | --- |
| Safe Torche | [Planche](../artifacts/bounded-warp-sampler-2026-10-14/matrix-r1/safe-torche-default-board.png) | [Planche](../artifacts/bounded-warp-sampler-2026-10-14/matrix-r1/safe-torche-128-board.png) |
| Safe Jet | [Planche](../artifacts/bounded-warp-sampler-2026-10-14/matrix-r1/safe-animated-jet-default-board.png) | [Planche](../artifacts/bounded-warp-sampler-2026-10-14/matrix-r1/safe-animated-jet-128-board.png) |
| Équilibré Torche | [Planche](../artifacts/bounded-warp-sampler-2026-10-14/matrix-r1/balanced-torche-default-board.png) | [Planche](../artifacts/bounded-warp-sampler-2026-10-14/matrix-r1/balanced-torche-128-board.png) |
| Équilibré Jet | [Planche](../artifacts/bounded-warp-sampler-2026-10-14/matrix-r1/balanced-animated-jet-default-board.png) | [Planche](../artifacts/bounded-warp-sampler-2026-10-14/matrix-r1/balanced-animated-jet-128-board.png) |

![Jet Safe au budget courant](../artifacts/bounded-warp-sampler-2026-10-14/matrix-r1/safe-animated-jet-default-board.png)

Le corps du Jet devient plus plein et ses stries diminuent dans les chemins SL et MC, à 3 et 6 s. Le panache reste présent, mais certaines langues fines deviennent plus douces et la luminosité monte dans des zones du corps. Le grain de Safe à 40 pas demeure. À 128, les stries sont atténuées davantage ; cela ne justifie pas de changer le budget par défaut.

![Torche Équilibré au budget courant](../artifacts/bounded-warp-sampler-2026-10-14/matrix-r1/balanced-torche-default-board.png)

Torche change peu dans plusieurs états classiques ; la réponse avec vie active gagne en présence et en hauteur dans certains états. Les grandes structures MC restent, avec un déplacement de leurs détails lumineux. Équilibré est plus lisse dans les deux chemins, mais cela ne constitue pas une approbation des langues ou du mouvement. Les états SL/MC eux-mêmes ne sont pas comparés à champs égaux.

**Décision : conserver 4 cellules comme candidat pour une qualification en mouvement et coût, avec original témoin.** Ni gain universel, ni SLA, ni défaut nouveau annoncé. Les fichiers reçus et la parité donnent un socle pour cette suite ; le look final est ouvert.

## Exécution et suite

Prévalidation tmp_c2b4219d, matrice tmp_cd8d8c94, lecteur tmp_2c13ae73, figures tmp_f55e94c8 : sorties 0. Aucune erreur moteur/browser. Les timings de collecte sont des durées d’opération, pas un benchmark. La validation finale et l’archive sont consignées dans les opérations.

[Rapport](../artifacts/bounded-warp-sampler-2026-10-14/matrix-r1/report.json), [relecture indépendante](../artifacts/bounded-warp-sampler-2026-10-14/matrix-r1/review.json), [provenance du sampler](../artifacts/bounded-warp-sampler-2026-10-14/operations/sampler-origin.json).

Prochaine intention : cycles Torche/Jet Safe/Équilibré à vitesse normale dans la boucle moteur possédée, avec source active puis coupée, puis fenêtres appariées incluant la simulation et le pipeline complet. Distinguer chemins de transport, temps simulé et temps réel, jitter temporel, tailles de cibles et préparation. UI native, intégration du candidat, exports/SDK, autres recettes/profils, physique et Windows/NVIDIA restent ouverts. R0–R7 et la gate Windows sont conservés.
