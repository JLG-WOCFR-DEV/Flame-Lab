# État de l’art et roadmap — interface, flammes et scènes d’incendie

2 octobre 2026 · Flame Lab `0.6.6-alpha.3` · étude du worktree local.

**Recommandation : faire évoluer Flame Lab vers un atelier de scènes de feu.**
L’utilisateur choisit une situation, agit sur une cible visible, comprend ce qui
évolue et peut produire une image ou une animation. La priorité porte sur trois
scènes : **nappe de carburant**, **bois qui se consume**, **pièce en feu**.
La qualité de la flamme, de la fumée et de leur relation aux objets compte autant
que la richesse du solveur.

Ce document définit la proposition produit et technique ; les sections 11 à 33
consignent les premiers lots intégrés. Il ne change pas la prochaine
gate normative : `0.6.6-browser-scripted-rigid-motion-campaign-validation`.
Les références de progression restent [la roadmap active](ROADMAP_ACTIVE.md),
[la roadmap matières](ROADMAP_INTERACTIVE_MATERIALS.md) et
[la roadmap liquide 2D](ROADMAP_FLAME_LAB_2D_2026_09_25.md).

## 1. Base de travail et limites de l’étude

Lecture du README, du statut machine, des introductions et contrats du parcours
documentaire AGENTS, des roadmaps produit/UX/matières/2D, du
[bilan du 29 septembre](BILAN_CONCURRENTIEL_2026_09_29.md), de son
[plan actualisé au 1er octobre](PLAN_GROK_AMELIORATIONS_2026_09_29.md) et du
[dossier de contre revue](RELAIS_GROK_RENDU_2026_10_01.md).
Revue ciblée des sources : bibliothèque, onboarding, barre d’application,
Présentation, matière de surface, réaction VFX du carburant et dépôt au sol.

Le HEAD est `22179c2eb04c1c5f05c3b21fb8dace889b7a4da3`, avec de nombreuses
modifications préexistantes. Ce SHA seul ne représente pas le code étudié.
Le statut machine est daté du 30 septembre ; les travaux documentés du 1er
octobre complètent cette photographie sans recertifier les anciennes campagnes.

Images effectivement inspectées :

- [atelier 1280 px historique](../artifacts/quality-2026-09-19/qa/ffb7eb1a9b28d4c5/library-1280.png) : structure de l’interface, sans présumer sa parité avec l’arbre actuel ;
- [six effets à 120 px](../artifacts/grok-render-review-2026-10-01/01-observation/six-effets-120.png), [Torche brute](../artifacts/grok-render-review-2026-10-01/01-observation/torche-brut-5-cases.png) et [Foyer brut](../artifacts/grok-render-review-2026-10-01/01-observation/foyer-brut-5-cases.png), build de capture `fde34401968561ef…`.

Les cinq cases brutes montrent des états distincts ; elles ne suffisent pas à
juger toute la fluidité temporelle. Aucun essai utilisateur ni benchmark des
concurrents sur matériel commun n’a été réalisé. Leurs capacités ci-dessous
proviennent de sources officielles consultées le 2 octobre 2026 ; les
recommandations pour Flame Lab sont notre analyse.

Lors de la phase d’étude, le lancement géré par Portly échoue avec `kLSNoExecutableErr`, puis « Portly is
not running and could not be launched ». Aucun serveur n’a été lancé hors
Portly. L’inventaire ne fournit pas de fenêtre Flame Lab exploitable ; la cible
Electron du dépôt affiche l’écran par défaut d’Electron. **Il n’y a pas de
nouvelle preuve runtime, GPU ou physique produite par cette étude.**
L’accès runtime a ensuite été rétabli dans le contexte autorisé de Portly pour
le lot d’implémentation ; ses observations sont séparées en section 11.

## 2. État de l’art des applications

Il faut comparer des usages : fabrication VFX, interaction dans une scène,
expérimentation et simulation d’incendie. Un rendu impressionnant ne renseigne
pas à lui seul sur la combustion, la conservation ou le coût du calcul.

| Référence et usage | Capacité documentée | Enseignement pour Flame Lab | Limite de la comparaison |
| --- | --- | --- | --- |
| **EmberGen — création VFX** | Simulation GPU interactive, projets prédéfinis, timeline, import de maillages/caméras, flipbooks et VDB. [Produit](https://jangafx.com/software/embergen), [interface](https://docs.jangafx.com/embergen/pages/references/ui_reference.html). | Faire du parcours scène → réglage → aperçu de sortie → export le cœur du produit. Proposer des scènes prêtes à manipuler. | Ses formats et son graphe ne prouvent ni une chimie validée ni une vitesse comparable à WebGPU. |
| **Houdini Pyro — production et direction artistique** | Sourcing, solveur sparse, réglages de mouvement et de rendu séparés ; Pyro Source Spread pour la propagation. [Workflow](https://www.sidefx.com/docs/houdini/pyro/lookdev.html), [champ flame](https://www.sidefx.com/docs/houdini/pyro/flames.html). | Distinguer source, mouvement, matière et apparence. Concevoir une propagation contrôlable avant un gros incendie. | Le champ `flame` encode notamment une durée de vie de réactifs ; il ne faut pas assimiler tout effet Pyro à un modèle de combustible solide. |
| **Axiom — solveur GPU dans Houdini** | Solveur volumétrique GPU pour fumée, feu et explosions, intégré au workflow Houdini. [Éditeur](https://www.theoryaccelerated.com/axiom). | Préserver une itération courte et des variations enregistrables ; profiler avant d’augmenter la complexité. | Les affirmations de vitesse de l’éditeur ne sont pas un benchmark sur notre machine. |
| **Chaos Phoenix — effets dans une suite 3D** | Feu, fumée et liquides, presets et prévisualisation dans 3ds Max/Maya. [Produit](https://www.chaos.com/phoenix). | Montrer les effets dans leur environnement : objets, éclairage, fumée et interaction avec les surfaces. | La page annonce une transition hors support actif. Référence de workflow, pas dépendance proposée pour Flame Lab. |
| **Niagara Fluids — scène interactive** | Templates gaz/liquides 2D/3D ; paramètres Simulation, Render, Lights, Debug et Source ; niveaux de qualité. [Documentation Epic](https://dev.epicgames.com/documentation/en-us/unreal-engine/niagara-fluids-reference-in-unreal-engine). | Fournir quelques paramètres de scène utiles, puis dévoiler les réglages experts. Distinguer le rendu interactif de la sortie haute qualité. | L’intégration dans Unreal ne correspond pas à notre atelier navigateur ; les catégories sont une inspiration, pas un moteur à recopier. |
| **Zibra Smoke & Fire — interactions dans un moteur** | Émetteurs, colliders SDF, forces et détecteurs de fumée/fuel/chaleur ; compromis résolution/mémoire. [Glossaire officiel](https://www.zibra.ai/blog-posts/zibra-smoke-fire-glossary). | Rendre les cibles et zones d’action visibles ; offrir une inspection ponctuelle des champs. | Détecteurs et SDF propriétaires ne justifient pas de readback continu ni de service distant dans Flame Lab. |
| **Blender / Mantaflow — composition et bake** | Sources de fluide et cache de simulation avec bake/replay dans une suite 3D. [Flow, manuel officiel](https://docs.staging.blender.org/manual/en/latest/physics/fluid/type/flow.html), [Cache, manuel officiel](https://docs.blender.org/manual/id/dev/physics/fluid/type/domain/cache.html). | Donner un cycle clair : éditer la scène initiale, simuler, capturer, reprendre. Vérifier les exports dans un destinataire réel. | Extraits officiels indexés consultés ; l’ouverture directe du manuel échoue ici. Aucune version courante ni mesure de performance n’est déduite de ces pages. |
| **FDS / Smokeview et PyroSim — étude d’incendie** | FDS simule les écoulements lents et le transport fumée/chaleur ; Smokeview visualise les résultats. PyroSim fournit une interface de modélisation, d’import et de restitution. [NIST](https://pages.nist.gov/fds-smv/), [guides de vérification/validation](https://pages.nist.gov/fds-smv/manuals.html), [PyroSim](https://www.thunderheadeng.com/pyrosim/). | Décrire matériaux, géométrie, sorties et portée des résultats. Comparer des fixtures offline avant toute revendication physique. | Leur objectif d’ingénierie ne transforme pas un modèle VFX en outil de sécurité incendie. |
| **Fire Fluid Simulation 3 — bac à sable** | Interaction directe avec feu, murs bois/pierre, particules et émetteurs d’air. [Escape Motions](https://www.escapemotions.com/community/experiments/fluid_fire_3). | Réduire le temps jusqu’au premier geste et rendre ses conséquences visibles. | La simplicité d’accès est intéressante ; sa description commerciale n’est pas une validation physique. |

Deux références scientifiques complètent ce panorama. **Fire-X** couple phases
solide/liquide/gaz, transport réactif, évaporation et chaleur. Il montre pourquoi
le feu alimenté par un liquide et son extinction demandent davantage qu’un
changement de couleur. C’est une référence de recherche, pas une promesse de
parité WebGPU. [Publication des auteurs, SIGGRAPH Asia 2025](https://helgewrede.github.io/firex/).

**Interactive Wood Combustion for Botanical Tree Models** traite humidité,
carbonisation, consommation de ressources et propagation sur la surface du
bois. Cela motive une première représentation de matière de surface ; mouvement
des branches et dégradation géométrique constituent des extensions distinctes.
[Publication des auteurs, SIGGRAPH Asia 2017](https://storage.googleapis.com/pirk.io/projects/fire_trees/index.html).

**Positionnement proposé :** un atelier accessible de création et d’observation,
avec scènes manipulables et modèles explicitement identifiés. Sa valeur doit se
mesurer par la réussite du premier parcours, la lisibilité des effets et la
qualité des sorties. La demande de marché n’est pas établie par cette étude.

## 3. Ce qui existe, ce qui manque

| Domaine | Acquis à conserver | Amélioration utile |
| --- | --- | --- |
| Interface | Trois ateliers, Création/Labo, palette, onboarding contextualisé, outils directs et Présentation | Un point d’entrée par situation ; moins de choix simultanés ; retour visible sur la cible et sur l’action |
| Bibliothèque | Six effets, affiches et aperçus animés recapturés ; Braise/Panache retravaillés le 1er octobre | Ajouter des scènes complètes et résoudre les réserves Torche/Foyer ; ne pas recommencer toute la bibliothèque |
| Flammes | Rendu volumétrique, éclairage, transfert d’émission, budgets de qualité | Corps plus lisible, pied moins uniforme, silhouettes distinctes, meilleure intégration au décor ; vérifier le mouvement brut |
| Carburant 3D | Film au sol, allumage de nappe connectée et réaction de fuel VFX | Montrer un front progressif, des zones froides/brûlantes/épuisées et la différence entre dépôt et source continue |
| Bois | Matière auteur sauvegardée et oracle CPU local : fuel, humidité, char, température réduite | Porter la matière de surface sur GPU avec émission liée à la consommation ; l’oracle n’est pas le moteur actif |
| Liquides 2D | Eau/carburant, thermique expérimentale, comparaisons appariées, captures explicites | Qualifier les cas restants et améliorer la silhouette par une hypothèse numérique mesurée à la fois |
| Scènes et sorties | Document logique v4, bundle v2, assets, timeline, PNG HQ et flipbook | Recettes de scènes, chapitre temporel et cadrages ; étendre la qualification d’export au-delà de Torche |
| Qualification | Tests nombreux, preuves historiques Safe, protocoles de provenance | Rejouer les campagnes sur une même identité courante ; la matrice 8×2 et Windows/NVIDIA restent ouvertes |

L’export PNG/flipbook a déjà été reçu et importé dans Blender sur une fixture
Torche le 1er octobre. L’alpha reste une reconstruction heuristique depuis un
fond noir ; l’annulation en plein bake et le rendu d’animation dans le
destinataire restent à couvrir. Ces acquis et limites sont détaillés dans le
[plan actualisé](PLAN_GROK_AMELIORATIONS_2026_09_29.md).

## 4. UX/UI cible : choisir une scène, puis agir

### Parcours de création

Conserver les trois ateliers. Dans chacun, proposer un démarrage pertinent :
**Effet libre**, **Scène guidée**, **Reprendre une scène**. L’écran d’entrée ne
doit pas créer une étape obligatoire pour une session déjà ouverte.

La bibliothèque distingue **Effets** et **Scènes**. Une scène comprend géométrie,
matières, domaine, état initial, actions, caméra et limites du modèle. Elle
annonce son atelier compatible et sa charge estimée. Le choix charge une recette
réversible ; il ne lance ni readback ni campagne physique cachée.

Le contrat de recette doit spécifier ID/version, atelier, assets référencés,
contrôles initiaux, événements horodatés en temps simulé et cadrages. Le reset
reconstruit cet état initial ; reprendre un checkpoint dynamique est une action
distincte. Réutiliser le document de scène et la timeline existants. Toute
persistance de nouveaux champs ajoute une migration et des tests de corruption.

Dans une scène guidée, une bande compacte présente les phases et **une action
principale** : préparer, allumer, observer, rejouer ou exporter. Les réglages
visibles répondent à la scène ; les paramètres détaillés restent dans Labo.
Éviter une seconde timeline : étendre le transport et les événements existants.

### Répartition des commandes

| Surface | Rôle proposé |
| --- | --- |
| Bibliothèque latérale | Choisir un effet ou une scène ; repli automatique après insertion si l’utilisateur le souhaite |
| Viewport | Cible d’action, empreinte de l’outil, objets sélectionnés, limites du domaine lorsque nécessaires |
| Inspecteur | Objet/matière, action/source, puis apparence ; trois à cinq contrôles principaux adaptés à la sélection |
| Transport | Temps simulé, pause, pas, rejouer depuis l’état initial ; état de préparation/allumage clairement lisible |
| Présentation | Vue dégagée, nom de la scène, phase et commandes minimales ; mesures seulement après capture explicite |
| Labo | Champs, budgets, collisions et diagnostics techniques ; fallback demandé/actif consultable |

Les choix **Qualité** et **Réalisme** restent indépendants. « Matériau demandé »
doit toujours montrer le fallback Visuel tant que le moteur correspondant manque.
La température du modèle VFX et la température Kelvin de coloration ne deviennent
pas une mesure thermique par changement de libellé.

### Retours et accessibilité

Prévisualiser la cible, le rayon et la direction avant un geste. Après le geste,
afficher « Carburant déposé », « Cible hors domaine » ou « Collision en
construction », avec le moyen de reprendre. Une scène initialement sans feu
doit rester froide tant qu’aucun événement ne l’allume.

Préserver navigation clavier et focus ; tester explicitement Escape, pause,
changement d’outil, pointer cancel, zoom 200 %, 360/768/1280 px et VoiceOver.
Le mouvement réduit supprime l’animation des aperçus et des transitions de
l’interface, tout en gardant le contrôle explicite de la simulation.
Les états de matière restent lisibles avec texte ou motif, au-delà de leur couleur.

## 5. Flammes et fumée : amélioration par couches

| Couche | Travail proposé | Preuve avant adoption |
| --- | --- | --- |
| Preset/cadrage | Priorité Torche/Foyer : corps et langues visibles, pied moins dominant, cadre adapté ; conserver les six identités | Comparaison à caméra identique, puis cadrage proposé ; stills 640/120 px et séquence brute |
| Transfert optique | Tester séparément emission, exposition, absorption et glow pour conserver des gradients dans le cœur et un contraste fumée/flamme | Même état gelé ; A/B de la courbe seule ; images sur fonds clair/sombre ; absence de régression des autres effets |
| Échantillonnage | Diagnostiquer les stries : grille de simulation, pas de rayon et jitter, un facteur à la fois | Croisement contrôlé grille × pas de rayon ; coût, banding et détail évalués sans attribuer d’avance la cause |
| Mouvement | Varier les structures à plusieurs échelles et les cycles de détachement ; éviter une flamme qui reste une colonne uniforme | Replays aux mêmes temps simulés, puis revue vidéo et coût ; aucune texture de bruit présentée comme une amélioration de la conservation |
| Fumée | Silhouette, densité, auto-ombre et détachement lisibles ; vapeur distincte lorsque le modèle la produit | Fond neutre et décor, état gaz identique ; densité/exposition mesurées séparément |
| Intégration | Lumière et reflets cohérents avec le cœur, occultation correcte par les objets, sol adapté à la scène | Tests flamme devant/derrière objet et volume traversant la profondeur ; pas de halo peint à travers un mur |
| Détails secondaires | Braises et étincelles localisées, raccord avec la zone active ; distorsion thermique optionnelle | Budget de particules borné, effet désactivable, off sans coût résiduel ; pas de particule décorative utilisée comme preuve de réaction |

La teinte bleue sera un choix artistique en Visuel. Elle ne doit pas être
automatiquement attribuée à un liquide ni interprétée comme une mesure de
température ou de composition. De même, augmenter bloom, netteté ou vorticité
ne répare pas une flamme insuffisamment résolue.

Séparer les modifications de preset, du shader de rendu et du solveur. Les
captures doivent indiquer qualité, caméra, temps réellement simulé, identité du
build et champs restaurés. Un seed de jitter ne garantit pas une simulation
identique entre GPU. Un changement de résolution compare deux simulations ;
ce n’est pas un A/B optique du même état.

## 6. Trois scènes prioritaires

### Nappe de carburant

**Expérience cible :** déposer un film, repérer sa surface, déclencher un
allumage local et suivre l’évolution jusqu’à l’épuisement annoncé par le modèle.
La démonstration commence froide ; aucun émetteur de feu permanent ne doit
masquer ce premier geste.

| Version | Contenu et interaction | Ce que la scène peut affirmer |
| --- | --- | --- |
| Nappe VFX | Réutiliser le dépôt au sol et l’allumage connectés ; phases Dépôt → Allumage → Propagation visuelle → Résidu, front commandé par le temps simulé | Une mise en scène du modèle VFX, avec quantité réduite et propagation approximative |
| Film Matériau | Stock de surface fini, consommation et émission liées ; taches isolées, zones épuisées et saturation explicites | Consommation causale du modèle réduit, après gates C0–C4 ; pas encore liquide 3D résolu |
| Bac 2D réactif | Recette du laboratoire existant avec évaporation, combustion et comparaison appariée ; reprise des qualifications ouvertes | Résultat limité à la fixture, au modèle et au build testés |
| Extension liquide 3D | Écoulement, épaisseur, vapeur et couplage au gaz : étude de faisabilité séparée | Aucun claim avant bilans et validation multiphase |

La future version réactive distingue liquide, vapeur combustible et réaction
gazeuse. Elle ne remplace pas l’évaporation par une flamme directement attachée
à tout le liquide. Le laboratoire 2D apporte des oracles et des protocoles ; il
ne certifie pas automatiquement un port 3D.

Contrôles utilisateur initiaux : taille du dépôt, placement de l’allumeur,
vitesse de présentation et vent VFX. Réglages physiques seulement lorsque les
variables correspondantes existent et sont qualifiées. Le changement de taille
du domaine ne doit pas modifier silencieusement l’échelle du scénario.

Fixtures obligatoires : dépôt froid, deux taches séparées, piste connectée,
absence d’allumeur, allumeur retiré, stock épuisé, frontière du domaine,
qualité changée, import/restore et reset. Le film n’ajoute pas un neuvième
émetteur. L’eau conserve son libellé VFX tant qu’une extinction physique n’est
pas qualifiée.

### Bois qui se consume

**Expérience cible :** un petit ensemble de bûches ou une plaque, avec allumage
local, chauffe, carbonisation, recul de l’émission et lueur résiduelle.
Commencer par un objet statique ; garder une pièce inerte témoin.

Deux livraisons séparées :

1. **Bois VFX mis en scène** : bois géométrique visible, source localisée,
   phases artistiques et cadrage ; une carbonisation animée est annoncée comme
   visuelle. La source continue et la séquence finie ont des commandes distinctes.
2. **Bois Matériau causal** : reprendre l’oracle [surfaceMaterialModel.ts](../src/interactions/surfaceMaterialModel.ts)
   et les lots M0–M9a : température réduite, humidité, stock solide, pyrolyse,
   char et émission. Puis M1/P0–P3 pour la propagation, W0–W4 pour l’eau et M9
   pour la qualification combinée. Ne pas créer un second modèle concurrent.

Le rendu montre une surface noircie, des zones incandescentes et une émission
liée aux zones actives. Les états cibles sont froid, chauffe, pyrolyse,
carbonisation, épuisement et refroidissement. Un fuel solide nul coupe **sa
contribution** ; la flamme et la fumée déjà transportées peuvent persister.
Le modèle réduit actuel ne dispose pas d’oxygène : l’aération physique et la
combustion du char exigent des modèles/gates supplémentaires.

Comparaisons : bois sec/humide sous le même forçage, matériau inerte, fuel nul,
sample isolé, trois tessellations et arrêt de l’allumeur. Quantité non négative,
fuel non croissant hors dépôt, char non décroissant et parité CPU/GPU avec
tolérances fixées avant la campagne. Une masse en kg ne sera affichée qu’après
définition des unités ; l’oracle existant utilise des quantités réduites.

**Érosion de géométrie, cendres physiques et effondrement** viennent après.
Un changement de géométrie exige désactivation du champ collision obsolète,
reconstruction bornée/annulable et publication atomique. Aucune revoxelisation
par frame. Un simple noircissement ne représente pas une perte de volume.

### Pièce puis bâtiment en feu

**Expérience cible :** une pièce lisible en coupe et en vue extérieure : foyer,
fumée, plafond et ouverture. La première étape ne simule pas un immeuble entier.

Le décor statique comporte parois inertes, zones combustibles explicites et
ouvertures résolues par la grille. Le feu ne doit pas être émis par tous les
triangles d’un GLB nommé « bâtiment ». Préparer une collision simplifiée et
une géométrie d’affichage séparée ; vérifier qu’elles racontent la même scène.

La recette respecte huit émetteurs maximum, un volume et un accumulateur
partagés. Regrouper les surfaces par entité/zone existante ; publier le budget
de samples. Si davantage de groupes sont nécessaires, redécouper le scénario
avant d’étendre l’architecture.

| Étape | Livraison | Limite annoncée |
| --- | --- | --- |
| Pièce VFX statique | Foyer local, fumée au plafond et à l’ouverture, trois cadrages ; événements artistiques possibles | Trajectoire scénarisée, sans prédiction d’oxygène, de flashover ou de sécurité |
| Pièce Matériau | Stocks finis et propagation sur des surfaces sélectionnées ; cloisons inertes | Modèle de surface réduit, sans ventilation réactive certifiée |
| Ventilation réactive | Transport O₂/fuel/produits, énergie, rayonnement et flux par ouvertures ; comparaisons offline | Recherche 0.7, après gates physiques ; pas de correction par simple slider de vent |
| Bâtiment étendu | Plusieurs pièces puis dégradation structurelle et éventuel domaine sparse | Nouveaux projets de faisabilité, coûts et validations propres |

Une coupe de présentation masque visuellement une paroi ; elle ne modifie pas
sa collision ni les conditions du solveur. Ouvrir réellement une porte est un
changement de scène : reconstruire ou utiliser le mode rigide autorisé et
qualifié. Cela ne doit pas activer plusieurs solides mobiles implicitement.

Tester murs fermés, ouverture obstruée/ouverte, cloison mince et résolution
insuffisante. L’épaisseur et les ouvertures minimales acceptables se déterminent
sur ces fixtures ; aucune règle universelle en nombre de voxels n’est annoncée.
Si le domaine est trop grand pour conserver le détail, afficher le problème
et proposer un cadrage/domaine adapté avant d’augmenter la grille.

## 7. Présenter les scènes et leurs résultats

Étendre le mode Présentation existant : trois cadrages enregistrés, fond studio
ou décor, pause/pas/rejouer accessibles et chapitres liés au temps simulé.
Chaque scène présente le matériau initial, la cible d’allumage, l’évolution et
le résidu. Le cadrage serré montre la matière ; le plan large montre le
transport des fumées et la relation au décor.

Pour une scène à stock fini, privilégier une animation **début → fin**. Le
raccord par fondu d’un aperçu n’est pas une combustion périodique ; la boucle
ne doit pas recréer silencieusement du fuel. Les six aperçus actuels restent
utilisables avec leur provenance et leur raccord éditorial documentés.

Ajouter un comparateur A/B : même recette, commandes et temps simulé ; vues
synchronisées ou exports côte à côte. Les comparaisons eau/témoin réutilisent
le protocole apparié du laboratoire. Deux resets indépendants ne constituent
pas automatiquement la même précondition.

Les vues Carburant/Char/Température doivent provenir du modèle concerné.
Une jauge exacte utilise **Capturer le bilan** et affiche son horodatage ainsi
que son obsolescence. Le rendu GPU peut afficher les champs sans les relire
sur CPU ; les phases et événements CPU ne doivent pas imiter une mesure GPU.

Pour l’export : réutiliser PNG HQ et flipbook, ajouter des recettes de cadrage
et des métadonnées scène/modèle/qualité/temps. Vérifier chaque nouvelle scène
sur fond clair et sombre. Traiter l’alpha/compositing dans un lot propre avant
de promettre un alpha volumétrique exact. Séquence vidéo, EXR, VDB et export
Unreal sont des extensions à prioriser après mesure du besoin.

## 8. Roadmap ordonnée

Les IDs E ci-dessous identifient cette proposition ; ils ne remplacent pas les
IDs M/W/C/P/R des roadmaps existantes. S = intention courte et locale ; M =
plusieurs composants ou captures ; L = changement moteur et campagnes ; XL =
recherche à redécouper. **Ce sont des estimations de portée, pas des délais.**

| Lot | Priorité / portée | Livraison | Dépendance et critère de sortie | Rollback |
| --- | --- | --- | --- | --- |
| E0 — État de référence | P0 / M | Runtime Portly exploitable, identité desktop vérifiée, recettes et captures de référence ; inventaire des preuves existantes | Build/provenance et scripts applicables réussis ; captures brutes reliées au build, sans recycler une certification | Aucune modification de seuils ; conserver rapports NO-GO |
| E1 — Scènes découvrables | P1 / M | Effets/Scènes dans la bibliothèque ; nappe, bois et pièce présentés avec atelier/limites | E0 pour preuve navigateur ; étude de cinq parcours débutants ; absence de scène froide allumée implicitement | Bibliothèque d’effets actuelle conservée |
| E2 — Gestes et état | P1 / M | Cible/rayon visibles, progression guidée et inspecteur adapté ; focus et messages d’erreur | E1 ; parcours pointer/clavier, 200 % et vues étroites | Commandes directes et inspecteur complets restent accessibles |
| E3 — Torche/Foyer | P1 / M | Presets/cadrages relus, médias et sidecar cohérents | E0 ; A/B et revue brute à 120/640 px ; reprendre G4 sans écraser le dossier de contre revue | Rétablir preset, recette et médias ensemble |
| E4 — Rendu diagnostiqué | P1 / L | Une correction ciblée du transfert optique **ou** de l’échantillonnage, selon la cause établie | E3 ; same-state A/B, profondeur et fonds clair/sombre ; coût mesuré | Variante de rendu historique gardée |
| E5 — Mouvement | P2 / L | Un changement borné du mouvement 3D si les captures le justifient | E0/E4 ; un opérateur à la fois, régressions numériques et performance ; aucun mélange avec chimie | Option expérimentale désactivée |
| E6 — Nappe VFX | P1 / M | Scène froide, dépôt, allumage local, front visible et séquence finie ; réutilise le film actuel | E1/E2/E3 ; taches séparées, piste connectée, reset, qualité et limites du modèle | Retour aux interactions VFX actuelles |
| E7 — Présentation/export | P1 / M | Chapitres, trois cadrages, comparatif et qualification d’export des nouvelles scènes | E6, puis chaque scène ; réception native, alpha/dimensions/ordre/cadence et restauration ; annulation en plein bake à traiter séparément | Présentation et wizard actuels |
| E8 — Bois VFX | P1 / M | Objet bois crédible, phases artistiques et source localisée | E1/E3 ; rendu/collision cohérents, séquence explicitement artistique | Scène d’effet libre |
| E9 — Bois Matériau | P2 / L | Un objet causal statique, consommation → émission → char → refroidissement | Gate normative requise avant moteur, puis M0–M9a ; reprendre l’oracle et la persistance existants | Réalisme Visuel et ressources libérées |
| E10 — Eau/film/propagation | P2 / L | Humidité, stock de film et front de surface causaux | E9 ; W0–W4, C0–C4, P0–P3 puis M9 ; CPU/GPU, tessellation et bilans | Flags par extension, fallback Visuel |
| E11 — Pièce VFX | P1 / M | Architecture statique simple, zones explicites, coupe et fumées ; huit émetteurs au maximum | E0/E1/E3 ; fixtures murs/ouvertures/domaines, profondeur et coût | Fixture simple sans bâtiment |
| E12 — Pièce Matériau | P2 / L | Propagation et épuisement sur quelques surfaces | E10/E11 ; inerte/combustible, séparation des pièces et snapshot/restore | Recette VFX affichée comme telle |
| E13 — Liquides 2D | P2 / L | Compléter les qualifications existantes, puis une amélioration de silhouette évaluée à la fois | Track 2D existant : conservation, CFL, pression, temps appariés, coût ; vorticité seulement après oracle | Transport/source de référence restent défauts |
| E14 — Réactif 3D | Recherche / XL | Fuel/O₂/produits/énergie, vapeur, combustion et ventilation ; comparaisons offline | Gates actives puis track R/0.7 ; étapes distinctes, unités et tolérances définies avant GPU | Matériau réduit puis Visuel |
| E15 — Érosion et grande scène | Recherche / XL | Dégradation géométrique, domaines plus grands/sparse, plusieurs solides si justifiés | E12/E14 selon la revendication ; nouvelle architecture et gates explicites | Géométrie statique, un domaine |
| EQ — Qualification finale | P0 avant livraison / L | Contrôles, UX, Safe 5× et matrice 8×2 sur identité finale ; gate Windows sur machine cible | Après chaque changement runtime concerné ; artefacts attestés, seuils inchangés | Revenir seulement au lot causal identifié |

E0 n’exige pas une nouvelle matrice complète avant chaque étude de preset.
En revanche, EQ est requis avant une nouvelle affirmation de qualification.
La gate Windows reste un chantier distinct du polish. La voie Matériau macOS
statique N0 est encore une proposition dans les documents actifs : ce plan ne
l’adopte pas implicitement. La recherche CPU et les spécifications peuvent
avancer pendant l’attente, sans activer le moteur GPU concerné.

### Horizons de livraison proposés

| Horizon | Résultat visible | Lots |
| --- | --- | --- |
| A — Atelier lisible | Premier parcours plus court et six effets mieux qualifiés | E0–E4, premiers contrôles EQ |
| B — Trois scènes de démonstration | Nappe/bois/pièce VFX manipulables, filmables et honnêtement décrits | E6–E8, E11 ; E7 et EQ pour les sorties |
| C — Matière qui évolue | Bois causal puis eau, film et propagation ; pièce Matériau | E9–E10 puis E12, sous leurs gates |
| D — Recherche physique | 2D qualifié progressivement, puis réactif 3D et éventuelle dégradation | E13 sur sa branche ; E14–E15 après préconditions |

Le séquencement se décide par les preuves et les dépendances. Il ne constitue
pas une annonce de versions ou de dates de livraison. E5 n’est lancé que si
le problème de mouvement reste démontré après les corrections de rendu.

```mermaid
flowchart TD
  A[Référence actuelle E0] --> B[UX et rendu E1 à E4]
  B --> C[Trois scènes VFX E6 E8 E11]
  C --> D[Présentation et export E7]
  G[Gate physique normative] --> M[Bois Matériau E9]
  M --> F[Eau film propagation E10]
  F --> P[Pièce Matériau E12]
  C --> P
  P --> R[Réactif 3D E14]
  R --> X[Dégradation et grande scène E15]
  L[Track liquide 2D E13] -. oracles et protocoles à adapter .-> R
  B --> Q[Qualification sur identité finale EQ]
  D --> Q
  P --> Q
```

## 9. Mesures et garde-fous d’exécution

### Critères produit proposés, encore non mesurés

- Cinq participants découvrent une scène sans aide ; au moins quatre réussissent
  le premier allumage en moins de 60 s, puis identifient le modèle actif.
- Les trois scènes se comprennent à la première vue : cible, combustible et
  action principale. La revue porte aussi sur la lisibilité à 120 px.
- Un débutant distingue pause, arrêt de source, reset et épuisement du stock.
  Le libellé « éteindre » n’est pas utilisé pour simplement couper l’injection.
- La création, la reprise de scène et l’export fonctionnent au clavier ; le
  focus est restauré après dialogues et annulations.
- Une animation de démonstration montre allumage, évolution et résidu ; elle
  ne cache pas les défauts derrière un fondu ou un cadrage différent.

### Critères techniques

Safe garde ses seuils **55 FPS p50 / 20 ms p95** et une mesure exact-raf ; publier
aussi p99 et la latence du premier geste. Balanced reste un profil de mesure.
Chaque baseline précise build, GPU, viewport/DPR, scénario et répétitions.
Les passes historiques ne sont pas transférées à une nouvelle identité.

Pas de readback volumique par frame ni de ressources de simulation dans React
state. Réutiliser un device par backend actif, un volume et une résolution
atomique d’émission par sous-pas. Les bilans restent explicitement déclenchés.
Les diagnostics et exports restaurent leur état et détruisent leur scratch,
y compris après erreur. Les événements de scène avancent au temps simulé.

Pour tout nouveau champ sérialisé : schéma/migration, lecteurs anciens,
validation avant allocation/mutation, corruption du bundle et latest-wins.
Protéger les assets de scène, autosave et branches undo/redo. Les trois
politiques reset/stretch/conservative restent distinctes ; la conservation
actuelle de fumée globale ne devient pas celle du fuel ou de l’énergie.

Une évolution géométrique ajoute fixture et borne de coût ; un champ collision
dirty/building/error est inactif. Les méthodes rigides versionnées et le mode
selected-rigid restent limités à un solide. Toute modification les concernant
exécute `rigid-motion:check` et `rigid-motion:behavior`.

Chaque lot garde une intention, un rollback et un rapport des essais exécutés.
Le plan ne prescrit aucun changement de licence, de moteur ou de version Three.
Toute adaptation de code tiers exige une provenance vérifiée et les notices.
Régénérer `MANIFEST.sha256` avant un paquet livrable.

## 10. Première tranche recommandée

1. Restaurer l’accès runtime géré et figer le dossier de référence E0.
2. Terminer les réserves Torche/Foyer E3, en commençant par preset/cadrage ;
   investiguer le shader seulement si ces essais ne résolvent pas le défaut.
3. Spécifier puis intégrer Effets/Scènes et la scène Nappe VFX E1/E6 ;
   source initialement froide, cible claire et trois phases observables.
4. Valider son parcours clavier/pointeur et son export E2/E7, puis construire
   les fixtures Bois VFX et Pièce VFX sur le même contrat de scène.
5. Requalifier les lots sur l’identité finale ; continuer séparément les gates
   Windows et 2D avant toute promotion de Matériau/Réactif.

Ce premier ensemble produit des améliorations visibles sans prétendre que les
moteurs Matériau et Réactif sont déjà livrés. La consommation du bois et le film
causal restent les prochains progrès moteur explicitement définis.

## Vérification de ce lot documentaire

- `npm run validate:project` avant rédaction : **PASS** (code de sortie 0).
- `npm run validate:project` après rédaction : **PASS** (code de sortie 0).
- Vérification des liens locaux et des contrats cités : **PASS**.
- Recherche officielle et inspection des images listées : exécutées.
- Build neuf, essais utilisateur, nouveau parcours navigateur, benchmark GPU,
  campagne rigide Windows et validation physique : non exécutés.

## 11. Premier lot intégré — 2 octobre 2026

Cette livraison commence E1/E2 et les châssis E6/E8/E11. **Ces lots restent
partiels**, et E3/E4/E7 ne sont pas déclarés terminés. L’étude de cinq parcours
débutants, les exports natifs et les qualifications visuelles restent à faire.

### Résultat utilisable

- Bibliothèque **Effets / Scènes**, avec trois décors locaux : nappe, quatre
  bûches, pièce ouverte et mobilier. Les six effets et leurs médias historiques
  restent disponibles.
- Chargement froid, en pause à zéro, cadrage associé et allumage explicite.
  Le guide suit le lifecycle réel de la source, expose sa coupure et sa
  repréparation, et distingue une injection suspendue d’une source active.
  Les coupures par défaut arrivent à 14/24/20 secondes **simulées**.
- Undo/redo conserve le document logique et les références d’assets ; les
  champs GPU sont réinitialisés. Repréparer réutilise l’asset courant seulement
  après vérification de ses octets, sans l’écraser.
- Décors glTF déterministes, sans ressource distante, vérifiés par taille et
  SHA-256 avant mutation du store. Ils utilisent le lecteur local et voyagent
  dans le bundle v2 existant. Aucun nouveau champ sérialisé n’est ajouté.
- Bibliothèque et caméra séparées ; focus conservé après chargement ; hauteur
  du canvas bornée sur les vues étroites pour éviter une croissance liée à sa
  taille intrinsèque. Les contrôles experts restent accessibles.

### Correction de source établie

Le décor complet alimentait les dimensions de la source volumétrique de repli.
Un socle ou un mur non sélectionné pouvait donc agrandir son panache. Le
sampler calcule désormais les bornes des **triangles sélectionnés valides**
pendant sa reconstruction existante. Le cache de pose transforme cette boîte
pour les uniforms de source et la position de la lumière. Une sélection sans
échantillons n’alimente plus le volume de repli.

La source de repli reste une ellipsoïde approximative ; ce correctif ne la
transforme pas en combustion sur chaque triangle. Les bornes du décor pour
cadrage, collisions et placement demeurent distinctes. Aucun triangle n’est
parcouru par frame supplémentaire, aucun readback n’est ajouté, et les
dispatches d’émission/resolve existants sont conservés. Le comportement des
surfaces partielles a changé ; leurs anciennes captures ne constituent pas
une qualification de cette nouvelle source.

Rollback du parcours : retirer les trois recettes et revenir à la bibliothèque
d’effets. Rollback du calcul de repli : reconnecter `windSlot.centerRadius` au
centre/rayon du décor dans `volumeEmitterSceneOps.ts`, puis requalifier les
scènes concernées. Aucun schema ou migration ne dépend de ces bornes CPU.

### Preuves et limites

`npm run validate:project` a passé avant l’implémentation et après les
modifications runtime. TypeScript strict et le build ont également passé.
Le test `scene-library:behavior` utilise le vrai lecteur glTF et vérifie les
sélections, leurs bornes géométriques, les coûts bornés, les corruptions et les
round-trips du bundle existant. `emitter-presentation:behavior` couvre le décor
exclu de la source, sa transformation, le cache de pose et une sélection vide.
Les contrôles rigides CPU/statique présents dans `validate:project` passent ;
cela ne remplace pas leur campagne navigateur cible.

Smoke manuel dans le navigateur Codex sur macOS, profil Fluide (`safe`) :
chargement froid des trois scènes, allumage bois et nappe, cycle de coupure
automatique de la nappe, allumage clavier du mobilier, pause, coupure manuelle,
suspension globale, repréparation et Annuler/Rétablir. Les vues 900 × 720 et
390 × 844 ont été inspectées ; le téléphone conserve le parcours de
consultation et la bibliothèque repliable. Ce smoke ne certifie ni un appareil
tactile réel, ni un zoom 200 %, ni les parcours de cinq utilisateurs.

Captures de développement : [foyer](../artifacts/scenes-guidees-2026-10-02/foyer-final.jpg),
[pièce active](../artifacts/scenes-guidees-2026-10-02/piece-active.jpg),
[nappe froide](../artifacts/scenes-guidees-2026-10-02/nappe-froide.jpg),
[vue 900 px](../artifacts/scenes-guidees-2026-10-02/piece-900.jpg) et
[vue 390 px](../artifacts/scenes-guidees-2026-10-02/piece-390.jpg).
Le dossier contient des observations de worktree en développement, **pas une
campagne attestée sur un build de livraison**.

Les essais montrent encore un pied trop lumineux, un panache rouge dominant et
un compromis grain/flou insuffisant. Les recettes facilitent la présentation ;
leur rendu n’est pas déclaré abouti. E4 doit comparer les mêmes champs capturés
avec les transferts/échantillonnages alternatifs, sur fonds clair et sombre,
avant de modifier le shader. Les six aperçus n’ont pas été recapturés dans ce
lot.

Un incident transitoire d’acquisition WebGPU a été reproduit par une sonde
minimale indépendante du moteur. Les essais suivants des deux préférences
d’adaptateur, puis de Volume3D, ont réussi. La sonde a été retirée ; aucune
modification du runtime de device n’est présentée comme une correction de
pilote. Les avertissements Three TSL de fonctions inline restent observables.

Benchmark, Safe 5× neuf, matrice 8×2, campagne Windows/NVIDIA, réception
d’export, GPU Matériau/Réactif et validation physique : **non exécutés**.
La nappe n’écoule pas un stock de carburant, le bois ne perd pas de masse,
et la pièce n’a ni plafond ni ventilation simulée. E9/E10/E12 restent soumis
aux gates existantes. La prochaine tranche utile est E4, puis E7 et les
parcours de cible/allumage local E2/E6.

## 12. E4 partiel — espacement du débruitage bilatéral

Le filtre utilisait la largeur du noyau (`sigma`) également comme multiplicateur
de l'espacement des échantillons. Dans le node Three.js piné, ces paramètres
agissent séparément : le rayon détermine les coefficients et le nombre de taps,
tandis que la direction multiplie leur décalage UV. Leur combinaison élargissait
une seconde fois l'empreinte du filtre et pouvait effacer les structures fines.

`unit-texel-bilateral-v1` fixe ce multiplicateur à 1, dans la résolution de travail
du filtre. À `resolutionScale = 0.9`, cette unité n'est pas exactement un pixel
de la texture d'entrée de la première passe. La largeur, la tolérance de couleur,
la résolution de travail, les deux passes et leurs nombres d'échantillons
restent conservés. Le profil Fluide garde 40 pas et une échelle de rendu 0,42.
Aucun champ simulé, format sérialisé ou readback par frame n'est ajouté.

Rollback : remplacer `texelSpacing: 1` par `texelSpacing: sigma` dans
`src/volume/spatialDenoise.ts`, puis requalifier le rendu. Les modes sans filtre
et gaussien restent disponibles.

### Diagnostic et preuves

- `spatial-denoise:behavior` utilise les vrais coefficients CPU du node piné sur
  une fixture analytique de luminance : structure étroite et grain alterné. Le
  réglage historique perd trop de contraste (0,01525 pour un seuil de 0,016) ;
  le réglage corrigé passe ce seuil et supprime le grain de cette fixture.
  Les forces bornées conservent au maximum 29 échantillons par passe. Ce test
  ne certifie ni le shader GPU, ni la combustion, ni la qualité de toute image.
- Essais publics dans le navigateur Codex macOS sur un foyer en pause à
  5,425 secondes simulées, caméra enregistrée et politique de qualité fixe :
  filtre historique 40 pas, sans filtre 40 pas, échelle 0,75, puis 128 pas.
  L'augmentation de résolution seule conserve une grande partie du grain ;
  davantage de pas le réduit visiblement. Ce constat ne justifie pas un nouveau
  budget par défaut sans mesure de coût.
- Le moteur a été rechargé pour compiler le filtre corrigé. Un bundle avec
  champs a servi à restaurer le foyer : la fixture de diagnostic change uniquement
  sa politique `reset` en `stretch`, réencode le bundle v2 et vérifie que les
  payloads densité et vitesse restent identiques. Le runtime utilise une grille
  de même taille. Aucun contrôle de parité GPU après restauration n'est revendiqué.
- Captures corrigées à 40 et 64 pas, sans progression de simulation entre elles.
  Les anciennes images ont un canvas 879 × 604, les nouvelles 823 × 1112 après
  le sélecteur natif de fichier. Elles montrent un rendu réellement compilé,
  mais **ne constituent pas un avant/après pixel à pixel qualifié**.

Les panneaux A/B de chaque capture utilisent le même look : le protocole impose
un budget commun. Les comparaisons de paramètres sont donc entre captures,
et non entre leurs deux colonnes. Les PNG/JSON natifs du réglage historique ont
été reçus ; seule la capture de navigateur est vérifiée pour le réglage corrigé.
La réception de son export natif reste à qualifier dans E7.

Preuves de développement : [réglage historique](../artifacts/rendu-diagnostic-2026-10-02/foyer-ancien-40.png),
[corrigé 40 pas](../artifacts/rendu-diagnostic-2026-10-02/foyer-filtre-corrige-40-ab.png),
[corrigé 64 pas](../artifacts/rendu-diagnostic-2026-10-02/foyer-filtre-corrige-64-ab.png)
et [provenance des essais](../artifacts/rendu-diagnostic-2026-10-02/review.json).
Les captures précèdent le build final et leur identité de build est indisponible.

### Travail restant

E4 demeure partiel : pied blanc trop uniforme, panache rouge dominant,
échantillonnage et compromis grain/flou, six effets sur fonds clair/sombre,
occlusions, mouvement et coût GPU restent à qualifier. Aucun gain de performance,
Safe 5×, matrice 8×2 ou résultat physique n'est annoncé. E7 doit obtenir une
réception vérifiée des exports dans le destinataire. E2 doit rendre explicite
la distinction entre champs inclus dans un fichier et champs effectivement
restaurés selon la politique choisie (traitée au lot suivant, section 13).
Les gates Windows/NVIDIA et Matériau/Réactif
restent inchangées.

`npm run validate:project` a passé avant et après ce lot ; le contrôle après
inclut la nouvelle régression du filtre et les contrôles rigides CPU/statique.
TypeScript strict a également passé. Ces résultats restent distincts des
campagnes navigateur, visuelles, physiques et de performance à conduire.

## 13. E2 partiel — reprise explicite des scènes sauvegardées

3 octobre 2026, lot commencé le 2 octobre. Un export « avec champs » pouvait
conserver `fieldMigrationMode = reset`. Le moteur vidait alors le volume, mais
le workspace annonçait « champs inclus ». L’observation du foyer et une
régression reproduisent cette différence entre fichier et état chargé.

### Parcours intégré

- Décoder et vérifier le bundle, puis présenter son nom, ses émetteurs, son
  profil et l’état disponible avant toute mutation du store ou de l’historique.
- Avec des champs, proposer **Reprendre l’état capturé** ou **Réinitialiser le
  feu et la fumée**. Le choix de reprise utilise les champs inclus même si le
  fichier avait enregistré `reset`. Le transfert nearest-neighbor/conservatif
  reste un réglage avancé ; à grille identique, le moteur rapporte `direct`.
- Charger en pause. La reprise préserve le temps logique s’il dépasse celui
  des champs, avec mention dans le dialogue. La réinitialisation remet le temps
  et les événements à zéro ; les sources gardent leurs réglages.
- Annuler le dialogue conserve la scène. L’historique reste logique et ne
  restitue pas le volume simulé. L’opération reste exclusive jusqu’à son terme ;
  les identifiants de revue protègent contre double confirmation et actions
  d’un dialogue ancien. Les buffers restent hors du state React de l’aperçu.
- Le reçu de fin utilise le résultat CPU du moteur après ses opérations GPU
  existantes. Il distingue copie directe, étirement, remap de masse globale et
  réinitialisation. Il n’ajoute ni dispatch ni readback. Sans reçu, le résultat
  des champs reste explicitement non confirmé.

Les trois politiques et les formats document v4/bundle v2 demeurent distincts.
Les round-trips des deux choix préservent les payloads velocity/dye ; les
corruptions restent rejetées avant la revue. Aucune nouvelle migration de
format, aucun changement de remappeur ou de solveur n’est introduit.

### Preuves et limites

Le test `scene-import:behavior` passe après une régression rouge sur l’ancien
message. Il couvre reprise explicite d’un fichier en `reset`, pause, remise à
zéro des événements, fichier sans champs, anciennes actions, double confirmation
et reçus des vrais remappeurs CPU. Le test de persistance couvre les deux choix
dans le bundle v2 existant. Ces tests ne certifient pas l’upload GPU.

Smoke navigateur Codex/macOS : fichier de foyer avec champs et politique `reset`,
aperçu, choix par flèches, réglage conservatif, reprise en pause à 5,43 s. Le feu
est visible et le message rapporte une copie sans changement de grille. Aucun
nouveau readback n’a vérifié la parité des textures. Le sélecteur de fichiers de
l’outil a été bloqué très longtemps ; aucune durée d’import produit n’en est
déduite.

Captures de développement : [choix de l’état](../artifacts/import-scene-2026-10-02/choix-etat-capture.png)
et [foyer repris et recadré](../artifacts/import-scene-2026-10-02/foyer-repris-cadre.png).
Elles précèdent le build final. Annulation/Escape, retour du focus après
réactivation, import sans champs, profil différent et fallback Économe restent
à rejouer dans le navigateur. E2 n’est pas déclaré terminé ; les parcours
débutants, cible d’allumage et qualifications E4/E7 restent ouverts.

`validate:project` a passé avant et après ce lot. TypeScript strict et les
contrôles workspace/import passent. React Doctor reste à 84/100, avec ses six
avertissements préexistants ; l’initialisation répétée d’une référence introduite
pendant ce lot a été corrigée. Ces résultats ne remplacent pas les parcours
navigateur encore listés.

## 14. E2 partiel — cibles d’allumage et rayon dans la scène

3 octobre 2026. Le picking des interactions associait tous les meshes d’un
émetteur à sa source : un clic sur la dalle de la nappe, le bidon ou un mur
pouvait allumer l’ensemble de la source. Un test rouge sur le glTF réel de la
nappe reproduit ce défaut. Le cercle du curseur gardait aussi une taille en
pixels indépendante de la caméra et du rayon du geste.

### Ciblage intégré

- Le triangle touché est relié à sa primitive et à son groupe sélectionné.
  Le décor conserve une cible géométrique pour les gestes locaux ; il ne porte
  plus l’identifiant qui déclenche l’allumage ou la coupure de la source entière.
- Chaque point d’un geste maintenu utilise sa cible courante. Quitter une
  surface émettrice ne conserve pas son identifiant dans le geste local suivant.
- L’empreinte du rayon est projetée sur le plan tangent de la surface, avec
  32 segments bornés. Le sol apparaît en perspective ; zoom et rayon changent
  sa taille. Le volume utilise un plan face à la vue. Le franchissement du
  near-plane masque l’empreinte plutôt que de produire un contour aberrant.
- La légende distingue « Décor · geste local » et « Source VFX entière ».
  Cliquer une bûche allume encore la source VFX sélectionnée entière ; ce lot
  n’introduit pas de pyrolyse localisée ou de front de combustion sur le bois.
- L’action clavier vise les bornes des surfaces émettrices sélectionnées, au
  lieu du centre supérieur du décor. Une sélection vide est refusée.
- Une restauration de scène retire les gestes en attente, marqueurs et lumière
  temporaires. Le pool existant est réutilisé ; le film du snapshot est ensuite
  restauré par son chemin habituel. Des marqueurs de la nappe restaient visibles
  sur le foyer suivant lorsqu’il était en pause, ce qui motivait ce nettoyage.

La projection est déclenchée par le pointeur et coalescée au plus une fois par
rAF demandé par ses événements ; elle ne crée pas de boucle permanente. Les
matrices et la géométrie sont CPU. Aucun readback, champ de simulation React,
nouveau kernel ou nouveau format sérialisé n’est introduit. Le contour représente
le rayon d’action du geste sur un plan tangent, pas une frontière de feu, une
projection de sphère exacte ou une extinction physique.

### Vérifications exécutées et limites

`interaction-targets:behavior` couvre les vrais glTF des trois scènes, leurs
surfaces/décors, plusieurs groupes sur un même mesh, les bornes clavier, le
retargeting, la perspective et les entrées invalides. Le test des capsules
vérifie que le nettoyage ne réalloue pas le pool et ne dispatch pas la simulation.
Le smoke dans le navigateur Codex sur macOS confirme ces parcours : un clic sur
la dalle laisse la nappe éteinte ; un clic sur sa surface sélectionnée lance
l’allumage VFX ; le passage au foyer retire les anciens marqueurs ; l’action
clavier allume le foyer ; un clic sur un mur laisse le mobilier éteint. Un essai
à 760 px de largeur conserve l’empreinte et sa légende dans la vue. Il s’agit
d’un contrôle ciblé, pas d’une qualification responsive complète.

Captures : [dalle après recharge finale](../artifacts/ciblage-scenes-2026-10-03/nappe-dalle-recharge-final.png),
[foyer au clavier](../artifacts/ciblage-scenes-2026-10-03/bois-action-clavier.png),
[mur de la pièce](../artifacts/ciblage-scenes-2026-10-03/piece-mur-geste-local.png)
et [vue à 760 px](../artifacts/ciblage-scenes-2026-10-03/piece-ciblage-760.png).
Elles proviennent du serveur de développement et ne sont pas attestées au build
de production. Aucun readback de parité GPU ou relevé de performance n’est ajouté.

`validate:project` passe avant et après le lot, ainsi que TypeScript strict et
le build. React Doctor reste à 84/100 avec les six avertissements préexistants.
La console ne rapporte aucune erreur après la recharge finale ; une erreur de
rechargement à chaud survenue pendant l’édition est conservée dans le journal.
Le [dossier de preuves](../artifacts/ciblage-scenes-2026-10-03/review.json)
relie les captures, les reçus des contrôles et les empreintes du build final.
Le manifeste source est régénéré et contrôlé. Ce lot ne clôt pas E2/E6/E8/E11.

Restent ouverts : cinq parcours débutants, zoom 200 %, tactile, tous les outils
sur tous les profils, export qualifié E7, front progressif de nappe E6 et
consommation causale du bois E9. Les gates physiques et Windows/NVIDIA demeurent
inchangées.

## 15. E6 partiel — front temporel du film VFX au sol

3 octobre 2026. Un test rouge reproduit une chauffe hors du rayon avant tout
pas simulé : le flood-fill au geste chauffait déjà des cellules connectées.
Le film vieillissait aussi avec le temps de rendu, même lorsque le runtime
abandonnait du temps en surcharge. Ces deux comportements empêchaient une
présentation cohérente de l’allumage progressif.

La méthode `simulation-time-four-neighbor-visual-film-front-v1` remplace ce
flood-fill par une progression CPU à quatre voisins. Le geste chauffe seulement
son rayon, sans dépenser immédiatement le stock ; son recul commence au pas
simulé. Chaque pas lit la chaleur précédente, puis avance vers du stock VFX
assez présent et peu mouillé ; une cellule nouvelle ne propage pas plus loin
pendant le même sous-pas. Les poids utilisent les tailles monde des texels X/Z.
Les coefficients sont artistiques et non calibrés physiquement.

Le runtime avance le film une fois par pas effectivement encodé de `1/120 s`.
Un allumeur maintenu continue de chauffer sans mouvement du pointeur ; le
carburant et l’eau maintenus utilisent eux aussi ce temps. Les gestes explicites
en pause gardent leur dépôt initial, puis Pause fige l’évolution automatique.
Le packing de texture intervient une seule fois après les sous-pas de l’image.

Le scratch de chaleur et les métriques sont préalloués, réutilisés et exclus du
snapshot. Le layout `visual-floor-stain-v1` conserve eau/carburant/chaleur ; la
restauration reconstitue son activité depuis la chaleur. La mémoire supplémentaire
du tableau est de 64 Kio à 128², 256 Kio à 256² et au plus 1 Mio à 512².
Le coût est borné à quatre voisins par cellule et par sous-pas, au plus six
sous-pas pour un appel défensif de 50 ms ; le runtime en appelle un seul.
Revenir à `fadeFloorStain` dans l’opération runtime constitue le rollback du
front. Aucun shader, dispatch collision, readback ou champ React n’est ajouté.

### Preuves et reste à raccorder

Les tests couvrent rayon initial, premier anneau, allumeur retiré, absence
d’allumeur, îlots séparés, bande mouillée, Pause, bornes, reprise exacte à grille
identique, partitions temporelles et geste maintenu immobile. Sur la piste CPU
testée, le point cible devient chaud à 1,742 s en 128² et 1,867 s en 256².
Sur un domaine rectangulaire, les parcours X/Z donnent 1,742/1,625 s pour la même
distance monde. Ces écarts sont des limites du front discret, pas une vitesse
de feu certifiée. Le test du pas de simulation conserve l’ordre et le nombre
de dispatches, avec un appel film préalable de `1/120 s`.

Le smoke test réel sur macOS, dans le navigateur intégré et le serveur Vite
géré par Portly, isole le film de la source uniforme : cadrage Nappe puis retrait
de son émetteur, piste déposée en pause, allumage local et retrait de l’allumeur.
Après la correction du stock initial, les captures à 0 s, 0,17 s, environ
0,6 s et 1,8 s simulées montrent le front qui avance et un résidu sombre.
Le premier essai moins chargé, avant cette dernière correction, ne montrait pas
de propagation lisible ; sa capture est aussi conservée. Aucune erreur console
n’a été capturée depuis la recharge finale. La couleur du carburant froid reste
trop proche de la chaleur : rendre les états froid/chaud/résidu plus lisibles
reste requis. Ces captures de développement ne sont pas attestées au build
de production et ne mesurent ni parité GPU ni performance.

`validate:project` avant/après, tests ciblés, TypeScript strict et build de
production ont été exécutés avec succès. Le test initial rouge, les reçus de
jobs, les captures et l’identité du build final sont conservés dans
[`review.json`](../artifacts/film-front-2026-10-03/review.json).
La [figure CPU](../artifacts/film-front-2026-10-03/front-cpu.png) utilise les
couleurs exactes du packing albedo et les canaux calculés : elle montre une
piste chargée, son recul et un îlot séparé qui reste froid. Ce n’est pas un
rendu 3D ni une preuve de combustion physique. Le manifeste source a été
régénéré et vérifié.

Le film CPU colore le sol existant ; le gaz conserve son champ fuel et sa
réaction VFX distincts. La nappe guidée émet encore uniformément : la préparer
avec un stock de film, relier son émission au front, présenter froid/actif/résidu
et vérifier cette relation dans le navigateur constituent la suite requise.
Le film CPU se reprend dans les snapshots de session ; le bundle portable
n’embarque pas encore ces canaux CPU, même lorsque les champs volumiques sont
exportés. E6 et E7 restent ouverts, ainsi que consommation du bois, qualification
de performance et gate Windows/NVIDIA. Les preuves finales du lot sont conservées
dans `artifacts/film-front-2026-10-03/`.

## 16. E6 partiel — le film déposé alimente le volume

3 octobre 2026. La méthode `visual-floor-film-gas-source-v1` relie le film
déposé à une entrée VFX de chaleur et de fumée dans le gaz. Un masque R8
transitoire dépend du stock, de la chaleur et de l’eau : les cellules froides,
mouillées au-delà du seuil ou sous le stock minimal n’alimentent pas le volume.
L’émission avance avec le front et cesse localement après son passage.
Ce masque n’est ni un second stock ni une quantité physique conservée.
Les capsules gardent leur réaction de carburant historique ; le nouveau
raccord n’ajoute aucun carburant dans le canal alpha du gaz.

Le masque est préparé et uploadé avant chaque `compute()` du pas fixe,
indépendamment du packing visuel effectué après l’image. Il utilise 16 Kio
à 128², 64 Kio à 256² et au plus 256 Kio à 512², sur CPU et texture R8.
À 120 pas/s, le payload maximal est respectivement 1,875/7,5/30 Mio/s,
hors overhead du pilote. Le packing parcourt une fois la grille ; aucun
tableau n’est alloué par pas après la première préparation.

Les variantes du resolve sont créées quand le film peut émettre. Elles
partagent le même constructeur de graphe avec les resolves historiques.
Film, capsules et émetteurs de surface gardent une seule résolution atomique
par sous-pas. Un film actif sans autre source demande un resolve volumique ;
un film inactif n’ajoute aucune passe. Le pipeline reste sur le même device.
Désactiver `interactiveMaterialsEnabled` libère masque, texture et variantes
et constitue le rollback du raccord. La reprise reconstitue le masque depuis
eau/carburant/chaleur du snapshot de session existant. Aucun format de scène
ou de bundle n’a évolué dans ce lot.

### Vérification et limites de présentation

Les tests couvrent froid, chaleur sans stock, stock épuisé, eau, valeurs non
finies, retrait des anciennes cellules d’émission, déplacement du front,
reprise identique, allocation paresseuse, réutilisation, désactivation et
libération. Le test du pas confirme une seule résolution, y compris film et
capsules simultanés. Ces tests CPU ne prouvent pas la parité des textures GPU.

Dans le navigateur réel macOS, le protocole charge le cadrage Nappe, retire
son unique émetteur, dépose deux fois une piste en pause, chauffe son bord,
relâche l’allumeur puis reprend. Les premières captures Économe montrent
un front avec gaz à environ 0,7 et 2 s. Le premier essai Fluide donnait un
panache peu lisible ; l’apport artistique a été ajusté, avec température
toujours bornée à 12 par le resolve. Le second essai Fluide montre un cœur
lumineux au front. Le nouvel essai Économe confirme aussi une flamme et un panache
au-dessus du front, à 2,09 s simulées ; le second essai Fluide est en pause
à 2,1 s. Aucune erreur console n’a été enregistrée depuis chacune de ces
recharges finales. Les captures sont conservées dans
`artifacts/film-gas-2026-10-03/`, avec les essais intermédiaires.

`validate:project`, le typecheck strict et le build passent sur les changements
runtime finaux (job Portly `tmp_5920fc6c`). Le build porte l’identité
`9612b9a517145027…` ; les chunks de plus de 500 Ko restent signalés par Vite.
Un premier contrôle statique avait échoué sur le nom explicite du resolve
historique ; ce contrat a été rétabli avant le passage complet. Les reçus,
logs complets, captures et vérification des empreintes source/dist sont
conservés dans [`review.json`](../artifacts/film-gas-2026-10-03/review.json).

Le film froid reste trop lumineux en Fluide et ses particules décoratives
ressemblent à des étincelles ; les états froid/chaud/résidu demandent leur
propre correction. Le changement de profil restaure le film mais réinitialise
le cadrage : conserver la caméra devient un critère explicite d’E7.
La nappe guidée utilise encore sa source uniforme et doit recevoir un stock
initial et un mode d’émission versionné avant d’être déclarée raccordée.
E6 reste partiel. Consommation du bois, exports de film, gate Windows/NVIDIA,
parité GPU et recertification de performance restent ouverts. Les captures
Vite de développement n’attestent pas le build de production.

## 17. E6 partiel — nappe guidée à stock fini

3 octobre 2026. La nouvelle recette Nappe prépare un stock froid défini par
`finite-floor-film-source-v1` : ellipse en coordonnées monde XZ, quantité VFX
bornée et petit rayon d’allumage décentré. L’allumage chauffe ce rayon ; le
front dépense le stock avec le temps simulé. Les surfaces sélectionnées du
mesh et la source volumétrique historique n’alimentent plus cette recette.
Le masque chaud reste raccordé au resolve partagé, sans nouvelle résolution
atomique, sans readback par frame et sans second réservoir de carburant.
Les 128 points réservés gardent les métadonnées de sélection du décor ; aucun
travail d’émission de surface n’est dispatché pour cette source.

Le document logique passe à **v5** ; le bundle reste **v2**. Le bloc facultatif
est copié et validé avant mutation du store : méthode inconnue, valeur non
finie, rayon nul, quantité hors borne ou allumeur hors ellipse sont rejetés.
Les documents v1–v4 ignorent cette clé future et conservent leur émission
historique. L’autosave écrit v5, lit v1–v4 et ne retire les anciennes clés
qu’après une écriture réussie. Les scènes Nappe anciennes sont signalées dans
le guide et peuvent être repréparées explicitement.

Reset et restauration froide à temps zéro préparent le stock une fois. Une
restauration de session préserve les canaux CPU existants ; une reprise à temps
non nul sans ces canaux ne recharge pas silencieusement la nappe. Le bundle
portable ne transporte toujours pas le film dynamique : cette reprise reste
incomplète même si les champs du gaz sont présents. Arrêter le front retire
sa chaleur prescrite et conserve le stock restant ; cela ne signifie pas
extinction physique du gaz. Le rollback des interactions rend le film
indisponible et n’active pas une source uniforme de substitution.

Le guide, le badge de l’objet et le compteur de sources suivent désormais le
film observé, indépendamment de l’enveloppe de sécurité de la timeline. Cette
observation CPU, bornée à huit ellipses, utilise la cadence de métriques
existante (500 ms). L’état visuel peut donc arriver après l’arrêt calculé ;
il n’ajoute aucun readback GPU. L’activation par défaut suit le flag de build
des interactions sans attendre la sélection d’un outil ni allouer un pipeline.

Les tests CPU 128²/256² observent le front au côté opposé après environ
2,69/2,62 secondes simulées, avec dernière émission à 4,84/4,87 secondes.
Ce sont les résultats du miroir CPU, pas des mesures GPU. Les tests couvrent
stock idempotent, rayon local, absence de recharge, arrêt sans perte du stock
restant, vraie séquence de restore, corruption avant mutation, clonage et
resolve unique. Un premier test a révélé une comparaison double/Float32
qui signalait à tort une recharge répétée ; le stockage est désormais arrondi
avant comparaison. Les attentes de schéma v4 restantes ont été adaptées à v5.

Dans le navigateur local macOS, sans geste d’outil préalable, Fluide et
Économe arrivent froids, montrent le front puis indiquent son arrêt avant
la coupure de sécurité à 14 secondes. Les captures Fluide montrent le
déclenchement local vers 1,6 s, son avancée vers 3,9 s et le guide arrêté
vers 6,6 s ; le gaz émis continue de décroître après l’arrêt de la source.
Reset a été vérifié : pause, temps zéro et badge Stock froid. Aucune erreur
console n’a été capturée depuis les recharges finales. Ces captures Vite
restent sans identité de renderer attestée et sans mesure de parité ni de
performance. Les compteurs de surcharge visibles ne constituent pas une
campagne de performance.

`validate:project` avant/après, TypeScript strict et build passent. React
Doctor reste à 84/100, avec les six diagnostics préexistants ; aucun nouveau
diagnostic sur les composants du guide ou du badge. Les reçus, essais rouges,
captures et empreintes finales sont conservés dans
[`review.json`](../artifacts/guided-film-2026-10-03/review.json).
Le manifeste source a été régénéré et vérifié.

**Suite prioritaire : rendre la nappe lisible sur son décor.** Le film CPU est
masqué par la dalle et le disque décoratifs, tandis que le gaz reste visible
au-dessus. Le disque ne montre donc pas le stock consommé. Distinguer froid,
chaleur et résidu sur la surface présentée devient le prochain critère d’E6.
Le rendu conserve un pied blanc, du rouge dans le panache et un grain très
visible en Économe. Les contrôles historiques de l’émetteur ne pilotent pas
encore les coefficients du raccord de film : prévoir un inspecteur adapté.
Les coordonnées du film restent fixes quand le décor est transformé ; les
ellipses superposées partagent le stock CPU par maximum et ne constituent pas
des réservoirs indépendants. Exports du film, caméra lors des changements de
profil, bois qui se consume, ventilation de pièce, parité GPU, recertification
de performance et gate Windows/NVIDIA restent ouverts. E6 n’est pas achevé.

## 18. E6 partiel — stock, chaleur et résidu sur la surface

3 octobre 2026. Le décor sélectionné d’une source de film présente maintenant
les canaux CPU existants : brun pour le stock froid, couleur chaude locale,
sombre pour le résidu et teinte mouillée pour l’eau. Le packing
`authored-floor-film-cold-hot-residue-v1` ne modifie ni stock, ni chaleur, ni
eau. L’empreinte initiale est une référence de présentation reconstruite depuis
la définition auteur ; elle conserve le résidu après épuisement, sans devenir
un second stock de simulation. Son bord reprend le feather de la nappe.

La texture RGBA sRGB est partagée. Les matériaux de présentation sont liés
aux primitives sélectionnées du catalogue, sans identifiant de recette ou nom
de mesh particulier. La Nappe actuelle conserve sa géométrie et ses draws.
Pour une sélection partielle de groupes partageant un matériau, une copie de
géométrie de présentation isole les slots ; elle peut augmenter les draws d’un
mesh auparavant rendu avec un matériau scalaire. Le catalogue d’émission et
les autres instances restent intacts. Retrait, nouvelle sélection,
désactivation et teardown rétablissent les matériaux/géométries d’origine
avant leur libération. Reset et restore actualisent la même texture.

Coût ajouté : un packing O(n²) après les sous-pas d’une image et une texture
RGBA8, sans readback. À 128², les buffers RGBA et empreinte occupent 128 Kio
CPU et la texture 64 Kio GPU ; à 256², 512 et 256 Kio ; à 512², 2 et 1 Mio.
Ces tailles ne mesurent ni le temps GPU ni l’overhead du pilote. L’empreinte
est reconstruite lors des changements de définition/domaine, pas par sous-pas.
Rollback : désactiver les interactions restaure l’affichage d’origine et
libère la texture. Le raccord de gaz conserve son rollback existant.

Les tests couvrent couleur froide, chaleur locale, région froide éloignée,
résidu après douze secondes, absence de mutation des canaux, parité des
packings de profil et lifecycle réel des ressources Three.js. Une fixture de
groupes partageant matériau et géométrie vérifie la restauration et le maintien
des positions échantillonnées. Ils ne certifient pas un shader GPU. Les premiers
essais ont révélé un typage TSL trop large, un import incompatible avec le
strip-types Node et un host CPU sans ressources de studio ; ces cas ont été
corrigés avant le passage complet.

Les parcours natifs Économe et Fluide montrent le stock sur le décor, un
allumage local puis le front. En Fluide, Repréparer restaure visiblement la
pause, le temps zéro et le stock froid. Les captures et erreurs console sont
conservées dans `artifacts/film-presentation-2026-10-03/`. La capture de bord
avant feather est conservée comme essai intermédiaire. Le rendu froid reste
mat/tanné ; une apparence de liquide plus convaincante est encore nécessaire.
Le matériau conserve les couleurs de sommet de cette recette, mais ne reprend
pas toutes les maps/fonctions d’un matériau glTF arbitraire. Le pied blanc,
le rouge du panache et le grain Économe restent des réserves d’E4.

## 19. Correction indépendante — le gaz ne se fige plus à l’arrêt

Le premier essai long conservait une flamme claire vers douze secondes,
alors que le front avait fini d’émettre vers cinq secondes. L’advection écrivait
`dyeB`, mais le chemin sans source, capsule, film chaud ou réaction active ne
publiait plus ce résultat dans `dyeA`. Le rendu et le pas suivant relisaient
donc un état ancien. L’affirmation de décroissance de la section 17 était
prématurée : cette observation longue l’invalide pour ce chemin historique.

`advected-dye-idle-commit-v1` ajoute une copie B → A dans ce seul chemin.
Elle applique le résultat déjà advecté/dissipé, sans injection, réaction ou
nouvelle résolution atomique. Le chemin avec émission conserve un seul
resolve ; le chemin avec carburant gazeux actif conserve sa réaction.
La passe est libérée explicitement et préchauffée sans workgroups avec les
interactions. Son coût est un dispatch volumique supplémentaire par sous-pas
inactif ; la recertification de performance reste nécessaire. Retirer cette
branche constitue un rollback technique, mais réintroduit le gel observé.

Le test du scheduler vérifie la suite A → B → A sur plusieurs pas, la
décroissance cumulée, le compteur de dispatch et l’absence de resolve/source.
La capture `econome-gaz-fige-before-commit.png` garde l’échec visuel. Après
correction, Économe à environ 12,3 s et Fluide à environ 12,7 s montrent le
résidu sombre sans la flamme figée. Aucune erreur console n’a été capturée
depuis les recharges finales ; des warnings TSL d’initialisation restent
présents. Ces observations Vite de développement n’attestent pas l’identité
du renderer, la parité GPU, la combustion physique ou une performance cible.

Le contrôle complet final `tmp_634a0cc6` passe `validate:project`, TypeScript
strict et build, incluant les checks de mouvement rigide. Build final
`898db95cde317274…`, source `4cf38c6c65078b13…`. Les chunks de plus de 500 Ko
restent signalés. Aucun composant React n’a changé dans ces deux lots : pas
de nouvelle exécution React Doctor revendiquée. Les reçus terminaux, logs
enfants complets, essais rouges, captures et empreintes sont conservés dans
[`review.json`](../artifacts/film-presentation-2026-10-03/review.json).

## 20. Ordre pratique des prochaines améliorations

Les scènes guidées et la nappe finie sont utilisables ; les trois expériences
ne sont pas encore abouties. La suite proposée reste découpée par intention :

| Ordre | Résultat utilisateur | Travail et preuve attendue |
| --- | --- | --- |
| 1 — Terminer la lecture de la Nappe | Reconnaître du carburant froid, un front puis un résidu ; comprendre ses commandes | E6 : préparation et support monde livrés (section 26), film brillant/résidu mat/remouillage local (section 27) ; restent l’écoulement, les cas séparés/mouillés complets et le bord du domaine |
| 2 — Reprendre le rendu du feu | Langues et volume lisibles, pied moins blanc, fumée moins rouge | E3/E4 : appoint du décor froid sans IBL (section 22), refroidissement des rouges (section 24), palette Nappe revue sur champs figés (section 28), premières langues du film chaud (section 29) et pas du rayon réservés au domaine (section 30) ; restent la forme, le grain, les scènes mixtes, les autres presets et leur coût ; profiler aussi la copie inactive |
| 3 — Présenter et livrer une séquence | Cadrage conservé, chapitres froid/front/résidu, export reçu dans un outil réel | E7 : caméra conservée en session (section 21) et trois cadrages par guide (section 33) ; restent les chapitres, les canaux de film dans une reprise portable versionnée, l’annulation/restauration et la réception d’export |
| 4 — Donner au bois une évolution visible | Allumage local, noircissement, recul de l’émission, braises | E8 : source finie existante et plaques/fissures de surface (section 32) ; restent la forme du feu, les profils et le coût. E9 causal après ses gates, en réutilisant l’oracle de surface pour stock/humidité/char, sans prétendre à une érosion géométrique |
| 5 — Construire une pièce crédible | Lire foyer, fumée, plafond, ouverture et zones actives | E11 : architecture/collision statique, coupe de présentation, budget huit émetteurs, fixtures fermée/ouverte ; E12 causal après E10 |
| 6 — Étendre au bâtiment et à la physique | Plusieurs pièces, ventilation, matières puis dégradation | E14/E15 : faisabilité et bilans distincts, après qualification ; aucun flashover ou risque incendie déduit du modèle VFX |

En parallèle, EQ doit relier les captures à un renderer attesté, rejouer les
budgets et conserver la gate Windows/NVIDIA inchangée. E13 poursuit le
laboratoire liquide 2D avec ses propres oracles. Les tests CPU et les captures
locales ci-dessus ne remplacent ni ces campagnes ni les cinq parcours
d’utilisateurs débutants proposés pour l’UX.

## 21. E7 partiel — conserver la caméra au changement de qualité

3 octobre 2026. Le parcours natif reproduisait la perte de vue : une Nappe
cadrée par rotation en Fluide revenait au ras du sol en Économe. Le transfert
recréait le moteur depuis la scène et le film, mais n’emportait pas la caméra.
Le test `camera-quality:behavior`, qui exécute le vrai export de session du
moteur, échouait sur une pose absente. Un second essai a révélé que le cache
sans champs volumétriques retirait aussi cette nouvelle métadonnée.

`session-camera-quality-transfer-v1` capture la position, la cible, le champ
de vision et le mode vol libre depuis la caméra courante, dans des tableaux CPU
détachés. Le moteur les réapplique après domaine, contrôles et restauration
asynchrone des champs. Le patch de profil et le cache sans champs GPU conservent
la pose. La caméra suit ainsi le transfert explicite de session, sans nouvelle
ressource GPU, dispatch ou lecture de champ. Le clamp au-dessus du sol et la
validation des coordonnées finies utilisent l’API de pose existante.

Cette métadonnée reste en mémoire de session. Le document logique demeure v5
et le bundle v2 ; un round-trip du codec vérifie que le bundle n’embarque pas
la pose. Autosave logique, undo/redo logique et scènes portables ne deviennent
pas des checkpoints de caméra. Les anciens snapshots sans pose conservent
leur comportement. Les bookmarks et la commande de cadrage explicite restent
distincts. Rollback : retirer la pose du transfert ; aucune migration de format
ni ressource de simulation à annuler.

Les tests exécutent capture, patch de profil, cache et restore réel contre un
host CPU avec une caméra Three.js, pour Économe/Fluide/Équilibré. Ils couvrent
position/cible/FOV/vol libre, détachement des tableaux, ordre après les contrôles,
ancien snapshot et coordonnées invalides. La capture sans champs déclenche une
erreur de fixture si une lecture GPU est demandée. Le test est inclus dans
`volume-camera:behavior`, donc dans `validate:project`.

Après recharge du code corrigé, le navigateur macOS charge la Nappe froide,
tourne la vue puis fait Fluide → Économe → Fluide. Les captures gardent
visiblement le même cadrage. Vol libre reste actif après reconstruction ; le
clic suivant le désactive, ce qui vérifie le mode moteur restauré. La scène
reste froide, en pause à zéro. Aucune erreur console n’a été capturée depuis
la recharge finale. Les captures sont des observations Vite, sans identité de
renderer attestée ni campagne complète des cinq profils.

Validation avant/après, TypeScript strict et build passent. Le job final
`tmp_d6dd0158` inclut les contrôles de mouvement rigide. Build
`d2ea3b0acbf056c2…`, source `2ea4fd90b52c3eb7…`. Les warnings de chunks >500 Ko
restent. Le dossier [`review.json`](../artifacts/camera-quality-2026-10-03/review.json)
conserve les reçus, logs complets, tests rouges et captures avant/après.
Aucun composant React n’a été modifié dans ce lot.

E7 reste ouvert pour chapitres, film portable et réception des exports. La
comparaison à vue identique révèle un décor froid beaucoup trop sombre en
Économe : cette réserve d’éclairage devient un prochain diagnostic E4,
distinct du cadrage. Bois, ventilation, qualification de performance et gate
Windows/NVIDIA restent également ouverts.

## 22. E4 partiel — rendre le décor froid lisible sans IBL

3 octobre 2026. À caméra identique, Économe gardait les faibles lumières
d’appoint prévues pour accompagner l’environnement IBL, alors que ce profil
désactive cet environnement. La scène froide était presque noire avant qu’un
feu l’éclaire. La capture native négative et le test du vrai
`createSceneObjects` sur host CPU conservent ce défaut. Le test compare
l’irradiance RGB linéaire ambiante/hémisphérique sur trois orientations :
c’est un proxy de lisibilité, pas un oracle de pixels ou d’éclairage physique.

`studio-surface-fill-without-ibl-v1` règle les deux lumières de surface
existantes après la tentative d’environnement. Avec IBL, leurs couleurs et
intensités historiques restent identiques. Sans IBL, un appoint plus neutre
révèle les objets froids ; il sert aussi de repli lorsque l’environnement
optionnel échoue. Les deux lumières restent sur leur couche de surface.
Exposition, spot, lumières des émetteurs, champs, source et palette du feu
restent inchangés. Aucun nouvel objet lumière, texture, dispatch ou readback
n’est ajouté ; Économe garde IBL/ombres/film TSL désactivés et ses budgets.
Ces valeurs sont une direction artistique du studio, sans calibration en lux.
Rollback : réappliquer l’appoint historique sans IBL, avec retour du défaut
observé ; aucun format sérialisé ou ressource de simulation à migrer.

Le parcours natif macOS conserve le cadrage dans le bookmark B, recharge
le moteur corrigé, prépare la Nappe froide et réapplique cette même vue.
Sur deux zones fixes des PNG, à temps zéro et en pause, la médiane de luma
des octets sRGB passe de 22,77 à 56,33 pour le film et de 5,86 à 34,63 pour
le décor. Le contrôle de pixels échoue sur l’ancienne capture et passe sur
la nouvelle ; les mêmes zones Fluide donnent une différence moyenne nulle.
Ces chiffres sont un signal sur ces captures, pas une mesure de luminance
physique ni une qualification inter-GPU. Le foyer de bois et la pièce froide
sont aussi capturés en Économe/Fluide sans changer leur cadrage. L’allumage
de la Nappe est observé à 3,36 s simulées, puis Repréparer rétablit le stock
froid à zéro. Aucune erreur console n’est relevée depuis la recharge corrigée.

Le test CPU couvre la scène réelle Économe, le fill borné et peu teinté,
les couches, la réutilisation des deux lumières, l’idempotence et le retour
au look historique avec IBL. Les flags et le budget Économe sont vérifiés
séparément. `studio-surface-lighting:behavior` est inclus dans
`emitter-presentation:behavior`, donc dans `validate:project`. Les contrôles
complets avant/après, TypeScript strict et build passent ; le job final
`tmp_c9bb71b8` termine avec code zéro. Build `0792c07cec87522f…`, source
`7fdb02ba09b57cab…`. Les chunks >500 Ko restent signalés. Son reçu Portly
conserve la sortie finale tronquée du contrôle complet et le build a un log
complet séparé ; le reçu terminal atteste la fin de la chaîne de commandes.
Les essais ciblés et les mesures de captures ont leurs propres reçus.

Le dossier [`review.json`](../artifacts/studio-light-2026-10-03/review.json)
réunit captures, tests rouges, zones mesurées, identité du build et limites.
Les images sont des observations du serveur Vite, sans renderer de production
attesté. Aucun échec PMREM natif, campagne de performance, validation physique
ou gate Windows/NVIDIA n’est revendiqué. Aucun composant React n’a changé.

E4 reste ouvert : grain Économe, pied blanc, panache rouge, exposition du feu
et séquences comparées sur des champs identiques. E6 conserve la réserve de
matière trop mate ; bois consommé, ventilation, chapitres et exports restent
les étapes de la section 20. Ce lot résout la réserve de décor froid de la
section 21 sans conclure ces autres chantiers.

## 23. E7 partiel — afficher les champs restaurés en pause

3 octobre 2026. La comparaison de couleur révèle un défaut distinct du
shader : le reçu de restauration conserve une masse de fumée non nulle,
mais le feu disparaît à l’image après un aller-retour d’atelier. Le champ
de gaz est présent ; la grille grossière utilisée pour rejeter les zones
vides du raymarch reste vide dans le nouveau moteur. Elle n’était mise à
jour qu’au sous-pas de simulation, qui ne s’exécute pas en pause.

`explicit-restored-field-occupancy-rebuild-v1` reconstruit cette grille avec
la passe densité/température existante après les quatre uploads et les clears
pression/accumulateur. Un dispatch est ajouté uniquement à la restauration
explicite de champs, sans avancer le temps, changer les quantités restaurées,
allouer une texture ou ajouter un readback. Formats v5/v2 inchangés. Rollback :
retirer cette passe du restore, avec retour du masque vide observé.

Le test rouge/vert appelle le vrai `restoreFieldSnapshot` sur un host CPU,
avec texture RGBA16F quantifiée et miroir du max-pooling. Il vérifie la
publication après uploads, les majorants densité/température non nuls, la
masse et l’ordre des dispatches pour stretch/conservative. Il est inclus dans
`field-migration:behavior`. Cela ne valide pas la compilation TSL ; le parcours
natif complète la preuve fonctionnelle locale : à 1,83 s, le même volume
restauré réapparaît en pause sans sous-pas. Le reçu annonce une copie RGBA16F
à grille identique 40×40×80 et masse 1,139→1,139. Une migration ultérieure vers
Fluide montre encore le volume à 5,68 s. La migration change alors la grille
et reste un stretch non conservatif ; ce n’est pas une parité inter-profils.

Les captures `paused-cooling-window`, `restored-emission-envelope` et
`warm-legacy-gain` réalisées avant cette correction sont exclues des preuves
de couleur : leur grille vide pouvait masquer toutes les flammes. Le premier
essai chaud `young-legacy-gain-clean` avait de plus réinitialisé les champs.
« Repréparer » réapplique la recette et son choix reset ; le protocole comparatif
doit donc choisir explicitement stretch après préparation. Les reçus et
images négatifs sont conservés, pas présentés comme une amélioration du feu.

## 24. E4 partiel — séparer la couleur corps noir et son refroidissement

La LUT existante normalise chaque couleur à une luminance Rec.709 égale à un.
Un rouge profond conserve donc cette normalisation même lorsqu’il représente
un gaz visuellement refroidi. Les quatre sondes natives sur les champs figés
à 5,23 s distinguent les causes : intensité zéro et palette libre retirent
la lueur ; réduire l’exposition assombrit aussi le décor. La distinction entre
chromaticité et radiance est documentée dans
[PBRT, Light Emission](https://pbr-book.org/4ed/Radiometry%2C_Spectra%2C_and_Color/Light_Emission)
et [Spectral Distributions](https://www.pbr-book.org/4ed/Radiometry%2C_Spectra%2C_and_Color/Representing_Spectral_Distributions).
La température simulée de Flame Lab ne fournit pas une calibration Kelvin
permettant d’en déduire une puissance physique.

`artistic-blackbody-cooling-window-v1` ajoute une fenêtre smoothstep 0,08→0,38
sur la température normalisée de look. Elle module uniquement l’émission RGB
corps noir. Au-delà de 0,38, le gain vaut un ; la LUT, son alpha, la palette
libre, les champs, la diffusion et l’exposition restent identiques. Aucun
uniforme, ressource, dispatch ou readback ajouté : un smoothstep et un produit
dans le shader. Le libellé devient « Corps noir (couleur) ». Rollback : gain
un à la place de la fenêtre. Les recettes et formats ne changent pas.

Le test CPU vérifie les bornes, la monotonie, le refroidissement, les langues
chaudes et le cœur de la fixture, avec LUT inchangée. Il est inclus dans
`look-snapshot:behavior`. Ce sont des critères artistiques, pas un oracle
thermique. Un prototype d’amplitude spectrale a été archivé et abandonné ;
son observation native est inconclusive à cause du défaut d’occupation de
la section 23, et aucun résultat physique n’en est tiré.

Après correction de l’occupation, deux vraies paires natives reprennent les
mêmes champs en pause à 1,83 et 5,68 s, même caméra et budgets fixes Économe
16 pas/28 %. Le témoin remplace temporairement le gain par un, puis la version
retenue est restaurée. La moyenne de luma des octets sRGB dans le cœur jeune
reste à 99,83 % du témoin ; le cœur tardif à 98,13 %. Dans la zone périphérique
tardive, les pixels rouges lumineux passent de 18,27 % à 0,12 %. Le contrôle
rejette le témoin historique et accepte la correction. Ces zones sont décrites
dans `color-pairs.json` : elles ne mesurent pas une luminance physique ni la
couleur de tout le panache. Le gaz chaud reste rouge/orange, et le grain ainsi
que le pied trop clair restent visibles.

Le dossier [`review.json`](../artifacts/flame-color-2026-10-03/review.json)
conserve les sondes, captures exclues, paires recevables, scripts, reçus et
logs complets. Les reçus de clone proviennent du remappeur CPU ; aucun hash
GPU indépendant avant/après ni renderer de production attesté n’est collecté.
L’UI annonce un export avec champs de 3,1 Mio, mais le fichier n’a pas été reçu
par l’automatisation ; son contenu/checksum n’est donc pas une preuve.

La validation complète avant/après, TypeScript et le build final passent
sur l’arbre stabilisé (`tmp_148f82a5`, build `52e40c67b03fe65f…`, source
`3ff219498d9897db…`). Un essai parallèle avait lu le témoin temporaire et
échoué sur deux imports inutilisés ; il est conservé puis remplacé par ce
contrôle final. React Doctor retourne 84 et six avertissements déjà présents.
Deux erreurs HMR transitoires d’import du prototype abandonné sont conservées ;
aucune erreur plus récente n’est relevée lors de la réception corrigée.
Les chunks >500 Ko, matrice cinq profils/presets, performance, qualification
physique et gate Windows/NVIDIA restent ouverts. E4 et E7 ne sont pas clos ;
matière liquide, bois consommé, ventilation, chapitres et export portable du
film restent les étapes de la section 20.


## 25. Bois : réserve prescrite, noircissement et braises (3 octobre 2026)

E8 progresse avec une séquence artistique opt-in, `finite-wood-vfx-source-v1`.
Le constat initial est conservé : après plus de 165 s simulées, la recette
historique a coupé ses sources mais laisse les quatre bûches dans leur couleur
initiale. La nouvelle scène démarre froide, allume successivement quatre
éléments, réduit leur réserve VFX, noircit leur surface et laisse refroidir
les braises. Le guide montre la réserve restante, l’arrêt de la chauffe et
la repréparation explicite. L’inspecteur distingue cette séquence du moteur
thermique de matière toujours indisponible.

Le temps de séquence avance avec les sous-pas simulés. Au plus quatre états
par émetteur contiennent réserve initiale/restante, noircissement et chaleur
prescrite ; pause ne les modifie pas. L’arrêt coupe aussi le gain de source
sans dépenser de stock. Une modification de matière, sélection ou recette
invalide l’état au lieu de créer une recharge implicite. Les matériaux de
surface sont clonés et restaurés lors du retrait, reset ou teardown ; un
remappage de groupes protège les matériaux et géométries partagés. Positions,
normales, triangles de collision et géométrie des bûches restent identiques.
Le coût de suivi est borné à 32 états et 32 matériaux sélectionnés pour huit
émetteurs, avec allocations de présentation lors des opérations explicites.

Le canal existant `positions.w` indexe les gains par primitive dans le kernel
surfacique. Le seed volumétrique uniforme du foyer est coupé. Un premier
essai produit un bois évolutif mais presque aucun gaz visible : le diagnostic
vertical confirme une chaleur faible et des sources basses. La recette
retenue demande 256 points et une dose artistique locale plus forte ; elle
renonce au boost de mouvement pour conserver le plafond combiné aire × boost
et la borne uint32 de l’accumulateur. Les sources historiques conservent
leurs gains unitaires. Aucun SSBO, texture, readback ou dispatch de simulation
supplémentaire ; les sources actives alimentent toujours un seul resolve
partagé, puis le chemin sans source continue de publier le gaz advecté.
Ce choix améliore le foyer VFX, sans normalisation physique de flux ou de masse.

Le document et l’autosave passent à v6, avec lecteurs v1–v5 et bundle v2.
Durées finies et bornées, méthode inconnue et conflit film/bois sont vérifiés
avant mutation. Le lecteur v5 conserve le film au sol et ignore une clé bois
future. Les checkpoints de session sont détachés et valident recette, matière,
sélection, stock, noircissement et chaleur. Un document repris à temps non nul
sans checkpoint compatible rend la source indisponible, sans stock neuf ;
Repréparer ou un reset explicite prépare une scène froide. Ces checkpoints
restent hors du bundle portable et de l’autosave.

Réception CPU : allumage décalé, stock fini/monotone, noircissement monotone,
refroidissement, pause, arrêt sans dépense, checkpoint corrompu, maximum de
quatre primitives, non-combustible, vraie invalidation par le setter de matière,
restauration des groupes partagés et destruction des clones. Le vrai scheduler
est exécuté : une émission surfacique et un resolve quand le stock est chaud,
puis aucun resolve d’émission lorsque le stock est épuisé. Les tests de scène
vérifient le bundle v6/v2, les lecteurs antérieurs, le rejet de corruption et
le retrait de l’autosave v5 seulement après une écriture v6 réussie.

Réception native macOS : froid, flammes autour du bois, réserve décroissante,
arrêt à 75 % et refroidissement sans recharge, retour 2D/3D et migration
Fluide/Économe conservant le stock observé. L’arrêt en pause passe de chauffe
à braises à 2,13 s, avec réserve 97 % inchangée ; la séquence complète arrive
aux braises à réserve nulle puis au bois noirci refroidi vers 36 s. Le reset des champs reste la
politique de ces migrations ; leurs captures ne prouvent pas une conservation
du gaz. Les captures et reçus sont archivés dans
`artifacts/wood-vfx-2026-10-03/`. Ce sont des observations de développement,
sans hash GPU indépendant ni renderer de production attesté.

La validation complète, TypeScript, build web et React Doctor passent sur
l’arbre final (`tmp_e07131db`, build `2c9f2d55fa936091…`, source
`5331b6c7bbe5890d…`). React Doctor reste à 84 avec six avertissements
préexistants ; les chunks >500 Ko restent signalés. Les contrôles des
documents, notices, upstream et manifeste vérifient 774 fichiers source.
Le collecteur vérifie séparément sources, sorties et recette du build web.
Le contrôle supplémentaire `build-provenance:check`, réservé au build
desktop avec base `./`, a rejeté ce build web avec base `/` ; ce reçu est
conservé, sans prétendre avoir qualifié le paquet desktop ou son renderer.
La capture finale montre le bois refroidi à 36,52 s et réserve 0 %.

**E8 reste partiel.** Les braises sont une présentation par matériau, sans
fissures, cendres, détachement ni recul géométrique. Le grain des flammes,
les points trop clairs, cinq profils, la matrice de performance et les sorties
portables restent à qualifier. **E9 ne démarre pas** : l’oracle thermique CPU
reste indépendant, sans couplage gaz/solide, humidité active, oxygenation,
pyrolyse ou consommation de masse. E12 (bâtiment causal/ventilation) et la gate
Windows/Chrome/Edge/NVIDIA restent inchangés. Les prochaines étapes gardent
l’ordre de la section 20 : achever la nappe, qualifier le rendu et ses sorties,
raffiner le bois VFX puis franchir séparément les gates de matière et de pièce.

## 26. Nappe : réglages à froid et empreinte indépendante du décor (3 octobre 2026)

E6 progresse sur le parcours de préparation. Le guide propose largeur,
profondeur, réserve initiale, allumage au bord/centre et rayon. Ces valeurs
restent en brouillon : elles n’altèrent ni le stock, ni la chaleur, ni le gaz
d’une séquence en cours. « Repréparer la nappe » applique la recette à froid
en réinitialisant la scène et le panache ; Annuler retrouve le document
précédent, avec champs réinitialisés. « Rétablir » retire seulement le
brouillon. La repréparation ordinaire conserve la recette appliquée.
Les valeurs et points personnalisés déjà enregistrés restent lisibles.

La préparation réutilise le bloc `finite-floor-film-source-v1` existant.
Elle le copie et le valide avant fetch/registration/mutation, réutilise les
assets vérifiés immuables et garde les protections contre les opérations
asynchrones anciennes. Document v6, lecteurs historiques, autosave et bundle
v2 sont inchangés. L’aller-retour du bundle conserve la recette paramétrée ;
les champs dynamiques du film restent réservés aux checkpoints de session.

Le support visuel était limité au disque du glTF : une empreinte plus grande
aurait brûlé hors de la flaque affichée. La présentation utilise maintenant
une plaque monde de deux triangles, avec la texture sRGB existante. Le proxy
sélectionné est masqué avec matériaux et groupes réversibles ; ses positions,
son catalog d’émission et les géométries partagées restent intacts. La commande
générale d’affichage des objets respecte ce masque. La plaque, ses matériaux
et ses clones sont détruits au rollback ou teardown. Elle reste fixe en X/Z
et à sa hauteur de présentation initiale, même si le décor est translaté,
tourné ou redimensionné. Les hauteurs de décors arbitraires ne sont pas
qualifiées : cette réception porte sur la dalle de la recette fournie.
La rugosité passe de 0,42 à 0,24, sans prétendre obtenir déjà une matière
liquide satisfaisante. Un draw de présentation supplémentaire ; aucun
nouveau device, texture de simulation, dispatch ou readback.

La réserve affichée est une observation du champ CPU partagé dans l’ellipse,
rapportée au dépôt initial reconstruit et plafonnée à 100 %. État et réserve
sont calculés dans la même visite à la cadence existante des métriques :
au plus huit empreintes de 256² cellules. Ce n’est ni une masse physique ni
une comptabilité individuelle en cas de dépôts manuels/nappes superposées.
Les commandes, le guide et les layers utilisent cet état observé.

Réception CPU : recette personnalisée froide, copie des tuples, rejet des
réglages non finis/point hors nappe, refus d’appliquer ces réglages au bois ou
à la pièce, asset immuable réutilisable et aller-retour portable v6/v2.
Réserve pleine puis divisée par deux, masque mouillé, plafonnement des dépôts
et empreinte hors domaine. Le vrai support Three.js est exécuté avec des
matériaux/une géométrie partagés ; transformations du décor, réutilisation du
support, visibilité des objets et destruction des ressources sont couverts.
Un premier test échoue seulement sur le signe de zéro dans une matrice après
multiplication par la scène ; la comparaison devient numérique à 10⁻¹².

Réception native macOS : une variante 4 × 1,8, réserve initiale 55 %, point
central et rayon 0,35 reste en brouillon avec la flaque précédente. Après
application, la flaque devient elliptique ; Annuler/Rétablir retrouvent les
dimensions et l’allumeur correspondants. Le front atteint 36 % de réserve
restante à 2,47 s simulées. Modifier la largeur en pause conserve ces deux
valeurs et le gaz affiché. La repréparation ordinaire garde les paramètres,
le déplacement du bidon/décor laisse la flaque fixe, et le passage froid
Fluide/Économe conserve la recette. Au retour Fluide, la réserve arrondie passe
de 100 à 99 % : le film est restauré par rééchantillonnage bilinéaire lorsque
sa grille change. Cette reprise n’est pas une conservation exacte du stock.
Une couronne blanche
du prototype, produite par la réactivation du proxy par la visibilité générale,
est conservée puis exclue après correction. Captures, scripts et reçus :
`artifacts/nappe-controls-2026-10-03/`, renderer non attesté et aucun hash GPU
indépendant. Ces migrations froides ne prouvent pas une conservation du gaz.

Validation complète, TypeScript, build web et React Doctor passent sur le
runtime final (`tmp_3162b3f0`, build `93707229a5ce9e61…`, source
`ef8d5fb83b430637…`). React Doctor reste à 84 et six avertissements préexistants ;
chunks >500 Ko toujours signalés. Le collecteur vérifie la recette web,
l’empreinte de sources et les sorties, sans qualifier le renderer natif.
La validation complète après mise à jour du statut, les contrôles documentaires,
notices et upstream passent aussi (`tmp_e9a329f6`) ; le manifeste vérifie
776 fichiers. Les dernières précisions de réception sont revérifiées séparément.

**E6 reste partiel.** Apparence liquide, eau/cas séparés, bord de domaine,
chapitres et reprise portable des champs restent ouverts. Le coût du draw
et des métriques demande une campagne attestée ; les cinq profils, fixtures
de décors arbitraires, physique et gate Windows/NVIDIA ne sont pas qualifiés.

## 27. E6 partiel — film brillant, résidu mat et remouillage (3 octobre 2026)

Le carburant froid reçoit une brillance liée à l’angle de vue. La rugosité
augmente lorsque le stock diminue ; le résidu sec reste sombre et mat.
L’eau peut rendre ce résidu brillant et bleuté sans recréer de carburant.
La chaleur reste locale et colorée, avec les flammes portées par le gaz.
Ce look ne simule ni écoulement, réfraction, viscosité, épaisseur ou combustion
physique. Les deux lobes de reflet sont un éclairage de studio artistique,
propre au matériau du film ; ils ne reflètent pas le bâtiment environnant.

`authored-floor-film-gloss-to-residue-v1` remplace la palette sRGB préassemblée.
Le même RGBA8 encode un état de présentation linéaire stock/chaleur/eau/
couverture, avec `premultiplied-stock-heat-wet-coverage-unorm8-v1`. La
prémultiplication garde un état cohérent lors du filtrage du bord transparent.
La déprémultiplication est bornée, avec epsilon sous le seuil alphaTest ;
la quantification demeure celle d’un look UNORM8, particulièrement près des
couvertures faibles. Aucun de ces canaux n’est réinjecté dans les champs CPU.
Le packing conserve sa cadence existante après les sous-pas, sans nouvelle
visite du modèle par sous-pas ou observation du volume GPU.

Le matériau node diélectrique utilise une rugosité de 0,08 pour le film et
0,88 pour le résidu sec. `bumpMap` r185 produit de légères normales de bord
sur la même texture ; les positions de la plaque et les collisions ne
changent pas. Le reflet utilise le contexte radiance/irradiance de
`EnvironmentNode` r185. Même plaque, draw et texture de présentation, sans
carte externe, PMREM, capture, lumière, device, texture de simulation,
dispatch ou readback ajouté. Les normales ajoutent deux lectures de texture ;
le coût du shader demande une mesure attestée. Le rollback existant par
matériaux interactifs restaure les matériaux/géométries des proxies et détruit
les ressources de présentation. Les formats scène/autosave v6, bundle v2 et
le transfert des champs en session sont inchangés.

Réception CPU : stock froid, chaleur locale sans dépense en pause, résidu,
eau sans recharge, film mince à couverture 25 %, quantification réelle des
Float32 et interpolation du bord avec une zone transparente. Packing
`amount` et `albedo` donnent le même état optique. Les champs et le RGBA de
simulation ne sont pas modifiés par ce packing. Le vrai support Three.js
couvre isolation des groupes partagés, échantillons d’émission inchangés,
réutilisation de la texture, positions fixes et destruction au rollback.
Une assertion de quantification d’eau a été corrigée : 0,5 × 1,8 × 255
s’arrondit à 230, pas 229.

Réception native macOS : prototype froid/front/résidu/remouillage en Fluide,
puis ellipse 4 × 1,8, réserve initiale 55 %, allumeur central de rayon 0,35
aux bookmarks A/B. Le reflet varie avec le point de vue. Économe a révélé un
bord crénelé amplifié par le ménisque : état prémultiplié et normales réduites
à 0,03 le corrigent. Les captures antérieures à cette correction sont gardées
comme prototypes, distinctes des captures `corrected-*`. Le parcours corrigé
Économe montre le front puis un résidu à environ 20,2 s avec 3 % de réserve
observée ; une trace d’eau en pause change son aspect et garde ces 3 %.
Cette faible réserve résiduelle ne doit pas être décrite comme une consommation
complète ou une extinction physique. Les métriques UI et captures sont
successives, sans capture atomique des champs.
Le retour Économe → Fluide conserve la trace d’eau, la caméra et les 3 %
observés à 20,26 s ; ce transfert bilinéaire n’est pas une preuve de
conservation exacte. Après repréparation, les captures corrigées Fluide
montrent l’ellipse froide aux deux angles, le front et le résidu mat vers
10,7 s avec une faible réserve de 4 %.
Au bookmark A, une comparaison froide avant/après mesure une différence
moyenne RGB de 9,88 dans la zone du film ; deux petites zones témoins sur la
dalle et le bidon donnent 0. Ce contrôle local ne prouve pas que tous les
pixels hors film ou tous les cadrages sont identiques.

Validation complète, TypeScript et build web passent sur l’arbre corrigé
(`tmp_b1387a7b`, source `0e6d438a70406e2d…`, build `e30e166b28d3955d…`).
L’avertissement de chunks >500 Ko persiste. Le build intermédiaire précédait
la correction du bord ; il n’est pas utilisé comme reçu final. Aucun composant
React n’est modifié par ce lot ; React Doctor n’est pas réexécuté. Le
collecteur vérifie séparément sources, recette web, sorties et reçus.

Captures, logs et reçus : `artifacts/nappe-liquid-look-2026-10-03/`.
Le renderer natif reste non attesté, sans hash GPU indépendant ni mesure
qualifiée de performance. E6 reste partiel : cas mouillés/séparés complets,
bord de domaine, décors arbitraires, écoulement, cinq profils et présentation
par chapitres restent ouverts. La gate Windows 11/Chrome/Edge/NVIDIA est
inchangée. Les pixels locaux ne valident ni les modèles de combustion ni
les oracles CPU de matières.

## 28. E4 partiel — palette orangée du front de nappe (3 octobre 2026)

La recette Nappe produisait une grande zone crème, jusque dans le front.
Les sondes natives sur le même état Fluide en pause retirent ce signal avec
l’intensité feu à zéro ; couper la lumière principale, le débruitage ou la
force bloom ne le retire pas. L’émission est donc le premier levier retenu.
Changer seulement le pic de couleur corps noir de 3800 à 2600 conserve un
front visible plus orangé. Ce choix artistique ne représente ni une
température du gaz, ni une correction de puissance ou de combustion.

La valeur appartient au `look` de la recette Nappe ; le constructeur respecte
ce contrôle existant plutôt que de lui imposer le défaut commun 3800.
Bois et Pièce conservent 3800. Intensité, exposition, LUT, shader, source,
température simulée et stock restent inchangés. Aucun nouveau device,
uniforme, texture, dispatch, readback ou format ; scène/autosave v6 et bundle
v2 conservés. Rollback : remettre ce contrôle à 3800 dans la recette ou dans
le look courant. Le test rouge de recette constate 3800 au lieu de 2600,
puis passe après correction ; il couvre aussi un ancien look explicite,
l’identité des autres contrôles et émetteurs, la variante préparée et sa
reprise portable.

Deux paires natives macOS comparent le même état figé à l’intérieur de chaque
profil : Fluide 40 pas/42 %, 2,75 s et réserve observée 28 % ; Économe 16 pas/
28 %, 1,82 s et réserve 60 %. Les deux profils ont des états distincts et ne
sont pas une comparaison de convergence. Dans la zone écran
`[300,690,635,860]`, les pixels chauds couleur crème passent de 60,02 à 5,93 %
en Fluide, et de 73,48 à 10,48 % en Économe. Le nombre de pixels du front
chaud reste respectivement à 84,14 et 94,96 % du témoin. Le critère artistique
rejette les deux témoins et accepte les réglages retenus ; deux petites zones
de dalle/bidon donnent une différence RGB nulle. Cela ne prouve pas que tous
les pixels du décor restent identiques. Seuils et scripts sont conservés dans
`artifacts/fire-foot-render-2026-10-03/paired-pixels.json`.

Les observations AX et PNG sont successives ; aucun hash GPU indépendant ou
renderer de production attesté n’est recueilli. La recette corrigée se
recharge à froid en Économe avec 2600 ; les comparaisons ne demandent aucune
reprise de champs entre témoins. Le premier essai de capture, déjà refroidi,
est exclu. Les contrôles qualité sont fixes pendant les paires.

La validation complète avant/après, TypeScript et le build web passent
(`tmp_a5ebf4b3`, source `5312d1c85289ecea…`, build `a3b1dc20b9a056a6…`).
L’avertissement de chunks >500 Ko persiste. Aucun fichier React ne change
dans ce lot ; React Doctor n’est pas réexécuté. Le collecteur conserve les
reçus terminaux, les essais rouges, les sondes, les paires et leurs limites.

E4 reste partiel : le front Fluide est encore trop diffus, Économe reste
granuleux, certains cœurs sont très clairs. Langues, profondeur, autres presets,
cinq profils, fonds clair/sombre et performance demandent leurs campagnes.
Les gates physiques et Windows/NVIDIA restent inchangées.

## 29. E4 partiel — laisser monter le front du film chaud (3 octobre 2026)

Le front de la nappe restait presque entièrement dans son empreinte au sol.
Les sondes sur un état Fluide en pause passent séparément à 128 pas, à une
échelle de rendu 1, à un glow 3,2 et sans débruitage. Aucune ne produit le
signal de hauteur recherché. Une sonde de warp nul ne suffit pas non plus ;
son interprétation reste limitée par l’absence d’attestation du renderer.
Les coupes XY de température et de vitesse orientent ensuite le diagnostic
vers le transport des gaz, sans readback CPU de ces champs.

Dans `advectVelocityPass`, le facteur de bord historique amortit toute la
vitesse à chaque sous-pas dans une bande de 8 % de hauteur, soit 0,64 u pour
le domaine de 8 u de la recette. La source du film est dans les 0,32 premières
unités en Fluide. Retirer complètement le facteur bas fait monter les gaz
mais produit un voile de feu qui remplit la vue : cette sonde est rejetée.
Un facteur bas moins fort donne les premières langues sans ce voile.

`hot-film-bounded-floor-sponge-v1` conserve le facteur des côtés et du haut,
et fait varier le facteur du bas de 0,35 à 1 dans sa bande. Il est mélangé
avec le facteur historique par `uFloorFilmLift`, initialisé à zéro puis
rafraîchi avant chaque submit avec le prédicat CPU existant du masque chaud.
Un film froid, arrêté, épuisé ou désactivé retrouve le facteur historique.
Le test rouge de l’encodeur constate zéro au submit du film chaud ; le test
vert couvre chaud/inactif/chaud/inactif sur le même hôte et neuf nœuds soumis
dans les quatre cas. Ce test vérifie l’activation et les dispatches, pas les
valeurs GPU de vitesse ou de température. Une première assertion de nombre
de nœuds attendait dix ; elle a été corrigée à neuf après lecture du submit.

Un uniforme scalaire est ajouté, sans texture, device, dispatch, allocation
par frame ou readback supplémentaire. Les coefficients d’émission, stock,
refroidissement, turbulence, pression, shader de rendu et pic de couleur
restent ceux de la recette. Scène/autosave v6 et bundle v2 conservés. Rollback
du graphe : imposer `uFloorFilmLift = 0` avant le submit ; le prédicat inactif
fait déjà ce retour. Il s’agit d’un réglage VFX, pas d’une condition de paroi
imperméable, d’un bilan énergétique ou d’un modèle de combustion. Lorsqu’un
film émet, l’effet concerne la bande basse du volume entier ; son interaction
avec d’autres sources simultanées reste à qualifier.

La page d’essai isolée utilise une ellipse 4 × 1,8, dose initiale 55 %, rayon
d’allumage 0,35 au centre. En Fluide, le témoin à 2,33 s et réserve 40 % donne
zéro pixel chaud au-dessus de Y écran 395 ; la sonde sans facteur bas remplit
la zone entière. Le candidat final à 2,87 s/réserve 25 % donne 953 pixels
au-dessus de cette ligne. Économe à environ 2,1 s/réserve 48 % en donne 248.
La recette par défaut, réserve complète et allumage sur un bord, reste lisible
en Fluide vers 2,5 s/réserve 57 %, avec 3 136 pixels dans cette bande haute.

Le critère artistique demande au moins 200 pixels chauds au-dessus de la
bande de pied et une surface chaude inférieure à 40 % de la zone
`[300,220,580,530]`. Le témoin échoue sur la hauteur, la suppression totale
échoue sur la surface ; les trois captures finales passent. Ces replays ont
des instants et des champs distincts : ce ne sont pas des paires à champs
identiques ni une convergence de profils. AX et PNG sont successifs, sans
hash GPU indépendant ou attestation du renderer. Le budget est fixe ; aucun
FPS de ces essais n’est présenté comme une baseline. Un premier arrêt trop
tôt en Économe est conservé et exclu.

Contrats de sous-pas et de masque, TypeScript, puis validation projet et build
sont consignés dans `artifacts/fire-shape-2026-10-03/review.json`, avec les
sondes, captures, essais rouges et reçus terminaux. Le manifeste est régénéré
pour la livraison. Aucun fichier React ne change dans ce lot.

E4 reste partiel : les langues sont encore diffuses, Économe granuleux et le
glow large. Le warp, la structure du panache, les scènes mixtes, les cinq
profils, les fonds et leur coût demandent leurs campagnes. Les coefficients
thermiques ne sont pas calibrés et la gate Windows/NVIDIA reste ouverte.

## 30. E4 partiel — réserver les pas du rayon au volume (3 octobre 2026)

La nappe de la section 29 reste diffuse en Fluide à 2,50 s et réserve 57 %.
Les probes conservent ce temps, la grille 64×64×128, la caméra et les champs.
Le warp nul donne un cœur plus large et uniforme : rejeté. Un glow 3,4
retire surtout les langues refroidies : rejeté. Le bloom est déjà désactivé
dans le look observé ; la force nulle ne constitue donc pas un essai d’un
bloom actif. Le warp et les courbes optiques sont conservés à l’identique.

Le fork historique répartit ses pas sur le segment caméra–surface arrière,
dont une partie est hors du domaine. `domain-slab-segment-v1` intersecte le
segment avec la boîte monde du domaine avant la boucle d’échantillonnage.
Il conserve son sens et le nombre de pas, protège les axes parallèles et
retourne une longueur nulle lorsque le segment manque la boîte. La direction
de longueur nulle évite une normalisation invalide. Les bornes utilisent les
uniformes existants de centre et de dimensions et suivent leur mise à jour.

La recette de construction des nœuds est exercée avec un évaluateur scalaire
sur quinze cas : entrée extérieure, segment inversé, origine intérieure,
diagonale, axe parallèle sur une face ou hors boîte, boîte avant/après le
segment, segment stationnaire, axe presque parallèle, trois axes et domaine
anisotrope translaté. Le test rouge constate le segment historique `[0,1]`
sur neuf unités vides ; le test vert passe après le clip. Cette évaluation
vérifie la recette, sans certifier la compilation ou les valeurs du GPU.
Un premier typage échoue sur deux propriétés manquantes du matériau ; leur
déclaration dans le contrat hôte corrige l’erreur.
Le premier contrôle complet échoue aussi sur un cas de test « boîte derrière »
dont le segment pointait en réalité vers la boîte ; la direction du cas est
corrigée, sans modifier la recette du graphe.

Le mode transmittance reçoit le clip ; le mode classique compile son segment
historique. Rollback ciblé : laisser les deux nœuds de bornes à `null` lors
de la construction du matériau. Aucun réglage sérialisé, appareil, texture,
dispatch, readback ou échantillon supplémentaire n’est ajouté. Trois tests
slab par fragment se placent avant la boucle ; leur coût réel n’est pas
certifié. La source, le solveur, le stock, le warp, la palette et le post-process
restent inchangés. Scène/autosave v6 et bundle v2 sont conservés.

Le navigateur natif macOS reconstruit explicitement le moteur après les
probes de source. Le changement d’atelier 3D→2D→3D capture puis restaure les
champs en `stretch`, même grille ; le reçu indique `same-grid bit-exact
RGBA16F clone`, temps 2,50 s et réserve 57 %. HMR seul n’est pas utilisé comme
preuve de reconstruction. Le reçu CPU ne remplace pas un hash GPU indépendant.

Dans la zone sans interface `[300,320,530,500]`, l’écart RGB moyen absolu
40/128 pas passe de **1,4401 à 1,0067** valeurs de code, ratio **0,6991**.
Les références à 128 pas diffèrent de **0,5663** ; leur luminance moyenne
écran est 90,209 contre 90,029. Le critère artistique fixé avant mesure
demande un ratio au plus 0,75 et un écart entre références inférieur à 4.
Ces nombres décrivent les PNG, pas un transport radiométrique, une vérité
physique ou un gain de performance. Ils n’établissent pas une convergence
inter-GPU. Le flou et le halo de champ restent visibles.

Un rapprochement caméra garde le feu visible, sans attester sa position
monde intérieure. Le passage classique→transmittance fonctionne sans erreur
console relevée. Les captures, sondes rejetées, analyse de pixels, validations
et reçus sont conservés dans `artifacts/flame-detail-2026-10-03/`. AX et PNG
sont successifs ; les captures du serveur de développement n’attestent pas
l’identité du renderer. Le build vérifié sur disque reste une preuve distincte.

Le vérificateur CLI `build-provenance:check`, destiné au build Electron de base
`./`, est appelé par erreur sur le build web de base `/` et refuse cette
différence de recette après les contrôles réussis. La vérification finale
utilise `verifyBuildManifest` avec la configuration web réellement résolue ;
aucun build desktop ni renderer de production n’est attesté par ce lot.

Validation projet avant/après, TypeScript, build, contrôles documentaires,
notices et intégrité sont exécutés pour la livraison ; le manifeste est
régénéré. Aucun fichier React ne change. E4 reste partiel : structure simulée,
fumée, grain, fonds, bois/pièce, cinq profils et coût demandent leurs campagnes.
La gate Windows/NVIDIA et les limites physiques restent inchangées.

## 31. E2/E4 partiels — choisir le transport dans Fluide (3 octobre 2026)

Le transport du feu et de la fumée était dans « Projection Fluide » de Rendu,
invisible en Création. Le sélecteur natif contrôlé **Transport** est désormais
au début de Fluide, dans les deux modes. Il propose **Stable · plus doux**
(semi-lagrangien, défaut inchangé) et **Détaillé · expérimental** (MacCormack).
Une aide associée expose le coût GPU et le risque de bruit ; Labo précise
les deux passes supplémentaires par sous-pas pour densité et température.

Le contrôle réutilise `advectionScheme` et le chemin de mutation existants.
Les choix identiques ou invalides ne créent pas de mutation. Les valeurs et
la signature DialKit de Rendu ne portent plus ce champ ; un ancien snapshot
Rendu ou le Réinit. de Projection Fluide ne peut plus annuler le choix.
Ce Réinit. conserve fidélité simulation, pression et adaptation. Aucun
shader, dispatch, readback, ressource GPU ou réglage sérialisé n’est ajouté.
Scène/autosave v6 et bundle v2 sont conservés. Le changement d’interface ne
qualifie pas le solveur MacCormack existant ni un transport conservatif.

Le test rouge appelle le vrai composant et échoue sur le contrôle absent en
Création. Le test vert exerce son handler, ses options, la restauration et
l’isolation de Rendu. Il rejoint `volume-dial-config:behavior`. Le navigateur
natif macOS confirme les deux audiences, les deux choix, le clavier natif
(menu, flèche, Entrée), le retour de panneau et Réinit. de Rendu. Les premières
touches synthétiques DOM n’ont pas changé le choix ; leurs captures sont
conservées et exclues de la preuve clavier. Un replay froid depuis le nouveau
contrôle Détaillé atteint 2,75 s et réserve 50 %, puis reste en pause.

Avant déplacement, deux replays de la recette Nappe s’arrêtent à 2,79 s/48 %
en Stable et 2,98 s/42 % en MacCormack. Ce dernier montre ici un panache plus
haut et détaillé, encore diffus et bruité. Les instants, stocks et champs
diffèrent : aucune comparaison causale à champs/temps identiques, métrique
de conservation, convergence ou baseline FPS n’en est déduite. AX et PNG
sont successifs, sans hash GPU indépendant ni identité renderer attestée.

Validation projet avant/après, TypeScript et build web passent ; le build sur
disque est vérifié avec sa recette web. React Doctor reste à 84/100 avec les
mêmes six signalements antérieurs. Captures, reçus, tests rouge/vert et limites
figurent dans `artifacts/flame-transport-2026-10-03/review.json` ; le manifeste
de livraison est régénéré. E4 reste ouvert pour fumée, forme, grain, fonds,
bois/pièce et cinq profils. La promotion de MacCormack demande des comparaisons
reproductibles et un budget mesuré ; la gate Windows/NVIDIA reste inchangée.

## 32. E8 partiel — charbon mat et fissures de braises (3 octobre 2026)

Le foyer dispose déjà d’un allumage décalé, d’une réserve finie et d’un
noircissement prescrits. À 20,27 s/réserve zéro, la surface des bûches encore
chaudes ressemble toutefois à des cylindres rouges uniformes. Le test rouge
exerce le vrai matériau de présentation et constate l’absence de modulation
spatiale de son émission. Le lot traite cette surface, sans changer la source.

`tiled-char-ember-mask-v1` génère un masque déterministe 128² RGBA8 : fissures
et variations de plaques, avec 36 sites par tuile. La génération est bornée
à 147 456 tests candidats, une fois par texture. Les 64 Kio de pixels CPU
correspondent à environ 85 Kio de texels GPU avec les mipmaps, hors overhead
du pilote. Une seule texture de rendu est partagée par les clones de bois.
La projection locale triplanaire emploie trois échantillons et fonctionne
sur le glTF guidé dépourvu d’UV. Le coût runtime réel reste à mesurer.

Le char existant fait évoluer l’albédo vers des plaques mates gris sombre,
avec fissures foncées. La chaleur existante module la lueur rouge des fissures
et son refroidissement. À froid, le matériau auteur et ses couleurs de
sommets sont conservés. La présentation ne crée aucun stock, température
physique, masse ou état de combustion. Géométrie, positions, sélection,
collisions, dose atomique et étapes de simulation restent inchangées.
Aucun volume, dispatch ou readback de simulation n’est ajouté. Le masque
n’est pas réuploadé aux sous-pas ; seule la valeur de char du matériau varie.

Les matériaux standard/physiques sont copiés, avec un facteur de char par
clone. Retrait, changement de checkpoint et teardown rétablissent les
matériaux d’origine ; le dernier binding libère aussi le masque. Les tests
exercent le raccord réel sans UV, les octets déterministes, la couverture des
fissures (11,52 % des texels au-dessus du seuil 127), le partage entre sources,
le maintien des propriétés physiques, le refroidissement et la libération
idempotente. Le shader natif reste une preuve distincte de ces tests CPU.
Rollback ciblé : reprendre la présentation uniforme enregistrée avant le lot.
Scène/autosave v6 et bundle v2 sont conservés, sans nouvel asset portable.

Le navigateur macOS reconstruit explicitement le moteur par 3D→2D→3D,
avec restauration du checkpoint bois et reçu de clone RGBA16F à même grille.
À 20,27 s/réserve zéro, le premier masque remplace la teinte uniforme par
des fissures visibles. Sa répétition trop nette est réduite par des plaques
plus variées ; une palette de charbon froid trop claire est également
écartée. Le dernier replay froid montre la chauffe vers 5,27 s/réserve 84 %
puis des braises à 20,29 s/réserve zéro. Ces replays à temps distincts ne
prouvent pas une comparaison causale du solveur. Le passage explicite en
Économe (40×40×80), puis le retour en Fluide (64×64×128), conservent 20,29 s,
la réserve zéro et les braises de surface. Cela ne certifie pas l’identité
des champs gazeux entre grilles. Le replay final à 35,33 s montre « Bois
refroidi », sans incandescence ; la scène reste en pause en mode Création.
La politique de migration visible à la fin est « Réinitialiser les champs ».

Après reset, les captures avant/après à temps zéro/réserve 100 % sont identiques
dans la zone `[315,350,575,530]` : MAE et écart maximal RGB de code nuls.
Le critère fixé avant analyse demandait MAE ≤ 0,25 et écart maximal ≤ 2.
Cela vérifie l’apparence froide dans cette fixture ; ce n’est ni une mesure
radiométrique, ni une campagne physique. AX et image sont successifs, sans
hash GPU indépendant ou identité de renderer de production attestée.

Le disque système plein empêche un premier job d’ouvrir son journal avant
l’exécution des tests. Son reçu est conservé ; les logs suivants sont écrits
sur le volume de développement disponible. Les premières vérifications
comportementales passent, puis le contrat TypeScript des matériaux/nœuds
révèle plusieurs erreurs de typage, corrigées avant la validation finale.
Les tests ciblés, contrôles projet avant/après, build web et manifeste sont
consignés dans `artifacts/wood-experience-2026-10-03/review.json`, avec les
sondes et captures natives. La validation projet avant/après, TypeScript,
build, contrôles documentaires, notices/provenance et intégrité passent.
Le build web conserve l’avertissement de taille de chunks. La console native
ne contient aucune erreur capturée. Aucun composant React ne change dans ce lot.

E8 reste partiel : silhouette du feu, fumée, lecture à petite taille, autres
profils, scènes mixtes et performance demandent leur qualification. Le motif
reste artistique et répétable ; il ne représente pas une fissuration calculée.
Pyrolyse, consommation de masse, humidité, eau, ventilation et érosion restent
les lots causaux distincts, sous leurs gates. La gate Windows/NVIDIA ne change pas.

## 33. E7 partiel — cadrer la scène, sa matière et son panache (3 octobre 2026)

La pièce froide possède un seul cadrage initial. Entrer dans le mobilier ou
observer le volume au-dessus du foyer exige une manipulation manuelle, avec
des bookmarks A/B/C personnels parfois issus d’une autre scène. Le lot expose
trois vues éditoriales dans chacun des guides existants : Ensemble, détail
(Surface/Bûches/Mobilier) et Panache. Ensemble reprend exactement la pose
initiale de la recette ; le détail rapproche sa cible, le panache réserve
de la place au-dessus de la source. Ce sont des boutons de caméra, pas des
états de lecture : aucun indicateur sélectionné ne prétend suivre une caméra
ensuite déplacée librement.

`sceneLibraryViews.ts` contient ces neuf poses CPU, sans dépendance Three,
resource GPU ni état de simulation. Le guide transmet la pose par le callback
de cadrage existant, généralisé aux seuls position/cible/FOV. Le chemin actuel
applique la caméra orbitale et sort du vol libre. Il ne charge pas la scène,
ne lance pas le feu, ne seek pas le temps et ne réécrit pas les bookmarks.
Les boutons sont masqués sans callback et désactivés pendant une opération
de scène, avec une garde aussi dans leur handler. Aucun format n’évolue :
scène/autosave v6, bundle v2 et transfert de caméra de session conservés.
Rollback : retirer la rangée et son module de poses ; les vues personnelles
et la navigation caméra existantes restent utilisables.

Les tests exercent le vrai composant React et ses handlers pour les trois
recettes : callback caméra, pose Ensemble d’origine, valeurs finies, garde
busy, callback absent et absence de mutation des sources/scène/temps. Les
tests de scènes glTF, assets immuables, stock bois et bundles restent inclus.
La validation projet préalable passe. React Doctor reste à 84/100 avec les
mêmes six diagnostics préexistants, sans régression dans ce lot.

La revue native macOS observe les trois cadrages froids de chaque recette,
sans démarrer leur allumage. Sur la pièce en pause à 6,43 s, les trois vues
changent effectivement l’image sans avancer l’horloge ni changer la phase.
La première pose Panache plaçait la source trop bas, derrière la palette
d’outils ; les vues finales gardent la source au-dessus de celle-ci.
Entrée active le cadrage avec un focus visible. À une largeur de 560 px,
les trois boutons du bois restent dans une rangée de 215 px ; la géométrie
DOM donne clientWidth = scrollWidth = 545 px, sans débordement horizontal.
La taille temporaire du navigateur est ensuite rétablie. Ce contrôle local
ne qualifie pas l’ensemble de l’atelier mobile ni tous les agrandissements.
La pièce froide conserve le cadrage Mobilier pendant le passage Économe ;
Panache est ensuite repris en Fluide. Le retour de grille montre aussi les
trois boutons désactivés pendant la reconstruction. Le replay final à 6,39 s
permet de cadrer Panache, Mobilier et Ensemble, puis d’entrer en Présentation
et d’en sortir par Échap sans avancer le temps. La bibliothèque se remonte
ouverte au retour ; elle est repliée pour rendre le guide visible. Ce détail
de continuité et les tooltips du bouton de sortie restent à revoir séparément.

Captures, diagnostics, résultats projet/build/provenance et manifeste sont
consignés dans `artifacts/scene-views-2026-10-03/review.json`.
La validation projet après modification, TypeScript, build web, contrôles
docs/notices/provenance et intégrité passent ; l’avertissement de taille de
chunks reste présent. Aucune erreur de console native n’est capturée.
AX et images
restent successifs, sans identité de renderer de production ni hash GPU
indépendant. Les poses sont prévues pour les recettes d’origine ; elles ne
recalculent pas le cadrage après transformation libre du décor. Les presets
Panache réservent un espace visuel, sans garantir l’étendue d’un panache futur.
La pièce reste un décor ouvert sans plafond, avec sources de mobilier et
collisions désactivées : ni fumée confinée ni ventilation ou feu de bâtiment
physiques ne sont qualifiés. Forme diffuse et fond trop crème restent visibles.
Chapitres, comparaison A/B, reprise portable, réception des exports et autres
profils demandent encore leurs lots E7/E11/EQ. La gate Windows/NVIDIA reste active.

## 34. Pièce VFX en coupe et enveloppe statique — 3 octobre 2026

La recette Pièce utilise maintenant `piece-v2.gltf`, avec 216 triangles et
18 primitives. Le plafond et les trois parties de façade sont masqués par
leur alpha glTF, mais restent des triangles ordinaires du catalogue collision.
Porte et fenêtre sont ouvertes dans la géométrie. Les sept primitives de
mobilier restent les seules sources d’émission ; sol et architecture ne brûlent
pas. La coupe est une convention de présentation fixe, sans commande animée
d’ouverture, sans multisolides mobiles et sans revoxelisation par frame.
La préparation demande explicitement 2048 points surfaciques, bornés par le
profil actif (1024 maximum sur Économe), plutôt que d’hériter des 512 points
par défaut d’un précédent profil ; le budget partagé reste inchangé.

La préparation choisit les collisions statiques sur tous les meshes,
SDF partagée, remplissage fermé, coque/fermeture/filtre à zéro et stabilisation
clamp à 10 %. Elle rétablit aussi les paramètres de frontière de sa fixture
plutôt que d’hériter d’un précédent diagnostic. La restauration explicite
attend la reconstruction existante avant de publier une scène prête à allumer ;
annulation ou champ non prêt propagent une erreur. Les champs dirty/building/error
restent désactivés dans le solveur. Aucun nouveau kernel, dispatch de simulation
ou readback automatique n’est ajouté. Le rollback désactive les collisions ou
retrouve le document précédent par Annuler, avec réinitialisation des champs.
Un compteur CPU de restauration empêche les sous-pas pendant l’opération,
même si le transport est relancé, et est libéré dans un `finally` ; le temps
d’attente ne devient pas du rattrapage simulé au retour.

Masquer puis montrer les objets rétablit désormais l’alpha, la transparence
et l’écriture de profondeur d’origine, au lieu de rendre opaques les matériaux
importés à alpha nul. La référence est CPU, dans un WeakMap, sans prolonger leur
durée de vie. Les copies de présentation du bois héritent de cette référence,
y compris si elles sont créées pendant un masquage. L’extraction collision reste
identique avant/après les changements d’affichage.
Le picking traverse les surfaces dont l’alpha d’auteur est nul, avec le bon
index de matériau du hit ; le proxy de flamme au sol reste pickable. Le test
réel de raycast sur le mobilier sous le plafond a d’abord échoué, puis passe
après correction. Masquer temporairement un matériau et importer un matériau
transparent sont distingués ; la collision conserve toutes ces surfaces.

Le fichier `piece-v1.gltf` conserve son SHA-256
`3c50133eeaa7177469a081ea7750460e06c1d1a0a6b99b93fe5cd9b46464c2bb`.
Les anciens IDs d’émetteur/primitives et leurs bundles restent lisibles ; leur
guide indique toujours l’ancien décor ouvert sans plafond. Repréparer charge
un nouvel asset v2 au lieu de remplacer les octets de l’ancien asset. Les décors
Nappe et Bois restent identiques. Aucun champ logique ni format de conteneur
n’est ajouté : scène/autosave v6, bundle v2, lecteurs existants conservés.

La première observation chaude avait un foyer trop atténué par le mobilier
voxelisé. Le décalage prescrit des points source passe de 0,12 à 0,32 unité,
puis densité/température/débit de recette de 5/10/0,95 à 12/12/1,8. Ces contrôles
sont artistiques ; ils ne représentent pas un débit calorifique ou une matière
calculée. Une probe CPU de 2048 points avec le seed du moteur, interpolant
le champ alpha sans jitter, observe une fraction fluide moyenne de 0,419 à
0,621 en Fluide. Ce résultat décrit le placement des points, sans certifier
leur injection TSL, le transport GPU ou une conservation physique.

Les tests utilisent le vrai loader, la normalisation, le clamp de domaine et
l’extraction du moteur. Intérieur fluide, plafond/façade/parois solides et
porte/fenêtre ouvertes passent les probes sur trois grilles :

| Profil | Grille collision | Tests candidats | Voxels solides |
| --- | --- | ---: | ---: |
| Économe | 24×24×48 | 7 488 | 1 692 |
| Fluide | 40×40×80 | 26 268 | 7 610 |
| Équilibré | 48×48×96 | 25 584 | 8 899 |

Le plafond de fixture est 250 000 tests candidats et 512 triangles ; les
assets restent sous 256 Ko. Un cas dont les ouvertures sont bouchées montre
que le flood-fill fermé remplit alors la pièce comme un solide : fermer une
porte ne peut pas être proposé sur cette fixture sans changer et qualifier
la politique de remplissage. Les changements de géométrie ou de domaine
nécessitent leur reconstruction et de nouveaux probes. Les parois fines,
les contacts du sol avec la frontière et le risque de fuite restent approximatifs.

Dans le navigateur natif macOS, le v1 conservé reçoit son ancien guide, le v2
arrive froid à 0 s avec champ prêt, puis le foyer est observé à 6,37 et 12,65 s
en Fluide. Les cadrages gardent l’horloge en pause. Économe est reconstruit froid,
puis observé chaud à 6,15 s ; ces états distincts ne sont pas une comparaison
quantitative entre grilles. La qualité détaillée de la flamme reste à travailler,
notamment la forme diffuse en Fluide et le grain Économe.

Le masquage/retour des objets est observé nativement à 0 s : la pièce revient
en coupe et le champ reste prêt avec 7 610 voxels solides. Le clic Allumer
sur l’assise traverse le plafond masqué et affiche « Source VFX entière :
Assise », sans avancer le temps en pause. Repréparer revient à 0 s, prêt,
avec les 2 048 points prescrits. La dernière vue Ensemble est figée à
11,21 s en Émission active ; elle est conservée dans `room-v2-final-paused.jpg`.

Une action native « Mesurer + 1 rebuild » à 12,65 s déclenche le diagnostic
GPU existant, avec les seuls readbacks ponctuels de cette opération. Le panneau
relève **2,107 % d’échantillons pénétrants**, **0,5739 % de fumée dans la fraction
solide** et une **divergence d’interface L∞ de 15,74**. Aucune de ces valeurs
n’est transformée en PASS physique. Les flux sont des estimations de frontière
voxelisée, sans flux cut-cell conservatif. Le téléchargement du JSON demandé
dans ce même panneau n’a pas pu être reçu par l’outil navigateur ; AX et capture
du résultat sont conservés, sans prétendre disposer du rapport JSON brut.

Les preuves locales et reçus Portly sont dans
`artifacts/room-confinement-2026-10-03/`. La première validation complète a
échoué sur un import sans extension `.ts` du nouveau helper dans la présentation
bois, corrigé avant la reprise. Une deuxième reprise a détecté le
plafond interceptant le raycast du mobilier, également corrigé avant le PASS.
`validate:project`, TypeScript strict, build web, contrats/oracles de mouvement rigide et
intégrité de 786 fichiers passent après la correction du budget source.
React Doctor reste à 84/100 avec les six diagnostics précédents : la ligne
de l’avertissement de boucle asynchrone se déplace sans nouveau diagnostic.
Les résultats terminaux, build et hashes des captures sont consignés dans
`review.json`. Aucun message console de niveau error n’est recueilli sur
l’onglet de vérification. Les images/AX sont successifs ;
identité indépendante des champs GPU, attestation du renderer de production,
matrice de performance et campagne Windows/NVIDIA ne sont pas collectées.

E11 reste **partiel**. La suite doit qualifier une couche de fumée sous plafond
et les sorties par les ouvertures sur des champs explicitement capturés,
comparer les résolutions, tester une cloison mince et une ouverture obstruée,
puis revoir les coupes/cadrages pour des architectures plus grandes. Ventilation
avec oxygène, propagation thermique, consommation de mobilier et bâtiment en feu
restent des lots physiques distincts, après leurs gates. L’enveloppe statique
livrée ici ne certifie ni étanchéité ni prédiction d’incendie. La gate
`0.6.6-browser-scripted-rigid-motion-campaign-validation` reste ouverte.
