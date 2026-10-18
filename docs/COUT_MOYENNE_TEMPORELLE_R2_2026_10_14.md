# Coût de la moyenne temporelle dans la boucle moteur

14 octobre 2026. Torche/Jet Safe/Équilibré MacCormack + durée de vie : 24 fenêtres de 10 s, 13 363 intervalles rAF et 13 411 observations CPU reçus et relus. Les douze fenêtres Safe respectent les seuils. Les contrastes Équilibré sont dispersés, sans coût causal isolé. La moyenne avec reset reste candidate opt-in ; aucun défaut ou runtime n’est changé.

## Protocole

Chaque cohorte utilise deux rounds origine ouverte → moyenne avec reset → origine fermée. Les fenêtres partent d’un moteur et device frais, des mêmes documents/caméras et des sept champs canoniques à 3 s. Les 168 paires initiales de hashes sont appariées au corpus figé. Une préparation à pas fixes puis 64 frames de warmup en pause précèdent chaque mesure.

L’historique a damp 0,84 et invalide la vue/projection comme dans le pilote de mouvement. La caméra reste fixe pendant ces fenêtres : aucun reset de caméra n’est déclenché dans les traces. Le coût inclut simulation, éclairage et rendu/post-processing de la boucle de production dans un hôte QA, sans vidéo. Initialisation, préparation et warmup sont hors fenêtre ; le coût complet du parcours utilisateur n’est pas qualifié.

Viewport 1280 × 900, DPR 1, canvas/scene 879 × 779. Safe conserve 40 pas et une cible volumique 369 × 327 à renderScale 0,42 ; Équilibré conserve 56 pas et 615 × 545 à 0,7. Les filtres spatiaux et blooms de profil sont conservés. Qualité demandée, effective et dimensions reçues sont contrôlées.

Le recorder existant conserve chaque intervalle rAF et ses temps CPU. Le lecteur recalcule les quantiles, contrôle complétude/absence d’overflow, retrouve les sous-pas depuis les index de rendu et vérifie l’avance du temps simulé. Ce sont des intervalles de callbacks, pas des temps de présentation à l’écran.

## Résultats

| Cohorte | Round | Contraste des intervalles moyens contre les deux origines |
| --- | --- | --- |
| Torche Safe | 1 | −0,001 à −0,0002 % |
| Torche Safe | 2 | −0,001 à +0,019 % |
| Jet Safe | 1 | −0,002 à +0,018 % |
| Jet Safe | 2 | +0,001 à +0,012 % |
| Torche Équilibré | 1 | +0,958 à +1,138 % |
| Torche Équilibré | 2 | +0,217 à +0,625 % |
| Jet Équilibré | 1 | −3,523 à +0,587 % |
| Jet Équilibré | 2 | +0,446 à +1,600 % |

Safe : **12/12 fenêtres**, FPS médian au moins 55 et p95 au plus 20 ms ; p95 reçus de 18,2 à 18,7 ms. La proximité de 60 FPS masque une partie du coût disponible sous le budget de rafraîchissement : ces contrastes ne signifient pas que les passes supplémentaires sont gratuites.

Équilibré n’a pas de SLA dans ce protocole. Son p95 atteint 33,4–33,5 ms. Les fenêtres parcourent des états de simulation différents dès que le temps simulé ralentit ; avec une machine partagée, la différence d’intervalle ne permet pas d’isoler le coût GPU de la moyenne.

## Horloge et mémoire

| Cohorte | Secondes simulées par seconde réelle, toutes les fenêtres |
| --- | --- |
| Torche Safe | 0,9978–0,9989 |
| Jet Safe | 0,9978–0,9989 |
| Torche Équilibré | 0,8587–0,8637 |
| Jet Équilibré | 0,8152–0,8532 |

Le scheduler courant limite le rattrapage et comptabilise le temps non exécuté dans droppedSimulationSeconds. Les traces et ce compteur sont conservés ; la moyenne ne change pas cette politique. Le reader vérifie les sous-pas exécutés. La caméra reste identique avant/après chaque fenêtre.

Trois textures couleur GPU natives sont observées pour la moyenne : entrée RTT et deux historiques, chacune 879 × 779, rgba16float, un mip, un sample. Leur stockage couleur nominal vaut **16 433 784 octets / 15,6725 Mio**.

Les estimations de textures de Three.js augmentent de **19 172 748 octets / 18,2846 Mio**, identiquement dans les quatre cohortes. Le delta au-delà des trois couleurs est 2 738 964 octets, équivalent à quatre octets par pixel du canvas ; l’entrée RTT demande un buffer de profondeur. Le format natif de cette profondeur n’est pas relu. Ces compteurs sont des estimations de Three.js, sans mesure de mémoire totale du pilote graphique.

480 échantillons HUD sont relus séparément. Les pools de timestamps GPU sont résolus de manière asynchrone ; leurs valeurs ne sont pas appariées aux frames CPU/rAF et ne sont pas additionnées aux temps CPU. Aucune durée de kernel GPU pure n’est revendiquée.

## Reçus et contrôles

Un pilote Jet Safe distinct reçoit six fenêtres / 3 592 rAF, six Safe conformes. La matrice fraîche reçoit quatre cohortes / 24 fenêtres / 13 363 rAF / 13 411 traces CPU / 168 paires initiales. Ni vidéo, ni capture de pixels, ni readback volumique ne sont ajoutés dans les fenêtres. Les hashes sont lus dans la préparation explicite seulement.

- Prévalidation tmp_5ef4b05f : exit 0.
- Pilote tmp_f5bddd44 ; lecteur tmp_92deba8c : exit 0.
- Matrice tmp_1bedda09 ; lecteur tmp_f82b2763 : exit 0.
- Mémoire/horloge tmp_4a57f1dc : exit 0.

[Relecture](../artifacts/temporal-mean-grain-2026-10-14/cost-matrix-r1/review.json), [mémoire](../artifacts/temporal-mean-grain-2026-10-14/cost-matrix-r1/memory-review.json), [rapport brut](../artifacts/temporal-mean-grain-2026-10-14/cost-matrix-r1/report.json). Les workloads Portly avant/après sont conservés ; ils ne recensent pas tous les processus de la machine.

Sortie, offset et clé du matériau restaurés, ressources QA détruites, moteur disposé, queries drainées puis device détruit pour chaque fenêtre. La portée concerne les sept champs initiaux suivis, sans qualification de l’état GPU complet ni conservation de leurs payloads bruts.

## Décision et suite

Le coût observé ne justifie pas d’abandonner le gain de grain Safe, mais la mémoire supplémentaire et les ralentissements Équilibré doivent accompagner toute proposition d’option. Le défaut reste ace9/6334. Le prototype n’est pas importé dans l’app.

Prochaine tranche : étendre le mouvement et les resets à Torche/Équilibré et aux chemins semi-lagrangien/MacCormack avec vie off/on, puis rendre le temps de réponse explicite à cadence variable. Une intégration native doit utiliser des ressources possédées, sans dépendre des champs privés du fixture Three.js, et conserver un rollback. Les matrices natives, le coût du candidat intégré, ses exports, Windows/NVIDIA et les gates physiques R6/R7 restent ouverts.
