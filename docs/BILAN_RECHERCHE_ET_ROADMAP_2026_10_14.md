# Bilan de Flame Lab et roadmap après Fire Pro et Houdini

14 octobre 2026, Europe/Paris. Flame Lab possède désormais un socle local qualifié pour le défaut courant, ses exports et son intégration Three.js. La priorité produit est de rendre les flammes plus lisibles et leur mouvement convaincant, avec un coût connu. Fire Pro sert de référence navigateur ; Houdini explique comment séparer les champs, la dynamique et le rendu ; EmberGen et Niagara éclairent le parcours de création et de sortie.

## État du développement

Version **0.6.6-alpha.3**, backend Volume3D par défaut, Planar2D conservé dans le même dépôt. Le runtime courant reste **ace9/6334**. Les essais de palette, luminance et radiance refusés ont été retirés ; leurs gains de teinte ne résolvaient pas le manque de détail.

| Sujet | Acquis sur le défaut courant | Limite pratique |
| --- | --- | --- |
| Fluidité | 80 fenêtres, 89 871 intervalles rAF ; 40 fenêtres Safe conformes. | Machine partagée ; Équilibré sans SLA ; options actives à qualifier. |
| Exports | Sept recettes et cinq profils ; 35 réceptions natives, 315 fichiers, 1 440 PNG relus. | La couverture des exports ne certifie pas toutes les fonctions runtime. |
| Intégration | 35 couples natifs partagés, 245 paires de hashes de champs ; 35 consommateurs compilés. | Qualification du défaut dans ce protocole, sans checkpoint portable universel. |
| Création | Sources directionnelles et animées, forces, scènes Nappe/Bois/Pièce, prises A/B, historique. | Le cycle visuel complet des recettes reste à approuver. |
| Rendu | Options de durée de vie, optique et reconstruction disponibles. | Grain, bandes, diffusion et cohérence volume/décor restent ouverts. |
| Plateformes | Preuves locales macOS et Apple Metal. | Campagne réelle Windows 11, Chrome/Edge et NVIDIA requise. |

Preuves : [baseline courante](./BASELINE_DEFAUT_COURANT_R0B_2026_10_13.md), [exports courants](./EXPORTS_DEFAUT_COURANT_R5_2026_10_13.md), [intégration courante](./INTEGRATION_DEFAUT_COURANT_R5C_2026_10_13.md). La prochaine gate normative reste `0.6.6-browser-scripted-rigid-motion-campaign-validation`.

## Applications de référence

| Application | Ce qu’elle apporte | Enseignement proposé pour Flame Lab |
| --- | --- | --- |
| [Fire Pro](https://github.com/dgreenheck/threejs-fire-pro) | Éditeur Three.js/WebGPU, simulation sparse, sources, forces, scènes et configuration exportable. | Faire des recettes des scènes immédiatement utilisables ; exposer les budgets séparément. |
| [Houdini Pyro](https://www.sidefx.com/docs/houdini/pyro/background.html) | Champs volumétriques, sources, forces, collisions et projection de pression. | Examiner source, transport, mouvement et rendu dans des expériences distinctes. |
| [EmberGen](https://docs.jangafx.com/embergen/pages/references/ui_reference.html) | Atelier VFX avec graphe, timeline, import, variantes et exports. | Raccourcir le parcours régler, comparer, exporter et relire. |
| [Niagara Fluids](https://dev.epicgames.com/documentation/en-us/unreal-engine/niagara-fluids-in-unreal-engine) | Templates 2D pour le jeu et 3D pour la cinématique ; bake en flipbook. | Adapter le budget à l’usage et proposer une sortie précalculée. |
| [Axiom](https://www.theoryaccelerated.com/axiom) | Solveur volumétrique GPU intégré à Houdini pour fumée, feu et explosions. | Étudier l’activité spatiale dans un lot d’architecture isolé. |

Ces références couvrent des usages différents. Leur documentation et les démonstrations publiques ne fournissent pas un classement de vitesse comparable à Flame Lab.

## Ce que Fire Pro nous apprend

La visite du lance-flammes retrouve une source représentée par une buse, un geste de balayage, un décor et une commande d’émission immédiate. Cette mise en scène explique l’effet avant d’ouvrir les réglages. Le panneau Quality observé distingue voxel de 0,05 m, briques de 16, vitesse et fumée à demi-résolution, reconstruction quadratique, 128 pas de rayon, lumière au quart et rendu à demi-résolution. Ces valeurs décrivent ce preset ; elles ne sont pas directement transférables à notre grille.

Les limites publiées précisent que le solveur avance au plus d’un pas fixe par appel : sous charge, la simulation ralentit. Le budget de voxels peut également couper du contenu. Un HUD ponctuel à 60 FPS ne permet donc pas de conclure que la simulation ou le rendu sont plus rapides. [Contrats et limites de Fire Pro](https://github.com/dgreenheck/threejs-fire-pro#limitations).

La comparaison technique des shaders reste attachée au commit public de l’[audit existant](./AUDIT_FIRE_PRO_2026_10_10.md). La nouvelle visite du déploiement ne l’atteste pas à ce commit. Aucun code ou asset tiers n’est adapté ici.

Fire Pro publie aussi une limite produit : son éditeur utilise les décors intégrés et ne permet pas d’importer ses propres modèles de prévisualisation. Flame Lab possède déjà l’import GLB/GLTF ; cette liberté mérite d’être conservée et simplifiée dans les recettes. [Limites de l’éditeur Fire Pro](https://github.com/dgreenheck/threejs-fire-pro#limitations).

## Décisions pour Flame Lab

L’objectif produit est un atelier de création de feux où une recette donne immédiatement un effet lisible, animé et réutilisable. Le socle de sauvegarde, d’export et d’intégration existe ; la priorité est de rendre le résultat visuel assez convaincant pour justifier davantage de possibilités.

| Axe | Enseignement | Décision de développement |
| --- | --- | --- |
| Rendu | Fire Pro associe flamme, fumée et décor dans des scènes compréhensibles. Houdini distingue intensité, couleur et masque de l’émission. | Stabiliser Torche et Jet, leur silhouette et leurs langues fines, puis leur lumière sur des receveurs neutres. |
| Fluidité | Le rendu et la simulation ont des budgets différents. Un compteur FPS ne décrit pas la vitesse du temps simulé. | Mesurer séparément intervalles de frames, pixels rendus et temps simulé par seconde réelle ; afficher le budget choisi clairement. |
| Création | Les sources continues, explosions déclenchées et forces ciblées composent des effets variés dans Fire Pro. | Qualifier les sources et forces existantes, puis traiter burst et ignition différée dans des lots distincts. |
| Réutilisation | EmberGen propose timeline, passes et sorties ; Niagara permet de précalculer un volume en flipbook. | Conserver un parcours court de comparaison et d’export, puis étendre les sorties aux options retenues. |
| Architecture | Axiom et Fire Pro exploitent des grilles sparse. | Ouvrir les briques seulement après un gain mesuré sur la frame complète et une preuve de couverture. |

Ces décisions sont notre proposition de produit. Les fonctionnalités de référence sont décrites dans le [README de Fire Pro](https://raw.githubusercontent.com/dgreenheck/threejs-fire-pro/main/README.md), le [shader Pyro](https://www.sidefx.com/docs/houdini/pyro/shading.html), l’[interface EmberGen](https://docs.jangafx.com/embergen/pages/references/ui_reference.html), le [guide Niagara Fluids](https://dev.epicgames.com/documentation/en-us/unreal-engine/niagara-fluids-reference-in-unreal-engine) et la [présentation d’Axiom](https://www.theoryaccelerated.com/).

La démo Fire Pro revue le 14 octobre présente douze recettes, une hiérarchie de sources/forces et des budgets de simulation et rendu séparés. Le preset lance-flammes observé utilise un filtrage quadratique et un rendu à demi-résolution. Son HUD ponctuel à 60 FPS reste une observation de cette démo. La comparaison de fluidité exige des scènes, pixels, temps simulés et plateformes appariés.

## Comment Houdini organise les flammes

La simulation transporte notamment une vitesse, une densité de suies, une température et le champ `flame`. Les forces et la flottabilité modifient le mouvement ; la projection de pression le rend compatible avec la divergence cible et les collisions. La température possède une correspondance en kelvins via les températures ambiante et de référence. [Fonctionnement de Pyro](https://www.sidefx.com/docs/houdini/pyro/background.html).

Dans le workflow moderne, `flame` représente une durée restante de réactifs transportés. La source le rafraîchit, puis le solveur l’épuise. Pour une durée L et une valeur initiale f, l’épuisement prend L × f secondes. Chaleur, suies et expansion ont leurs propres plages et rampes. Cela permet par exemple de chauffer tôt puis de produire des suies plus tard. [Champ flame et sorties](https://www.sidefx.com/docs/houdini/pyro/flames.html).

Le shader sépare fumée et émission, puis intensité, couleur et masque de l’émission. Un scatter précalculé peut approximer la diffusion interne à moindre coût. [Shading Pyro](https://www.sidefx.com/docs/houdini/pyro/shading.html). Le mode blackbody de Karma inclut une puissance qui augmente fortement avec la température ; notre rampe de couleur normalisée ne doit pas être assimilée à cette loi. [Karma Pyro Fire Emission](https://www.sidefx.com/docs/houdini/nodes/vop/kma_pyrofireemission.html).

SideFX recommande de régler d’abord la forme et le mouvement global, puis les opérateurs de détail. Disturbance accélère localement le gaz, shredding réoriente les vitesses et turbulence produit des structures plus grandes ; des champs de contrôle localisent leurs effets. [Workflow Pyro](https://www.sidefx.com/docs/houdini/pyro/lookdev.html).

Pour Flame Lab, cela conduit à séparer trois décisions : le temps pendant lequel la flamme existe, son effet sur le gaz, puis sa lumière visible. Une palette plus chaude ne corrige pas à elle seule une diffusion du transport.

## Reprise concrète

Le [diagnostic des scalaires](./DIAGNOSTIC_TRANSPORT_SCALAIRES_R3A_2026_10_13.md) mesure une diffusion en fixture. La [couverture native Torche/Jet Safe/Équilibré](./TRANSPORT_DYE_NATIF_COMPLET_2026_10_14.md) est désormais reçue et relue : seize cycles, 96 PNG, 84 fenêtres et 47 935 intervalles rAF. Les 42 fenêtres Safe respectent les seuils ; Équilibré MC + durée de vie augmente les intervalles moyens encadrés de 30–40 % pour Torche et 21–23 % pour Jet, sur machine partagée.

MacCormack apporte des structures mais change fortement le panache. Le [lissage de son émission classique](./LISSAGE_EMISSION_MC_ET_FALLBACK_2026_10_14.md), 112 PNG relus à champs figés et budgets 128/40/56, réduit du grain en effaçant du détail. Il garde son fallback original pour l’optique de durée de vie. Le [pilote de grille d’émission optique](./PILOTE_GRILLE_EMISSION_OPTIQUE_2026_10_14.md) est depuis relu : gaz/film/HDR et rollback dans l’enveloppe, mais langues fines perdues et grain persistant. Le [diagnostic spatial Jet Safe](./DIAGNOSTIC_ECHANTILLONNAGE_SPATIAL_R2_2026_10_14.md), 12 PNG relus, confirme que le déplacement du dye change les températures lues alors que la réponse de vie reste identique. Le supprimer perd aussi des langues fines, sans éliminer le grain à 40 pas. Le défaut reste conservé ; l’alignement du sampler de vie a depuis été examiné dans la matrice décrite ci-dessous.

Le [pilote de deux sites par intervalle](./PILOTE_ECHANTILLONNAGE_DOUBLE_RAYON_R2_2026_10_14.md) passe 18 cas du shader face à une référence CPU indépendante et 12 PNG Jet Safe relus. Il améliore une source quadratique synthétique ; dans la scène, il reste proche du contrôle de budget équivalent. Le [raffinement des portions actives](./PILOTE_RAFFINEMENT_RAYON_ACTIF_R2_2026_10_14.md) est depuis exécuté : 54 cas numériques/neuf compteurs GPU, 14 PNG et douze fenêtres/480 frames de rendu figé relus. Rendu proche du contrôle 80, stries persistantes et coût dispersé sans gain causal : NO-GO de promotion. La prochaine intention localise les stries dans les champs et contributions de rendu, avant un nouvel opérateur ; mouvement et coût avec simulation restent ouverts.

## Roadmap priorisée

[Coût de la moyenne temporelle](./COUT_MOYENNE_TEMPORELLE_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré MC + vie, 24 fenêtres/13 363 rAF/13 411 traces et 168 paires initiales relus ; 12/12 Safe conformes. Équilibré dispersé, horloge 0,815–0,864 ; couleurs nominales +15,7 Mio, textures suivies Three.js +18,3 Mio. Sans vidéo ni coût causal isolé ; prototype QA, runtime ace9/6334 conservé, options/cadence/native/exports/Windows ouverts.


[Moyenne en mouvement et reset de caméra](./MOUVEMENT_ET_RESET_MOYENNE_TEMPORELLE_R2_2026_10_14.md) : Jet Safe, quatre cycles/quatre vidéos, 1 452 traces de simulation et 388 de caméra ; seize PNG et 63 paires de champs relus. Résidu du mur 15 → 1 code RGB avec 96 resets de vue ; deux resets FOV à un code près. 664 marqueurs/36 illustrations et quatre planches vues, sans approbation continue. Candidate au coût, runtime ace9/6334 conservé ; native/options/exports/Windows ouverts.


[Grain temporel à champs figés](./COMPARAISON_GRAIN_TEMPOREL_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré MC + vie à 3 s, 64 PNG/32 A/A/28 paires de champs et quatre miroirs/retours/références exacts relus. Quatre planches vues : grain Safe atténué, stries persistantes ; gain Équilibré discret avec légère baisse de luminosité. Moyenne retenue pour un pilote de mouvement ; runtime ace9/6334 conservé, cadence/traînées/coût/native/exports/Windows ouverts.


[Moyenne temporelle](./MOYENNE_TEMPORELLE_NUMERIQUE_R2_2026_10_14.md) : 96 cas/96 A/A et 3 288 frames GPU relus ; sonde indépendante de stockage half, 352 canaux. Refus nearest-even conservé, modèle observé vers zéro exact, tolérances inchangées. Prototype QA seulement ; look, traînées, coût et intégration native ouverts, runtime ace9/6334 conservé.

La [vidéo Bougie/Allumette](./BOUGIE_ALLUMETTE_REALISME_2026_10_14.md) devient la cible de réalisme demandée. La priorité de reprise règle une petite flamme calme dans un domaine resserré, puis une enveloppe bleue distincte du cœur jaune et le geste d’allumage. Deux scènes de départ Safe/Équilibré sont préparées et relues CPU ; leur rendu reste à qualifier. Le couplage causal de surface suit les gates R6.

La moyenne temporelle diminue le grain Safe à champs figés et son reset de caméra corrige une traînée du décor en QA. Son coût sans vidéo est relu sur quatre cohortes : Safe respecte les seuils ; Équilibré ralentit le temps simulé et les contrastes restent dispersés. Elle reste une candidate pour cette nouvelle scène, avec cadence et intégration native ouvertes. Le déplacement borné conserve un look mitigé et aucun gain causal de coût établi. Les essais déjà refusés ne sont pas à répéter sans nouvelle hypothèse.


[Coût natif du déplacement borné](./COUT_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 16 cohortes/96 fenêtres, 53843 rAF et 560 paires initiales de sept champs relus ; départs à 3 s par préparation lente compensée. 48/48 Safe conformes, Équilibré sans SLA ; contrastes par cohorte, machine partagée, sans coût causal isolé. Prototype retiré, ace9/6334 restauré exactement ; look/relecture continue, exports du candidat, physique et Windows ouverts.

[Cycles natifs du déplacement borné](./MOUVEMENT_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 32 cycles/32 vidéos et 5 728 traces CPU relus, 5024 marqueurs et 256 illustrations dérivées ; seize planches vues, look mitigé. Refus de démarrage conservé, prototype retiré et ace9/6334 restauré exactement. Coût natif et relecture continue ouverts ; aucune promotion, physique/Windows ouverts.

[Matrice native du déplacement borné](./MATRICE_NATIVE_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 16 cohortes Torche/Jet Safe/Équilibré × SL/MC × vie off/on, 32 pauses/192 PNG/96 A/A/32 retours et 224 paires de hashes relus ; 941 359 104 Float32 contrôlés finis. Seize planches vues, corps plus plein mais détail/silhouette modifiés et grain Safe persistant ; look mitigé. Prototype figé rejoué puis retiré, ace9/6334 restauré exactement. Cycles/coût natifs, exports/physique et Windows ouverts.

[Pilote natif du déplacement borné](./PILOTE_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) : Jet Safe MC + durée de vie à 3,267/6,300 s, 12 PNG/six A/A, deux retours et quatorze paires de hashes relus ; reprise +1,133 s simulée. Corps plus plein, détail adouci et grain persistant ; look mitigé. Contrat de snapshot corrigé, refus conservés ; prototype retiré et ace9/6334 restauré exactement. Matrice native complète, mouvement/coût, exports/physique et Windows ouverts.

[Déplacement borné en boucle moteur](./MOUVEMENT_ET_COUT_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 16 cohortes Torche/Jet Safe/Équilibré × SL/MC × vie off/on, 32 cycles/192 PNG/96 A/A et 32 vidéos indexées ; 96 fenêtres/54200 rAF relus. Seize planches vues : corps souvent plus plein, stries réduites mais détail/silhouette modifiés, grain Safe persistant. Coût publié par cohorte sur machine partagée, sans gain causal ni promotion. Runtime ace9/6334 conservé ; relecture continue, intégration native, exports/physique et Windows ouverts.

[Matrice du déplacement borné](./MATRICE_DEPLACEMENT_BORNE_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré, SL/MC et vie off/on à 3/6 s, 32 états/512 PNG/256 A/A ; 64 miroirs/64 retours/32 références et 224 paires de champs relus. 125 952 positions GPU et plans actifs vérifiés, limite 4 dans la borne. Huit planches relues, Jet plus plein/stries réduites mais détail/luminosité changés ; 4 cellules retenue pour mouvement/coût, look final ouvert. Runtime ace9/6334 conservé, native/exports/physique et Windows ouverts.

[Déplacement borné](./PILOTE_DEPLACEMENT_BORNE_CELLULES_R2_2026_10_14.md) : Jet MC Safe 3 s, 12 288 positions GPU/28 PNG et copie sans limite exacte ; bornes 1/2/4 cellules relues. Stries réduites, détail adouci, grain Safe persistant ; limite 4 candidate à comparaison plus large, look mitigé. Runtime ace9/6334 conservé ; Torche/Équilibré/3–6 s, mouvement/coût/native et Windows ouverts.

Le [diagnostic des stries](./DIAGNOSTIC_STRIES_JET_R2_2026_10_14.md) reçoit depuis trois volumes décodés, 12 288 positions GPU et 32 PNG. Le fuel est nul et l’émission gazeuse conserve les stries ; la température du sampler diffère fortement du champ brut. Des coupes actives et vues neutres appariées sur leurs sources précisent le diagnostic, sans preuve de cause complète ou de qualité. Le prochain pilote borne le déplacement de rendu par la vitesse en cellules ; les champs et l’optique restent les témoins.

L’[alignement du sampler de vie](./ALIGNEMENT_ECHANTILLONNAGE_VIE_R2_2026_10_14.md) est maintenant relu sur Torche/Jet Safe/Équilibré à 3/6 s : 96 PNG, volume inchangé aux positions testées, interpolation CPU/GPU dans la borne. Certaines langues du Jet deviennent plus lisibles ; Torche change sensiblement de silhouette et le grain Safe reste visible. La [boucle moteur QA](./MOUVEMENT_ET_COUT_ALIGNEMENT_VIE_R2_2026_10_14.md) fournit depuis huit cycles et 24 fenêtres relus : Équilibré +0,7–1,9 % Torche/+0,2–1,7 % Jet d’intervalles moyens sur machine partagée. Grain et silhouette mitigée conduisent à un NO-GO de promotion ; l’intégration native reste ouverte.

S, M, L et XL expriment des efforts relatifs incluant intégration et preuves, sans délai promis. Les lots gardent les dépendances de la [roadmap R0–R7](./ROADMAP_IA_EFFORT_2026_10_10.md).

| Ordre | Effort | Livraison | Critère de sortie |
| --- | --- | --- | --- |
| 1. Détail et mouvement | M puis L conditionnel | Essai ciblé de décalage temporel et moyenne, Torche/Jet Safe et Équilibré, à budget constant ; ensuite cycles et caméra en mouvement normal. | Silhouette et langues fines lisibles ; champs et horloge caractérisés ; séquences relues ; coût complet ; décision explicite. |
| 2. Fluidité mesurée | M | Mesures appariées des options retenues, viewport et DPR constants. | Publier pixels rendus, sous-pas exécutés, temps simulé par seconde réelle, intervalles rAF, coûts GPU disponibles et mémoire. Rejouer la baseline après tout changement runtime. |
| 3. Lumière et décor | L | Source mobile puis coupée devant des receveurs neutres. | Volume et surfaces cohérents, cache invalidé correctement, absence de scintillement introduit, préparation incluse dans le coût. |
| 4. Recettes et création | L | Qualifier les recettes existantes ; traiter ensuite burst, ignition différée et forces ciblées séparément. | Timeline reproductible, prises A/B, historique, sauvegarde/restauration et migrations vérifiés. |
| 5. Réutilisation | M à L | Étendre exports, séquences et exemple Three.js aux options retenues. | Fichiers réellement reçus puis relus, continuation, assets, annulation et destruction des ressources vérifiés. |
| 6. Architecture et physique | XL conditionnel | R3b/R4b, puis surfaces causales et qualification R6/R7. | Gates numériques et Windows satisfaites ; gain complet démontré ; bilans et rollback ; contrats physiques publiés. |

La campagne Windows reste un travail distinct à exécuter sur sa machine cible. La sparse grid n’est ouverte qu’après un gain complet de collecte démontré ; le port Slang 3D attend parité et diagnostics. Planar2D reste disponible. Les readbacks demeurent limités aux phases explicitement déclenchées. L’ensemble R0–R7 reste ouvert.
