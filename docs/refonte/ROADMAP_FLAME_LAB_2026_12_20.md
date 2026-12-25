# Flame Lab · Du feu que l’on regarde au feu que l’on compose

> **Plan archivé.** L’ordre de travail est désormais dans la [feuille de route unique](ROADMAP.md). Ce document reste la référence pour le détail des lots.

**Feuille de route du 20 décembre 2026** · Studio 0.7.0-alpha.1 · Base locale `refonte/p0-socle` à `0cca1075`. Proposition de travail. Les résultats passés sont sourcés, les budgets et seuils futurs sont des objectifs à éprouver. Tous les effets sont visuels.

**Mise à jour du 22 décembre 2026.** C176.2 est livré sur le foyer expérimental ([journal](journal/C176.md)). L’ordre des lots suivants est repris dans [Faire mieux que FireyJS](PLAN_FACE_A_FIREYJS_2026_12_22.md) : C187 et C188 passent devant. C187 est livré et son bois retenu par l’utilisateur ([journal](journal/C187.md)). C188 est livré et retenu sur le foyer expérimental, Bois et Brasier ([journal](journal/C188.md)). C201, la clairière de nuit, est livré et accompagne d’office les bûches qui se consument ([journal](journal/C201.md)). La Torche est en nappes, avec ses propres réglages ([journal](journal/C188.md)). C205 rend la flamme 2D lisible et plus légère ([journal](journal/C205.md)).

**La démonstration à viser.** Le feu est presque éteint. On pose une bûchette au croisement, on souffle deux fois et une langue de feu réapparaît du côté chaud. Un filet d’eau la coupe. Le son suit l’action. On recommence la même séquence, on la cadre verticalement et on en sort une boucle. Sur un appareil modeste, on retrouve le rythme du geste et la couleur du feu, même si les contacts et le volume sont simplifiés.

**Mon choix.** Finir cette interaction sur le studio existant. Réserver du temps à Basique dès le premier cycle. Pour Ultra, exiger un gain visible en mouvement. Extraire les responsabilités qui gênent ces trois travaux, une par une. Garder la piste native indépendante jusqu’à une démonstration complète.

[Priorités](#priorites) · [Diagnostic](#diagnostic) · [Profils](#profils) · [Mesures](#mesures) · [Rattle](#rattle) · [Refactoring](#refacto) · [Foyer](#foyer) · [Graphisme](#image) · [Performance](#perf) · [Création](#creation) · [Interface](#studio) · [Exports et bureau](#sorties) · [Validation](#validation) · [Dix premiers jours](#depart)

<a id="priorites"></a>
## 1. Ordre des décisions

Les numéros déjà attribués gardent leur sens dans le [plan du foyer](ROADMAP_NEON_FOYER_2026_12_14.md) et le [plan natif](FEUILLE_DE_ROUTE_TOUT_2026_12_02.md). C181 à C200 désignent les nouveaux travaux. Les lettres indiquent des étapes internes. P0 conditionne la première démonstration, P1 prépare une version utilisable, P2 dépend de résultats ou d’un usage confirmé.

| Étape | Démonstration | Ordre de travail | Condition pour avancer |
|---|---|---|---|
| A · P0 | Rejouer la même scène sur chaque profil et voir le coût réel | C181, C182, C183a | Le banc détecte une fumée effacée, une image lissée et une simulation ralentie |
| B · P0 | Raviver un foyer encore chaud, sans tout réinitialiser | C184a, C185a, C176.3 puis C176.2, C172, C185d et C186a | Une bûchette prend près des braises. Le même geste échoue à froid. Basique répond au souffle |
| C · P1 | Voir le charbon se fissurer et la fumée se détacher du fond sans à-coups | C187, C173.1, C188, C185b, C189, C190 et C186b–c | Préférence en mouvement, coût tenu, anciens documents inchangés |
| D · P1 | Composer et rejouer une scène de 10 s depuis le téléphone | C184b–c, C191 première scène, C192, C193, C194 | Lecture deux fois au même pas, annulation et sortie propres |
| E · P1 | Gagner du détail sur une grosse configuration et exporter une boucle | C183b, C195, C196, C180, C197 | Qualité réellement obtenue publiée avec la cadence. Import vérifié sur la cible |
| F · P2 | Décider des expériences suivantes et du bureau | C179, C185c si nécessaire, C198, C199, C200 | Une preuve indépendante par pari, sans bloquer le studio |

**Si le temps manque**, livrer A et B, puis le travail matière de C187 et la prise courte de C192 avec ses dépendances. Reporter l’effondrement, la simulation d’âge, la vidéo native et le portage. Une expérience refusée laisse son témoin et son bilan, puis son option disparaît.

**Ordres de grandeur** pour une personne connaissant le dépôt, tests locaux et compte rendu inclus. A demande environ 4–7 jours de travail, B 9–16, C 10–18, D 10–17 et E 12–24. Ces plages couvrent les premières versions du tableau, hors disponibilité des machines, retours artistiques et variantes rejetées. Rechiffrer après A et après la première insertion de bois à chaud. F se décide expérience par expérience. Aucun calendrier de livraison engagé.

<a id="diagnostic"></a>
## 2. Diagnostic du point de départ

| Acquis vérifié dans les sources ou les journaux | Décision proposée |
|---|---|
| Le [catalogue](../../src/core/presets.ts) compte 13 identifiants. Le banc C37 suit Bougie, Bois, Torche, Brasier, Lance et Fumée | Garder ce socle stable et ajouter des séquences courtes pour les sept autres. Explosion est prioritaire depuis C178 |
| [C171.5](journal/C171.md) fait vivre les trois bûches. Vers 180 s les flammes se retirent. Entre 300 et 420 s les braises disparaissent. Environ 67 % de la réserve subsiste dans le cas mesuré | Distinguer température, surface accessible et réserve. Le bois restant au centre ne suffit pas à justifier un rallumage |
| [C170](journal/C170.md) a déjà la visée sur la surface et l’aperçu tactile. [F01](journal/F01.md) a une feuille derrière `?papier=on` | Réutiliser la visée et les trajectoires. Juger la seconde itération de la feuille avant de l’exposer partout |
| [C178](journal/C178.md) est actif sur Fumée et Explosion. Sur Bois avec l’option, le M4 chargé suggérait environ +2,3 ms en Équilibré et +8 à +12 ms en Détaillé | Décomposer le coût avant toute généralisation. La fenêtre Fumée en Détaillé donnait elle-même des résultats contradictoires |
| [C168](journal/C168.md) lit déjà le bruit dans les treillis en Équilibré. [C167](journal/C167.md) a essayé le transport du détail. [C88](journal/C88.md) a spécialisé la pression sans obstacles | Reprendre Équilibré actuel comme témoin. Les anciens gains de C167 face à la lecture 64³ ne se cumulent pas avec C168 |
| C88 rapporte aussi un Ultra proche de 60 i/s sur une fenêtre stable en grille M, à une échelle de 0,35, 32 pas et zéro octave en fin de fenêtre | Donner séparément cadence, temps simulé et qualité conservée. Ce résultat ne qualifie ni XL ni Ultra à plein rendu |
| [Pyro-VJ](journal/C134.md), [les partitions](../../src/core/show/score.ts), [Spectacle](../../src/app/studioSpectacle.ts), [la planche C79](journal/C79.md) et le clip existent | Les relier avec des prises rejouables et un cadrage commun |
| [État machine](../../project-status.json) daté du 2 décembre, Node 22 indiqué, [version locale](../../.nvmrc) 24.22.1, journaux plus récents | Réconcilier l’inventaire lors de C181 et distinguer l’état de chaque moteur |

**Lecture artistique des planches locales.** Sur [les trois bûches](../../artifacts/refonte/C171/buches/planche.png), le croisement lumineux et les extrémités qui s’éteignent à des rythmes différents racontent déjà bien le feu. Les tranches forment des cibles concentriques, le sol projette de grands triangles sombres et les formes restent cylindriques jusque dans la braise. Sur [la fumée](../../artifacts/refonte/C178/avant-apres.png), le liseré révèle les lobes d’Explosion. Le même bleu attire beaucoup l’œil au-dessus du Bois. Priorité au contact bois–braise–sol, puis aux mouvements du panache. Ces planches locales peuvent manquer sur un clone et ne renseignent pas sur le scintillement.

<a id="profils"></a>
## 3. Faire de chaque profil une promesse vérifiable

Partir des [cinq profils](../../src/core/renderProfiles.ts), de la [grille](../../src/core/sim/gridSpec.ts) et du [gouverneur](../../src/core/quality.ts). Un profil de rendu et une grille de simulation sont deux choix distincts. Un passage à chaud entre profils WebGPU conserve la grille en cours. Les combinaisons ci-dessous servent aux essais. Tous les chiffres de cette section sont des **objectifs proposés**, à calibrer en A.

| Profil et cas de banc | Ce qui doit rester visible | Ce que l’on peut réduire | Objectif de présentation et de fidélité |
|---|---|---|---|
| Basique, Canvas 2D, petit appareil réel, portrait 390 × 844 CSS puis 720p | Base chaude, silhouette, vent, étincelles, impact des gestes disponibles | Bouffées lointaines, résolution de travail, couches de halo | ≥ 29 i/s, p95 ≤ 40 ms, premier feu animé ≤ 1 s à chaud |
| Fluide, WebGPU S, 720p | Volume, profondeur, contact et trajectoire d’eau | Éclairage secondaire, vapeur, halo, détail | ≥ 29 i/s et p95 ≤ 40 ms sur appareil modeste, viser 59 et 20 ms sur M4 |
| Équilibré, M, M4, 1280 × 900 DPR 1 | Image C37, contour, feu reçu par le décor | D’abord les effets secondaires propres à la scène | ≥ 59 i/s et p95 ≤ 20 ms, vitesse simulée ≥ 0,97 à ×1 |
| Détaillé, L, RTX 4080, 1920 × 1080 | Deux octaves, ombres de fumée, déformation de chaleur | Rafraîchissement du décor calme, résolution secondaire | ≥ 59 i/s et p95 ≤ 20 ms, au moins 90 % des images avec échelle ≥ 0,75 et 2 octaves |
| Ultra, XL, RTX 4080, 2560 × 1440 | Détail plein cadre, diffusion, deux cycles de pression et mouvement stable | Plafond explicitement choisi entre fidélité et fluidité | D’abord ≥ 29 i/s et p95 ≤ 40 ms à échelle 1 et 128 pas effectifs, puis essayer 60 sans masquer les baisses |
| Sortie fixe, appareil compatible | Cadrage, couleur, alpha et exposition reproductibles | Durée de calcul hors interaction | Aucun objectif d’i/s. Mémoire estimée avant rendu, progression et annulation |

Pour Basique, S peut servir à définir le domaine logique. Aucun volume GPU n’est requis. Les tailles S/M/L/XL de référence sont 48×96×48, 64×128×64, 96×192×96 et 128×256×128. Pour cette forme seulement, une texture RGBA16F pleine grille pèse 4 Mio en M et 32 Mio en XL. Doubler les trois dimensions multiplie la mémoire de chaque champ par huit. Compter aussi les doubles tampons, niveaux de pression, textures de lumière et cibles écran avant de recommander XL.

**Sélection.** Un utilisateur qui a choisi un profil conserve son choix. Pour une première visite vierge, réutiliser [les indices S/M](../../src/app/startupTier.ts) et [la préférence locale](../../src/app/studioProfiles.ts), puis proposer un ajustement fondé sur la session. Si WebGPU est indisponible, ouvrir directement Basique sur une recette compatible sans préférence explicite. Pour un lien, un placement incompatible ou un échec du pilote, proposer une copie simplifiée clairement annoncée et préserver l’original. Aucun retour automatique en boucle entre moteurs.

<a id="mesures"></a>
## 4. Mesurer ce qui change à l’écran

### C181 · Un scénario identique pour l’image, la machine et le geste · P0

1. **Inventorier.** Établir un tableau recette × moteur × action en partant de [FlameEngine](../../src/core/engine/FlameEngine.ts), du catalogue et des commandes du studio. Marquer disponible, approximation, refus explicite ou non testé. Corriger la dérive de l’état machine dans un changement dédié, après contrôle de son schéma. Distinguer Electron livré, NSH et GPUI expérimentaux.
2. **Étendre le banc.** [La campagne des profils](../../scripts/refonte/studio-profile-campaign.mjs) connaît Bois, Brasier, Pièce et Cabane. Ajouter Fumée, Explosion, Bougie et la variante bûches. Rendre configurables grille et taille du viewport, enregistrer les dimensions internes.
3. **Séparer trois questions.** Démarrage avec profil neuf puis déjà chargé, premier vrai feu selon [C22](journal/C22.md) et premier geste accepté. Cadence dans le studio avec adaptation active. Coût par passe dans [le banc GPU](../../scripts/refonte/render-budget-campaign.mjs) à réglages fixés et champ identique. Un aperçu illustré ne déclenche aucun chronomètre de flamme.
4. **Rendre les résultats auditables.** Archiver commit, machine, navigateur, énergie, API, grille, DPR, viewport, graine, temps simulé, état de la page, choix manuel, nombre de pas, échelle et octaves effectives. Noter les pertes de temps, les changements de qualité, la mémoire estimée et tous les essais écartés avec cause. Sortir une synthèse et les séries brutes sous `artifacts/refonte/C181/`.
5. **Comparer.** Alterner A/B et B/A sur au moins trois paires, même champ initial et même nombre de pas. Lire les horodatages hors fenêtre, prendre l’union des intervalles GPU. Pour la fluidité, chauffer 5 s, mesurer 40 s, présenter la fenêtre entière et les 20 dernières secondes. Utiliser une horloge réelle pour la cadence, une horloge pilotée pour l’image. Invalider les fenêtres suspendues, perturbées ou avec une identité de champ différente. Si les écarts changent de signe, conclure « indéterminé ».
6. **Éviter la fausse victoire.** À ×1 enregistrer Δtemps simulé / Δtemps visible, p50, p95, p99, part d’images > 50 ms et durée sous le plancher visuel. Viser un retour perceptible au geste en moins de 100 ms au p95, mesuré de l’événement au premier changement affiché. Pour l’arrosoir tactile, mesurer l’apparition de la cible et le délai volontaire de versement séparément.

**Sortie.** Un essai avec vitesse volontairement réduite échoue au critère de temps simulé. Une échelle imposée trop basse échoue au critère de fidélité même avec une cadence parfaite. L’absence de compteurs GPU donne « indisponible ».

### C182 · Rendre le contrôle d’image sensible au bleu et au mouvement · P0

- Conserver les séries historiques de [l’analyse C37](../../scripts/recipes/analysis.mjs), y compris le gris de chrominance ≤ 16 et la fumée chaude. À environ 40 s, C178 rapporte 42 000 pixels gris avant et 22 700 après. Cette mesure seule ne permet pas de conclure à une perte de volume.
- Ajouter, d’abord en observation, un masque de fumée froide dans la région du panache. Soustraire un fond au même cadrage, exclure flamme bleue, feu chaud, décor, flash et halo. Comparer couverture, hauteur, largeur par tranche et contraste du bord à l’intérieur du panache. Annoter manuellement deux instants par scène et garder les autres hors réglage.
- Construire quatre contre-exemples. Une simple teinte froide doit préserver la couverture. Une moitié de panache supprimée doit échouer. Un fond bleu sans fumée doit rester vide. Une flamme bleue de Chalumeau ne doit pas compter comme de la fumée. Viser un écart de couverture ≤ 10 % face aux masques annotés, puis fixer les tolérances sur un jeu distinct avant toute modification des références.
- Rejouer 2 s caméra fixe puis 2 s en orbite, à 60 pas/s. Observer bord du volume, traînée après extinction, pulsation du détail, intégrité des braises et fraction des hautes lumières écrêtées. Fournir une bande d’images et la séquence à vitesse normale. Réutiliser [la reprojection](../../src/core/render/temporalBlend.ts).
- Étendre la couverture par petits cas indépendants. Cabane après rupture, Festival sur un temps fort, Couloir en déplacement, Arène pendant un sort, Tornade en rotation, Chalumeau sur fond sombre, Explosion au flash puis après le flash. Les ajouter en surveillance avant de les rendre bloquants.

**Sortie.** Les quatre contre-exemples sont classés correctement. Conserver les valeurs brutes historiques. Toute nouvelle référence est un changement séparé avec comparaison visuelle et justification.

<a id="rattle"></a>
## 5. Rattle · Ce qui est transposable

**Avis au 20 décembre 2026.** Ne pas intégrer le compilateur au produit, à la construction ou à la CI. Le [dépôt d’Anthropic](https://github.com/anthropics/rattle) décrit une préversion de recherche sans maintenance et déconseille l’usage en production. La cible documentée est Linux x86-64 sans glibc. Le [modèle de confiance](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md) limite la portée des garanties. Aucun chemin direct documenté vers TSL, WGSL, Metal, le navigateur, le Mac ARM ou Windows. Même sur un hôte Linux compatible, ce serait un outil CPU distinct.

Le [lanceur de rayons de démonstration](https://github.com/anthropics/rattle/blob/main/rattle/examples/ray_tracer/README.md) sépare un modèle mathématique, une spécification tolérant certaines erreurs et des implémentations de référence et accélérée. Il traite des surfaces, notamment des boîtes et sphères. La marche volumique, le transport de suie et la réaction de Flame Lab restent à spécifier indépendamment. Les chiffres CPU du projet ne prédisent aucun gain d’i/s pour notre application. Évaluation documentaire, sans compilation ni benchmark de Rattle.

### C183 · Des contrats testables pour les optimisations · P0 puis P1

**C183a, premier exercice limité à deux jours.** Isoler le saut de vide, déjà doté d’un [miroir TypeScript](../../src/core/render/emptySpace.ts). Écrire une marche dense indépendante sur petit champ analytique en double précision. Garder mêmes rayons, mêmes positions d’échantillonnage et mêmes seuils visuels. Comparer les visites et l’intégrale à la variante par blocs. Le test doit détecter le cas où le résultat paraît presque identique en moyenne alors qu’un obstacle fin a été traversé.

| Contrat à instrumenter | Contre-épreuve qui doit échouer | Critère avant optimisation |
|---|---|---|
| Saut de vide, blocs 4³, marge de filtrage et déplacement | Retirer un voisin du halo, viser une cellule isolée en bord de bloc | Aucune cellule contributive au-dessus des seuils ni surface occultante manquée dans le corpus. Marche dense si la borne de déplacement est dépassée |
| Intégration de fumée uniforme sans émission | Inverser le signe de l’extinction ou oublier le facteur de longueur | Transmission dans [0,1], décroissante avec l’épaisseur, égale à exp(−σL) dans la tolérance annoncée. Champ vide transparent |
| [Bois](../../src/core/sim/solidFuel.ts) et eau | Recharger une cellule épuisée au souffle, mouiller les deux bûches au croisement | Réserve non croissante hors ajout explicite, charbon monotone par cellule persistante, humidité sur une seule pièce |
| [Sélection de surface](../../src/core/pick/triangleTree.ts) | Retourner le premier triangle rencontré au lieu du plus proche | Même cible que le parcours exhaustif, égalités résolues par une règle stable, rayons parallèles et bords testés |
| Document, Worker et annulation | Livrer volontairement la réponse N après N+1, fermer pendant un chargement | Dernière révision seule appliquée, zéro ressource conservée par une réponse obsolète, document invalide refusé avant allocation |

**C183b.** Ajouter un jeu de petites grilles asymétriques, angles rasants, densités voisines des seuils et graines enregistrées. Distinguer l’erreur du modèle, l’arrondi float32/float16 et le bruit temporel. Fixer la tolérance par sortie avant la campagne, garder le pire pixel ou rayon, rejouer les cas réduits dans les tests existants. Viser au moins une mutation détectée par optimisation. Un miroir copié ligne à ligne peut reproduire la même erreur que le shader.

**Décision à la fin de l’essai.** Garder les contrôles utiles en TypeScript et, lorsque le natif les consomme, en Rust. Ils apportent des contre-exemples reproductibles, sans preuve formelle du GPU. Réexaminer Rattle uniquement si une fonction CPU essentielle à spécification stable reste difficile à fiabiliser et qu’une cible maintenue devient pertinente. Un éventuel essai Linux séparé devra justifier son coût face au même corpus, sans dépendance de livraison.

<a id="refacto"></a>
## 6. Refactoring au fil des fonctionnalités

À la base considérée, [FlameCore](../../src/core/FlameCore.ts) compte 2 556 lignes, [FlameSolver](../../src/core/sim/FlameSolver.ts) 1 694, [FlameVolumeRenderer](../../src/core/render/FlameVolumeRenderer.ts) 1 527, [ApproxFlameEngine](../../src/core/approx/ApproxFlameEngine.ts) 1 074 et [useFlameStudio](../../src/app/useFlameStudio.ts) 1 044. Le problème concret est qu’un ajout de combustible touche le geste, les masques, la simulation, l’éclairage, le son et les transitions de recette. Réduire ce nombre de points de modification avant de multiplier les objets.

### C184 · Studio et commandes · P0/P1

**a. Capacité par action.** Conserver la façade FlameEngine. Extraire une fonction pure qui reçoit moteur, recette, placements, phase et état d’export. Elle répond « disponible », « aperçu simplifié » ou « indisponible » avec une raison par action. La même décision alimente bouton, clavier, scénario et exécution. Commencer par bûches, papier, arrosoir et export. Ne pas appliquer au Canvas la liste de refus propre au wasm. Tester les 13 recettes, les profils et les variantes avec déplacement.

**b. Transition de scène.** Isoler de `useFlameStudio` la préparation, la validation, la substitution et l’abandon d’une scène. [coreHost](../../src/app/coreHost.ts) reste responsable de la durée de vie du moteur. Conserver l’historique et l’autosauvegarde derrière leurs interfaces. Un changement de profil WebGPU seul doit conserver le feu. Un changement de moteur doit avertir si une approximation ou une remise à zéro est nécessaire. Tests de double montage, requêtes A→B→A, erreur de Worker, fermeture pendant export et sauvegarde modifiée ailleurs.

**c. Entrées.** Pour C192, réunir uniquement l’arbitrage des sources qui existent déjà dans Spectacle et Pyro-VJ, le geste manuel et la relecture. Documenter qui interrompt qui et quels réglages sont restaurés. Un seul producteur de commande pour une action et un pas donnés. Aucun état de frame GPU dans React.

### C185 · Cœur et rendu · P0/P1

| Découpage proposé | Responsabilité déplacée et frontière conservée | Preuve avant le lot suivant |
|---|---|---|
| a. Session du foyer | Extraire de FlameCore amorçage, dépôt, association pièce–surface, événements sonores estimés et remise à zéro. L’horloge et la propriété du device restent dans le cœur | C171 à 8, 60, 180, 240 et 420 s, même suite d’entrées, eau au croisement, plus aucun événement après changement de scène |
| b. Éclairage et matière | Détacher construction et libération de la variante C178 puis assemblage du raymarch. Garder l’ordre de composition, le jitter, les invalidations et la file d’export dans le renderer | Allumé–éteint–allumé, profil et option modifiés pendant export, mêmes images sur le même environnement et retour des compteurs au plateau |
| c. Solveur, seulement si le nouveau champ l’exige | Extraire un groupe de passes bois ou transport avec une liste explicite des lectures, écritures, formats et permutations. Le solveur garde la séquence et les textures | Empreintes avant/après à pas fixé, miroir CPU et tests du groupe. Aucun graphe supplémentaire sur une recette sans bois |
| d. Canvas, lors de C186 | Séparer mise à jour des particules, projection et dessin. Garder tableaux typés, graine et ordre des mélanges | Comparer les positions et la séquence à graine fixe avant toute modification du dessin |

Un changement structurel par commit, sans changement esthétique simultané. Commencer par un test de caractérisation sur la façade publique, déplacer la responsabilité, retirer l’ancien chemin une fois vérifié. Revenir au commit précédent en cas d’écart. Garder deux chemins uniquement pour les expériences mesurées, avec décision à la fin du cycle.

<a id="foyer"></a>
## 7. Le foyer comme première expérience complète

### C176.3 · Raviver avant de rajouter · P0 · après C183a et C185a

1. Reprendre [Souffle](../../src/core/tools.ts) et l’expérience du Brasier. Appliquer le geste sur la surface visée du Bois expérimental, avec montée courte, décroissance et rayon borné. Distinguer visuellement un souffle qui déplace la fumée et un souffle qui ranime une braise.
2. Essayer une modulation locale de la réaction sur une cellule déjà chaude, exposée et pourvue de réserve. Faire décroître son effet avec l’humidité. Le moteur ne doit pas créer une source permanente, recréditer du bois ou relancer l’amorce de onze secondes. Garder la décision de réaction sur le GPU et son modèle réduit sur CPU.
3. Rejouer des impulsions identiques à 60, 180, 240 et 420 s avec un témoin sans souffle. Le premier cas teste l’emballement, les deux suivants le regain, le dernier le repos. Ajouter bois humide, cellule épuisée, souffle dans le vide et interruption en changeant de recette.
4. Sortie attendue sur au moins un état intermédiaire encore éligible, reproductible sur trois graines. Regain local visible en moins d’une seconde simulée, retour vers le déclin après relâchement, aucune reprise sur les témoins froids ou épuisés. Conserver le déplacement du panache même en cas d’échec. Si l’état éligible est trop rare, revoir la courbe de déclin avant d’augmenter la puissance.

### C176.2 · Ajouter une bûchette sans perdre les braises · P0 · après le témoin de souffle

**Premier essai technique.** Réserver une seule pose stable contre le croisement. Préparer son masque et son volume de bois dans les bornes du Worker. Essayer une zone de stockage fixe couvrant les trois bûches et la pose libre dès l’entrée dans le mode expérimental. À l’arrivée, activer les seules cellules nouvelles. Protéger l’identité des anciennes cellules au croisement. Ne jamais repasser par un reset global pour masquer une substitution de grille.

- **Avant le dépôt**, montrer la silhouette et son point d’appui. Échap, perte de focus ou deuxième doigt annulent avant validation. Une entrée clavier choisit la pose et confirme.
- **Au dépôt**, lancer une trajectoire courte prédéfinie. Appliquer obstacle, réserve, visée et mesh au même pas après préparation. Refuser un chevauchement invalide, une révision obsolète ou un domaine trop grand, garder alors le feu initial. Pas de voxelisation pendant la chute.
- **Après le dépôt**, la face en contact brunit avant le dessus. Un dépôt froid sur foyer éteint reste froid. Un dépôt sur foyer humide doit attendre la reprise. La bûchette ne projette ni son de combustion ni lumière initiale à elle seule.
- **Quand la place est occupée**, signaler l’indisponibilité pour le premier essai. Pour étendre à deux poses, n’en remplacer qu’une explicitement libérée ou consumée. Cette restriction du prototype par rapport au remplacement automatique proposé en décembre évite de relire le GPU pour déterminer quelle pièce remplacer.
- **Test décisif**, figer juste avant et juste après l’insertion, hors évolution du temps. Vérifier la réserve, le charbon, les traces d’eau et le champ hors zone d’insertion au banc seulement. Mouiller la nouvelle pièce, changer deux fois de recette pendant la préparation, recommencer dix fois. Pas de masque fantôme ni dérive des compteurs. Si le transfert est trop intrusif, livrer le souffle seul et garder la bûchette expérimentale.

### C172 et C177.1 · Faire sentir les conséquences · P0/P1

**Un geste, une suite perceptible.** Sur l’eau, ordonner contact, assombrissement du bois, vapeur localisée, sifflement puis retour au calme. Sur le souffle, accentuer le rouge avant la langue jaune. Sur le dépôt, séparer choc mat, frottement et première fissure. Attacher chaque effet à la même pièce et au même temps simulé. Réemployer [la trace](../../src/core/sim/woodWetness.ts), [la vapeur](../../src/core/render/waterSpray.ts) et [l’audio](../../src/app/audio/studioAudio.ts).

La courbe [LOGS_BURN_CURVE](../../src/core/foyer.ts) décrit le feu sans intervention. Ajouter à son estimation CPU une enveloppe par dépôt et par geste. Ne pas déclencher un crépitement de reprise sur simple clic à froid. Si la certitude manque, limiter le son au geste et réserver la lueur à la réaction GPU. Écoute humaine sur casque et haut-parleur de téléphone, plus tests de pause, muet, vitesse, débranchement et arrêt de la piste. Partager la graine des événements aléatoires et limiter leur fréquence. Le silence du foyer éteint est un cas de test.

### C176.1, C174 et C173.3 · Étendre seulement après cette preuve · P1/P2

- **Allumer à froid.** Réutiliser la feuille de F01 comme petit combustible après jugement de sa tenue en orbite. Une allumette, un point de contact et une seconde tentative possible. Vérifier qu’aucune flamme ne se dessine devant une feuille masquée. Ajouter une pomme de pin seulement si son comportement se distingue à l’œil du papier et du bois.
- **Préparer la disposition.** Éditer à froid par translation. Mettre à jour solide, mesh, point de visée et source associée dans une seule transaction. Garder le Worker annulable et les placements v2 existants. Interdire le déplacement d’un volume brûlant tant que la matière ne suit pas.
- **Rouvrir.** Pendant l’essai, garder `?foyer=buches` hors document et indiquer que la scène redémarre. Si le cycle plaît, préférer une recette distincte « Foyer » au remplacement du Bois continu. Tester les anciens liens, la bibliothèque, l’historique, les miniatures et les lecteurs natifs. Toute nouvelle version exige migration déterministe, validation avant allocation, cas de corruption et refus propre chez les lecteurs anciens.
- **Décision produit.** Faire essayer la scène sans consigne à cinq personnes. Observer où elles tentent de poser le bois et comment elles interprètent une braise éteinte. Viser quatre réussites autonomes pour le dépôt et la reprise. Si le geste échoue, corriger la pose et le retour visuel avant d’ajouter des aides permanentes.

<a id="image"></a>
## 8. Direction artistique et rendu

### C187 · Matière du bois et lit de braises · P1

**Gros plan d’abord.** Créer trois variations de tranches avec centre décalé, croissance irrégulière et deux ou trois fentes orientées. Aligner le fil du bois, les fibres et les fissures sur l’axe réel de la pièce. Ancrer les coordonnées dans l’objet pour supprimer le glissement lors de l’orbite. Partir du [modèle de bûche](../../src/core/props/buche.ts) et de la valeur locale de charbon.

**Puis la combustion.** Séparer écorce sèche mate, dépôt noir craquelé, bord incandescent discontinu et cendre pâle. Les fentes les plus chaudes restent étroites. Couper la lueur là où l’eau frappe. Au loin, filtrer le motif fin et garder la masse sombre. Basique reçoit une tranche simplifiée et deux nuances de silhouette. Détaillé et Ultra peuvent tester une normale de relief avec mipmaps. Textures originales, provenance consignée, KTX2 si des textures sont livrées.

**Acceptation.** Face, vue plongeante, contre-jour et dos à 8, 60, 180, 240 et 420 s. Les trois tranches se distinguent sans changement de caméra. Le gris de cendre ne devient jamais une source lumineuse. Pas de moiré à petite taille. Viser ≤ 0,5 ms de surcoût GPU médian en Équilibré à taille fixée. Reporter l’érosion géométrique à C198.

### C173.1 · Éclairer le contact et donner une échelle · P1

Créer un seul décor pilote, une plaque de fonte marquée par la chaleur avec un petit lit de charbon et des cendres. Reprendre [le champ lumineux du décor](../../src/core/render/DecorLightField.ts) et [les braises au sol](../../src/core/render/coalBed.ts). Comparer trois variantes isolées, ombre de proximité sous la bûche, réflexion mate du foyer, puis faible rebond sous le bois. Corriger les triangles d’ombre qui attirent l’œil sur les planches. Un sol humide doit accrocher le feu sur un angle étroit.

Garder le fond noir comme référence, tester le décor sous un feu réduit jusqu’à l’extinction et en orbite complète. Pas de lumière traversant le bois, de halo collé à la caméra ou de nouveau décor qui ressemble à une commande. Sur Fluide, garder le contact simplifié et retirer le reflet avant toute baisse du détail de la flamme.

### C188 · Dessiner des flammes qui se détachent et se rejoignent · P1

1. **Séparer forme et matière.** Comparer le champ de réaction, la suie et l’image finale sur Torche en vent latéral, Bois au croisement et Brasier au repos. Si les langues fusionnent déjà dans le champ, tester la distribution des sources en premier. Si la séparation disparaît au rendu, tester le halo puis la courbe de luminance.
2. **Forme.** Décaler légèrement dans le temps les zones d’émission le long d’une surface active. Conserver la quantité émise par pas dans l’essai à énergie égale. Éviter les sources dans les solides. Rejouer à vent nul puis tournant. Ni sinusoïde commune à toutes les bûches, ni dérive du centre de la flamme.
3. **Mouvement.** Reprendre C167 avec le témoin C168. Tester une seule octave transportée, puis limiter le transport aux régions utiles. Sur une rafale latérale, mesurer le décalage entre la direction du motif et celle du champ. Sur caméra immobile, détecter les pulsations à la reprise de phase. Ne porter l’effet sur Détaillé que si le mouvement est systématiquement préféré à coût comparable.
4. **Couleur.** Préserver la zone bleue de Bougie et de Chalumeau, le noyau clair de Torche et les pointes rouges du Bois. Comparer à exposition fixe l’épaule C178, le rendu cinéma existant et le rendu courant. Vérifier l’image sans halo, avec halo et sur fond clair. Refuser un gain de détail obtenu par assombrissement global.

**Sortie.** Pour chaque hypothèse, même instant, même vent, mêmes réglages, un changement. Présenter deux clips anonymisés de 6 s dans les deux ordres. Garder la variante si le mouvement reste préféré sur au moins deux scènes et qu’aucune ne perd son caractère. En cas d’égalité, retenir le chemin le moins coûteux.

### C189 · Fumée sculptée à coût maîtrisé · P1 · après C182

Dans [la marche volumique](../../src/core/render/FlameVolumeRenderer.ts), la lecture supplémentaire du bruit de déchirure précède la connaissance de la chaleur et de la suie locales. La lumière froide dispose de sa propre passe. Deux coûts différents à isoler.

| Essai | Modification unique | Risque à surveiller |
|---|---|---|
| T0 | Référence C178 active, contrôle éteint, puis variante compilée sans lecture de déchirure | Mettre seulement le poids à zéro peut laisser la lecture dans le shader |
| T1 | Déplacer la lecture après l’évaluation de la suie et de la chaleur. L’éviter quand la contribution est exactement nulle | Divergence des branches GPU, lectures déplacées sur les bords. Mesurer aussi la fumée dense |
| T2 | Réutiliser une composante du détail déjà lu, avec orientation différente, ou préparer un bruit grossier séparé | Répétition du motif et contours collés au feu. Ne pas additionner T1 et T2 pendant le diagnostic |
| T3 | Tester une mise à jour sur deux de la lumière uniquement à caméra et source calmes. Réactiver immédiatement en mouvement, flash, reset et export | Contre-jour qui suit la caméra en retard. Écarter si le gain est négligeable |
| T4 | Comparer un contre-jour moins saturé et une direction de scène stable en orbite | Perte de relief ou disparition du bord côté opposé. Garder la direction actuelle comme témoin |

Objectif initial sur Bois Détaillé avec option, réduire d’au moins 30 % le **surcoût** médian C178 remesuré, sans dégrader le p95 complet de Fumée et Explosion de plus de 5 %. Si le surcoût initial est indiscernable du bruit, suspendre cette cible. Vérifier le retour à l’image initiale en désactivant la variante. Conserver les valeurs par défaut actuelles tant que l’intérêt sur Bois n’est pas établi.

### C179 · Donner un âge à la fumée · P2 · après C189

Essayer d’abord une approximation sans nouveau champ fondée sur température, extinction et distance à la source. Cas décisif, une fumée qui redescend puis traverse une seconde bouffée fraîche. Si les deux masses deviennent indiscernables, transporter un moment pondéré par la suie avec une limite d’âge, reconstruction protégée près du vide, dilution à l’injection et décroissance cohérente à l’oxydation. Comparer au témoin à densité égale.

Inventorier le canal W de la vitesse affecté au déficit d’oxygène C81, les variantes de graphes et le reset. Ne jamais écraser silencieusement ce déficit. Préférer un champ dédié optionnel si les deux variantes peuvent coexister. Mesurer bande passante et mémoire, y compris les permutations. Abandon si le modèle sans champ est visuellement équivalent ou si la traîne marque une frontière artificielle.

<a id="perf"></a>
## 9. Performance, de Canvas à Ultra

### C186 · Basique doit être agréable à regarder · P0 puis P1

**a. Garder la réponse sous le doigt.** [Le moteur Canvas](../../src/core/approx/ApproxFlameEngine.ts) possède déjà des tableaux typés, un générateur déterministe, 280 emplacements de bouffées et 96 de braises. Instrumenter séparément mise à jour, projection, tri en profondeur, création des dégradés, remplissage et pauses de collecte mémoire. Comparer repos, souffle continu et Festival. Ne modifier que le poste dominant.

**b. Premier candidat.** Préparer des sprites de dégradés avec un nombre borné de teintes et deux niveaux de netteté. Les dessiner par taille et opacité projetées en conservant l’ordre de profondeur et les modes de mélange. Limiter le cache à 8 Mio pour l’essai, l’invalider au changement de palette ou de DPR, mesurer la mémoire après dix changements. Si le remplissage domine, essayer à la place une surface de travail plus petite pour la fumée, puis composer les braises nettes au premier plan.

**c. Identité à faible coût.** Étirer les langues dans le sens de leur vitesse projetée, briser les contours circulaires avec deux silhouettes complémentaires. Garder une base stable sur Bougie, une masse large sur Bois et une pointe inclinée sur Torche. Simuler visuellement le regain d’une braise à partir de la commande et de son enveloppe CPU seulement si le comportement est lisible. Marquer l’approximation.

**Décision.** Sur un appareil réellement limité, viser −20 % de temps CPU p95 du dessin ou atteindre la cible du profil avec une silhouette préférée sur les trois scènes. Vérifier l’absence de bandes colorées sur fond noir et clair, d’empilement en disques ou de geste perdu. Sinon garder les dégradés actuels. Sans machine faible, seule la justesse fonctionnelle est qualifiée.

### C190 · Gouverneur qui préserve la vitesse de l’action · P1

- Rejouer hors navigateur des séries stables, des rafales à 33 ms, une surcharge prolongée et un retour de page masquée. Tester les politiques existantes, dont le cas Brasier. Garder hystérésis, délai croissant de reprise et plafond choisi à la main.
- Ajouter deux objectifs expérimentaux 30 et 60 i/s. À 30 i/s et simulation à 60 pas/s, permettre les deux pas nécessaires avant de conclure à une surcharge. Comparer au gouverneur actuel qui peut limiter à un pas. Borner la dette, publier le temps perdu et suggérer une grille plus petite si la simulation seule dépasse le budget.
- Mesurer séparément la réduction des particules secondaires, de la fréquence du décor, de la vapeur, de la seconde octave puis de la résolution. Définir les priorités par scène. La goutte visée, la lueur de contact, les traces et le rythme de la partition restent lisibles. Ne pas introduire de lectures GPU dans les décisions.
- Valider une surcharge puis 60 s calmes. Viser au plus deux changements de sens en 30 s de charge stable et une reprise sans flash. Le mode manuel doit rester accessible. Suspendre toute adaptation pendant une capture à paramètres fixés et restaurer l’état précédent même sur annulation.

### C195 · Trouver le plafond utile de la grosse machine · P1

1. **Dissocier simulation et rendu.** Fixer M et varier les profils, puis fixer le rendu et comparer M/L/XL. Mesurer au moins Bois, Brasier, Fumée et Cabane. Ventiler CPU, projection de pression, advection, lumière, marche, résolution temporelle et composition. Rapporter le coût de la première compilation à part.
2. **Si la marche domine**, compter les blocs visités au banc, éprouver le saut conservateur C183 et le déplacement de bruit C189. Conserver les blocs 4³ comme référence. [C149](journal/C149.md) avait pénalisé la marche native en 8³, particulièrement sur Brasier. Ne rouvrir cette piste que pour un autre consommateur avec son propre témoin.
3. **Si le solveur domine**, isoler un et deux cycles de pression, mesurer le résidu, la divergence près des obstacles et la tenue du panache. Vérifier l’activation du chemin sans obstacle C88. Envisager la fusion d’une paire de passes uniquement avec entrées et dépendances démontrées compatibles, au plus quatre textures de stockage et aucun échange lecture–écriture ambigu.
4. **Si la mémoire domine**, établir une fiche par ressource, dimensions, format, multiplicité, première et dernière utilisation. Allouer les options à la demande. Mesurer le pic de préparation et de changement de profil. Proposer L avant d’engager XL si les limites du device ou le budget estimé l’exigent. Ne pas garantir une quantité de VRAM libre à partir des seules limites WebGPU.
5. **Si le CPU domine**, chronométrer la construction des commandes, l’actualisation de l’interface et les allocations temporaires. Découpler le rafraîchissement du HUD de la simulation.

**Règle de conservation.** À image comparable, rechercher au moins 10 % de gain médian sur le poste ciblé, une amélioration mesurable de la frame complète ou du p95 et aucun autre cas dégradé de plus de 5 % sans justification. Si le gain est noyé dans la variabilité, conserver le code simple. Le passage à 192 pas a déjà eu peu d’intérêt en [C83](journal/C83.md).

### C196 · Qualité pour gros plans et export · P1

Sur trépied, tester l’accumulation de 4 puis 8 échantillons décalés sur un champ figé en réutilisant le chemin d’export. En mouvement, comparer rejet local de l’historique par changement d’opacité et limite de reprojection existante. Couper l’historique sur changement de caméra brutal, flash, modification de grille ou inversion de lecture. Examiner une braise fine sur fond noir, un panache clair devant un mur et une extinction brutale. Refuser toute traînée visible deux images après la coupure du signal de test. Garder l’accumulation hors interaction tant que le budget n’est pas tenu.

<a id="creation"></a>
## 10. Créativité · Des gestes à une séquence personnelle

### C191 · Trois mini-scènes avec une action signature · P1

| Proposition | Déroulé de la première prise | Ce qu’elle réutilise | Critère d’intérêt |
|---|---|---|---|
| Dernière braise | 0–3 s, foyer en déclin. 3–6 s, pose de bois et souffle. 6–10 s, retour de la lumière sur la fonte | C176, C187, C173.1 | Comprendre sans texte que le feu revient grâce au geste. Préparer l’état initial par avance déterministe au banc et mesurer le coût avant de le proposer à l’ouverture |
| Bougie après la pluie | Une goutte touche le support, le souffle plie puis coupe la flamme, un fil de fumée persiste, l’étincelle rallume à la mèche | Eau, vent, étincelle, Bougie, C175 | Différencier souffle faible et fort. Une étincelle à côté de la mèche échoue. Tester sur fond clair |
| Forge rythmique | Le Chalumeau parcourt une barre, la trace chaude gagne le métal, trois accents musicaux font apparaître de courtes gerbes | Métal chauffé, C134, Festival, étincelles | La trace suit le trajet et refroidit après la coupe. Le rythme reste lisible son coupé |

Construire d’abord la première comme scénario interne, la deuxième pour éprouver le changement d’échelle et la troisième uniquement après la prise rejouable. Partir de variantes de cadrage et de commandes avant de créer des identifiants persistants. Toute interaction indisponible sur un moteur doit être annoncée ou remplacée par une version testée.

### C192 · Enregistrer les gestes et les rejouer · P1 · après C184b et C184c

- **Prise courte.** Enregistrer 10 s à partir d’un état initial reconstructible. Stocker en mémoire graine, document validé, profil de simulation, révision des commandes, pas entier, cible en coordonnées scène, caméra et transitions d’outil. Ne jamais supposer que la graine reconstitue un état chaud arbitraire. Dans ce cas, proposer une nouvelle prise depuis le départ ou le clip vidéo existant.
- **Édition minimale.** Afficher une bande avec début, fin et trois repères. Déplacer un repère, annuler, dupliquer, lire en boucle. Un déplacement recalcule la suite depuis un départ valide. Ne pas simuler un retour arrière du fluide en inversant le temps. Un recadrage modifie la caméra et conserve le point d’impact en coordonnées monde.
- **Lecture.** Reprendre les pas fixes et les contraintes de polyphonie de la partition. Vérifier la saturation des brosses au montage. Conserver les événements de relâchement même si la prise est coupée au milieu d’un geste. Toute intervention manuelle arrête proprement la lecture. Tester l’ordre exact des commandes à 30 et 60 i/s.
- **Sortie.** Les événements sont identiques au même pas sur deux relectures locales. Comparer les images avec les tolérances de C182, sans exiger d’identité bit à bit entre GPU. La première version n’écrit aucun nouveau format. Si les prises sont utilisées, étudier un fichier versionné séparé, limité en durée, taille et nombre d’événements.

### C193 · Un instrument musical lisible · P1

Conserver Pyro-VJ dans le menu du son. Trois affectations de départ, graves pour l’impulsion courte, médiums pour le vent latéral, aigus pour quelques escarbilles. Avec une piste de test à impacts connus, comparer l’instant de commande à la réponse visible et réutiliser les avances du Festival. Viser un décalage résiduel médian inférieur à 80 ms sur la scène étalonnée. En entrée micro en direct, limiter le retard sans prétendre anticiper un son futur.

Exposer uniquement intensité et sensibilité au premier niveau. Ajouter une écoute visuelle sans son du feu et une version sans flash. Lisser les enveloppes, limiter les impulsions et revenir au calme dans le silence. Enregistrer pour la prise les commandes dérivées, jamais le micro brut par défaut. Tester refus, annulation pendant permission, coupure de la source, piste remplacée, pause et retour depuis l’arrière-plan. À l’arrêt, aucun flux d’entrée et aucun vent résiduel.

<a id="studio"></a>
## 11. Studio, téléphone et accessibilité

### C194 · Garder l’image au centre · P1

1. **Préserver les gains de place.** Garder l’en-tête mobile sur deux rangées et [la barre d’actions](../../src/app/ActionBar.tsx) sur une. Conserver les icônes Cinéma, Spectacle, Relancer et Réinitialiser avec noms accessibles distincts. Aucune nouvelle commande permanente pour les lots ci-dessus. « Nourrir » vit dans les outils du foyer, « Prise » près de la capture. Remettre le pas à pas dans le menu de vitesse sur téléphone.
2. **Découverte.** Une seule suggestion contextuelle après le premier déclin si le geste n’a jamais été tenté. La masquer dès le premier souffle et en mode cinéma. Réutiliser la bibliothèque d’icônes existante. Tester la compréhension de Relancer et Réinitialiser sans libellé visible. L’annulation d’une remise à zéro de paramètres ne promet aucune restauration des champs chauds.
3. **Tactile.** Prolonger la prévisualisation C170 à la pose de bois. Éviter la zone cachée par le pouce. Un deuxième doigt annule avant validation et rend l’orbite. Tester défilement d’un panneau, rotation, encoches, clavier virtuel, relâchement hors canvas et `pointercancel`. Préserver le cadrage d’une scène enregistrée.
4. **Accessibilité.** Vérifier au clavier la pose, le souffle, le changement de profil, la capture et la fermeture. Focus visible et restitué, annonces limitées aux changements d’état, cible tactile ≥ 44 px, contraste contrôlé sur fond clair et feu vif. Respecter la réduction du mouvement pour caméra, secousses et transitions. Fournir une atténuation indépendante des flashes et un arrêt immédiat du son.
5. **Acceptation.** Mesurer à 320, 360, 390, 430, 768, 1280 et 1440 px, portrait et paysage, zoom texte 200 %. À 320 px ou avec grands caractères, déplacer les actions secondaires dans un menu accessible avant de réduire les cibles. Aucun défilement horizontal de la page, aucun panneau sous la barre, aucune surimpression dans les exports.
6. **Session longue C177.5.** En mode cheminée, distinguer la reprise continue du Bois historique et l’extinction naturelle du Foyer. Ne rien rallumer en silence. Après deux heures, comparer les plateaux de mémoire, le p95, la dérive du son et les ressources au retour de veille. Séparer émulation tactile et essai réel.

<a id="sorties"></a>
## 12. Exports, expériences et avenir du bureau

### C180 · Planches animées pour Unreal · P1 · après C182 et C196

- **Témoin.** Garder [le format C79](../../src/core/persistence/flipbook.ts), ses bornes de 64 cases et 512 px par case, son traitement de l’alpha et du raccord. Essayer d’abord 16 cases de 256 px sur une torche inclinée et une explosion sans boucle. Comparer les cases originales et recomposées sur noir, gris et blanc.
- **Vecteurs.** Calculer une seconde planche avec déplacement écran entre cases, sens des axes, unité en fraction de case, durée, amplitude maximale et valeur neutre documentés. Pondérer la vitesse projetée par la contribution visible. Inclure la contribution émissive si la couverture de suie est trop faible. Rejeter ou marquer les pixels ambigus, protéger les bords de chaque case.
- **Preuve.** Retirer une case sur deux. Comparer interpolation simple et interpolation guidée à la vraie case dans une zone active, mesurer erreur moyenne et pire contour. Viser −15 % d’erreur moyenne sur deux séquences avec absence de dédoublement visible. En cas d’échec sur le flash, désactiver localement la déformation et garder le fondu.
- **Usage.** Importer dans Unreal 5.9 sur Windows, planche de mouvement en données linéaires, vérifier sens vertical, vitesse, couture et absence de fuite entre cases. Documenter les réglages réellement essayés. Aucune mention « compatible Unreal » sans ce passage. Garder la sortie PNG simple disponible seule.

### C197 · Une même prise, plusieurs sorties · P1

1. Un cadre 1:1, 9:16 ou 16:9 montre la zone exportée sans toucher à la caméra enregistrée. Proposer le maintien du point visé pendant le recadrage. Tester que le liseré et les particules ne sont pas coupés sur la première et la dernière image.
2. Séparer [le clip en temps réel](../../src/app/useClipRecording.ts) et le rendu image par image. Indiquer cadence, durée, fond, éventuelle avance du temps simulé et mémoire estimée avant lancement. Si MediaRecorder manque, proposer la sortie fixe ou la planche selon les capacités.
3. Lire les ressources uniquement lors de l’export explicite, traiter par tranches bornées, libérer les cibles après succès, annulation et erreur. Rétablir cadrage, qualité, pause et options temporaires. Vérifier la lisibilité du fichier après annulation tardive, sans laisser de fichier présenté comme complet à tort.
4. Si l’usage du compositing est confirmé, rouvrir C159 pour une sortie EXR linéaire avant tone mapping. Inclure espace couleur et convention alpha. Tester un retour dans un compositeur avec une rampe dépassant 1. Différer OpenVDB et l’encodage vidéo natif jusqu’à un cas de production nommé.

### C198 · Du charbon à l’affaissement · P2 · après C176 et C187

Commencer par trois états géométriques bornés, intact, creusé et rompu. Reprendre [les appuis de la Cabane](../../src/core/sim/collapse.ts) comme référence. Une transition engage ensemble forme, occlusion, visée, réserve et projection de l’eau. Ne jamais déplacer l’enveloppe visible en laissant une source en l’air. D’abord une seule rupture préparée, puis deux bûches en contact. Refuser toute perte ou duplication de réserve hors consommation et éjection déclarée. Si la géométrie et la simulation divergent, garder le charbon de surface seul.

### C199 · Décider du bureau sur une scène complète · P2

Garder Electron comme comparaison. Sur le même corpus de scènes v1/v2, établir séparément l’état de [NSH](../../crates/flame-shell-nsh), [GPUI](../../crates/flame-shell-gpui) et du [cœur natif](../../crates/flame-core). Repartir des acquis [C142](journal/C142.md), [C145](journal/C145.md), [C146](journal/C146.md) et [C156](journal/C156.md). Distinguer une fonction présente dans le cœur et une action accessible dans le paquet.

| Étape | Condition de décision |
|---|---|
| Hors écran | Même document accepté ou refusé, cadrage et réglages expliqués, corps du feu et fumée comparés aux captures TSL |
| Fenêtre native | Présentation mesurée sur la machine cible, visée, DPI, clavier, focus, son, resize, veille et retour. Ne pas extrapoler depuis un banc hors écran |
| Paquet local | Démarrage hors réseau, liens profonds, ouverture ancienne scène, sauvegarde, PNG, annulation et fermeture sans fuite. Distinguer paquet local et distribution signée |
| Arbitrage C147 | Ne proposer le remplacement que si les usages prioritaires fonctionnent et qu’un gain mesuré de réactivité, de mémoire ou de capacité d’export justifie la maintenance. Sinon conserver Electron et un seul candidat actif pour les essais |

Le chemin wasm reste gelé, sa construction et ses contrôles restent requis. Planar2D reste indépendant. Le changement de moteur web C165 et la distribution du bureau nécessitent des décisions distinctes.

### C200 · Deux paris créatifs plafonnés · P2

- **Échange avec Particles.** Reprendre P01–P04 du plan du foyer. Essayer un seul événement de braise projetée avec origine, graine, temps et direction. Comparer à l’effet intégré. Limiter le premier essai à deux jours, sans fusion de dépôts, second device ni nouvelle dépendance. Garder uniquement si le résultat enrichit clairement le plan sans compromettre l’annulation.
- **Variations dirigées.** À partir d’une prise, proposer trois rendus « calme », « rafales » et « fin de feu » en faisant varier deux paramètres bornés et une graine. Calculer les aperçus successivement sur le même moteur. Un seul geste pour retenir une variante, une seule entrée dans l’historique. Abandonner si les sorties ne sont que trois températures de couleur ou si le choix bloque l’interaction. Aucun modèle neuronal requis.

<a id="validation"></a>
## 13. Comment accepter ou arrêter un lot

### Matrice minimale par environnement

| Environnement | Première couverture | Ce qui reste à prouver séparément |
|---|---|---|
| Mac mini M4, Chrome headless, Metal | C37, TSL M, profils à grille fixe, Canvas, latence, reprise, endurance | Safari réel, affichage natif et autres GPU |
| Appareil mobile réel, puis ordinateur modeste sans WebGPU | Basique, gestes, 10 min de chauffe, consommation mémoire, retour d’arrière-plan | L’émulation tactile du M4 ne qualifie aucun de ces appareils |
| Windows JEJE_12900K, RTX 4080 | Détaillé L, Ultra XL, coût par passe et import Unreal | Distinguer API du navigateur et backend natif. Renseigner les versions du pilote et du navigateur |
| Linux omarchy, Vulkan | Compatibilité, hors écran et corpus natif disponible | Présentation Wayland, son et fenêtre réelle indépendants |
| Electron, NSH, GPUI | Mesures et incidents par exécutable et par paquet | Un résultat de navigateur ne qualifie aucun paquet |

### Parcours de non-régression

| ID | Action | Critère discriminant |
|---|---|---|
| V1 | Première visite sans WebGPU puis lien v2 avec placement | Basique accessible, aucune perte du placement ni écrasement de l’original |
| V2 | Ouvrir Bois, passer de Fluide à Détaillé puis revenir | Même feu et même caméra, aucune ressource résiduelle après stabilisation |
| V3 | Souffler à 240 s puis sur le témoin froid | Reprise locale conditionnelle, aucune création de réserve |
| V4 | Ajouter, arroser au croisement et changer de recette pendant la préparation | Une seule surface mouillée, aucune pose tardive |
| V5 | Comparer Fumée et Explosion avec et sans C178 | Liseré mesuré, flash lisible, retour à l’état initial sans histoire résiduelle |
| V6 | Lancer Pyro-VJ, suspendre, reprendre, intervenir, couper | Source arrêtée, gestes relâchés, vent restauré |
| V7 | Lire une prise à 30 puis 60 i/s et recadrer en portrait | Même pas des commandes, même cible, montage intact |
| V8 | Annuler l’export, recommencer, fermer | Aucun flux ou tampon conservé, fichier final relu |
| V9 | Masquer la page, reprendre puis laisser tourner deux heures | Aucune dette explosive au réveil, mémoire stabilisée, p95 et temps simulé publiés |

### Contrat de livraison

- Appliquer [AGENTS.md](../../AGENTS.md). CI locale exclusivement, travaux ponctuels via Portly, navigateur headless, campagne GPU isolée. Qualifier la présentation réelle séparément dans une session autorisée. Garder le serveur principal intact.
- Avant et après chaque lot, exécuter `npm run validate:project`. Selon le périmètre, compléter par build, contrôles du bureau, parcours navigateur et `npm run recipes:check` pour toute évolution d’image C37. Les tests de protocole CPU ne qualifient aucune cadence GPU.
- Pour chaque kernel, miroir CPU et tests dans [test-core-sim](../../scripts/test-core-sim.mjs), complétés par [test-core-render](../../scripts/test-core-render.mjs) pour le rendu. Quatre textures de stockage au plus par passe compute, un seul renderer/device par page, aucune lecture GPU vers CPU en boucle de frame.
- Initialisation et Worker annulables, dernière révision gagnante, `dispose()` idempotent. Conserver les [bornes des obstacles](../../src/core/obstacles/contracts.ts) et les cas géométriques. Arrêter sur valeurs non finies, perte reproductible de device, fuite, dépassement de bornes, migration ambiguë ou provenance incertaine.
- Une intention technique et un retour arrière par commit. Consigner témoin, variante, coût, machine, défauts et verdict. Contrôler documentation, périmètre et notices, puis régénérer et vérifier `MANIFEST.sha256`. Aucun push, tag ou déploiement implicite.

<a id="depart"></a>
## 14. Les dix premiers jours de travail

Ce premier cycle vise un verdict sur la reprise du feu et le coût de Basique. L’insertion complète vient ensuite. Si une étape prend plus longtemps, décaler les suivantes sans retirer le témoin.

| Jour | Action principale | Résultat examinable en fin de journée |
|---|---|---|
| 1 | C181, cartographier le studio actuel et les bancs | Matrice des treize recettes, limites par moteur et manifeste d’essai |
| 2 | Rejouer Bois, Brasier, Fumée et Explosion à grille M | Cadence, qualité effective, vitesse simulée, coût par passe et cas indéterminés |
| 3 | C182, ajouter le témoin de fumée froide | Quatre contre-exemples, comparaison des masques et limites |
| 4 | C183a, construire la marche exhaustive | Rayon et petite grille qui détectent le retrait fautif d’un halo |
| 5 | C183a et bilan A | Décision sur les contrôles à garder, budgets recalés et liste des machines manquantes |
| 6 | C184a, traduire les capacités en commandes | Même réponse depuis le clavier et le panneau, y compris si l’action est indisponible |
| 7 | C185a, isoler la session du foyer | C171 rejoué avant/après, aucune différence attendue |
| 8 | C176.3, essayer le souffle sur braises | Clip et mesures aux quatre âges, témoins humide et froid |
| 9 | C186a, instrumenter Basique sur les mêmes gestes | Poste de dessin dominant identifié ou bilan explicitement indéterminé |
| 10 | Juger les clips et tester la faisabilité de la pose sans reset | Choix entre livrer le souffle seul, poursuivre l’insertion ou revoir le déclin |

**Décision à demander à la fin du cycle.** Montrer d’abord le geste en temps réel, puis le même essai sur le profil léger. Demander si la reprise se comprend sans explication et si l’on a envie d’ajouter du bois. C’est le signal pour investir dans la suite.
