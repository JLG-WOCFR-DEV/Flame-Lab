# R2 — reconstruction d’une grille d’émission du jet

Le **12 octobre 2026**, une grille RGB calculée avec la loi d’émission courante
atténue visiblement le grain Safe sur les états et le mouvement testés.
**La variante linéaire est retenue comme candidate à une option expérimentale.**
Elle ajoute du coût Safe et de la mémoire ; aucune promotion de défaut ni
qualification native n’est effectuée. Le runtime reste **c9f0/4465**.

## Ce qui est réellement comparé

L’origine évalue la loi de couleur et d’émission à chaque point du rayon après
lecture des champs, déplacement par la vitesse et détail de shading. Le
prototype évalue **la même loi GPU aux centres de la grille, en espace monde**,
stocke son RGB en RGBA16F, puis interpole ce RGB lors du rendu. La lecture des
champs et leur déplacement ont donc toujours lieu dans le calcul de la grille.
Il s’agit d’une reconstruction supplémentaire de l’émission en espace monde,
pas d’une préintégration analytique d’un segment de rayon ni d’un simple échange
de deux opérations sur la température brute.

Les quatre variantes sont origine, grille linéaire, grille quadratique à huit
échantillons filtrés et mélange 50 % origine/grille linéaire. Seul le retour de
`scatteringEmissiveNode` change. Sample partagé, absorption, diffusion, ombres,
pas de rayon, bruit de départ, caméra, exposition et paramètres de simulation
restent ceux d’origine. Le seuil d’air vide d’origine reste actif. La grille est
échantillonnée en coordonnées monde, sans appliquer deux fois le déplacement.

L’idée prolonge le diagnostic
[densité/déplacement](./DENSITE_ET_DEPLACEMENT_JET_R2_2026_10_12.md) et la séparation
entre reconstruction, classification et composition décrite dans
[GPU Gems, chapitre 39](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-39-volume-rendering-techniques).
Aucun code externe n’est adapté ; la loi est réutilisée depuis le matériau du
projet, déjà callable en compute dans son prototype d’éclairage.

## Contrôles et périmètre

| Phase qualifiée | Résultat réellement reçu |
| --- | --- |
| Centres de grille | Grille 16×16×32 ; froid, chaud constant, alternance ; 32 coordonnées chacun, **288 comparaisons scalaires** entre l’évaluation GPU directe et la grille filtrée aux centres, avec conversion half CPU pour la référence de quantification. Erreur maximale observée 0,25, dans `0,002 + 0,0025 × abs(référence quantifiée)`. Ce n’est **pas un oracle CPU indépendant de la loi d’émission**. |
| Look figé | Safe 64×64×128 / Équilibré 80×80×160, à 1, 3 et 8 s ; quatre variantes, deux fonds, quatre seeds : **324 PNG** reçus et rehashés ; **48 A/A, 48 identités et 12 rollbacks exacts**. Douze contrôles d’émission nulle changent l’image. |
| Champs figés | **42 paires de hashes** identiques pour velocity A/B, dye A/B, flame A/B/source niveau 0 ; temps simulé conservé. Payloads volumiques bruts non conservés. |
| Coût complet | **1 200 frames / 40 fenêtres** ; deux sous-pas fixes, quatre répétitions, ordre inversé, deux fenêtres d’origine autour de chaque trio. Le recalcul RGB est inclus : **une passe GPU par frame candidate**, zéro pour l’origine. Sept champs finaux identiques ; compteurs mémoire d’origine identiques aux deux extrémités. |
| Mouvement | **250 PNG** : cinq replays par profil, 24 états de 3 à 5,875 s, espacés de 0,125 s simulée, plus répétition finale. **10 A/A et 48 paires d’images du replay d’origine exacts** ; **112 paires de hashes** de champs aux limites des replays. |

Chrome visible sur macOS/Apple Metal, WebGPU non fallback, fixture 5199.
Les 12 planches figées et les deux planches de mouvement ont été inspectées ;
tous les PNG qualifiés sont décodés par le lecteur indépendant.
La série de mouvement contient des **snapshots hors ligne programmés**, sans
lecture volumique entre ses limites de replay. Elle ne mesure pas la fluidité
continue, les FPS ni la présentation d’une vidéo à 8 FPS.

Le RGB tient dans le domaine half observé, avec une quatrième composante nulle.
Cette composante technique ne certifie pas l’alpha des exports. Une texture
Three est allouée et son événement `dispose` observé une fois par contexte ;
deux textures natives de backup/plate sont aussi détruites lors des captures.
Ce contrôle ne mesure pas toute la VRAM ni toutes les références internes.
La grille ajoute **4 MiB en Safe**, **7,8125 MiB en Équilibré** ; scratch de
capture total maximal **23,4375 MiB**. Le runtime normal n’alloue pas cette grille.

## Résultat et décision

Sur fond sombre, la variante linéaire baisse le Laplacien de **30,0 à 37,7 %**
en Safe ; la contribution moyenne en pixels augmente de **0,8 à 4,4 %**.
Le grain demeure par endroits, mais le lissage est nettement plus visible que
dans les variantes de température ou de densité seules. Le quadratique baisse
davantage les détails fins, en adoucissant aussi davantage les formes. Le
mélange conserve plus du motif d’origine. Les planches de mouvement montrent
ces différences sur plusieurs orientations du jet ; elles n’établissent pas
une mesure de flicker temporel continu ni un gain de langues transportées.

Équilibré est déjà plus doux : baisse du Laplacien de 3,2 à 10,2 % avec la grille
linéaire sur fond sombre. Les fonds clairs sont comparés séparément ; la
contribution moyenne y diminue. Le masque de métrique est fixé depuis l’origine
et les métriques combinent grain et vrai détail : ce n’est pas un score artistique
ni une mesure de puissance, de masse ou d’énergie.

| Profil | Origine | Grille linéaire | Grille quadratique | Mélange 50 % |
| --- | ---: | ---: | ---: | ---: |
| Safe | 1,302 ms | 1,553 ms | 1,527 ms | 1,528 ms |
| Équilibré | 17,001 ms | 16,878 ms | 16,972 ms | 17,283 ms |

Médianes des moyennes par fenêtre du **span de queue** avant/après la frame,
recalcul RGB inclus. Elles incluent les trous de soumission : aucune durée GPU
active pure, aucun SLA ou gain de FPS natifs n’en est déduit. La grille linéaire
coûte de **6,1 à 28,1 %** de plus que l’origine encadrante en Safe dans les
quatre répétitions ; ses ratios Équilibré sont 0,984–0,996. Les hashes RGB finaux
des douze fenêtres candidates sont identiques dans chaque profil, en complément
du comptage des dispatches et de la parité des champs de simulation.

**Suite retenue : préparer une option linéaire réversible, désactivée par défaut**,
avec lifecycle, invalidation et rollback explicites, puis la qualifier en natif.
Avant exposition, il faut traiter les couleurs HDR hors plage half, les modes
de shading non testés, la sauvegarde/restauration de l’option et son coût natif.
Le prototype présent n’offre pas ces garanties générales. Le quadratique et le
mélange restent des variantes de diagnostic, sans promotion.

## Réparation du pilote et reçus

Premier pilote **tmp_657afe34, code 1** : le probe compute passe, mais le rendu
échoue à l’identité avec une exception TSL. La fixture transmettait directement
le proxy d’arguments d’un Fn à l’autre ; le dispatcher r185 le traite comme un
tableau. La correction reconstruit un objet de paramètres explicite, sans
changement de runtime ni assouplissement du contrôle.

Probe et pilote corrigés **tmp_fa373298, code 0** ; matrice complète et coût
**tmp_3d91c8e5, code 0** ; mouvement **tmp_bb68d551, code 0**. Le premier échec,
ses PNG partiels et sa version de protocole sont conservés et exclus du verdict.
Le pilote corrigé de 108 images n’est pas réutilisé dans la matrice complète.
La validation projet/provenance avant est **tmp_c5a33623, code 0**.

Preuves : [probe corrigé](../output/playwright/jet-preclassified-emission-2026-10-12/probe-r2/review.json),
[captures](../output/playwright/jet-preclassified-emission-2026-10-12/capture-full-r1/review.json),
[coût](../output/playwright/jet-preclassified-emission-2026-10-12/cost-r1/review.json),
[mouvement](../output/playwright/jet-preclassified-emission-2026-10-12/sequence-r1/review.json),
[opérations](../artifacts/jet-preclassified-emission-2026-10-12/operations/).
Ordre des planches : origine / linéaire / quadratique / mélange 50 %.

Non exécutés : intégration de cette option dans l’app, UI/native, autres recettes,
cinq profils runtime, combinaison avec optique de durée de vie, HDR extrême,
exports et réimport GPU, Windows/NVIDIA et validation physique. Le défaut,
les formats 8/1/2, la gate Windows et le mandat R0–R7 restent inchangés.
