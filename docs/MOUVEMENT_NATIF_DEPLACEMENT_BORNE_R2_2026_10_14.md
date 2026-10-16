# Mouvement natif du déplacement de rendu borné

14 octobre 2026, Europe/Paris. Les 32 cycles Torche/Jet × Safe/Équilibré × SL/MC × durée de vie off/on × original/borné sont reçus et relus. 5728 traces CPU, 32 vidéos originales et 5024 échantillons de marqueurs sont contrôlés. Les seize planches issues des 256 illustrations montrent un look mitigé. Le prototype est retiré et ace9/6334 restauré exactement ; le défaut reste conservé.

## Cycle natif et portée

Chaque cas ouvre une session Electron froide, atteste le renderer et exerce les recettes natives. Le prototype rejoue les octets de la matrice native précédente : build 8acd211643ded1f1bb0b89945ee436a05abc6e80a0dd6a111b25bd6f0b2d85fa, sources a3edfbbd170e0021e85175ba353eea1e9ffe63d3e47c126b024a5d268ae6f3b8, sorties 64b50a48cbcc202cb5bf261266e4b5c95c5a18900f077c0057bf423357163e27. Aucun nouveau shader ou opérateur physique dans cette tranche.

Les programmes original et borné sont préchauffés à 3 s simulées, avec 96 métadonnées de paires A/A exactes. Les PNG de préchauffage ne sont pas retenus. Le moteur repart ensuite à zéro, émet pendant au moins 6 s simulées, coupe l’injection, puis poursuit pendant au moins 10 s simulées. Ce parcours ne constitue pas une preuve d’extinction physique.

Caméra et canvas 879 × 779, viewport 1280 × 900, DPR 1 restent constants. Le sampler installé, ses autres nœuds et son retour original sont contrôlés. La trace toutes les 100 ms lit l’horloge et les flags CPU ; aucune lecture volumique par frame. Les champs initiaux de deux cas froids ne sont pas déclarés identiques. La matrice figée précédente qualifie séparément les snapshots de sept champs.

| Profil | Durée réelle des cycles enregistrés | Temps simulé par seconde réelle |
| --- | --- | --- |
| Safe | 16,005 à 16,022 s | 0,999 à 1,000 s |
| Équilibré | 16,020 à 23,113 s | 0,693 à 0,999 s |

Ces horloges décrivent les cycles avec enregistrement sur machine partagée. La démo Fire Pro a également été ouverte pendant une partie de la reprise. Les vidéos ne sont donc pas une mesure de coût natif, et les écarts original/borné ne sont pas attribués causalement au sampler.

## Refus conservés et reprise

La première campagne tmp_1083afed se termine avec la sortie 1 après quinze cycles reçus. Le seizième lancement expire avant que l’API de la recette soit disponible. Sa vidéo contient une seconde d’écran blanc ; aucune cause shader, device ou simulation n’en est déduite. Son rapport échoué reste intact.

La reprise tmp_356d16a1, sortie 0, reçoit les dix-sept cas manquants. Elle ajoute des traces de navigation, de renderer et de stderr. Le jeu joint garde les rapports sources, leurs hashes, les provenances de chaque cas et les reçus terminaux. Aucun cas échoué n’est transformé en succès.

La relecture et la restauration tmp_38849d7c passent avec la sortie 0. Quatre fichiers sources/notices et 62 fichiers dist sont restaurés, le module temporaire est retiré. Sources 633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f, build ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d et sorties e9536c517fb255db33b8c2fecbe5a5acf7a30048624a7e56e6267bc647667aa1 retrouvent leurs octets de référence.

L’indexation de 32 vidéos est reçue avant un refus de ligne de commande Python : le flag --out manquait. La sortie 2 est conservée. Seules la dérivation des illustrations et leur relecture sont reprises avec le bon argument ; les vidéos ne sont ni recapturées, ni accélérées, ni réencodées.

## Relecture visuelle

Les seize planches ont été vues. Safe conserve un grain et des lignes horizontales sur Torche et Jet ; les sources les plus chaudes restent très claires au noyau. La variante bornée présente souvent un noyau du Jet plus continu, avec moins de séparation entre certaines langues.
Torche avec durée de vie garde un panache rouge marqué ; la variante bornée en modifie la longueur et la silhouette. Torche MC sans durée de vie déborde souvent en haut du cadre. Équilibré montre moins de grain dans ces illustrations, mais les langues fines restent adoucies et certaines formes deviennent plus larges.
Après coupure de l’injection, le résidu décroît dans les illustrations puis devient peu visible. Les deux lignes proviennent de sessions froides distinctes et de seeks relatifs à leurs propres marqueurs ; leurs champs et temps simulés ne sont pas appariés. Ces constats visuels ne sont donc pas une attribution causale des écarts au seul sampler.
Le look reste mitigé. Les illustrations confirment les points à reprendre sans approuver les vidéos en lecture continue ni démontrer un gain de fluidité.

![Jet Safe MC avec durée de vie](../artifacts/bounded-warp-native-motion-2026-10-14/video-matrix-r2/safe-animated-jet-maccormack-life-comparison.png)

![Torche Équilibré MC avec durée de vie](../artifacts/bounded-warp-native-motion-2026-10-14/video-matrix-r2/balanced-torche-maccormack-life-comparison.png)

Les marqueurs source/coupure/fin sont indexés par PTS du média à 0,16 s, avec des bornes conservées. Les illustrations utilisent des temps de seek demandés ; leur PTS exact décodé n’est pas revendiqué. Ces images ne qualifient pas la fluidité perceptuelle continue.

## Décision et suite

Le raccord passe la relecture des reçus dans cette portée. Le look reste mitigé et aucune option ni preset n’est promu. La prochaine étape est le coût natif du prototype figé, avec références encadrantes, pixels constants et préparation incluse. La relecture continue, les exports du candidat, la physique et Windows/NVIDIA restent ouverts.

Reçus : [jeu joint](../artifacts/bounded-warp-native-motion-2026-10-14/joined-motion-r2/report.json), [relecture](../artifacts/bounded-warp-native-motion-2026-10-14/joined-motion-r2/review.json), [vidéos](../artifacts/bounded-warp-native-motion-2026-10-14/video-matrix-r2/index.json), [relecture vidéo](../artifacts/bounded-warp-native-motion-2026-10-14/video-matrix-r2/review.json), [refus initial](../artifacts/bounded-warp-native-motion-2026-10-14/motion-matrix-r1/report.json), [restauration](../artifacts/bounded-warp-native-motion-2026-10-14/operations/restored-baseline.json). Validation finale et archive : leurs reçus terminaux dans les opérations font foi.

Le mandat R0–R7 reste actif. La gate normative Windows reste 0.6.6-browser-scripted-rigid-motion-campaign-validation.
