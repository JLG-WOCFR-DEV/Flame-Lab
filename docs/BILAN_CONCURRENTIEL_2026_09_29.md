# Flame Lab — bilan et comparaison concurrentielle

29 septembre 2026 · `0.6.6-alpha.3` · revue du worktree local.

Méthode : deux évaluations indépendantes, A `/root/design_review` (design) et B `/root/design_evidence` (détecteur et preuves), puis synthèse avec lecture technique et sources officielles concurrentes. Le jugement A a été fixé avant réception des résultats du détecteur B.

## Décision

**Une refonte complète de l’identité visuelle n’est pas justifiée. Une refonte ciblée des parcours et de la hiérarchie des commandes est recommandée.**

Flame Lab dispose déjà d’un véritable atelier : viewport dominant, identité sombre et ambre, bibliothèque illustrée, inspecteur, outils directs, Présentation, palette de commandes et exports. Remplacer cet ensemble ferait perdre des acquis sans résoudre la qualité du mouvement, la performance ou les validations manquantes.

Le positionnement proposé reste cohérent avec `ROADMAP_PRODUCT.md` : un atelier WebGPU accessible pour créer, manipuler et inspecter le feu et les fluides. Ce positionnement est une recommandation, pas une demande de marché démontrée. Il faut rendre le premier résultat plus facile à obtenir et les limites de chaque modèle plus faciles à comprendre.

Le [plan de reprise pour Grok](PLAN_GROK_AMELIORATIONS_2026_09_29.md) transforme ce bilan en lots bornés. Il ne remplace pas la roadmap normative ni la gate Windows/NVIDIA.

## Périmètre et degré de confiance

- Référence Git : `22179c2eb04c1c5f05c3b21fb8dace889b7a4da3`, avec de nombreuses modifications locales suivies et non suivies. Ce SHA seul ne décrit pas la version examinée.
- Lecture du README, du statut machine, des introductions et contrats du parcours documentaire AGENTS, des handoffs, des roadmaps produit/qualité/2D et des sources UI pertinentes. Ce travail n’est pas une revue exhaustive des solveurs.
- Captures historiques inspectées : atelier 3D du 25 septembre, atelier liquide du 26 septembre, QA bibliothèque 1280/360 px du 19 septembre, planche des effets du 19 septembre. L’image actuelle `public/effect-library/panache.webp` a également été examinée.
- La capture `artifacts/split-2026-09-25/review/original-3d.png` sert uniquement de témoignage de l’application d’origine. Aucune extraction abandonnée n’est reprise.
- Aucun test utilisateur ni benchmark concurrent sur une machine commune. Les capacités concurrentes sont documentaires ; leur supériorité ergonomique ou leur vitesse n’ont pas été mesurées ici.
- Aucun lancement runtime neuf : `portly status --json` échoue avec `kLSNoExecutableErr`, puis signale que Portly ne peut être lancé. L’inventaire UI ne montre ni fenêtre Flame Lab ni onglet local existant. Aucun serveur n’a été lancé hors Portly.
- Les captures ne certifient pas le worktree courant. Le sidecar actuel des aperçus porte une capture du 22 septembre et l’identité `f40757654327970a5…`, différente de plusieurs rapports historiques. Une identité de capture peut légitimement différer du build qui embarque ses médias.

## Bilan du produit

| Domaine | Acquis observé dans le dépôt | Limite ou prochaine preuve |
|---|---|---|
| Architecture | Volume3D Three/TSL et Planar2D WebGPU/Slang dans une application commune ; lifecycle explicite et contraintes de ressources | Préserver cette architecture ; ne pas rouvrir la séparation des dépôts |
| Composition 3D | Jusqu’à huit émetteurs, GLB/GLTF, duplication, paramètres par source, timeline, interactions VFX | Les interactions visuelles ne certifient pas une combustion de matière ou une extinction physique |
| Sauvegarde | Scènes versionnées, assets, undo/redo logique, bundle v2 et checksums | Undo/redo ne restaure pas un film des champs GPU ; les documents descriptifs présentent quelques versions contradictoires |
| Création et export | Six effets illustrés, aperçus animés, guide, Présentation, PNG HQ et flipbook déterministe | Améliorer la découverte et l’exploitation de l’export existant ; ne pas le recréer |
| Rendu 3D | Éclairage, compositing, presets et protocoles de capture ; corrections récentes du pied du feu et de la fumée | Les images consultées restent parfois molles ou très lumineuses au pied ; le grain et les boucles exigent une revue temporelle sur le build actuel |
| Performances 3D | Recertifications locales Safe sur des builds attestés ; historique V3 à 17,5 ms p95 sur Apple Metal | Pas de certification transférable au diff courant ; matrice complète actuelle non établie ; Balanced sans SLA implicite |
| Solides mobiles | Warp rigide d’un champ de référence pour un solide sélectionné, conditions relatives à la paroi et campagnes scriptées | La gate normative Windows 11/Chrome/Edge/NVIDIA reste ouverte ; ne pas annoncer plusieurs solides mobiles ni des cut-cells mobiles exactes |
| Liquides 2D | Atelier intégré, eau/carburant, contrôles de bilan, modes Visuel/Diagnostic, essais thermiques et comparateurs | Branche expérimentale avec preuves bornées par source et fixture ; performance 128, convergence et qualification physique restent ouvertes |
| Qualité logicielle | Nombreux tests numériques, de sérialisation, corruption, contrats et lifecycle | Les assertions de source UI ne remplacent pas des essais réels au clavier, avec zoom ou lecteur d’écran |

### Trois constats techniques prioritaires

**1. Le statut public est en retard sur certains changements.** `project-status.json.generatedAt` reste au 13 septembre, alors que le fichier contient un relais du 19 septembre et que le laboratoire liquide a évolué depuis. Le README s’arrête à certains NO-GO thermiques/CFL historiques, tandis que la roadmap active rapporte ensuite 126/126 contrôles d’interactions et 18/18 pour une paire appariée, avec portée limitée. Le texte de `SCENE_BUNDLE_FORMAT.md` annonce encore le document logique v3, alors que son interface, `formats.sceneDocumentSchema` et `sceneDocument.ts` utilisent v4. Il faut aligner ces descriptions sans effacer les échecs historiques.

**2. La recette du build présent ne passe pas le vérificateur Electron.** `npm run build-provenance:check` échoue sur `base: "/"` au lieu de `"./"`. Cela établit une incompatibilité de recette pour ce contrôle ; ce n’est pas une preuve de corruption ni, à lui seul, de sources périmées. Préparer le build correspondant à la campagne avant d’en tirer une conclusion runtime, sans affaiblir le vérificateur.

**3. Les limites visuelles liquides ne se résolvent pas par du CSS.** La comparaison MAC du 27 septembre réussit ses 409 contrôles, mais la largeur thermique RMS horizontale passe d’environ 0,122990 à 0,121156 m : aucun élargissement démontré. La vorticité reste une proposition avec oracle CPU préalable. Une refonte d’interface ne doit pas être vendue comme une amélioration du solveur, de la turbulence ou de la combustion.

## Comparaison concurrentielle

Les outils ci-dessous répondent à des besoins différents. Le tableau compare leur proposition documentée et les enseignements applicables à Flame Lab, sans classement de performances.

| Référence | Force documentée | Lecture pour Flame Lab | Priorité |
|---|---|---|---|
| **EmberGen — concurrent VFX direct** | Simulation interactive, presets, séquences/flipbooks et VDB ; imports de maillages animés et caméras ; timeline et inspecteur | La chaîne créer → régler → exporter est une référence. Flame Lab possède déjà PNG/flipbook, mais pas la même étendue de formats documentée. Mettre en avant ses parcours courts avant d’élargir les formats. [Produit](https://jangafx.com/software/embergen), [interface](https://docs.jangafx.com/embergen/pages/references/ui_reference.html) | Haute pour le parcours et la qualité des effets |
| **Houdini Pyro — référence de profondeur technique** | Solveur sparse/dense, sourcing, forces et inspection des champs ; contrôles de look et simulation | Apprendre de la séparation des responsabilités et de l’inspection. Un graphe nodal général ou un solveur sparse serait un chantier distinct, peu adapté à la prochaine tranche UX. [Pyro](https://www.sidefx.com/docs/houdini/pyro/), [sparsité](https://www.sidefx.com/docs/houdini/pyro/sparsity.html), [workflow](https://www.sidefx.com/docs/houdini/pyro/lookdev.html) | Moyenne comme référence, faible comme cible de parité immédiate |
| **Niagara Fluids — référence d’intégration jeu** | Templates gaz/liquide 2D/3D, réglages regroupés, interaction avec la scène et bake flipbook | S’inspirer des réglages Source/Simulation/Render/Debug et des sorties utilisables. Flame Lab doit d’abord prouver un export consommable dans un moteur, sans promettre une intégration Unreal équivalente. [Guide officiel](https://dev.epicgames.com/documentation/unreal-engine/niagara-fluids-reference-in-unreal-engine) | Haute pour organisation et usage des exports |
| **Blender — alternative dans une suite 3D** | Workflow Domain → Flow → Effector → matériau → cache, avec outils Quick Liquid/Quick Smoke | Son pipeline donne un contexte complet à l’effet. L’opportunité proposée pour Flame Lab est une prise en main plus directe dans un atelier spécialisé ; elle reste à mesurer. [Manuel officiel](https://docs.blender.org/manual/id/5.2/physics/fluid/introduction.html) | Moyenne |
| **Fire Fluid Simulation 3 / Escape Motions — référence de bac à sable** | Expérience de feu interactive présentée comme une expérimentation de fluides | Comparer l’accès au premier geste et le plaisir d’expérimenter, sans confondre cette référence avec un outil de production ou une validation physique. [Expérience officielle](https://www.escapemotions.com/community/experiments/fluid_fire_3) | Haute pour la découverte 2D |
| **Fire-X — référence de recherche, pas concurrent commercial équivalent** | Couplage gaz sur grille et particules liquides/solides, chaleur et interactions feu/eau | Évaluer modèle, scènes, mouvement et coût séparément. Les images de recherche ne démontrent aucune parité physique ou visuelle de Flame Lab ; ne pas copier un réglage de vorticité en supposant le même résultat. [Publication des auteurs](https://helgewrede.github.io/firex/data/FireXExtinguishingFireWithStoichiometricHeatRelease.pdf) | Recherche distincte des travaux UX |

**Écart principal à traiter :** le passage des nombreuses capacités techniques à un parcours de création cohérent et démontré. Le projet ne manque pas d’une nouvelle palette de couleurs. Il manque surtout d’une baseline actuelle partagée, de parcours mieux hiérarchisés et d’une qualification visuelle temporelle.

## Revue de l’interface

### Ce qui fonctionne

1. Le studio sombre et les accents chauds laissent le feu dominer. La composition viewport/bibliothèque/inspecteur est spécifique à l’activité.
2. Création/Labo, Présentation, commandes clavier, palette et densité confortable existent déjà. Les améliorer est moins risqué que les remplacer.
3. Les libellés « expérimental », Visuel/Diagnostic et « dernier bilan figé » évitent de présenter un affichage comme une mesure continue ou une preuve physique.

### Deux familles de problèmes UX prioritaires

**P2 — Parcours fragmentés et trop de décisions simultanées.** La barre propose 2D/3D, le viewport 2D ajoute Flamme/Liquides, et Création/Labo constitue encore un autre axe. Le panneau liquide juxtapose affichage, modèle, outils, grille, transport, fichiers, exemple et bilan. Pause est également accessible dans la barre globale. L’onboarding décrit notamment le rail et la pilule de commandes plutôt qu’un premier résultat.

Action : proposer un accès explicite aux trois ateliers existants — Flamme 2D, Volume 3D, Liquides expérimentaux — en conservant Création/Labo comme niveau de détail. Réutiliser les modes internes actuels ; aucune nouvelle architecture de moteur. Mettre outils et exemple en premier, configuration avancée et bilan ensuite. Centraliser le transport. Transformer l’onboarding en tâche brève : choisir un effet, modifier un paramètre, enregistrer ou exporter. Les conséquences d’un changement d’atelier doivent être visibles avant le départ, notamment la réinitialisation des champs liquides.

Sources : `WorkbenchAppBar.tsx:103`, `AppViewportStage.tsx:493`, `LiquidLab.tsx:347`, `WorkbenchOnboarding.tsx:4`. Pistes Impeccable : `distill`, `clarify`, `onboard`.

**P2 — Densité et lisibilité fragilisent les parcours.** Les aides liquides descendent à `0.69rem` et certaines commandes à `0.72rem`. Sous 1100 px, plusieurs libellés disparaissent. La bibliothèque ouverte couvre une partie importante du viewport dans les captures ; sur mobile, absence de débordement ne signifie pas qu’une tâche de création est confortable.

Action : garder les libellés des commandes fréquentes, déplacer les actions secondaires dans le menu existant, donner aux avertissements utiles une place et une taille lisibles. Tester la fermeture de la bibliothèque après sélection avec conservation du contexte, sans masquer l’accès aux objets. Pour les ateliers complets, priorité au desktop ; définir explicitement ce que permet le petit écran. Aucun défaut WCAG de contraste n’a été mesuré ici.

Sources : `styles.css:3610`, `styles.css:5648`, `liquid-lab.css:186`, QA bibliothèque historique. Pistes Impeccable : `typeset`, `adapt`, puis `polish` après validation des parcours.

### Évaluation heuristique partielle

Notes de revue statique, sur 4 ; elles ne sont pas des mesures utilisateur.

| Heuristique Nielsen | Appréciation | Motif |
|---|---|---|
| Visibilité de l’état | 3/4 | États et bilans explicites |
| Langage utilisateur | 2/4 | Catégories techniques en entrée |
| Contrôle et liberté | Non évalué | Undo et restaurations non exercés |
| Cohérence | 2/4 | Commandes parallèles dans Liquides et le shell |
| Prévention des erreurs | Non évalué | Garde-fous lus, parcours non exercés |
| Reconnaissance | 2/4 | Libellés masqués à largeur intermédiaire |
| Efficacité | 3/4 | Palette, raccourcis et Présentation |
| Minimalisme | 2/4 | Configuration dense avant le premier geste |
| Récupération | Non évalué | Aucun échec runtime provoqué |
| Aide | 2/4 | Guide présent, onboarding centré sur les commandes |

Pas de total global : trois dimensions n’ont pas été testées. Le détecteur Impeccable retourne `[]`, code 0, sur `src/app-shell` et `src/components`. Ce résultat ne contredit pas les problèmes de parcours et ne certifie pas l’accessibilité.

Le débutant risque de chercher longtemps où commencer ; l’expert doit recomposer ses repères dans Liquides ; une personne ayant besoin de grands textes risque de manquer une conséquence de reset. Ces risques sont inférés du code et des captures. Le moment fort est la réaction dans le viewport ; l’effort avant ce premier résultat et la sortie vers un fichier sont les étapes à mesurer.

### Conditions pour reconsidérer une refonte complète

Après deux itérations ciblées, réexaminer le shell si les essais utilisateurs montrent encore une confusion durable entre ateliers, impossibilité de trouver l’export ou occupation excessive du viewport. Mesurer d’abord cinq parcours avec cinq personnes correspondant au public visé. Ce petit échantillon est un test exploratoire, pas une étude statistique.

Objectifs proposés, à mesurer et non acquis : quatre personnes sur cinq obtiennent un premier résultat sans aide en moins d’une minute ; trouvent PNG ou flipbook en moins de trente secondes ; comprennent quel changement réinitialise les champs. Ces objectifs UX ne remplacent aucun seuil GPU.

## Vérifications de cette revue

| Contrôle | Résultat |
|---|---|
| `npm run validate:project` avant rédaction | PASS, code 0 |
| `npm run typecheck` | PASS, code 0 |
| `npm run build-provenance:check` | FAIL, code 1 : base `/` vs `./` |
| Détecteur Impeccable | PASS technique, zéro finding ; aucune certification UX |
| `npm run validate:project` après rédaction | Voir le journal final de la livraison de cette note |
| Build, campagnes GPU, benchmark concurrent, Windows/NVIDIA, essais utilisateurs | Non exécutés |

Journaux locaux : `artifacts/audit-2026-09-29/`. Aucun code runtime modifié par cette revue, aucun commit, publication ou message envoyé à Grok. Aucun paquet distributable produit ; régénérer `MANIFEST.sha256` avant un futur paquet.

Notes de méthode Impeccable : cible `src/app-shell/AppShell.tsx`, slug `src-app-shell-appshell-tsx`, aucune liste d’exclusion présente ; évaluations A/B indépendantes ; aucun overlay injecté, aucun live-server lancé, aucun serveur à nettoyer. La présente note constitue l’archive lisible de la revue, sans score global ni tendance numérique. Questions skipped: 2 familles de problèmes UX prioritaires ; le plan ci-joint est une proposition de reprise et non une implémentation de redesign.
