# Bougie et allumette comme référence de réalisme

La cible demandée est une petite flamme crédible et un objet que l’on approche, allume puis éloigne tout en le voyant brûler. La vidéo devient le critère de résultat de cette scène. La réduction du grain reste utile, mais ne suffit pas à atteindre ce résultat.

## Ce que montre la référence

Le clip fourni dure 7,871 s et contient une capture d’EmberGen, avec le projet `candle fire_and_match.ember` visible. Vingt-quatre images distinctes ont été extraites localement à des instants décodés connus. La [planche](../artifacts/video-realism-reference-2026-10-14/contact-sheet-v2.png) montre la succession des gestes ; les [images complètes et leurs temps](../artifacts/video-realism-reference-2026-10-14/report-v2.json) conservent l’interface.

![Images de la vidéo de référence, pas de Flame Lab](../artifacts/video-realism-reference-2026-10-14/contact-sheet-v2.png)

| Temps dans le clip | Comportement visible | Résultat à obtenir dans Flame Lab |
| --- | --- | --- |
| 0,03–0,37 s | Flamme calme, pointe fine, cœur jaune lumineux, enveloppe bleue et intérieur sombre à la base. | Une silhouette stable et lisible, avec une variation douce et des zones de couleur distinctes. |
| 0,70–1,70 s | Passage de la tige près de la pointe, puis flambée allongée. | Une réponse locale au passage dans le foyer, sans transformer toute la scène en panache turbulent. |
| 2,00–2,67 s | Tige retirée, retour à la petite flamme. | Une réaction transitoire qui peut cesser après retrait. |
| 3,00–4,30 s | La tige descend et approche une autre zone de la flamme. | Pouvoir déplacer et maintenir précisément l’objet près du foyer. |
| 4,63–7,60 s | Une seconde flamme se développe et reste attachée à la tige lorsqu’elle s’éloigne. | Un allumage qui persiste après retrait et suit l’objet. |

Cette succession ne révèle ni le graphe EmberGen ni ses règles d’allumage. La documentation décrit des sources séparées de fuel, température et fumée, une température d’ignition et des gains de chaleur/flamme. Elle fournit des pistes pour notre implémentation, sans établir la configuration du clip. [Sources et combustion EmberGen](https://docs.jangafx.com/embergen/pages/references/node_list.html).

Le HUD affiche `128×512×384`, soit 25 165 824 voxels, et environ 102–105 FPS sur les trois images complètes examinées. Notre Safe contient 524 288 voxels et Équilibré 1 024 000. Ces nombres décrivent les allocations, pas une comparaison de performance. La timeline visible avance de 101,48 à 114,63 s entre les images à 0,033 et 7,600 s : le clip ne certifie pas un rapport de temps simulé/réel égal à un. Le matériel et les dimensions monde de la référence ne sont pas connus.

## Écart avec le moteur courant

Le socle de création existe : déplacement d’émetteurs, sources directionnelles, volume partagé, sauvegarde, prises et exports. Le runtime courant reste ace9/6334 ; ses preuves du défaut ne certifient pas cette nouvelle scène.

| Sujet | État courant | Travail nécessaire |
| --- | --- | --- |
| Petite flamme | Les recettes Torche/Jet privilégient des sources larges et du mouvement. Le grain Safe reste visible. | Régler source, domaine et flottabilité pour une flamme calme avant d’ajouter du détail. |
| Base bleue | La LUT blackbody actuelle couvre 800–6500 K ; son rapport bleu/rouge linéaire maximal mesuré est 0,992637. Le contrôle de teinte global colore tout le feu. | Séparer l’enveloppe bleue du cœur jaune dans le rendu ; garder cette séparation attachée aux données de la flamme. |
| Allumage local | `visual-fuel-reaction-v1` consomme un scalaire gazeux sous chaleur locale ou voisine. La réponse thermique des matériaux reste un oracle CPU. | Faire chauffer un objet froid, déclencher sa source puis maintenir une réserve finie après retrait ; qualifier ce lien avant de le présenter comme une combustion physique. |
| Objet mobile | Un obstacle rigide sélectionné est pris en charge expérimentalement ; la gate Windows reste ouverte. | Un seul objet mobile dans cette tranche, sans revoxelisation ni lecture volumique par frame. |
| Lumière et mouvement | Le lissage temporel diminue le grain Safe en QA ; il a un coût mémoire et peut laisser une traînée sans reset de caméra. | Garder pointe, base et halo lisibles pendant le geste ; mesurer aussi la vitesse du temps simulé. |

Le champ `flame` de Houdini sépare la durée restante des réactifs de la couleur et de l’intensité du rendu. Cette séparation reste une bonne base pour la durée de la flamme ; elle ne fournit pas à elle seule le transfert de chaleur vers un solide. [Flammes Pyro](https://www.sidefx.com/docs/houdini/pyro/flames.html), [shading Pyro](https://www.sidefx.com/docs/houdini/pyro/shading.html).

## Roadmap de la scène

Les efforts S/M/L/XL incluent l’intégration et les vérifications, sans délai promis. Ces lots précisent R0–R7 ; ils n’effacent pas les dépendances de la roadmap active.

| Ordre | Effort | Livraison | Critère de sortie |
| --- | --- | --- | --- |
| 1 — Scène de comparaison | S | Mèche, tige froide, domaine resserré, caméra commune et phases du clip. | Fichiers relus ; aucune activation de la tige à une date prédéfinie ne doit être présentée comme un allumage au contact. |
| 2 — Flamme calme | M | Une source de faible débit, turbulence nulle au départ, silhouette fine, cœur et base lisibles. | Régime continu et coupure examinés à vitesse normale sur Safe/Équilibré ; source/domaine/caméra et pixels publiés. |
| 3 — Couleur et rendu | L | Enveloppe bleue distincte, intérieur sombre, cœur jaune, halo contenu ; grain traité sans effacer la pointe. | Images et séquences appariées, absence de stries ou de traînée introduites ; rollback, coût complet et mémoire. |
| 4 — Geste et allumage | L à XL | Chauffe locale, réaction transitoire, allumage durable, réserve finie portée par l’objet. | Témoin froid et contact insuffisant sans allumage durable ; contact suffisant puis retrait avec flamme persistante ; trajectoire en temps simulé, pause/reprise/restauration. Le couplage de surface causal R6 attend R0c/R5 et ses gates numériques. |
| 5 — Scène utilisable | M | Recette guidée, manipulation directe, réinitialisation, comparaison et export. | Parcours complet dans l’app, fichiers reçus/relus et reprise à état équivalent ; aucun réglage technique indispensable au premier geste. |
| 6 — Qualification | L | Mesures du candidat, baseline du nouveau runtime, options/exports/SDK et campagne Windows. | Pixels et horloge caractérisés, Safe sous ses seuils, limites publiées ; aucun FPS du clip utilisé comme SLA. |

La prochaine intention locale est le lot 2, sur la scène resserrée, puis le lot 3. La moyenne temporelle reste une candidate de rendu à qualifier dans cette scène ; étendre immédiatement ses matrices Torche/Jet n’est plus la priorité produit. R0c demeure `0.6.6-browser-scripted-rigid-motion-campaign-validation`, sur Windows 11/Chrome/Edge/NVIDIA. R6/R7 gardent leurs gates ; le port Slang 3D et les briques sparse ne sont pas requis pour démarrer cette scène.

## Première préparation livrée

Deux scènes expérimentales sont disponibles : [Safe](../artifacts/video-realism-reference-2026-10-14/staging-v2/candle-match-safe.flame-scene) et [Équilibré](../artifacts/video-realism-reference-2026-10-14/staging-v2/candle-match-balanced.flame-scene). Elles utilisent le document 9 et le bundle 2 existants, sans asset externe ni champ GPU sauvegardé. Une petite source VFX est active dans une scène initialement en pause ; la tige primitive reste froide et inactive. Le cadrage est fourni séparément dans le [rapport de préparation](../artifacts/video-realism-reference-2026-10-14/staging-v2/report.json).

Le domaine 6×6×8 et la source de diamètre 0,5 unité donnent 5,33×5,33×8 cellules sur Safe, et 6,67×6,67×10 sur Équilibré. Ces dimensions sont une première hypothèse de scène, sans calibration métrique ni verdict de look. La préparation n’implémente ni enveloppe bleue ni allumage au contact et n’est pas ajoutée à la bibliothèque publique de l’app.

Les fichiers ont été encodés puis décodés avec le lecteur existant. La préparation vérifie le document inchangé après validation, l’indépendance des instances et le runtime inchangé. La relecture indépendante des fichiers et des catalogues de primitives est enregistrée dans `staging-v2/review.json`. Le premier essai a refusé un mauvais nom de champ QA (`emissionRate`) ; la version 2 utilise `surfaceEmissionRate`, sans changer le moteur. L’extraction FFmpeg MP4 refusée et la première extraction macOS limitée aux keyframes restent archivées ; la version 2 impose une tolérance de temps nulle.

L’accès automatisé au navigateur local a été refusé par sa politique de sécurité pendant cette reprise. Le rendu de ces scènes, leur mouvement et leurs coûts GPU restent à vérifier dans l’app. Les contrôles CPU ne les certifient pas. La source vidéo reste dans le dossier fourni ; aucune copie n’a été envoyée à un service tiers.
