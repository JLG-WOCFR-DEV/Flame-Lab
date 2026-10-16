# Mouvement et reset de la moyenne temporelle

14 octobre 2026. Le pilote Jet Safe dans la boucle moteur réelle révèle une traînée de décor avec la moyenne sans invalidation. Un prototype qui réinitialise l’historique lorsque la vue ou la projection change ramène le résidu mesuré du mur à un code RGB au maximum. Cette correction reste QA ; le runtime ace9/6334 et les presets sont conservés.

## Parcours exécutés

Quatre cycles frais, Jet Safe, MacCormack + durée de vie, 40 pas et renderScale 0,42 :

- rendu d’origine ;
- décalage temporel + moyenne, damp 0,84 ;
- décalage temporel + AfterImage Three.js, damp 0,84 ;
- moyenne avec invalidation automatique de caméra.

Chaque moteur part des mêmes sept champs canoniques à 3 s. Après 64 frames de warmup sans simulation, la boucle de production avance la source jusqu’à 4,5 s. La caméra fait ensuite un aller-retour de 1,6 s réelle, amplitude X de 2,8 unités, avec les champs en pause. Trois captures explicites comparent historique courant, rendu instantané et reset manuel. La simulation reprend jusqu’à 6 s, l’émission est coupée, puis le moteur avance jusqu’à 9 s.

Le mouvement de caméra est une fixture QA indexée par le temps réel ; les sources et la simulation gardent leur calendrier simulé fixe. Les champs ne sont lus qu’aux phases explicites. Canvas 879 × 779, viewport vidéo 1280 × 900, DPR 1. L’interface native n’est pas exécutée dans cette fixture.

## Preuves reçues et relues

| Sujet | Portée |
| --- | --- |
| Boucle moteur | 4 cycles, 1 452 traces CPU des phases simulées |
| Caméra en pause | 388 observations CPU ; sept champs conservés dans chaque cycle |
| Captures de reset | 12 PNG ; reset manuel à un code RGB près du témoin instantané |
| Projection | FOV 50 → 62 → 50, deux resets automatiques, quatre PNG à un code près |
| Paires de champs avant/après | 56 dans les cycles, sept dans la sonde de projection |
| Vidéos | 4 WebM originaux conservés ; 20 segments, 664 marqueurs PTS échantillonnés |
| Illustrations | 36 images dérivées et quatre planches examinées |

Les douze phases simulées avancent entre 0,9807 et 0,9937 seconde simulée par seconde réelle dans ces enregistrements. Ces ratios décrivent des cycles courts sur machine partagée, avec vidéo et diagnostics. Ils ne constituent pas une baseline de coût ni un SLA.

Les marqueurs vidéo sont échantillonnés toutes les 80 ms ; leurs bornes PTS et leur écart au temps observé sont conservés. Les WebM ne sont ni réencodés ni accélérés. Les PNG dérivés sont illustratifs : le PTS exact de chaque image décodée n’est pas revendiqué. Ces contrôles ne suffisent pas à approuver la fluidité perceptuelle continue.

## Traînée du décor

Après le retour de caméra, la zone du mur x = 0–878, y = 0–179 compare l’historique au rendu instantané du même état :

| Variante | Écart RGB maximal | Écart absolu moyen RGB |
| --- | --- | --- |
| Origine | 0 | 0 |
| Moyenne sans invalidation | 15 | 5,22117 |
| AfterImage | 1 | 0,02197 |
| Moyenne avec invalidation | 1 | 0,06346 |

La moyenne sans invalidation conserve donc un contenu ancien dans cette zone de décor. Les images reçues montrent aussi un corps de flamme plus lissé ; elles ne permettent pas d’attribuer tout écart dans le feu à une traînée plutôt qu’au changement d’échantillons du rayon.

La remise à zéro automatique effectue **96 resets de vue** pendant le parcours. Deux tableaux Float64 de seize composantes sont alloués une fois ; avant le render de la pipeline, les matrices de vue et de projection courantes sont comparées à leurs valeurs précédentes. Seuils absolus : 10⁻⁹ pour la matrice monde de caméra, 10⁻¹² pour la projection. Un changement invalide le poids de l’historique ; aucune texture, lecture GPU ou reconstruction du volume n’est ajoutée par frame.

La sonde indépendante FOV 50 → 62 → 50 conserve la caméra et les sept champs au retour. Deux resets de projection sont observés ; chacun donne une image à un code près de son témoin instantané. Elle qualifie ces deux états figés, sans couvrir tous les changements de viewport ou de caméra de l’app.

## Lecture visuelle et compromis

Les quatre planches dérivées ont été examinées. La moyenne conserve moins de grain dans les images de source active, tout en lissant le mouvement des langues. Sans reset, le décor prend du retard pendant le déplacement de caméra. Avec reset, les échantillons du parcours retrouvent un décor net et le grain revient pendant le mouvement ; l’accumulation reprend quand la caméra reste fixe.

Ce compromis est explicite : la variante n’effectue aucune reprojection des anciens pixels. Elle écarte leur historique quand la vue change. Le coefficient de moyenne reste par frame ; réponse à cadence variable, ghosting du feu mobile, autres recettes/options, coût complet et validation perceptuelle continue restent ouverts.

[Origine](../artifacts/temporal-mean-grain-2026-10-14/motion-video-r1/safe-animated-jet-original-board.png), [moyenne sans reset](../artifacts/temporal-mean-grain-2026-10-14/motion-video-r1/safe-animated-jet-mean-board.png), [AfterImage](../artifacts/temporal-mean-grain-2026-10-14/motion-video-r1/safe-animated-jet-after-image-board.png), [moyenne avec reset](../artifacts/temporal-mean-grain-2026-10-14/motion-video-r1/safe-animated-jet-mean-camera-reset-board.png).

## Exécution et reçus

- Prévalidation tmp_3f1577a3 : exit 0.
- Trois cycles initiaux tmp_6cb381a8 ; lecteur tmp_9571ba67 : exit 0.
- Cycle avec reset tmp_3e657260 ; lecteur tmp_e2cdbc92 : exit 0.
- Projection tmp_b24c32cc ; lecteur/illustrations tmp_ff5b6be6 : exit 0.
- Index vidéo tmp_be664ab5 ; lecteur dérivé tmp_482a7d42 : exit 0.

[Relecture initiale](../artifacts/temporal-mean-grain-2026-10-14/motion-pilot-r1/review.json), [relecture du reset automatique](../artifacts/temporal-mean-grain-2026-10-14/motion-camera-reset-r2/review.json), [projection](../artifacts/temporal-mean-grain-2026-10-14/projection-reset-r1/review.json), [vidéos et mesures du mur](../artifacts/temporal-mean-grain-2026-10-14/motion-video-r1/review.json).

Les wrappers, offsets, clés et sorties sont restaurés avant destruction. Historiques, cibles RTT et matériaux QA sont détruits explicitement ; moteur disposé, queries drainées, device détruit. Les protocoles initiaux restent inchangés et distincts du prototype avec reset. Aucun preset, format de scène ou module de production n’est modifié.

## Suite de la roadmap

Conserver la moyenne avec reset comme candidate, puis mesurer son coût complet sans enregistrement vidéo, avant d’étendre le cycle à Torche/Équilibré et aux combinaisons semi-lagrangien/MacCormack et vie off/on. Le choix d’une réponse temporelle adaptée à la cadence et l’intégration native restent des travaux séparés. Les exports du candidat, Windows/NVIDIA et les gates physiques R6/R7 restent ouverts.
