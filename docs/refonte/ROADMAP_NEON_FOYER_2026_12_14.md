# Flame Lab · Le feu de bois interactif

> **Plan archivé.** L’ordre de travail est désormais dans la [feuille de route unique](ROADMAP.md). Ce document reste la référence pour le détail des lots.

Feuille de route pour Neon · 14 décembre 2026, complétée le 15 décembre · proposition F00–F01 puis C169–C177, avec une étude indépendante P01–P04 · base Flame Lab `f7f49292` sur `refonte/p0-socle`.

**Résultat à viser.** Une personne découvre le foyer sans tutoriel, vise le bout d’une bûche, y verse un peu d’eau puis tourne autour du feu. Elle peut encore montrer où l’eau est tombée. L’autre extrémité brûle toujours. Une seconde personne regardant la scène sans interface comprend le geste qui vient d’avoir lieu.

**Compléments du 15 décembre.** Le plan initial traitait bien la visée et la trace de l’eau, moins bien deux reproches de l’utilisateur : la sensation d’un objet qui brûle et des effets peu impressionnants. S’ajoutent une remise en état (F00), un essai court de papier qui brûle (F01), l’allumage et l’alimentation du feu (C176), le feu au repos et le temps (C177), et un [jugement de l’image](#jugement) par l’utilisateur à chaque lot visible. L’ordre change : l’interface complète passe après les gestes.

**Décision proposée.** Garder Flame Lab et Particles autonomes. Finir d’abord cette séquence dans Flame Lab. Tester ensuite si une gerbe de braises créée dans Particles améliore réellement la scène et fait gagner du temps de création. Le premier échange sera un fichier de paramètres minuscule. Un seul moteur anime chaque image.

[Brief de départ](#depart) · [Diagnostic](#diagnostic) · [Lots](#lots) · [Recette de validation](#validation) · [Particles](#particles) · [Livraison](#livraison)

<a id="depart"></a>
## 1. Mandat de Neon

### Brief à donner pour le premier tour

> Travaille dans Flame Lab sur F00 puis F01. Lis les consignes du dépôt et cette feuille. Remets d’abord la validation au vert et rejoue les six recettes. Réunis ensuite avec l’utilisateur les trois vidéos de référence. Construis l’essai du papier qui brûle derrière un paramètre de développement, sans toucher aux documents ni aux recettes existantes. Montre une séquence à côté de la référence, puis arrête-toi et demande le verdict. Ne commence ni C170 ni C171 avant cette réponse. Ne modifie ni Particles ni le site publié. Donne les chemins des preuves et les limites des vérifications. Si le départ a changé, consigne le nouveau commit et les écarts avant de reprendre les numéros de lot.

Le document est un plan de travail. Aucune case ci-dessous ne certifie une réalisation. Chaque sous-lot doit pouvoir être relu, testé et annulé séparément. Les estimations indiquent des jours de travail technique, hors attente de matériel ou d’avis artistique. Les réviser après le premier essai de visée et après la première bûche combustible.

| Jalon | Dépendances | Charge indicative | Démonstration attendue |
|---|---|---:|---|
| F00 · Remise en état | État actuel | À chiffrer | Validation au vert, six recettes rejouées sous la version de Three.js en place |
| F01 · Papier qui brûle | F00, références choisies | Deux itérations jugées au plus | Une feuille jetée au feu brunit par taches, s’embrase et laisse une feuille de cendre froissée |
| C169 · Cadrage et commandes | C169.0 et nettoyage après F01, le reste après C172 | 3–5 j | Choisir l’eau en un geste, conserver le cadrage |
| C170 · Contact 3D | Verdict F01, témoin C169.0 | 3–5 j | Même point pour le viseur, le jet et l’impact |
| C171 · Bois et humidité | C170, C52, C55 | 6–10 j | Deux extrémités d’une même bûche réagissent différemment |
| C172 · Conséquences perceptibles | C171 | 4–7 j | Eau, souffle, lumière et son lisibles ensemble et séparément |
| C173 · Mise en scène et publication candidate | C169 à C172 | 3–5 j | Une scène complète, stable, rejouable et exportable |
| C174 · Déplacement en pause | C170, C171 et document v2 | 4–7 j | Poser la bûche ailleurs, annuler, rouvrir |
| C175 · Extension aux autres cibles | C173, contrat des gestes stabilisé | À chiffrer par cible | Bougie, Brasier et bureau natif évalués séparément |
| C176 · Allumer et nourrir | C171, F01 | À chiffrer après F01 | Partir d’un foyer froid, allumer, ajouter du bois, raviver |
| C177 · Feu au repos et maîtrise du temps | C172, F00.3 | À chiffrer après C172 | Regarder le feu plusieurs minutes sans rien toucher |
| C178 · Fumée sculptée | Aucune (rendu seul) | Livré le 20 décembre | La fumée a un volume, un liseré froid et des bords effilochés ; le feu reste le sujet |
| C179 · Fumée qui vieillit | Verdict C178 | À chiffrer | Dense à la source, filandreuse plus haut, sans bord de boîte |
| C180 · Planches pour moteurs de jeu | C79 | À chiffrer | Une planche de feu fluide dans Unreal avec moitié moins d’images |
| P01–P03 · Essai Particles facultatif | C172 et source Particles reproductible | 2–4 j maximum | Gerbe importée puis jouée hors ligne dans Flame Lab |

**Ordre d’exécution.** F00 → F01 → verdict de l’utilisateur → C169.0 et nettoyage léger → C170 → C171 → C172 → C169 complet → C173. C176 vient après C171, C177 après C172 ; les deux peuvent précéder C173 si le verdict les favorise. C178 ne touche que le rendu et peut s’intercaler ; C179 attend son verdict. C174, C175 et P01–P04 attendent le verdict sur le bois. Les numéros désignent les lots, pas leur ordre.

**Nettoyage léger.** Avant C170, se limiter à replier l’inspecteur à la sélection d’un outil, retirer les textes permanents et stabiliser le cadre (C169.4). Dessiner l’interface complète autour de gestes qui ont fait leurs preuves.

**Ordre de grandeur.** Les charges de C169 à C175 sont celles du plan initial : 19 à 32 jours pour C169 à C173 en série. F00, F01, C176 et C177 s’y ajoutent et ne sont pas chiffrés ici. Si le temps manque, garder une seule ambiance et couper d’abord les variantes de décor, les accessoires et les ports. Conserver la visée, la trace, le jugement de l’image et les contrôles de régression.

### Trois décisions de périmètre

1. **Commencer par le studio web sous TSL**, celui de l’artefact que l’utilisateur vient de commenter. Les réglages de la scène, le banc et le paquet Electron existent. Le studio natif NSH a son propre écran et ses propres commandes. Confirmer le geste sur le web avant de reproduire la présentation native.
2. **Conserver le Bois historique comme témoin.** Proposer une expérience « Foyer » activable en développement, par exemple `?foyer=on`, désactivée initialement, hors document, autosauvegarde et partage. Au début, aucune réinterprétation d’un document existant. Avant de rendre l’expérience partageable, prendre la décision de format en C173.3.
3. **Privilégier la transformation visible.** L’érosion complète, la chute libre d’objets en feu, le tissu et les corps mous attendent des essais séparés. Tous les états sont visuels. L’interface ne promet aucune mesure physique.

<a id="diagnostic"></a>
## 2. Pourquoi commencer ici

| Constat sur la base de départ | Cause ou trace à vérifier | Conséquence pratique |
|---|---|---|
| À 1 440 × 900, le tas occupe environ 315 px de largeur. La colonne de gauche montre onze entrées et des libellés de 10 px. | [ToolDock](../../src/app/ToolDock.tsx), [styles](../../src/app/styles.css), [barre de lecture](../../src/app/ActionBar.tsx) | Les commandes attirent davantage le regard que le contact entre les bûches. |
| Ouvrir Effets déplace quatre choix. Sélectionner l’eau peut laisser ce menu visible et ouvrir l’inspecteur. | [AppShell](../../src/app/AppShell.tsx), [réglages](../../src/app/SimpleSettings.tsx) | Une action simple peut laisser deux panneaux ouverts. |
| Un avis de mouillage peut déplacer le foyer. | [useStudioFraming](../../src/app/useStudioFraming.ts) observe la hauteur de la zone inférieure. | L’apparition d’un texte risque de changer la cible sous un pointeur immobile. |
| La vapeur peut apparaître derrière le bois visé. | [useToolInput](../../src/app/useToolInput.ts) appelle [pickWorld](../../src/core/FlameCore.ts). Il existe des cas particuliers pour la palette et la nappe. L’ordinaire vise un plan vertical puis borne le point. | Sur Bois, le contact avec la surface visible doit être calculé explicitement. |
| L’arrosoir rivalise avec le foyer en taille. | [waterSpray](../../src/core/render/waterSpray.ts) dimensionne le groupe avec la hauteur du domaine et place le bec à environ 31 % de cette hauteur au-dessus de la cible. | Distinguer taille de l’accessoire, portée, rayon mouillé et position du contact. |
| La bûche ne donne guère à voir son histoire. | [Bois](../../src/core/presets.ts) associe modèle C55 et brosse par bûche. [WetFuel](../../src/core/sim/emitters.ts) réduit la source entière hors nappe. Le Brasier possède sa grille locale 16 × 16. | Une texture humide indépendante de l’émission donnerait deux récits contradictoires. |
| La Cabane possède déjà du bois consommable. | [solidFuel](../../src/core/sim/solidFuel.ts), [FlameCore](../../src/core/FlameCore.ts), [bûche C55](../../src/core/props/buche.ts). Le chemin combustible de `buildProps` omet actuellement le modèle décoré. | Cocher seulement `combustible` risque de transformer la bûche en capsule et de cumuler deux apports de combustible. |

Les dimensions d’écran décrivent l’essai du studio local. Les autres vues, le tactile réel et le site public demandent leurs propres preuves. Les objectifs chiffrés qui suivent sont proposés pour le prototype.

### Réutiliser les acquis

- [C156](journal/C156.md) a déjà livré les translations v2. C174 reprend la partie manipulation de C156b. [C166](journal/C166.md) protège les lectures et enveloppes. Garder ces protections.
- [C167](journal/C167.md) reste une option de détail. [C168](journal/C168.md) est le défaut Équilibré. Mesurer le nouveau travail à profil constant et sans activer implicitement le flowmap.
- La [feuille du 2 décembre](FEUILLE_DE_ROUTE_TOUT_2026_12_02.md) reste la référence pour les autres chantiers natifs. C171 explore la partie bois de C154 et C172 une partie de C155/C160. Ils ne clôturent ni la cire, ni les combustibles liquides, ni les lots natifs entiers.
- Le code [NSH](../../crates/flame-shell-nsh/Cargo.toml) et [son interface](../../ui/App.tsx) existent. Distinguer le cœur Rust natif, le port wasm gelé, Electron et la page Planar2D indépendante.

<a id="lots"></a>
## 3. Les lots à exécuter

<a id="jugement"></a>
### Le jugement de l’image

La plupart des lots visuels récents sont consignés « look non jugé ». Une image peut passer tous les tests et rester fade. Pour tout lot qui change l’image :

1. Comparer aux vidéos de vrais feux choisies avec l’utilisateur le 15 décembre. Elles servent de référence locale et ne sont ni redistribuées ni intégrées au produit. La licence Mixkit de chaque clip n’a pas été relue sur sa page.
   - Papier : [lettre sur un feu de camp](https://mixkit.co/free-stock-video/burning-a-letter-on-a-campfire-34621/), complétée par un [bord de feuille en gros plan](https://mixkit.co/free-stock-video/burning-white-paper-15362/).
   - Bûches : [écorce craquelée et cendre](https://mixkit.co/free-stock-video/campfire-with-a-log-almost-in-ashes-12541/), [lit de braises](https://mixkit.co/free-stock-video/log-fire-burning-hot-27472/).
   - Eau : [filet d’eau et vapeur](https://www.storyblocks.com/video/stock/pouring-water-on-campfire-s7w-iasynjpbsdbtj), payant sans filigrane et de plein jour. Une prise personnelle de nuit serait meilleure.
2. Présenter une séquence de 8 à 12 secondes à côté de la référence, au même cadrage, sans interface.
3. Demander un verdict : conserver, revoir ou retirer. Le consigner mot pour mot dans le journal. Sans réponse, écrire « non jugé » et ne pas ouvrir le lot visuel suivant.

Les tests établissent que rien n’est cassé. Seul l’utilisateur décide que c’est beau. Une description de l’image par un agent ne remplace pas ce verdict.

### F00 · Remettre la base en état

**F00.1 — Clippy.** Fait : les découpages à taille constante passent par `as_chunks`, sans changer les calculs ni masquer la règle. La version de Rust n’est pas fixée, les scripts continuent d’appeler `cargo +stable` ; une future règle de Clippy pourra donc de nouveau bloquer la validation, et se corrigera de la même façon.

**F00.2 — Recettes.** Fait. Le rejeu a échoué sur Bois et Torche à cause de Three.js r188 ; le [journal F00](journal/F00.md) établit la cause et justifie les deux nouvelles références.

**F00.3 — Longues sessions.** Déjà réglé pour le foyer : le commit `7892d1fa` (2 décembre) replie la phase du bruit sur sa période, en double précision sur CPU, pour Bois et Torche dans tous les profils et pour le Brasier M lu dans les treillis, donc en Équilibré depuis [C168](journal/C168.md). Le test à huit heures existe pour la Torche. Les autres recettes gardent la coordonnée non repliée : premier seuil vers 1 h 20 pour Chalumeau, plus de quatre heures ailleurs, selon le calcul du [journal F00](journal/F00.md). Rien de tout cela ne bloque C177 sur Bois.

**Sortie.** `validate:project` à 0 et un résultat C37 consigné. Aucun changement visible volontaire.

### F01 · Une feuille de papier jetée au feu

**But.** Savoir vite si voir un objet brûler donne envie de recommencer. Une bûche évolue lentement, une feuille se transforme en quelques secondes. L’essai est jetable : il peut tricher sur la physique, pas sur la lecture de l’image.

**F01.1 — Les taches, l’embrasement, la cendre.** La [lettre jetée au feu](https://mixkit.co/free-stock-video/burning-a-letter-on-a-campfire-34621/) retenue avec l’utilisateur fixe le déroulé : la feuille brunit d’abord par taches là où la chaleur monte, les flammes l’enveloppent en deux à trois secondes, puis il reste une feuille de cendre grise, froissée mais entière. Porter cet état dans une petite grille 2D sur la feuille, par exemple 64 × 64, indépendante de la grille 3D : sec, bruni, en flammes avec liseré incandescent, noir, cendre. Calculer cette grille sur CPU avec une graine fixe : elle pilote alors la flamme et la cendre sans lecture GPU vers CPU. Envoyer au matériau une texture compacte, seulement lorsqu’elle change.

**F01.2 — Le geste.** Un seul bouton, « Jeter une feuille ». La chute suit une trajectoire préparée vers un point de repos choisi sur Bois, sans collision calculée. La visée libre attend C170.

**F01.3 — La matière.** La feuille se recroqueville par déformation préparée du maillage. La flamme naît sur la feuille, quelques fragments noirs s’envolent avec le gaz, quelques trous apparaissent, et la feuille de cendre reste posée sur les bûches avant de s’affaisser. Le tissu simulé reste hors périmètre.

**F01.4 — Contre-épreuves.** Une feuille loin de la chaleur ne brûle pas. Une feuille consommée n’émet plus rien. Pause, ralenti, remise à zéro et changement de recette en cours de combustion ne laissent ni flamme orpheline ni ressource vivante. Trois feuilles au plus en même temps. Coût mesuré contre la même scène sans feuille.

**F01.5 — Verdict.** Montrer la séquence à côté de la référence. Deux itérations au plus.

| Verdict | Suite |
|---|---|
| Conserver | Étendre à la pomme de pin et au petit bois en C176, reprendre le liseré et la cendre dans C171 |
| Revoir | Une seconde itération ciblée sur le défaut nommé par l’utilisateur |
| Retirer | Supprimer le code d’essai, consigner la raison et rediscuter la direction avant C170 et C171 |

**Repli.** Paramètre de développement éteint par défaut, hors document, partage et sauvegarde automatique.

### C169 · Gagner de la place sans perdre de fonctions

**C169.0 — Figer le départ.** À profil Équilibré et horloge contrôlée, sauvegarder les réglages, la taille CSS et physique du canvas, le DPR, la caméra, l’instant et les entrées. Prendre Bois sec de face et de trois quarts, menu Effets, eau sélectionnée, appui, relâchement à +1 s et +5 s. Consigner le mouvement de trois repères du bois pendant l’ouverture de l’inspecteur. Rejouer sur Brasier et Bougie pour identifier les exceptions. Répertoire suggéré `artifacts/refonte/C169/depart/`. Un rapport sans la série d’entrées ne suffit pas pour reproduire une anomalie.

**C169.1 — Comparer trois directions.** Utiliser les mêmes bûches, le même profil, le même état du feu. Conserver un jeu de maquettes réalisables avec l’image actuelle et signaler toute illustration d’intention. Pour chaque piste, montrer repos, visée et réglages ouverts. Dimensions minimales à comparer, 1 440 × 900 et 390 × 844.

| Direction | Composition, gestes et bénéfice recherché | Risque à tester |
|---|---|---|
| A · Foyer | Cadrage bas, sol minéral visible, gestes en bas au centre, galerie dans le titre. L’œil suit le bois, les flammes et la fumée. | Le doigt ou la barre masque le premier plan. |
| B · Établi | Vue de trois quarts, surface de travail, mince palette latérale avec verbes lisibles, tiroir pour les propriétés de l’objet choisi. | L’édition reprend trop de place sur petit écran. |
| C · Plein cadre | Une poignée de scène et une commande de lecture. Sélection sur l’objet, choix à proximité, équivalent fixe au clavier et au toucher. | L’utilisateur ignore ce qu’il peut faire ou cache la cible en ouvrant les actions. |

Privilégier A pour la première démo. Comparer temps jusqu’au premier geste réussi, erreurs de cible et place laissée au feu. Ne retenir un menu contextuel que si les nouveaux utilisateurs le découvrent sans explication. Une direction retenue doit aussi montrer le cas d’un outil indisponible.

**C169.2 — Inventorier et simplifier.** Dans [ToolDock](../../src/app/ToolDock.tsx), [PresetBar](../../src/app/PresetBar.tsx), [AppShell](../../src/app/AppShell.tsx) et [ActionBar](../../src/app/ActionBar.tsx), dresser la table des identifiants, raccourcis, commandes de menu et équivalents clavier avant de retirer une entrée visible.

| Zone | Visible au repos | Au second niveau |
|---|---|---|
| En haut à gauche | Vignette et nom de scène | Galerie, recherche, scènes récentes, navigation vers la 2D indépendante |
| En haut à droite | Son, réglages, export | Ambiance, vent global, qualité, fichiers et accès Expert |
| Au centre en bas | Tourner, Souffler, Arroser, Expériences | Étincelle si elle produit une réaction, palette si compatible, outils spécialisés, Pyro, Sorts, Atelier |
| Lecture | Un bouton lecture/pause, recommencer, masquer les commandes | Vitesse, pas à pas, historique d’édition, spectacle et autres commandes existantes |
| Expert | Aucun compteur permanent | FPS, vues des champs, grille, domaine, profil et diagnostic |

Distinguer « Tourner la vue » de « Déplacer une bûche ». Le premier contrôle la caméra. Le second arrive en C174. Afficher « Chauffer » seulement avec une action locale qui fonctionne sur Bois. Garder les recettes à la première personne, les jauges, les raccourcis et les outils restaurés par document. Une sélection avancée doit rester identifiable et désactivable depuis la barre.

**C169.3 — Rendre les états explicites.** Une seule surface secondaire ouverte. Choisir un geste ferme le menu, conserve le focus utilisable et laisse l’inspecteur fermé. Un second contrôle volontaire ouvre ses options. Échap ferme d’abord le panneau, puis revient à la navigation. Remplacer les messages permanents par une courte indication à la première utilisation, une annonce accessible et un retour de scène. Garder visibles les erreurs récupérables. Aucun message de succès ne déplace la caméra.

**C169.4 — Stabiliser le cadre.** Calculer le cadrage d’entrée du foyer depuis son enveloppe et la zone disponible. Viser 42–55 % de largeur du cadre sur bureau et 70–88 % sur mobile, à confirmer sans couper les flammes. Ne pas réécrire une caméra sauvegardée. Réserver un espace constant pour la barre. Sortir les avis temporaires de la mesure de [useStudioFraming](../../src/app/useStudioFraming.ts). À caméra fixe, déplacement d’un point projeté ≤ 1 px CSS à l’apparition d’un avis. Après rotation de l’écran, conserver le point d’intérêt.

**Sortie.** Un geste depuis le repos suffit pour choisir l’eau. Les fonctions existantes ont chacune un chemin testé. À 320 px de largeur et à zoom 200 %, aucune commande essentielle inaccessible. Viser des cibles tactiles de 44 px, des libellés de 14 px sur bureau et une sélection reconnaissable sans la couleur. Repli par restauration de la composition précédente sans modifier le document.

### C170 · L’eau tombe là où l’on vise

**C170.1 — Un résultat de visée commun.** Introduire un calcul CPU testable pour les surfaces de Bois. Étendre [FlameEngine](../../src/core/engine/FlameEngine.ts) avec une capacité optionnelle. Conserver la signature historique de `pickWorld` pour les recettes non migrées. Un résultat contient l’identité stable de l’objet, le point monde, le point local, la normale monde, la distance positive et la révision de la scène. Ne conserver ni mesh ni texture dans React.

1. Passer des coordonnées du pointeur au rectangle réel du canvas, puis au rayon caméra, en tenant compte du décalage de projection.
2. Éliminer les candidats hors rayon par leurs volumes simples. Sur les trois bûches, tester la géométrie visible C55 et retenir la surface valide la plus proche. Transformer les normales par la matrice adaptée aux échelles non uniformes.
3. Distinguer surface qui reçoit l’eau, obstacle qui la bloque et espace vide. Respecter les cas de la palette et du lit du Brasier. Garder une visée volumique pour le souffle dans l’air. Une absence de contact ne doit jamais mouiller la limite de la grille par rabattement.
4. Si la scène est reconstruite, invalider l’ancien résultat. En cas d’érosion future, exiger un masque de contact cohérent ou limiter l’interaction aux géométries intactes. Éviter toute lecture GPU par image.

**C170.2 — Prévisualiser.** Dessiner une empreinte sobre au contact, orientée par la normale et cachée par les objets qui passent devant. Déduire son rayon de la brosse effective, y compris au changement de profil. Commencer par un petit repère et un contour tangent découpé au relief. Signaler une cible impossible par la forme. Au tactile, prévisualiser pendant la prise de contact, permettre le glissement et annuler au second doigt avant déclenchement. Au clavier, les flèches et Espace utilisent le même rayon.

**C170.3 — Refaire le trajet.** Prototyper deux options A/B, bec seul entrant par un bord et jet seul. Découpler le gabarit du récipient de la hauteur du domaine. Le départ doit rester visible sans recouvrir le point cible. Échantillonner une trajectoire courte et bornée, la tronquer au premier contact bloquant, aligner la prévisualisation et la dose avec cet impact réel. Si le trajet est obstrué, déplacer le bec proposé ou indiquer le blocage. Retirer les gouttes situées après la collision. Interrompre proprement sur relâchement, sortie de fenêtre, perte de capture ou changement de recette.

**C170.4 — Contre-épreuves.** Viser deux bûches superposées, le bord d’une coupe, une surface rasante, un trou, une zone hors domaine et une bûche v2 déplacée. Refaire le trajet après zoom, panoramique et rotation. Démontrer que le test échoue si le plan central remplace le contact. Cible proposée de reprojection du point géométrique ≤ 2 px CSS sur la série fixe, hors dispersion des gouttes. Séparer cette vérification de celle du volume de simulation, moins précis.

**Sortie.** Le point choisi est le même avant appui et pendant l’impact, sauf déplacement du pointeur, de la caméra ou de l’objet. Le jet ne traverse jamais la bûche avant pour toucher celle de derrière. Repli indépendant vers l’ancien geste complet, viseur inclus.

### C171 · Faire brûler la bûche que l’on voit

**C171.0 — Prouver la résolution disponible.** Afficher en diagnostic la section d’une bûche, les cellules solides actives, les deux couches lues par le matériau et les points d’impact. Mesurer combien de cellules couvrent le diamètre et la longueur selon le profil. Ne pas augmenter d’emblée la grille générale. Si les deux extrémités ou deux bûches voisines se confondent, choisir un champ local par bûche avant d’étendre le modèle.

**C171.1 — Une bûche témoin.** Construire une variante de développement avec une seule pièce, d’abord froide, sur un support statique. Employer le stock de [solidFuel](../../src/core/sim/solidFuel.ts) et une source d’amorçage visuelle de durée bornée. Comparer à l’entrée historique. Une fois l’amorce retirée, chaque émission doit être justifiée par une cellule active. Tester le froid, l’épuisement et l’absence d’amorce. Supprimer la double alimentation et vérifier les consommateurs des anciennes brosses, notamment lumière, naissance des braises, mouillage et indicateur d’activité.

**C171.2 — Conserver le modèle C55.** Séparer création du mesh et choix du matériau dans `buildProps` et `createPropMesh`. Conserver coupe, couleurs de sommets, orientation et attribut de veines. Échantillonner le stock après transformation de la pièce. Une veine module la forme de l’incandescence, elle ne suffit jamais à illuminer du bois froid. Préserver la Cabane et ses groupes de chute. Vérifier visuellement les faces de coupe, le dessous et le point de contact entre deux pièces.

**C171.3 — Déposer une trace locale.** Commencer par une grille de surface CPU bornée par pièce, par exemple 32 segments longitudinaux × 16 angulaires, avec traitement distinct des deux coupes. Projeter le point local dans le repère de la bûche. Traiter le raccord angulaire, limiter la dispersion à la surface exposée et borner le dépôt par pas simulé. Une texture compacte mise à jour seulement sur modification transporte ce dépôt vers le rendu et le calcul local. Comparer à une humidité portée directement par les cellules de bois si le coût ou les raccords posent problème. Garder une seule autorité sur la dose.

- La couleur humide, l’atténuation de l’incandescence et la perte d’émission doivent lire la même zone. Une brosse temporaire de refroidissement seule ne suffit pas à conserver la trace après relâchement.
- Le degré de carbonisation passé et le bois déjà consommé ne remontent jamais au séchage. La température visuelle peut remonter localement si le voisinage le permet.
- Le parcours expérimental ne cumule pas la dose globale de `WetFuel.sources` et la nouvelle dose. Conserver le fonctionnement du Brasier. La pause arrête dépôt et évolution. Une réinitialisation nettoie textures, horloges, files de vapeur et état CPU.
- Si l’activité chaude est connue uniquement sur GPU, calculer son effet dans la passe GPU. Pour un effet piloté côté CPU, identifier clairement l’approximation employée. Aucune copie de texture vers le CPU dans la boucle.

**C171.4 — Construire la progression.** L’écorce intacte conserve sa couleur. La zone touchée par la chaleur brunit, des fissures s’allument puis le bois devient mat et noir. Une réserve incandescente subsiste après la disparition des grandes flammes. Les cendres se déposent sur les parties épuisées. Montrer plusieurs états simultanément, avec des transitions continues. Interdire l’apparition uniforme de rouge sur les extrémités froides. Prévoir un démarrage déjà animé par préchauffage reproductible et un cas froid accessible pour les essais.

**C171.5 — Revenir aux trois bûches.** Comparer pointes, zone de croisement, bûche masquée et extrémité opposée. Isoler l’identité de chaque pièce lorsque des capsules partagent une cellule. Vérifier que les sources de lumière et de braises suivent la matière chaude. Garder les silhouettes statiques pour cette sortie. Ouvrir un lot d’érosion seulement si la silhouette, l’occupation et la visée peuvent évoluer ensemble.

**Sortie.** À +1 s puis +5 s simulées après une dose témoin, la zone touchée se reconnaît en vue opposée si elle reste visible. Une autre bûche ne reçoit aucun dépôt direct. À temps égal, une zone froide arrosée ne génère pas le même panache qu’une braise. Comparer au témoin sec pour distinguer l’impact direct du refroidissement ambiant. Le retour au Bois historique libère les ressources dédiées.

### C172 · Mettre en scène les conséquences

**C172.1 — Eau.** Au contact, faire partir quelques gouttelettes selon la normale, déposer la tache puis laisser monter la vapeur depuis le point chaud. Enregistrer un cas froid, un cas chaud, deux impacts voisins et une action maintenue. Borner le nombre de particules, réutiliser les allocations et limiter le blanc de la vapeur pour préserver la vue du bois. Utiliser la réserve existante de 24 bouffées comme témoin. Après 20 appuis, aucune accumulation de vapeur immobile.

**C172.2 — Souffle.** Dans l’air, courber le panache. Sur le bois, raviver brièvement les zones qui en ont encore la capacité, arracher quelques cendres et orienter la gerbe selon le vent local. Programmer une enveloppe d’attaque et de retour au calme sur l’horloge de simulation. Une pièce froide ou épuisée ne repart pas sous le seul effet du souffle. Rejouer aussi le cas du Brasier déjà fonctionnel.

**C172.3 — Braises.** Partir de [FlameEmbers](../../src/core/embers/FlameEmbers.ts) et [emberModel](../../src/core/embers/emberModel.ts). Une gerbe rare doit avoir une origine, une direction, une phase brillante puis un refroidissement. Distinguer visuellement étincelles, cendres et eau. Tester l’occultation par le bois et le sol. Ne conserver les rebonds que si les collisions et le coût sont validés. Comparer à nombre maximum identique avant d’augmenter le budget.

**C172.4 — Lumière et son.** Relier la lumière de contact au foyer actif, assombrir la zone refroidie, préserver les ombres entre les bûches. Employer [l’audio du studio](../../src/app/audio/studioAudio.ts) pour deux signaux courts, crépitement et grésillement, pilotés par les événements disponibles. Limiter les voix concurrentes. Vérifier mode muet, pause, reprise après changement d’onglet et nettoyage après reset. Les indices visuels restent suffisants sans son.

**Sortie.** Réaliser des comparaisons à l’aveugle sur trois séquences de 8 à 12 secondes, puis désactiver successivement vapeur, braises et son. Garder les effets dont l’absence détériore la lecture. Écarter ceux qui cachent le contact ou dégradent le rythme de la scène. Commutateurs séparés pour revenir à la dernière variante acceptable.

### C173 · Une scène que l’on a envie de regarder

**C173.1 — Une ambiance terminée.** Construire d’abord un socle minéral sombre, un anneau irrégulier de cendre, des éclats de charbon et des ombres de contact. Éclairer le dessous des bûches et conserver des noirs lisibles. Vérifier les faces arrière en orbite complète et les bords du décor au zoom minimum. Éviter les éléments de décor qui ressemblent à des pièces manipulables. Documenter provenance et licence des ressources. Reporter les ambiances Établi et Plein cadre si elles détournent du résultat principal.

**C173.2 — Qualité adaptative.** Économiser d’abord les particules secondaires, les reflets et la résolution de la vapeur. Garder le contact, la trace et le temps simulé. Préserver le profil manuel. En Basique, annoncer les capacités disponibles et garder une voie d’accès au Bois historique. Le choix de profil ne change jamais silencieusement le document ni la position des objets. Vérifier qu’aucune option d’affichage ne fuit dans le rendu PNG ou vidéo.

**C173.3 — Décider comment rouvrir l’expérience.** Pendant le prototype, conserver le mode expérimental hors sauvegarde et signaler qu’une réouverture redémarre la recette. Utiliser un espace de test isolé des sauvegardes réelles. Pour la livraison, préférer une recette distincte si l’alimentation ou la durée diffère du Bois existant. Avant de l’ajouter, inventorier les unions d’identifiants, catalogues, clés de sauvegarde, liens, profils, références C37, lecteurs natifs et exports. Tester la lecture par les anciennes versions. Si le contrat doit évoluer, faire un lot de schéma séparé avec migration déterministe, cas de corruption et refus propre des versions inconnues. L’humidité et le stock instantanés ne deviennent pas implicitement un format de reprise.

**C173.4 — Décision de diffusion.** Donner deux captures et une séquence de comparaison, le pire cas de performance, les incidents, les options désactivées et les anciennes scènes relues. Conserver les références C37 intactes tant qu’une modification explicite du rendu historique n’est pas approuvée. Tester le paquet local sous les contraintes de l’hébergeur. La publication sur un site, un push ou un tag exigent une demande dédiée.

### C174 · Déplacer sans désolidariser le feu du bois

**C174.1 — Édition de la disposition initiale.** À l’arrêt, sélectionner une pièce, présenter une silhouette d’aperçu, une ombre au sol et une poignée de hauteur. Donner une alternative clavier et des boutons de déplacement fin. Échap restaure la pose initiale. Signaler les sorties du domaine et les chevauchements impossibles avant de valider. Verrouiller le déplacement en cours de combustion tant que le transfert de matière n’existe pas.

**C174.2 — Une transaction.** Reprendre [scenePositions](../../src/core/persistence/scenePositions.ts) et [placedRecipe](../../src/app/placedRecipe.ts). Traduire ensemble le solide `solide-N`, le modèle et la brosse `buche-N` associée si elle existe, en conservant leurs décalages respectifs. Utiliser une correspondance testée par recette, sans déduire d’association générale du seul indice. Respecter les placements indépendants déjà enregistrés. Le v2 autorise huit émetteurs et 64 obstacles en translation. Il ne contient pas la rotation libre des pièces.

**C174.3 — Valider une seule fois.** Pendant le glissement, aucun recalcul de masque. Au dépôt, valider le document avant allocation GPU, préparer dans le Worker annulable et appliquer seulement la dernière révision. Une transaction d’historique par geste. En cas d’échec, garder la scène précédente et rendre la main. Expliquer que changer la disposition relance le foyer. La reprise de l’état chaud, les rotations et la chute continue feront l’objet d’une décision distincte.

**Sortie.** Déplacer B, annuler, rétablir, sauvegarder, rouvrir. Refaire en lançant deux déplacements rapides puis une autre recette. Aucun foyer orphelin et aucune réapparition d’un masque ancien. Conserver les tests historiques de géométrie et les plafonds du Worker.

### C175 · Étendre seulement les gestes qui ont fait leurs preuves

| Cible | À reporter | À laisser spécifique | Démonstration |
|---|---|---|---|
| Bougie | Point de contact, geste de souffle, caméra stable | Mèche, cire, échelle très réduite | Souffler, observer la fumée, rallumer au bon endroit |
| Brasier | Retour d’impact, vapeur, commandes condensées | Lit de braises, palette, grille locale, souffle existant | Viser le métal puis le lit sans confusion |
| Cabane | Matériau et retours visuels validés | Appuis, érosion, chutes et débris | Une pièce tombée ne conserve pas sa cible en hauteur |
| Electron | Studio web et raccourcis | Fichiers et menus du bureau | Ouverture, sortie PNG, fermeture sans ressource retenue |
| NSH natif | Noms d’actions, règles de visée, scénarios, références visuelles | [Interface TSX](../../ui/App.tsx), [hôte](../../crates/flame-shell-nsh/src/nsh_host.rs), [viewport](../../crates/flame-shell-nsh/src/viewport.rs), wgpu et shaders natifs | Test hors écran, test d’entrée et qualification de présentation distincts |

Ne pas déduire les performances du bureau d’un test navigateur. Préserver le build wasm gelé et laisser Planar2D indépendante. Évaluer les écarts de rendu natif avec un budget propre avant tout changement du produit de référence.

### C176 · Allumer et nourrir le feu

**Intention.** Le feu est aujourd’hui déjà installé et l’on ne fait que le perturber. Donner un début, un milieu et une fin : allumer, voir prendre, nourrir, laisser tomber, raviver.

**C176.1 — Démarrer à froid.** Proposer un foyer froid avec petit bois, à côté du départ déjà animé qui reste le choix par défaut. Une allumette approche, le petit bois prend, puis les bûches. Réutiliser l’amorçage borné de C171.1. Si le feu ne prend pas, la scène doit le montrer et permettre de réessayer. **Livré le 25 décembre 2026** ([C213](journal/C213.md)), image et son à juger.

**C176.2 — Ajouter.** Trois objets au départ : feuille, pomme de pin, bûchette. Chacun tombe par une trajectoire préparée vers un emplacement libre et reste froid jusqu’à son inflammation. Cette chute évite de déplacer du bois déjà en feu, ce que C174 interdit. Prévoir des emplacements prédéfinis et un plafond par scène. Quand tout est occupé, remplacer l’objet le plus consommé au lieu de refuser le geste.

**C176.3 — Décliner et raviver.** Sans apport, les flammes baissent, les braises restent puis pâlissent. Souffler ou ajouter du combustible relance ce qui peut l’être. Une matière épuisée ne repart pas.

**Contraintes.** L’occupation du volume se met à jour une seule fois à l’arrivée, dans le Worker annulable. Aucune voxelisation par image. Respecter le plafond de huit émetteurs et de 64 obstacles si l’expérience entre dans un document. Les objets ajoutés ne sont pas sauvegardés avant la décision de C173.3.

**Sortie.** Du foyer froid au feu installé puis aux braises ravivées, sans texte explicatif. Jugement de l’image requis.

### C177 · Un feu vivant et la maîtrise du temps

**C177.1 — Événements au repos.** De temps en temps, une poche de sève éclate. Un seul événement déclenche au même endroit et au même instant le claquement, l’éclair bref et la gerbe d’étincelles. Plus rarement, une braise s’affaisse. Tirage à graine fixe sur l’horloge de simulation, origine limitée à la matière chaude, intervalle minimal entre deux éclats. Un foyer éteint reste muet.

**C177.2 — Accélérer.** Voir une bûche devenir braise en une vingtaine de secondes. Accélérer la consommation du bois, pas l’écoulement du gaz, sinon la flamme paraît frénétique. Plafonner le nombre de pas par image et afficher clairement que le temps est accéléré.

**C177.3 — Ralentir à l’impact.** Le ralenti ×0,02 existe dans [ActionBar](../../src/app/ActionBar.tsx). Essayer un ralenti court quand l’eau touche une braise ou qu’un objet tombe dans le feu. Le proposer en option, jamais à chaque geste, et rendre ensuite la vitesse choisie par l’utilisateur.

**C177.4 — Garder les dix dernières secondes.** L’[enregistrement de clip](../../src/app/useClipRecording.ts) ne capture aujourd’hui que ce qui suit le clic. Conserver une fenêtre glissante demande un enregistrement continu et des segments lisibles séparément : jeter les premiers morceaux d’un WebM rend la suite illisible. Mesurer mémoire et coût avant de retenir l’option, l’activer sur demande et vider la mémoire à l’arrêt.

**C177.5 — Mode cheminée.** Plein écran, sans interface, son actif, caméra presque immobile. Toute entrée rend la main. Respecter la réduction des animations et suspendre le rendu quand la page est cachée. Dépend de F00.3. Essai d’endurance de deux heures sans dérive visible, fuite ni baisse de cadence.

**Sortie.** Trente secondes puis dix minutes sans toucher à rien, avec le verdict de l’utilisateur sur l’envie de continuer à regarder.

<a id="openember"></a>
### C178 à C180 · Ce que l’on garde d’OpenEmber

Lecture du 20 décembre 2026 de [OpenEmber](https://github.com/opencodepers/openember) (v0.23.0, licence MIT) : shaders, solveur et images de démonstration, sans lancer l’application. Ses flammes sont en dessous des nôtres et son solveur plus simple. Son éclairage de la fumée, lui, corrige un vrai défaut de Flame Lab. On reprend des idées, pas de code.

**C178 — Fumée sculptée.** Cinq éléments, par défaut sur Fumée et Explosion depuis le 20 décembre, ailleurs derrière `?fumee=on` et un bouton du panneau Ambiance : contre-jour froid, ambiante occultée (la nôtre atteignait le cœur du panache sans perte, d’où un bloc gris), bords effilochés, suie sombre près du feu puis fumée claire, hautes lumières qui gardent leur teinte. Mesures et preuves dans le [journal C178](journal/C178.md). L’étendre au Bois demande d’abord d’alléger la lecture de bruit en Détaillé (+8 à +12 ms mesurées).

**C179 — Fumée qui vieillit.** Transporter un âge avec la fumée, puis s’en servir pour l’effilocher et l’éclaircir avec le temps plutôt qu’avec la seule densité. Le quatrième canal de la vitesse ne porte aujourd’hui que le déficit d’oxygène C81, éteint partout : vérifier qu’il peut servir avant d’ajouter une texture. Change un noyau : miroir CPU et tests de `test-core-sim.mjs` obligatoires.

**C180 — Planches pour moteurs de jeu.** Compléter la [planche C79](journal/C79.md) par une seconde image de vecteurs de mouvement (vitesse projetée à l’écran, moyennée selon l’opacité), pour interpoler entre deux cases. Lecture GPU pendant l’export seulement. Preuve : reconstruire une case manquante et comparer à la vraie, puis l’ouvrir dans Unreal. Une planche éclairée selon six directions vient ensuite, si l’usage existe.

**Écarté.** Sous-pas adaptatifs (ils relisent le GPU à chaque image), graphe de nœuds, grilles séparées plus grossières, occlusion ambiante par tirs de rayons à chaque échantillon.

<a id="validation"></a>
## 4. Recette de validation pour Neon

### Série reproductible

| ID | Action et témoin négatif | Résultat requis |
|---|---|---|
| V01 | Première ouverture propre, puis document v1 et v2 avec caméra imposée | Cadrage proposé seulement à l’entrée neuve. Aucun écrasement du document |
| V02 | Effets → eau → réglages → Échap, puis tout au clavier | Un seul panneau, focus restitué, aucun geste déclenché par un clic d’interface |
| V03 | Viser la pièce avant puis tourner pour découvrir celle de derrière | L’identité de la cible suit la surface visible. Le test détecte la substitution du plan central |
| V04 | Appuyer dans le vide, déplacer hors canvas, interrompre par perte de focus | Pas de dépôt au bord, de jet persistant ni de son continu |
| V05 | Arroser 0,6 s simulée à une extrémité. Comparer au témoin sec à 0, 1, 5 et 15 s | La zone humide est localisable sans texte. L’extrémité opposée garde une activité distincte |
| V06 | Même séquence sur pièce froide, chaude, épuisée puis réinitialisée | Réactions distinctes, aucune recréation de bois consommé, reset reproductible |
| V07 | Souffler dans l’air puis sur une braise, une zone éteinte et une zone humide | Résultats visuels distincts, aucun réveil universel |
| V08 | Pause pendant l’eau, vitesse lente puis vitesse normale | Aucun avancement à temps simulé nul. Même dose à durée simulée égale |
| V09 | Vingt cycles Bois → Brasier → Bougie → Bois, perte de device simulée et restauration | Aucun état ancien, écouteur doublé, escalier d’allocations persistantes ou erreur shader |
| V10 | Déplacer, annuler, rétablir, ouvrir une mauvaise scène, recharger la bonne | Dernière opération valide respectée, historique cohérent, aucun dommage à la sauvegarde |
| V11 | Exporter image et clip, interface masquée puis visible | Ni repère de visée ni panneau dans le résultat par défaut. Exposition et cadrage cohérents |
| V12 | Témoin historique avec toutes les nouveautés coupées | Rejouer les six recettes et comparer au parent dans le même environnement. Expliquer tout écart |
| V13 | Jeter une feuille dans le feu, puis la même loin de la chaleur | La première se consume et s’arrête, la seconde reste intacte |
| V14 | Foyer froid → allumer → ajouter → laisser tomber → souffler | Chaque étape se lit sans texte, rien d’épuisé ne se rallume |
| V15 | Mode cheminée pendant deux heures, puis retour au studio | Aucune dérive visible, mémoire stable, commandes et vitesse restaurées |

**Essai humain proposé.** Cinq personnes découvrent le foyer sans explication. Leur demander d’arroser la bûche avant, puis montrer à chacune une séquence d’une autre personne qui s’arrête après rotation, interface cachée. Recueillir le premier clic, la durée, la zone désignée et les confusions. Viser au moins quatre réussites sur cinq en moins de dix secondes pour le premier geste et quatre localisations correctes sur cinq. C’est une aide à la décision qualitative. Indiquer « non réalisé » sans participants. Comparer aussi l’attrait de l’image au repos après 30 s.

**Performance proposée.** À 1 440 × 900 puis 1 920 × 1 080, relever DPR, taille de rendu réelle, adaptateur, profil, fréquence de l’écran, charge et recettes. Isoler la compilation et le préchauffage. Sur le même poste, alterner parent et candidat en ordre ABBA puis BAAB, fenêtres de 30 s, même séquence. Mesurer repos, eau, souffle et bascule de recette. Publier médiane, p95, p99, images au-delà de 50 ms, temps simulé, temps GPU par passe si disponible et ressources vivantes. Cible sur une machine qui tient déjà 60 Hz en Équilibré, p95 d’intervalle ≤ 20 ms et surcoût GPU médian ≤ 2 ms au repos, ≤ 3 ms en action. Une pointe d’entrée doit être visible au plus tard dans les deux images suivantes hors compilation. Si le témoin est déjà en échec, publier les écarts et conserver le mode expérimental. Ne pas additionner des médianes de campagnes distinctes.

**Protocole local.** Lire les options de chaque script avant usage. `portly status --json` en premier pour les serveurs. Serveur dédié pour un worktree, port libre ≥ 5200 et cache Vite isolé. Ne jamais arrêter le serveur principal 5199. Interactions avec agent-browser en session propre et campagnes Playwright en mode headless, WebGPU autorisé, document visible dans le contexte de test. Vérifier la visibilité et les erreurs avant de chronométrer. Aucun navigateur visible. Si un script exige une fenêtre, le signaler et utiliser une variante compatible. Conserver les preuves dans `artifacts/refonte/Cxxx/`, fermer la session et arrêter uniquement le serveur acquis pour le lot.


<a id="particles"></a>
## 5. Faut-il fusionner avec Particles ?

**Décision à cette étape, deux outils autonomes et un seul essai d’échange.** La force de Flame Lab est de faire évoluer un feu dans son environnement et de permettre un geste précis sur la matière. Particles offre de nombreuses expériences pour composer des systèmes de particules et de matière. Leur intersection est fertile pour les braises, les gerbes et la direction artistique. Elle est étroite pour l’inventaire complet des deux produits.

### Sources et qualité des preuves

- Flame Lab local à `f7f49292`, [studio web](../../src/app/AppShell.tsx), [moteur](../../src/core/FlameCore.ts), [persistance](../../src/core/persistence/README.md), [jalons C141](journal/C141.md) et [C168](journal/C168.md).
- Particles local à `f2986db` sur `main`. Dans ce dépôt, consulter `README.md`, `docs/ROADMAP_2026-12-12.md`, `ui/host-src.ts`, `lib/particles/engine.ts`, `lib/particles/emitters.ts`, `lib/particles/scene-document.ts`, `lib/particles/creation-document.ts` et `native/crates/particles-app/Cargo.toml`. Le catalogue annonce 76 scènes dont 3 VFX et 73 Matière. Le premier parcours de sa feuille de route porte sur la centrifugeuse.
- Le suivi de publication du projet Particles sur Omarchy identifie [l’artefact Particles](https://claude.ai/artifact/UaPEEHY3jp7JGFzR1ZRmT5). Le compte rendu du 14 décembre indique un retour à l’interface NSH et à la galerie complète avec une couche JavaScript de compatibilité pour l’hébergement. Il décrit également des travaux NeDO et XPBD sur une autre branche, un problème de construction des poids et des changements non commités. Le dépôt local ne certifie pas ces changements. La consultation publique n’a retourné que l’enveloppe Claude. Aucun test direct de l’artefact ni aucune mesure comparative des deux moteurs ne sont revendiqués.
- L’import et l’export dans cet hébergement sont signalés comme inopérants. Tester le premier échange localement. Un bouton visible ou une capture d’écran ne prouve pas qu’un échange de fichier fonctionne.

### Options et conséquences

| Option | Gain recherché | Coût et risque | Décision |
|---|---|---|---|
| Tout regrouper dans le studio | Un seul lancement et toutes les scènes | Les menus problématiques héritent des machines, des nuées et de leurs inspecteurs. Deux historiques et deux modèles de sélection à réconcilier | Écarter |
| Insérer le moteur Particles tel quel | Réutilisation immédiate supposée des effets | Le moteur requiert son adapter/device, configure son canvas, soumet des commandes et présente ses images. Le studio impose un seul renderer/device. Deux canevas superposés ne partageraient pas la profondeur | Écarter |
| Remplacer le volume Flame par le feu Particles | Une seule implémentation du feu à terme | Il faudrait redémontrer Bois, Cabane, obstacles, vapeur, lumière, profils, scènes et exports. Aucun essai commun ne prouve un gain | Écarter |
| Partager certaines conventions | Même apprentissage des gestes, favoris, raccourcis et retour à la galerie | Risque faible tant que chaque produit garde ses panneaux et sa gestion des données | Adopter par petites touches |
| Importer un style d’émetteur | Éditer une gerbe dans Particles et la voir suivre les gaz du foyer | Unités, graine, sémantique du débit et trajectoires à expliciter | Essayer P01–P03 |
| Proposer une entrée commune | Naviguer entre deux ateliers sans confondre leurs outils | Gestion du retour et des modifications non sauvegardées | Étudier seulement après des usages croisés répétés |

Le bureau offre un rapprochement crédible pour les conventions d’interface. Les deux dépôts locaux déclarent des dépendances NSH 0.9 et GPUI. Flame Lab web utilise React et Three/TSL. Particles web possède son propre hôte NSH et du WebGPU direct. Une ressemblance entre les écrans de bureau ne rend pas les composants web interchangeables. Partager en premier les libellés, le comportement des panneaux et les scénarios de tests. N’extraire une bibliothèque de composants qu’après avoir trouvé deux usages identiques, avec les mêmes exigences d’accessibilité et de versionnement.

Les deux formats de scène portent le numéro 2. Le document Flame décrit notamment une recette, une grille et des ancres en mètres. Le document `particles.scene` décrit domaine, solveur, émetteurs et collisions avec des longueurs `world`. L’enveloppe `particles.creation` ajoute des choix de vue et de sortie. Aucune conversion naïve du champ `version` ni import silencieux de ces documents dans le lecteur Flame.

### P01 à P04 · Tester l’intérêt avec un exemple complet

**P01 — Retrouver la source exacte et borner l’essai.** Relever commit, branche, modifications locales utiles et commande de construction reproductible sur Omarchy. Vérifier les droits sur tout élément transféré. Reproduire une gerbe simple avec un émetteur ponctuel sans liens de collision ni descendants. Produire deux variantes clairement distinctes, courte et longue. Ne dépendre ni du runtime d’hébergement, ni des poids NeDO. Si le build exact manque, travailler sur des exemples de données synthétiques en signalant que l’intégration réelle reste à vérifier.

**P02 — Contrat indépendant, unidirectionnel, proposé.** Commencer par un fichier JSON importé volontairement en développement. Aucune dépendance npm entre les deux applications. Pas de code, shader, URI, chemin disque, ressources ou états GPU dans le fichier. Exemple de travail, non pris en charge aujourd’hui.

```json
{
  "kind": "ember-style",
  "version": 1,
  "seed": 42,
  "ratePerSecond": 36,
  "lifeMinSeconds": 0.6,
  "lifeMaxSeconds": 1.4,
  "launchSpeedMetersPerSecond": 0.8
}
```

- Limite proposée de 2 Kio UTF-8. Rejeter clés inconnues ou dupliquées, objets imbriqués inattendus et valeurs non finies. Graine entière non signée sur 32 bits, débit entier de 1 à 128, durées de 0,05 à 4 s avec minimum ≤ maximum, vitesse de 0 à 3 m/s. Vérifier aussi les limites réelles de capacité de la cible. Un refus ne modifie pas le style actif.
- Choisir une échelle en mètres par unité Particles au moment de la conversion et l’afficher. La norme de la vitesse convertie donne la vitesse de lancement. Avec une durée unique, initialiser les deux bornes à cette durée. Une plage différente suppose un choix explicite. Le débit décrit un nombre de tentatives de naissance par seconde. Afficher l’effet de toute limite de capacité.
- Flame Lab fournit origine, direction, gaz, profondeur, lumière et extinction. L’adaptateur convertit vers `rate`, `lifeMin`, `lifeMax` et `kick`. Vérifier séparément le passage de la graine au générateur. L’égalité bit à bit entre deux solveurs n’est pas une promesse de ce format. Les réactions liées et les effets spécifiques comme les traînées doivent être refusés ou retirés explicitement avant export.
- Comparer trois chemins, recette C77 intacte, paramètres équivalents saisis directement dans Flame et style importé. Sur les deux derniers, les paramètres normalisés et le rejeu dans Flame doivent coïncider à graine et caméra égales. Prévoir un test avec une échelle volontairement fausse.

**P03 — Mesurer la valeur.** Sur le même Bois, importer les deux variantes, déclencher un souffle et changer d’angle. Vérifier qu’une gerbe passe derrière la bûche, se laisse emporter par le gaz et disparaît au reset. Rejouer sans réseau, sans Particles lancé et sans deuxième device. Mesurer temps de création, nombre de corrections manuelles, préférences à l’aveugle et surcoût face au même style réglé localement. Interrompre au bout de quatre jours cumulés P01–P03 si la démonstration reste artificielle. Si les mêmes réglages se font plus facilement dans Flame ou si les deux variantes sont indiscernables, garder seulement des préréglages locaux.

**P04 — Quand rouvrir le débat.** Un deuxième style ne justifie pas une fusion. Chercher au moins deux usages complets et récurrents, par exemple une gerbe de forge et une séquence de cendres réutilisées entre projets. Si le besoin principal est la navigation, essayer une galerie commune ouvrant chaque studio séparément. Si une même scène doit réellement combiner les deux simulations au même instant, étudier un module piloté par l’hôte. Il doit recevoir ses ressources du propriétaire de la frame, enregistrer ses passes sans créer de contexte ou soumettre sa propre frame, respecter profondeur, espaces de couleur, pause, reset et destruction. Prouver d’abord que l’API publique de la version de Three épinglée le permet. Sans cette preuve, conserver l’échange hors ligne.

**Exemple de suite si P03 réussit — La forge.** Dans Particles, préparer une gerbe courte puis une gerbe retombante. Dans Flame Lab, poser une barre froide sur le Brasier, observer son changement d’aspect, appliquer le style choisi à une impulsion visuelle et refroidir la barre. Les particules suivent le gaz du Brasier et la barre les occulte. Le retour dans Particles sert à modifier le style. La scène Flame conserve ses propres objets, sa caméra et ses sauvegardes. Ce parcours doit rester utilisable avec les styles intégrés en l’absence de Particles.

**À écarter du premier essai.** Le tissu déformable qui brûle serait une démonstration intéressante plus tard. Il exige un transfert de chaleur vers une surface mobile, un retour des émissions dans le gaz, des collisions actualisées sans voxelisation CPU par image et une gestion de l’usure des contraintes. Le tester d’abord en sens unique sur une géométrie animée prédéfinie. Le simple partage de WebGPU ne résout aucun de ces points.

<a id="livraison"></a>
## 6. Contrat de livraison par sous-lot

1. Lire [AGENTS.md](../../AGENTS.md), la documentation du lot et les fichiers réellement concernés. Vérifier le point de départ, les travaux locaux et les numéros déjà pris. Consigner les résultats de `npm run validate:project` avant tout changement. Au 14 décembre, le témoin local sous Rust stable 1.100.1 échoue déjà dans Clippy sur `chunks_exact_to_as_chunks`. Isoler la correction de cette incompatibilité dans une tâche de maintenance dédiée. Ne masquer aucun diagnostic.
2. Nommer la seule intention du changement, la commande de retour arrière et les cas qui doivent rester inchangés. Pour un kernel, conserver son miroir CPU et ses contre-tests dans [test-core-sim](../../scripts/test-core-sim.mjs). Au plus quatre storage textures par passe, aucun readback en frame, aucune ressource GPU en state React, initialisation annulable et destruction idempotente.
3. Exécuter le groupe pertinent ci-dessous en local. Vérifier les scripts et leur mode de navigateur avant de les lancer. Distinguer sortie de commande, mesure GPU et jugement visuel. Ajouter les scénarios absents aux tests du lot. Les tests existants ne garantissent pas les comportements proposés.
4. Si le périmètre des entrées change légitimement, inspecter le diff de `scope:check` avant de régénérer la liste. Relancer `npm run validate:project`, `npm run integrity:write` et `npm run integrity:check`. Conserver les preuves, actualiser le journal et indexer la documentation. Un commit local en français à l’impératif par intention, sans push ni tag.

| Périmètre | Contrôles de départ dans le dépôt | Preuve spécifique |
|---|---|---|
| C169 | `typecheck`, `app:check`, `app:browser`, `app:restoration:browser` | Matrice des commandes, captures aux dimensions retenues, parcours clavier et tactile |
| F00 | `rust:check`, `recipes:check`, `core:check`, `validate:project` | Zéro diagnostic masqué, comparaison C37 au parent, test du bruit à temps long |
| F01, C176, C177 | `core:check`, `app:check`, `embers:browser`, `perf:render:budget` | Séquence à côté de la référence, verdict de l’utilisateur, témoin froid, endurance pour C177 |
| C170 | `core:check`, `app:check`, `app:positions:browser`, `studio:palette:browser` | Rayon et point reprojeté, identité de surface, vidéo ou séquence de contact |
| C171–C172 | `core:check`, `cabin:browser`, `embers:browser`, `fire-audio:behavior`, `perf:render:budget` | Témoin sec/humide, preuve négative, timings et états CPU |
| Toute image C37 modifiée | `recipes:check` | Six recettes, écart aux références et au parent, décision artistique distincte |
| C173–C175 | `build`, `desktop:check`, `scope:check`, `rust:check`, `docs:check`, tests ciblés du shell si modifié | Séparer build, navigateur, Electron, NSH hors écran et présentation effective |
| P01–P03 | Lecteurs et tests locaux dans chaque dépôt concerné | Exemple accepté, cas invalides, scène non modifiée après refus et comparaison au réglage local |

### Modèle de compte rendu à reprendre

- **Lot et base** — identifiant, commit parent, cible, profil, matériel, scénario et hypothèse.
- **Changement** — ce qui devient visible, ce qui reste expérimental, accès et retour arrière.
- **Preuves** — commande, code de sortie, fichiers, pire cas, témoin négatif, captures et jugement humain réellement obtenu.
- **Limites** — régressions, cibles non testées, dette de schéma, coût résiduel, incertitudes.
- **Décision** — conserver, revoir ou retirer. Donner la première action du lot suivant et son critère d’arrêt.

**Priorité finale.** Tant que l’utilisateur n’a pas dit que voir un objet brûler lui donne envie de recommencer, ne pas élargir le chantier. Ensuite, tant qu’une personne ne retrouve pas la trace de l’eau sur le bois, ni le nombre de scènes, ni le nombre de particules, ni la taille du catalogue ne sont des critères de réussite du foyer.
