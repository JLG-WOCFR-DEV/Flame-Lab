# Transport du dye dans les scènes et pilote natif

14 octobre 2026, Europe/Paris. Les chemins existants semi-lagrangien et MacCormack ont été comparés sur Torche/Jet Safe/Équilibré, puis dans un pilote natif Jet Safe. MacCormack produit davantage de structures, mais change fortement le panache ; grain et bandes persistent. **Promotion du défaut NO-GO dans cette portée.** Runtime **ace9/6334 inchangé**, aucune modification de preset, shader, format ou opérateur de durée de vie.

Le dye est la texture qui transporte notamment densité de fumée, température et carburant. F1 désigne ici le modèle expérimental de durée de vie. Les essais reprennent les réglages du [pilote initial](./PILOTE_TRANSPORT_DYE_JET_2026_10_14.md) : durée de 1 s, sorties chaleur/suies/expansion et shredding à zéro, activeBox off ; optique avec opacité 0,9, luminosité 4 et reconstruction linéaire.

## Matrice de scènes figées

Torche et Jet, Safe et Équilibré, à exactement trois et six secondes simulées. Pour chaque recette/profil : semi-lagrangien et MacCormack, F1 off puis on, puis replay froid semi-lagrangien/F1 off. F1 on conserve aussi les prises classique, optique durée de vie et retour classique. Le transport de la durée de vie garde son opérateur existant.

Les vingt exécutions repartent des documents natifs archivés et de la même caméra, dans des contextes Chrome/WebGPU neufs, Apple Metal sans adaptateur fallback. Viewport 1 280 × 900, DPR 1, canvas 879 × 779. Les documents de référence demandent **128 pas** pour les deux profils, renderScale **0,42 Safe / 0,7 Équilibré**. Il s’agit des budgets de cette expérience, distincts du budget natif Safe mesuré plus bas.

Le lecteur indépendant vérifie les fichiers et les pixels décodés : **144 PNG, 72 A/A exactes, seize retours optiques exacts et huit replays froids exacts**. Les captures conservent les hashes de sept champs canoniques avant/après, soit **280 paires**, ainsi que temps et caméra. Ces hashes ne qualifient pas tout l’état GPU ; les payloads bruts ne sont pas conservés.

Les sommes discrètes suivantes comparent MacCormack au semi-lagrangien, F1 off. Elles changent avec la simulation couplée et ne représentent pas des masses ou des énergies physiques.

| Profil | Recette | Temps | Somme de densité MC/SL | Somme de température MC/SL |
| --- | --- | --- | --- | --- |
| Safe | Torche | 3 s | 12,697 | 10,203 |
| Safe | Torche | 6 s | 23,452 | 16,719 |
| Safe | Jet | 3 s | 3,233 | 2,553 |
| Safe | Jet | 6 s | 3,440 | 2,342 |
| Équilibré | Torche | 3 s | 9,918 | 8,115 |
| Équilibré | Torche | 6 s | 11,664 | 8,692 |
| Équilibré | Jet | 3 s | 2,692 | 2,181 |
| Équilibré | Jet | 6 s | 2,993 | 2,147 |

Les quatre planches ont été relues. La Torche MacCormack produit un panache beaucoup plus étendu ; le Jet présente davantage de langues. L’optique de durée de vie limite la partie lumineuse, mais conserve une enveloppe sombre et des bandes. Le gain apparent de détail accompagne donc un changement de dynamique, sans diagnostic causal isolé du manque de détail initial.

![Jet Safe à trois et six secondes](../artifacts/scene-dye-transport-2026-10-13/campaign-r1/contact-safe-animated-jet.png)

Autres planches : [Torche Safe](../artifacts/scene-dye-transport-2026-10-13/campaign-r1/contact-safe-torche.png), [Torche Équilibré](../artifacts/scene-dye-transport-2026-10-13/campaign-r1/contact-balanced-torche.png), [Jet Équilibré](../artifacts/scene-dye-transport-2026-10-13/campaign-r1/contact-balanced-animated-jet.png).

## Mouvement natif du Jet Safe

Quatre cycles natifs : SL classique, MC classique, SL durée de vie/optique et MC durée de vie/optique. Chaque cycle réinitialise la scène, injecte jusqu’à environ six secondes simulées, coupe l’injection, puis observe dix secondes simulées supplémentaires. La vidéo conserve sa vitesse murale d’origine ; les traces à 100 ms suivent émission, horloge et état optique, sans readback volumique par frame.

**Quatre cycles, une vidéo, 657 observations de métadonnées, 24 PNG et douze A/A exactes** sont reçus et relus. Caméra et canvas restent stables ; les quatre retours optiques sont exacts. L’optique activée sans F1 n’altère pas les prises classiques dans ce pilote. Les images en pause sont une seconde exécution, après les cycles continus ; leurs temps réels sont **3,433 à 3,483 s**, sans identité de champs exigée entre modes.

Les budgets natifs sont **40 pas, renderScale 0,42**, canvas 879 × 779, DPR 1. Les images natives ne sont donc pas des replays pixel à pixel de la matrice à 128 pas.

![Prises natives du Jet Safe](../artifacts/scene-dye-transport-2026-10-13/native-motion-pilot-r1/native-held-contact.png)

Les marqueurs visibles de la vidéo sont indexés sur **631 échantillons** à 0,16 s. Les écarts entre durée indexée et durée des traces restent sous 0,036 s. Quatre segments et 32 PNG illustratifs dérivés sont relus ; leurs positions sont des cibles de seek, sans affirmation de PTS exact pour chaque image extraite. Les octets de la vidéo originale restent identiques, sans accélération ni réencodage.

| Mode | Début vidéo | Fin vidéo | Lecture originale |
| --- | --- | --- | --- |
| SL classique | 10,32 s | 26,48 s | [Segment](http://127.0.0.1:5199/artifacts/scene-dye-transport-2026-10-13/native-motion-pilot-r1/safe-animated-jet/native-observation.webm#t=10.32,26.48) |
| MC classique | 32,88 s | 49,16 s | [Segment](http://127.0.0.1:5199/artifacts/scene-dye-transport-2026-10-13/native-motion-pilot-r1/safe-animated-jet/native-observation.webm#t=32.88,49.16) |
| SL durée de vie | 55,88 s | 72,04 s | [Segment](http://127.0.0.1:5199/artifacts/scene-dye-transport-2026-10-13/native-motion-pilot-r1/safe-animated-jet/native-observation.webm#t=55.88,72.04) |
| MC durée de vie | 78,60 s | 94,76 s | [Segment](http://127.0.0.1:5199/artifacts/scene-dye-transport-2026-10-13/native-motion-pilot-r1/safe-animated-jet/native-observation.webm#t=78.6,94.76) |

![Échantillons illustratifs du mouvement](../artifacts/scene-dye-transport-2026-10-13/native-video-review-pilot-r1/temporal-samples.png)

Ces témoins montrent le résidu après coupure d’injection. Ils ne constituent pas une extinction physique ni une approbation de fluidité temporelle continue. Le look demeure NO-GO de promotion.

## Coût natif à viewport complet

Les quatre branches sont préchauffées dans le même moteur. Trois tours de sept fenêtres de dix secondes alternent trois candidats et quatre références SL/F1 off ; chaque candidat est encadré de deux références. Chaque fenêtre repart de la même recette froide, attend au moins trois secondes simulées puis observe des champs évolutifs. Le recorder existant fonctionne avec son drawer fermé, sans image ni sauvegarde pendant la fenêtre.

Le lecteur recalcule les statistiques des données brutes : **21 fenêtres et 12 584 intervalles rAF**, tous les seuils Safe existants respectés ; **p95 18,1–18,7 ms**. Les budgets de pixels/pas, le canvas et le DPR restent constants. Les deltas d’intervalles moyens encadrés sont :

| Candidat contre les références SL classiques voisines | Plage entre trois tours |
| --- | --- |
| MC classique | −0,0240 à +0,0290 % |
| SL durée de vie/optique | −0,0044 à +0,0220 % |
| MC durée de vie/optique | −0,0099 à +0,0052 % |

Ces fenêtres restent proches de la cadence de 60 Hz. Elles n’isolent pas un coût GPU ni une absence de surcoût ; la machine est partagée. Les vitesses simulées sont estimées par des extrémités HUD à 500 ms, avec leur incertitude temporelle. Cette mesure ne remplace pas une baseline générale ni la campagne Équilibré.

## Exécution et suite

Matrice : Portly **tmp_e17c0c30**, prévalidation, collecteur et lecteur sortis 0. Pilote natif : **tmp_bc3c129b**, syntaxe, validation projet, mouvement/lecteur puis coût/lecteur sortis 0. Vidéo : **tmp_485f51c9**, indexation, extraction et relecture sorties 0. Les opérations sont conservées dans `artifacts/scene-dye-transport-2026-10-13/operations/`.

Reçus : [matrice](../artifacts/scene-dye-transport-2026-10-13/campaign-r1/review.json), [mouvement natif](../artifacts/scene-dye-transport-2026-10-13/native-motion-pilot-r1/review.json), [coût natif](../artifacts/scene-dye-transport-2026-10-13/native-cost-pilot-r1/review.json), [index vidéo](../artifacts/scene-dye-transport-2026-10-13/native-video-review-pilot-r1/review.json).

Restent ouverts : Torche/Équilibré en mouvement et coût natifs, autres profils, options complètes, exports/SDK avec ces options, approbation du look et Windows/NVIDIA. La prochaine expérience de rendu peut croiser le chemin MC avec la reconstruction d’émission linéaire existante, à champs figés, avant tout nouveau transport de durée de vie. R3b/R6/R7 gardent leurs prérequis ; le mandat R0–R7 demeure actif.
