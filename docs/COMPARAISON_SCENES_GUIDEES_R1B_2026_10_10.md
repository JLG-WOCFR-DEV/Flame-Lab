# Comparaison des scènes guidées — R1b

Campagne locale du **10 octobre 2026**, Chrome 154 / Apple Metal, sources de développement.
Protocole `fixed-clock-guided-flame-comparison-v1`. Aucun résultat Windows/NVIDIA
ni FPS de l’app n’est déduit de cette campagne.

## Résultat

**PASS numérique et restauration**, six couples scène/profil : Nappe, Bois et Pièce
sur Safe 64×64×128 et Équilibré 80×80×160. 72 PNG reçus et décodés, 144 champs
Float32 compressés, taille et deux SHA-256 vérifiés. Les neuf corruptions du
contrôle de preuves sont rejetées. Cela ne certifie pas la physique ou la qualité artistique.

Le réglage générique F1–F5 combiné reste **opt-in**. La nappe et le bois montrent
un panache plus développé, mais doux à ce budget. Dans la pièce, le réglage
chauffe beaucoup plus de cellules et donne une large région crème qui masque le
mobilier. Il ne convient pas comme défaut commun aux trois recettes. Le rendu
historique reste disponible ; optique lifetime, reconstruction quadratique et
profondeur camera-forward sont désactivées dans ces prises.

## Protocole réellement exécuté

Assets propriétaires vérifiés avec le catalogue SHA-256 avant restauration.
Chargement par `createSceneLibrarySnapshot` et `restoreSceneSessionSnapshot`,
matériaux interactifs préparés avant la scène. Caméras de la bibliothèque,
profil fixe, pressions/pas/résolution de rendu 2/40/0,42 et 4/56/0,7.
Collisions statiques de la pièce `ready` à chaque checkpoint. Pas de reconstruction
ou lecture GPU par frame. Seed de préparation 20261010 et temps simulé fixe 1/120 s.

Checkpoints 0, 1, 3, 6, 8 et 12 s. Timeline d’allumage d’origine à 0,6 s ;
`emissionEnabled=false` à 6 s, puis observation du résidu. La nappe finit déjà
sa réserve avant la coupure ; le bois conserve sa prescription de stock et de
braises. Une coupure de source n’est pas une extinction physique.

F1–F5 combiné : durée 1 s, fumée 0,8/s, cible chaleur artistique 12,
force chaleur 5/s, expansion 0,3/s, shredding 2/s ; boîte active désactivée.
Les champs initiaux sont identiques off/on. À 12 s, la flamme transitoire est
nulle dans tous les cas ; la somme du canal température retombe sous 0,1 % de
celle à 6 s. Ces valeurs sont des canaux VFX, pas un bilan d’énergie.

Les shaders sont préchauffés par 12 sous-pas, puis la recette est rechargée.
Chaque capture rend sur un nouveau tick pour éviter le cache FRAME des PassNodes.
Le temps ci-dessous inclut encodage CPU, présentation CPU des lumières et
attente de la queue de simulation ; il exclut rendu et captures. Une seule prise
par variante : **ce n’est ni du temps GPU actif isolé, ni des FPS, ni un budget certifié**.

| Profil / scène | Off, ms pour 12 s simulées | Combiné, ms | Rapport | Somme température à 3 s, rapport |
| --- | ---: | ---: | ---: | ---: |
| safe / nappe | 3819.7 | 4615.3 | 1.208 | 1.58 |
| safe / bois | 3492.6 | 4561.1 | 1.306 | 1.83 |
| safe / piece | 3519.6 | 4597.2 | 1.306 | 4.99 |
| balanced / nappe | 8188.7 | 10048.6 | 1.227 | 1.46 |
| balanced / bois | 7899.8 | 10052.4 | 1.272 | 1.97 |
| balanced / piece | 7927.9 | 10101.4 | 1.274 | 5.03 |

Le surcoût observé va de 21 à 31 %. La chaleur dans la pièce est environ cinq
fois plus élevée à 3 s. La prochaine calibration doit séparer durée, fumée et
apport de chaleur par recette avant une promotion, puis mesurer les frames
réelles. Les dimensions des voxels diffèrent entre profils : les sommes brutes
ne doivent pas être comparées comme des masses entre Safe et Équilibré.

## Preuves et limites

Portly `tmp_16988488`, exit 0, 02:34:50–02:36:52 UTC.
[Rapport brut](../output/playwright/flame-guided/roadmap-2026-10-10-r2/report.json),
SHA-256 `4cc3db1ec3462503bab0137efa77cb5963640cd79afeb7a230113fc33fcb96db`.
Sources + fixtures `218b32007afdf9f1d5cc492aebce067e3f141b445a89be2e70735d5ad365fffa`.
Runtime `bdbacff719152ceeb9a557d5d4a08e23bf2317ac7276afa2682f43615d8a1d60`,
inchangé entre début et fin. Le build de même source n’est pas utilisé ici ;
aucune attestation de renderer natif n’est revendiquée.

[Lecteur des comparaisons](../output/playwright/flame-guided/roadmap-2026-10-10-r2/review.html).
Scène, caméra et champs disponibles restaurés dans le `finally`, identiques
aux hashes initiaux. Le snapshot portable ne contient pas la flamme lifetime ;
elle est explicitement effacée. Aucune continuité de ce champ n’est inventée.

La première campagne `tmp_7ce6c5e4`, exit 1, est
[conservée](../output/playwright/flame-guided/roadmap-2026-10-10-r1/report.json).
Sa fixture réappliquait les contrôles avec force, effaçant le film au sol et
invalidant le champ collision. Toutes ses prises sont exclues. La correction
porte sur le protocole, sans réparation runtime cachée ni assouplissement du contrôle.

R1b reste ouvert pour sélection de réglages par recette, coût réel en frames,
caméras supplémentaires, et qualification des autres options R2. R5a n’est
pas terminé par cette seule campagne.
