# Applications de feu et fonctionnement de Houdini Pyro

Actualisation : [bilan et visite du 11 octobre](./BILAN_FIREPRO_HOUDINI_2026_10_11.md),
avec six captures nouvelles et configuration du lance-flammes reçue ;
[roadmap de reprise](./ROADMAP_REPRISE_2026_10_11.md). Les observations et
preuves du 10 octobre ci-dessous conservent leur date. Le checkpoint de bake
préserve depuis la flamme dans le même moteur/device, sans rendre le bundle
un checkpoint portable complet.


Recherche du **10 octobre 2026**, pour Flame Lab `0.6.6-alpha.3`.

## Conclusion

La direction proposée est un atelier de scènes de feu dans le navigateur :
sources faciles à placer, flammes contrôlables, fumée lisible, cadrages et
exports reproductibles. **Fire Pro est la référence navigateur prioritaire**
pour le rendu, la fluidité et les possibilités de création ; EmberGen est
une référence de workflow et Houdini de séparation des champs, des opérateurs
et du rendu. L’[inspection Fire Pro](./AUDIT_FIRE_PRO_2026_10_10.md) apporte
des captures actuelles, une réception JSON vérifiée et une lecture des sources.
Les moteurs
sparse apportent des pistes d’architecture, à évaluer par leur coût complet.

Les travaux scientifiques constituent une autre grille d’évaluation : bilans
de masse et d’énergie, convergence, conditions aux limites et comparaison à
des cas de référence. Une belle flamme ne démontre pas ces propriétés.
La [roadmap associée](./ROADMAP_FLAME_LAB_2026_10_10.md) distingue les preuves
visuelles, les mesures de runtime et la qualification du modèle.

## Méthode et limites

L’étude utilise les documentations des éditeurs et les publications originales,
consultées le 10 octobre 2026. Fire Pro a été inspecté en fonctionnement dans
le navigateur intégré ; les autres applications relèvent d’une étude
documentaire. Les applications n’ont pas été exécutées dans un protocole
commun : ce document compare des fonctions et des
architectures documentées, sans classement de vitesse ou de réalisme.
Les démonstrations commerciales ne sont pas des benchmarks indépendants.
Les tarifs et les versions commerciales ne sont pas comparés.

L’état local vient du dépôt et des preuves archivées. Les recherches du
[29 septembre](./BILAN_CONCURRENTIEL_2026_09_29.md), du
[2 octobre](./ROADMAP_EXPERIENCE_FEUX_2026_10_02.md) et du
[5 octobre](./ROADMAP_FLAMME_FIREPRO_HOUDINI_2026_10_05.md) restent datées.
La distinction entre les chemins Pyro ci-dessous précise notamment les
anciennes formulations générales sur le sparse et OpenCL.

## Applications et moteurs

| Application | Fonctionnement documenté | Enseignement pour Flame Lab |
| --- | --- | --- |
| **Fire Pro** | Éditeur navigateur Three.js/WebGPU exécuté dans cette étude : recettes, sources, forces, contrôles de rendu/qualité, profiler et export JSON reçu. Sources publiques inspectées. | Prioriser émission/absorption, reconstruction, lumière du décor et budgets distincts ; étudier le rendu réduit avant d’attribuer tous les gains au sparse. [Audit et preuves](./AUDIT_FIRE_PRO_2026_10_10.md). |
| **Houdini Pyro** | Outils de construction de sources, simulation volumétrique, champs et rendu séparés. Plusieurs chemins SOP/DOP et COP coexistent ; voir la section suivante. | Organiser les réglages autour d’une cause et d’un effet observables ; distinguer source, transport, émission lumineuse et fumée. |
| **EmberGen** | Simulation volumétrique interactive, graphe de nœuds, sources et collisions ; sorties en images/flipbooks et VDB. Les réglages exposent notamment combustible, température, fumée et expansion. | Réduire le temps entre une modification et son aperçu ; proposer quelques recettes utiles puis les contrôles détaillés. [Documentation](https://docs.jangafx.com/), [nœuds](https://docs.jangafx.com/embergen/pages/references/node_list.html). |
| **Axiom** | Solveur sparse accéléré sur GPU, intégré à Houdini ; l’éditeur documente CUDA, OpenCL, Metal et OpenVDB. | Étudier l’activation spatiale et les transferts de champs. Ses performances annoncées ne prédisent pas celles d’une implémentation WebGPU. [Éditeur](https://www.theoryaccelerated.com/). |
| **Cinema 4D Pyro** | Sources depuis objets ou splines, simulation intégrée au logiciel, mise en cache de volumes et workflow de rendu. | Une scène et ses objets doivent rester le point d’entrée du feu ; l’utilisateur doit pouvoir préparer, simuler, mettre en cache et rendre. [Simulation](https://www.maxon.net/en/cinema-4d/features/simulation), [guide Pyro](https://help.maxon.net/c4d/en-us/Content/html/GETTING_STARTED_WITH_PYRO_SIMULATION.html). |
| **Blender, simulation de gaz** | Le manuel expose vitesse de réaction, fumée produite par les flammes, vorticité et températures liées à la flottabilité. | Comparer les formes produites par des contrôles intelligibles plutôt que multiplier des paramètres sans fixture. [Manuel officiel](https://docs.blender.org/manual/en/5.4/physics/fluid/type/domain/settings.html). |
| **Unreal Niagara Fluids** | Templates de gaz et liquides 2D/3D ; compromis explicite entre effets interactifs, volumes 3D coûteux et flipbooks précalculés. | Assumer plusieurs budgets de qualité ; offrir un bake lorsque la simulation continue n’est pas nécessaire. [Référence officielle](https://dev.epicgames.com/documentation/unreal-engine/niagara-fluids-reference-in-unreal-engine). |
| **Zibra Smoke & Fire** | Effets volumétriques interactifs dans Unity, sources colorées, collisions avec géométries animées, forces et éclairage du feu. | Soigner l’interaction avec les objets et la lecture immédiate des effets. Ces fonctions ne constituent pas une validation de combustion physique. [Éditeur](https://www.zibra.ai/zibra-liquid-smoke-effects). |
| **FumeFX** | Simulation puis caches, raffinement wavelet et retiming ; grille adaptative avec seuils et marge. La documentation avertit que supprimer des cellules contenant seulement de la vitesse peut changer le roulement de la fumée. | Un domaine actif ne peut pas être défini uniquement par les voxels visiblement lumineux. [Paramètres officiels](https://docs.afterworks.com/FumeFX6C4D/General%20Parameters.htm). |

Deux technologies complètent cette comparaison. **NVIDIA Flow** est une
bibliothèque de simulation sparse GPU de feu/fumée : allocation dynamique par
blocs, pool borné et opérateurs séparés. Sa documentation présente des shaders
HLSL et des interfaces Vulkan/DX12 ; elle ne décrit pas une intégration WebGPU
directe. [Documentation Flow](https://nvidia-omniverse.github.io/PhysX/flow/index.html).

**ZibraVDB** traite la compression, la décompression et la lecture de volumes
précalculés. Cette voie est utile pour distribuer un effet lourd déjà simulé,
mais ne remplace pas le solveur interactif. [Glossaire de l’éditeur](https://www.zibra.ai/blog-posts/zibravdb-glossary).

Pour la recherche sur les incendies, **FDS et Smokeview** forment une référence
distincte : FDS simule notamment le transport de chaleur et de fumée à faible
vitesse, et publie des guides de vérification et de validation. Une comparaison
avec FDS exige de définir des grandeurs, unités et conditions compatibles.
[Projet NIST](https://pages.nist.gov/fds-smv/), [manuels](https://pages.nist.gov/fds/manuals.html).

## Comment fonctionne une flamme Houdini

### Les champs

Le modèle Pyro documenté sépare vitesse, densité de fumée, température,
durée de vie de flamme et divergence cible. La pression sert à corriger la
vitesse ; les champs de collision et de vitesse de paroi décrivent les solides.
La température simulée est normalisée, avec conversion définie par des
températures ambiante et de référence. Le volume lumineux rendu n’est donc
pas, à lui seul, une frontière de combustion mesurée.
[Champs et étapes Pyro](https://www.sidefx.com/docs/houdini/pyro/background.html).

### La durée de vie de flamme

Dans le workflow moderne décrit par SideFX, `flame` est un scalaire transporté
par le fluide, qui représente une durée de vie restante. Une source l’alimente
et le solveur le fait décroître. Une valeur initiale de 1 correspond à la durée
de vie réglée ; 0,5 à la moitié. Les sorties fumée, chaleur et expansion ont
chacune une plage et une rampe de réponse : elles peuvent ainsi se produire
à des moments différents de la vie de la flamme.

Ce fonctionnement explique comment obtenir un pied lumineux, des langues
qui se détachent, puis une fumée qui survit au feu. Il ne requiert pas de
résoudre partout une chimie détaillée. SideFX distingue ce workflow des
anciens champs `fuel`, `burn` et `heat` ; les sources peuvent être préparées
en amont. [Guide des flammes](https://www.sidefx.com/docs/houdini/pyro/flames.html).

### Le mouvement

La documentation générale décrit transport des champs, vieillissement de la
flamme, sources, forces et projection de pression. La flottabilité fait monter
le gaz chaud ; une divergence cible positive produit de l’expansion.
L’ordre et les discrétisations exacts appartiennent au solveur choisi.
[Étapes de simulation](https://www.sidefx.com/docs/houdini/pyro/background.html).

Le lookdev distingue le mouvement global de ses détails. La turbulence crée
des structures larges, la disturbance apporte des accélérations locales, et le
shredding change la direction de la vitesse en conservant sa norme. Des champs
de contrôle et des rampes limitent ces effets à certaines régions. Leur intérêt
est de préserver une silhouette lisible au lieu d’agiter uniformément tout le
volume. [Guide de lookdev](https://www.sidefx.com/docs/houdini/pyro/lookdev.html).

### Plusieurs chemins de calcul

| Chemin Houdini | Particularité documentée | Conséquence pour notre comparaison |
| --- | --- | --- |
| **Pyro SOP/DOP sparse** | Activation par tuiles ; densité et flamme servent de références par défaut, avec marge autour de la zone active. Ce framework documente une restriction OpenCL. | La marge et les champs d’activation font partie du modèle numérique. [Sparsity](https://www.sidefx.com/docs/houdini/pyro/sparsity.html). |
| **Pyro SOP Minimal OpenCL** | Chemin GPU dense ; plusieurs fonctions sont désactivées pour maintenir les données en mémoire GPU, dont le cache de simulation de ce mode. | Le dense GPU reste un choix documenté même dans un outil professionnel. [Pyro Solver SOP](https://www.sidefx.com/docs/houdini/nodes/sop/pyrosolver.html). |
| **COP Pyro** | Solveur de volumes **3D sparse sur GPU**, avec mode live et workflow de caches/checkpoints ; champs de collision animés et vitesse associée. | L’affirmation « le sparse de Houdini est CPU » ne couvre pas tous ses chemins actuels. COP ne signifie pas ici simulation de feu 2D. [Introduction COP Pyro](https://www.sidefx.com/docs/houdini/pyro/copintro.html). |

COP Pyro expose aussi la projection de pression, les seuils d’activation et
l’advection-reflection. Cette dernière conserve une information supplémentaire
de vitesse pour réintroduire une partie du mouvement retiré par la projection.
Elle a un coût mémoire et des limites de stabilité. Le mode live est documenté
comme indépendant de la timeline et non déterministe ; ce comportement ne
convient pas tel quel aux captures reproductibles de Flame Lab.
[Paramètres du bloc Pyro](https://www.sidefx.com/docs/houdini/nodes/cop/pyro_block_end.html).

### La lumière et la matière

Le shader Pyro sépare absorption de fumée, couleur et intensité d’émission.
Le feu utilise **la température par défaut** pour sa couleur et son intensité ;
le champ choisi et les masques sont configurables. Une émission pilotée ou
masquée par `flame` est donc une possibilité de lookdev, pas une règle unique
de Houdini. Pyro Bake Volume prépare également des champs pour l’aperçu et le
rendu. [Shading Pyro](https://www.sidefx.com/docs/houdini/pyro/shading.html).

EmberGen fait lui aussi une distinction utile : les VDB sont exportés après
le traitement de volume et avant les étapes ultérieures de lumière et de
shading. Un effet de netteté limité au raymarch ne modifie pas le VDB exporté.
[Export VDB](https://docs.jangafx.com/embergen/pages/references/How-To%20Guides/exportVDB.html),
[référence des nœuds](https://docs.jangafx.com/embergen/pages/references/node_list.html).

### Le combustible solide

Pyro Source Spread propose une simulation sur nuage de points : diffusion de
température, réserve de combustible, quantité brûlée et noircissement cumulé.
Elle peut fournir les sources du gaz Pyro. Le principe transférable est une
source de surface évolutive, distincte du transport volumétrique. Cette
documentation ne prouve pas une pyrolyse physique du bois pour notre modèle.
[Pyro Source Spread](https://www.sidefx.com/docs/houdini/nodes/sop/pyrosourcespread.html).

## Publications utiles

| Publication | Apport | Application envisagée et limite |
| --- | --- | --- |
| Fedkiw, Stam, Jensen, **Visual Simulation of Smoke**, 2001 | Simulation eulérienne et vorticity confinement pour préserver le roulement sur des grilles grossières. | Étudier une force localisée après mesure des pertes de détail ; elle ne démontre pas la convergence physique. [Publication Stanford](https://www.graphics.stanford.edu/papers/smoke/). |
| Nguyen, Fedkiw, Jensen, **Physically Based Modeling and Animation of Fire**, 2002 | Distinction combustible gazeux/produits, expansion et rendu lumineux ; traitement de la zone bleue de réaction. | Une flamme bleue ne se réduit pas à une palette de corps noir. Toute couleur bleue actuelle reste artistique sans modèle chimique correspondant. [Publication Stanford](https://graphics.stanford.edu/papers/fire-sg02/). |
| Kim, Thuerey, James, Gross, **Wavelet Turbulence for Fluid Simulation**, 2008 | Ajout de détails cohérents à une simulation de mouvement plus grossière. | Séparer silhouette et détails ; le papier n’établit pas un budget temps réel WebGPU. [Publication Cornell](https://www.cs.cornell.edu/~tedkim/WTURB/). |
| Museth, **VDB: High-Resolution Sparse Volumes with Dynamic Topology**, 2013 | Structure de données hiérarchique pour des volumes à topologie variable. | Référence pour stockage et accès sparse ; ce n’est ni une chimie ni une garantie de vitesse du solveur GPU. [Article original](https://museth.org/Ken/Publications_files/Museth_TOG13.pdf). |
| Zehnder, Narain, Thomaszewski, **An Advection-Reflection Solver for Detail-Preserving Fluid Simulation**, 2018 | Réduction de la dissipation de mouvement liée à la projection. | Piste avancée à isoler après diagnostic de pression ; ne pas confondre le papier et chaque option commerciale portant son nom. [Page des auteurs](https://jzehnder.me/publications/advectionReflection/). |

Ces références inspirent des expériences ; elles ne permettent pas d’attribuer
le code interne d’un produit à un papier particulier sans preuve de l’éditeur.

## Écart avec Flame Lab

Le dépôt contient déjà F1–F5 : champ de durée de vie advecté, sorties chaleur et
fumée, shredding, expansion et maintien initial du jet. Ils restent opt-in.
Le champ flamme est transitoire ; les snapshots actuels ne le sauvegardent pas.
La réponse fumée utilise actuellement une parabole fixe, sans les rampes
indépendantes du workflow Houdini. Le rendu normal utilise la température ;
`flame` dispose d’une vue de diagnostic. Sources locales :
[champ flamme](../src/volume/flameField.ts),
[rendu volumétrique](../src/volume/engine/volumeRenderOps.ts),
[contrat runtime](./VOLUME3D_RUNTIME.md).

F6a calcule des bornes et évite certains calculs de transport dans une grille
toujours dense : ce n’est pas une allocation sparse comparable à Flow ou VDB.
La campagne du 9 octobre confirme sa parité sur les fixtures, mais le coût de
phase est **1,21 à 1,92 fois le dense**. Elle ne mesure pas la frame entière.
F6a reste désactivé et F6b n’est pas ouvert.
[Preuves et diagnostic F6](./DIAGNOSTIC_COUT_CHAMP_FLAMME_F6.md).

Les scènes Nappe, Bois et Pièce, la bibliothèque, les cadrages et les exports
existent déjà. Le prochain effort produit porte sur leur qualification et
leur cohérence. La réserve de bois actuelle prescrit une émission VFX ; elle
ne résout pas une combustion couplée à la chaleur, à l’oxygène et à l’eau.
La pièce présente encore des pénétrations mesurées : aucune qualification de
ventilation ou de feu de bâtiment n’est acquise.
[Bilan de reprise](./HANDOFF_GROK.md),
[état des scènes](./ROADMAP_EXPERIENCE_FEUX_2026_10_02.md).

La suite raisonnable est donc : preuves reproductibles, calibration du champ
flamme, rendu séparé, mouvement ciblé, puis optimisation conditionnée par des
gains mesurés. La [roadmap du 10 octobre](./ROADMAP_FLAME_LAB_2026_10_10.md)
décrit les lots et leurs critères de sortie.
