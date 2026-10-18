# R2 — densité et déplacement du sample du jet

Le **12 octobre 2026**, le diagnostic du grain compare l’échantillonnage de
densité avec ou sans déplacement par la vitesse, et avec interpolation linéaire
ou quadratique filtrée. **NO-GO de promotion** : aucune variante ne résout le
grain ni n’améliore clairement les langues de flamme. Le runtime et le défaut
restent **c9f0/4465**, sans changement de format ou de solveur.

## Hypothèse isolée

L’[étude précédente de température](./RECONSTRUCTION_TEMPERATURE_JET_R2_2026_10_12.md)
avait montré peu de gain en reconstruisant la chaleur seule. Le présent essai
remplace uniquement la composante densité du sample volumétrique partagé.
Température, âge et fuel gardent les échantillons d’origine. Les seuils de coarse
occupancy et de déplacement, le fade des bords calculé aux coordonnées déplacées,
le bruit procédural Équilibré et le gain de fumée sont conservés.

| Variante | Densité | Autres composantes |
| --- | --- | --- |
| Origine | Linéaire, déplacement par vitesse × 0,15 | Origine |
| Sans déplacement de densité | Linéaire aux coordonnées initiales | Origine déplacée |
| Quadratique | Huit échantillons RGBA16F filtrés aux coordonnées déplacées | Origine |
| Quadratique sans déplacement de densité | Huit échantillons aux coordonnées initiales | Origine déplacée |

Les variantes sans déplacement sont volontairement des diagnostics mixtes,
pas une suppression globale du déplacement ni de nouvelles recettes. Le
contrôle d’identité reproduit les opérations de densité du shader courant et
doit restituer les mêmes pixels pour chaque seed. Un contrôle supplémentaire
annule la composante densité du sample partagé, y compris son film ajouté ;
les lectures de densité utilisées ailleurs pour l’éclairage restent d’origine.
Il n’annule donc pas tous les usages de densité dans le graphe.

## Preuves réellement reçues

| Phase | Portée et résultat |
| --- | --- |
| Calcul du filtre | Grille 16×16×32, quatre motifs, 37 positions chacun ; **592 comparaisons scalaires** avec la somme CPU indépendante de 27 texels quantifiés en half. Le même helper huit échantillons est repris de l’étude précédente et rejoué. PASS dans sa borne observée. |
| Look complet | Safe 64×64×128 / Équilibré 80×80×160 ; états à 1, 3 et 8 s ; quatre variantes, deux fonds, quatre seeds, répétitions, identité, contrôle densité nulle, rollback et plate vide : **324 PNG** 1280×640 reçus et rehashés. |
| Comparaisons | **48 A/A**, **48 identités de densité** et **12 rollbacks** exacts en pixels ; 12 contrôles de densité nulle changent l’image. Chaque capture utilise une frame Three distincte avec au moins trois appels de rendu. |
| Champs | **42 paires de hashes** identiques pour velocity A/B, dye A/B et flame A/B/source niveau 0 ; temps simulé conservé. Payloads volumiques bruts non archivés. |
| Scratch | Deux textures allouées/détruites par état ; maximum 15,625 MiB. Sample, clé de programme, callback, fond et visibilité du décor restaurés dans les `finally`. |
| Coût | **1 200 frames / 40 fenêtres** ; deux sous-pas fixes par frame, quatre répétitions et ordre inversé ; chaque trio de candidats est encadré par deux fenêtres d’origine. Sept champs finaux identiques et mémoire déclarée identique entre fenêtres d’origine et aux extrémités. |

Chrome visible, macOS/Apple Metal, adaptateur WebGPU non fallback, fixture 5199.
Les 12 planches principales et les contrôles Safe à 1, 3 et 8 s ont été
inspectés visuellement ; tous les PNG passent le lecteur indépendant.
Le pilote séparé contient 108 PNG et n’est pas réutilisé dans la matrice complète.

Reçus Portly : validation projet/provenance avant **tmp_aeb7bfea, code 0** ;
probe et pilote **tmp_9a96347f, code 0** ; matrice complète et coût
**tmp_a743305b, code 0**. Les sources de runtime et de protocole restent
identiques entre entrée et sortie de chaque campagne. Aucun échec de ces
campagnes n’est masqué ni remplacé par une assertion plus faible.

## Lecture du résultat

La reconstruction quadratique aux coordonnées déplacées change très peu le
rendu. Sur fond sombre, sa contribution moyenne en pixels baisse de moins de
0,24 % ; le Laplacien varie de −1,17 à +0,35 %. Les langues et les motifs
granuleux restent visuellement similaires.

Retirer le déplacement de la densité assombrit le jet : contribution moyenne
sur fond sombre réduite d’environ **6,5 à 8,2 %**. Le Laplacien baisse de 9,7 à
12,4 % en Safe et de 4,3 à 6,9 % en Équilibré ; cette variation accompagne la
perte de luminosité et ne démontre pas un gain de détail. Le filtre quadratique
ajouté à cette variante change encore peu l’image. Le grain reste visible.

Le contrôle de densité nulle conserve aussi des motifs granuleux Safe. Cela
montre la limite d’une correction de la densité du sample partagé seule ; la
cause du grain reste ouverte, notamment pour les autres termes de shading et
l’intégration du rayon. Les métriques sont des pixels 8 bits avec un masque
fixe issu de l’origine, pas des mesures de puissance, de masse ou d’énergie.

| Profil | Origine | Densité sans déplacement | Quadratique | Quadratique sans déplacement |
| --- | ---: | ---: | ---: | ---: |
| Safe | 1,165 ms | 1,261 ms | 1,289 ms | 1,137 ms |
| Équilibré | 17,417 ms | 17,582 ms | 18,097 ms | 18,084 ms |

Médianes des moyennes par fenêtre du **span de queue** avant/après la frame
complète de cette fixture. Les trous de soumission sont inclus ; ce ne sont
ni des durées GPU actives pures ni des FPS natifs de l’app. Les ratios appariés
varient fortement en Safe ; le quadratique Équilibré n’établit pas de gain.
Le prototype comporte le travail de remplacement du sample : aucune estimation
du coût d’une future implémentation optimisée n’est déduite de ces timings.

## Suite et limites

La prochaine hypothèse locale porte sur l’ordre entre interpolation et
conversion en émission, à champs et budget de rayon fixes. Le panorama de
[GPU Gems, chapitre 39](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-39-volume-rendering-techniques)
sépare reconstruction, classification et composition, et présente la
classification préintégrée comme une piste contre les limitations
d’échantillonnage. Cela motive un diagnostic distinct dans notre moteur,
sans établir un gain pour ses flammes ni annoncer une adaptation de code.

Non exécutés pour ces variantes : séquence complète de simulation, UI/native,
cinq profils runtime, exports, réimport GPU, Windows/NVIDIA et validation
physique. Grain, langues fines, scènes complètes, cache natif et coût des autres
options restent ouverts. La gate Windows et le mandat R0–R7 sont conservés.

Preuves : [probe](../output/playwright/jet-density-warp-2026-10-12/probe-r1/review.json),
[captures](../output/playwright/jet-density-warp-2026-10-12/capture-full-r1/review.json),
[coût](../output/playwright/jet-density-warp-2026-10-12/cost-r1/review.json) et
[opérations](../artifacts/jet-density-warp-2026-10-12/operations/).
Ordre des planches : origine / densité sans déplacement / quadratique /
quadratique sans déplacement.
