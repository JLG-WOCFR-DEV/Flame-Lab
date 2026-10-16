# Grain temporel sur Torche et Jet

14 octobre 2026. Sur les champs figés Torche/Jet MacCormack + durée de vie à 3 s, le décalage temporel du rayon combiné à une moyenne atténue visiblement le grain Safe. Les stries persistent. Le gain est plus discret en Équilibré, avec une légère baisse de luminosité. La variante est retenue pour un pilote de mouvement, sans intégration ni promotion du défaut.

## Comparaison exécutée

Le pilote Jet Safe reçoit 16 PNG et huit A/A. Une matrice fraîche couvre Torche et Jet, Safe et Équilibré, avec huit témoins par cohorte :

1. Pipeline d’origine.
2. Miroir de la composition, du bloom et de la courbe de ton.
3. Moyenne avec décalage statique.
4. Déplacement temporel du rayon sans historique.
5. Déplacement temporel avec moyenne.
6. Déplacement temporel avec l’AfterImage Three.js existant.
7. Pipeline d’origine à 128 pas.
8. Retour au pipeline d’origine.

Les témoins isolent les changements de rendu ; aucune variante de simulation n’est introduite entre eux. Les champs sont préparés depuis les documents/caméras froids du corpus de transport existant, puis les sept hashes canoniques à 3 s sont appariés à cette référence.

Safe conserve 40 pas, renderScale 0,42 et l’amplitude de décalage 0,4 ; seule la position temporelle de la texture de bruit change. Équilibré conserve 56 pas, renderScale 0,7 et son décalage temporel existant. Les filtres spatiaux et le bloom du profil sont conservés. Le canvas reste 879 × 779, viewport 1280 × 900, DPR 1.

La moyenne et l’AfterImage utilisent damp 0,84. Les historiques sont neufs pour chaque répétition ; warmup distinct, puis reset/clear et 64 frames de Three fraîches. Le temps simulé reste à 3 s. Une série statique prend toujours la seed 202 ; une série temporelle utilise 202 à 265. Il s’agit de frames de rendu figé, sans qualification de cadence ou de mouvement normal.

## Preuves reçues et relues

| Contrôle | Matrice fraîche |
| --- | --- |
| Cohortes | 4 |
| PNG | 64 |
| Paires A/A exactes | 32 |
| Frames de séquence, warmup exclu | 2 080 |
| Paires des sept champs avant/après | 28 |
| Miroirs et retours exacts | 4 + 4 |
| Références denses historiques exactes | 4 |
| Planches relues | 4 |

Chaque cohorte détruit six historiques, leurs six cibles RTT d’entrée et six matériaux d’entrée ; les quatre moyennes sont détruites une seule fois. Équilibré détruit aussi dix blooms QA. Le renderer, le matériau et les autres samplers sont conservés pendant les comparaisons. Nettoyage final : moteur disposé, queries drainées, device détruit.

Le lecteur vérifie les fichiers PNG reçus, leurs pixels, les seeds et les frames, les budgets effectifs, le format half et la taille de l’historique, les champs, les témoins et le lifecycle. Les captures de cette fixture ne constituent pas une qualification de l’interface native ou de l’état GPU complet.

## Lecture visuelle

Les quatre planches ont été examinées. En Safe, la moyenne statique conserve le grain ; le déplacement temporel seul et l’AfterImage restent granuleux. La moyenne temporelle rend les langues fines plus continues, tandis que les bandes du corps restent visibles. Elle n’atteint pas la réponse du contrôle 128, qui change également le détail et la luminosité du corps.

En Équilibré, le rendu initial est déjà plus lissé ; la différence de grain est faible sur ces images. La moyenne présente une légère baisse de luminosité. Le contrôle statique n’est pas strictement identique : écart maximal d’un code RGB 8 bits sur chaque cohorte. L’effet des conversions de cible doit donc rester distinct de celui du décalage temporel.

| Cohorte | MAE RGB vers le contrôle dense, origine | MAE RGB vers le contrôle dense, moyenne |
| --- | --- | --- |
| Torche Safe | 1,97989 | 1,58691 |
| Jet Safe | 1,23800 | 0,99935 |
| Torche Équilibré | 0,29870 | 0,20931 |
| Jet Équilibré | 0,11803 | 0,09304 |

Ces écarts moyens concernent toute l’image après courbe de ton, sur des codes 8 bits. Ils servent à décrire les fichiers ; ce ne sont ni un score perceptuel, ni une validation physique, ni une vérité de référence du raymarch.

[Torche Safe](../artifacts/temporal-mean-grain-2026-10-14/held-matrix-r1/safe-torche-comparison.png), [Jet Safe](../artifacts/temporal-mean-grain-2026-10-14/held-matrix-r1/safe-animated-jet-comparison.png), [Torche Équilibré](../artifacts/temporal-mean-grain-2026-10-14/held-matrix-r1/balanced-torche-comparison.png), [Jet Équilibré](../artifacts/temporal-mean-grain-2026-10-14/held-matrix-r1/balanced-animated-jet-comparison.png). Les planches sont réduites pour affichage ; les PNG complets sont conservés.

## Exécution

- Pilote GPU tmp_ddbdeca0 : exit 0 ; lecteur tmp_518d6eef : exit 0.
- Matrice GPU tmp_f6569edb : exit 0 ; lecteur/planches tmp_fbc8af1c : exit 0.

[Relecture de la matrice](../artifacts/temporal-mean-grain-2026-10-14/held-matrix-r1/review.json), [rapport](../artifacts/temporal-mean-grain-2026-10-14/held-matrix-r1/report.json), [index des planches](../artifacts/temporal-mean-grain-2026-10-14/held-matrix-r1/boards.json). La preuve numérique de l’opérateur et le refus nearest-even restent dans [la tranche précédente](./MOYENNE_TEMPORELLE_NUMERIQUE_R2_2026_10_14.md).

## Décision et suite

La variante est candidate au mouvement ; aucun défaut ou preset n’est modifié. Le runtime ace9/6334 reste conservé.

La moyenne porte sur la composition scène + volume avant bloom et courbe de ton. Son coefficient est par frame ; la réponse varie donc avec la cadence. Elle utilise une cible d’entrée et deux historiques half à la taille du canvas, plus grands que la cible réduite de volume. Le coût et la mémoire doivent être mesurés dans le chemin complet.

Prochain pilote : boucle moteur réelle, source continue puis coupée, déplacement et retour de caméra, pause/reprise et invalidation des historiques. Conserver les vidéos à leur cadence enregistrée et publier la vitesse du temps simulé. Le gain Safe doit résister aux traînées, puis être confronté au défaut semi-lagrangien/vie off et aux autres combinaisons avant une intégration native, son coût et ses exports. Windows/NVIDIA et les gates physiques R6/R7 restent ouverts.
