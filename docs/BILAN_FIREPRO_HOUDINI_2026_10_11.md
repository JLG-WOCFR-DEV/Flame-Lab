# Flame Lab face à Fire Pro et Houdini Pyro

Bilan et recherche actualisés le **11 octobre 2026** pour Flame Lab
**0.6.6-alpha.3**. Fire Pro sert de référence navigateur, EmberGen de référence
d’atelier et d’export, Houdini de référence pour la séparation entre sources,
champs, mouvement et rendu. La priorité est de rendre les scènes existantes
plus lisibles et reproductibles, puis d’améliorer leur coût mesuré.
La [roadmap de reprise](./ROADMAP_REPRISE_2026_10_11.md) traduit ces enseignements
en lots avec critères de sortie.

## État de Flame Lab

Le socle comporte déjà deux modes conservés ensemble, une bibliothèque de
scènes, des sources et forces animées, une persistance versionnée et plusieurs
sorties. Le tableau distingue les fonctions livrées de leur qualification.

| Sujet | État acquis | Suite |
| --- | --- | --- |
| Moteurs | Volume3D Three.js/TSL par défaut ; Planar2D conservé. | Conserver leurs modules partagés et leurs validations propres. |
| Création | Jet animé, Vortex, Impulsion, Fumée soufflée ; Vent, Vortex et Impulsion nommés. | Qualifier l’esthétique des recettes, au-delà de la validité des champs. |
| Réglages et scène | Document/autosave 8, lecteurs 1–7, configuration 1, bundle 2. | Toute nouvelle valeur enregistrée exige une migration. |
| Comparaison | Deux prises en pause, images et paramètres exportés en ZIP ; réception native qualifiée sur le build 1c91/903d. | Le comparateur Look est depuis corrigé localement sur cab8/2b21. |
| Séquences et intégration | PNG/flipbooks, restauration intramoteur après bake, configuration et exemple Three.js à device partagé. | Checkpoint portable et qualification finale de tous les parcours/profils. |
| Rendu | Calibration jet/fumée, optique de flamme expérimentale, éclairage et surfaces VFX. | Grain, langues de flamme, lumière du décor et cohérence aperçu/export. |
| Optimisations | Reconstruction, profondeur réduite, lampes et collecte amortie ont des preuves locales mais des décisions de coût NO-GO. | Garder leurs défauts désactivés ; rouvrir seulement sur un diagnostic nouveau. |
| Validation | Matrice native 80 fenêtres historique ; Safe p95 18,2–18,4 ms sur son build. | Rejouer sur le runtime final ; Windows/Chrome/Edge/NVIDIA demeure ouvert. |

Sources locales : [statut machine-readable](../project-status.json),
[prises](./COMPARAISON_PRISES_R5A_2026_10_11.md),
[calibration visuelle](./CALIBRATION_SOURCES_VISUELLES_R1_2026_10_11.md),
[checkpoint](./BAKE_CHECKPOINT_R5B_2026_10_10.md),
[baseline historique](./BASELINE_ROADMAP_2026_10_10.md).

Le défaut historique Look A/A se reproduisait **sans resize** sur 1c91/903d :
8 écarts sur 20 paires Vortex, 4 sur 20 dans la scène initiale. Le premier
candidat de cadence par rendu est écarté pour récursion. La
[correction par frames Three distinctes](./CAPTURE_LOOK_FRAMES_R0A_2026_10_11.md)
passe ensuite 180 paires A/A, cinq A/B et la restitution native sur cab8/2b21.
Le détail du jet est la prochaine intention ; les anciennes preuves de
performance ne sont pas transférées à ce runtime.

## Applications de référence

Cette comparaison porte sur les fonctions documentées. Fire Pro est le seul
produit exécuté dans cette visite ; les autres sont étudiés dans leurs sources
officielles. Aucun classement de vitesse entre moteurs n’en découle.

| Référence | Apport documenté | Enseignement pour Flame Lab |
| --- | --- | --- |
| [Fire Pro](https://github.com/dgreenheck/threejs-fire-pro) | Bibliothèque et éditeur Three.js/WebGPU ; sources, forces, volume et export. | Une recette doit être une scène exploitable avec cadrage et contrôles immédiats. |
| [Houdini Pyro](https://www.sidefx.com/docs/houdini/pyro/copintro.html) | Pipelines volumétriques ; COP Pyro offre aussi un solveur 3D sparse GPU et des caches. | Séparer géométrie source, champs, opérateurs de mouvement et présentation. |
| [EmberGen](https://docs.jangafx.com/embergen/) | Atelier volumétrique interactif avec sorties images, flipbooks et VDB. | Raccourcir l’itération et préparer des exports faciles à réutiliser. |
| [Axiom](https://www.theoryaccelerated.com/) | Solveur volumétrique sparse sur GPU intégré à Houdini, avec CUDA/OpenCL/Metal et OpenVDB. | Référence d’architecture sparse ; ses gains ne se transfèrent pas automatiquement à WebGPU. |
| [NVIDIA Flow](https://docs.omniverse.nvidia.com/kit/docs/flow/latest/overview.html) | Simulation de feu/fumée sparse en temps réel et intégration USD/RTX. | Étudier gestion spatiale et budgets dans un lot isolé du lookdev. |
| [Niagara Fluids](https://dev.epicgames.com/documentation/en-us/unreal-engine/niagara-fluids-in-unreal-engine) | Templates 2D orientés jeu et 3D orientés cinématique ; bake en flipbook pour les effets coûteux. | Proposer des budgets d’usage et une sortie précalculée lorsque la simulation live est inutile. |
| [Cinema 4D Pyro](https://help.maxon.net/c4d/en-us/Content/html/GETTING_STARTED_WITH_PYRO_SIMULATION.html) | Sources depuis objets/splines, paramètres de scène et caches de volumes. | Garder les objets et la scène comme point d’entrée ; rendre le cache visible dans le parcours. |

Le panorama antérieur contient aussi Blender, FumeFX et Zibra. Le manuel
Blender n’a pas pu être relu dans cette visite ; ses caractéristiques restent
attachées à l’[étude du 10 octobre](./ETAT_ART_APPLICATIONS_FEUX_HOUDINI_2026_10_10.md).
Les prix et promesses commerciales ne servent pas à prioriser ces lots.

## Fire Pro en fonctionnement

Parcours observé dans le navigateur intégré : **Small flame → Campfire →
Quality → Rendering → Flamethrower → Export JSON**. Six captures à 1280 × 720
ont été sauvegardées puis inspectées. La première image du chargement, encore
vide, est écartée. [Fichiers et empreintes](../output/research/fire-pro-2026-10-11/evidence.json).

### 1 Petite flamme

**Fonctionnel après chargement.** La source et une force nommée sont visibles
dans la hiérarchie. La flamme reste douce et peu contrastée sur ce fond clair :
le contexte de présentation influence autant la lecture que les paramètres.

![Petite flamme](images/fire-pro-2026-10-11/01-small-flame-ready.jpg)

### 2 Feu de camp

**Fonctionnel.** Le preset associe feu, bûches, sol éclairé et cadrage. Les
langues et le halo situent immédiatement le feu dans la scène. Le pied très
lumineux appelle une comparaison d’exposition avant toute conclusion sur
la qualité de simulation.

![Feu de camp](images/fire-pro-2026-10-11/02-campfire.jpg)

### 3 Budgets de qualité

**Fonctionnel, contrôles en partie sous le pli.** Simulation et rendu ont des
budgets séparés. Le panneau expose voxels, briques, résolution vitesse/fumée,
reconstruction et pas de rayon. La hauteur de 720 pixels oblige à défiler
pour lire les derniers réglages.

![Budgets de qualité](images/fire-pro-2026-10-11/03-quality.jpg)

### 4 Flamme et fumée

**Fonctionnel.** Luminosité, opacité et couleur de flamme sont distinctes de la
densité, diffusion et auto-ombre de fumée. L’interface rend cette séparation
accessible sans reconstruire la scène.

![Réglages du rendu](images/fire-pro-2026-10-11/04-rendering.jpg)

### 5 Jet animé

**Fonctionnel.** Une buse, son mouvement et la force de turbulence forment une
recette complète, avec commande d’émission. La capture montre sa mise en scène ;
elle ne qualifie pas les conditions de paroi ou les collisions du moteur.

![Jet animé](images/fire-pro-2026-10-11/05-flamethrower.jpg)

### 6 Export

**JSON reçu et parsé.** Le dialogue propose application complète, module
JavaScript et configuration JSON. Le fichier lance-flammes reçu fait 2 640
octets, format `fire-pro`, version 11 : une source, une force, caméra et scène.
Il prescrit voxel 0,05, briques 16, vitesse/fumée à demi-résolution, filtre
quadratique, 128 pas, lumière au quart et rendu à demi-résolution.
[Configuration reçue](../output/research/fire-pro-2026-10-11/flamethrower.json).
Le réimport runtime et l’application ZIP ne sont pas exécutés ici.

![Export JSON](images/fire-pro-2026-10-11/06-export-json.jpg)

Les libellés accessibles des commandes et des paramètres sont présents.
Le passage sous le pli et les icônes compactes appellent une vérification au
clavier et à petite hauteur. La visite n’établit pas une conformité WCAG.

## Ce que Fire Pro nous apprend

La fluidité doit être évaluée avec **pixels rendus, temps simulé par seconde
réelle, coût GPU et mémoire**, en plus des FPS. Fire Pro avance au plus d’un
pas fixe de 1/60 s par appel : sous charge, la simulation ralentit. Son budget
voxel peut également couper du contenu. [Contrat de l’éditeur](https://github.com/dgreenheck/threejs-fire-pro#limitations).

Les captures soutiennent trois décisions produit : proposer des scènes
complètes, distinguer les budgets des champs et du rendu, puis rendre la
configuration directement exportable. Les mécanismes détaillés du raymarch,
de la reconstruction et du cache restent ceux de la
[lecture des sources du 10 octobre](./AUDIT_FIRE_PRO_2026_10_10.md), au commit
c284f0b13ed2234752087b8dce24f0cb38854147. Ce commit n’atteste pas le build
GitHub Pages servi aujourd’hui. Aucun shader ou asset de Fire Pro n’est
adapté dans cette actualisation.

## Comment fonctionne une flamme Houdini

### Champs et transport

Pyro représente le gaz par des volumes : `vel` pour le mouvement, `density`
pour les suies, `temperature` pour la chaleur, `flame` pour la durée de vie,
et une divergence cible pour l’expansion. La température normalisée reçoit
un sens via les températures ambiante et de référence. La projection de
pression corrige la vitesse pour respecter cette divergence et les solides.
[Champs et étapes](https://www.sidefx.com/docs/houdini/pyro/background.html).

### Vieillissement et sorties

Le workflow moderne alimente `flame`, le transporte et le fait décroître.
Une valeur initiale de 1 s’épuise en L secondes pour une durée de vie L ;
0,5 s’épuise en L/2. SideFX recommande une fusion Maximum à la source pour
éviter l’accumulation illimitée. Chaleur, fumée et expansion possèdent chacune
une plage et une rampe : une réaction jeune peut chauffer, puis produire des
suies plus tard. Cela donne une organisation contrôlable du pied, des langues
et du panache. L’ancien pipeline `fuel → burn → heat` est distinct de ce
workflow. [Flammes Pyro](https://www.sidefx.com/docs/houdini/pyro/flames.html).

```mermaid
flowchart LR
  S[Source de gaz] --> F[Champ flame transporté]
  F --> H[Chaleur]
  F --> D[Fumée]
  F --> X[Expansion cible]
  H --> V[Mouvement du gaz]
  X --> P[Projection de pression]
  P --> V
  V --> F
  F --> R[Rendu volumétrique]
  H --> R
  D --> R
```

Ce schéma décrit les dépendances, pas l’ordre exact des dispatches.
Le rendement visuel de cette chaîne n’établit pas à lui seul un bilan chimique.

### Forme et lumière

Le lookdev commence par source et mouvement global, puis ajoute les détails
avec turbulence, disturbance et shredding. Les champs de contrôle permettent
de localiser ces opérateurs. La silhouette doit rester lisible avant
l’ajout de bruit. [Workflow Pyro](https://www.sidefx.com/docs/houdini/pyro/lookdev.html).

Le shader distingue absorption de fumée et émission. Le composant Fire utilise
la température par défaut pour intensité et couleur ; `flame` peut servir de
masque ou de champ d’émission. Le visualiseur multifield a ses propres réglages.
Pyro Bake Volume rapproche aperçu et rendu, et peut préparer un volume de
lumière diffusée. [Shading et rendu](https://www.sidefx.com/docs/houdini/pyro/shading.html).

### Calcul sparse et GPU

Les chemins Pyro doivent être comparés séparément. Le framework SOP/DOP sparse
utilise des tuiles actives et une marge ; le mode Minimal OpenCL a un contrat
spécifique. COP Pyro est aussi **3D sparse GPU** et propose caches,
checkpoints et ajustement live. Le terme COP ne désigne donc pas ici un feu 2D.
[Activation sparse](https://www.sidefx.com/docs/houdini/pyro/sparsity.html),
[COP Pyro](https://www.sidefx.com/docs/houdini/pyro/copintro.html).

Pour Flame Lab, la partie transférable est la séparation des responsabilités.
F1–F5, les recettes et les prises existent déjà. Il faut les calibrer et les
qualifier ; les rampes indépendantes peuvent ensuite faire l’objet d’un lot
isolé. Le checkpoint GPU de bake préserve désormais la flamme dans le même
moteur/device. Le document logique et le bundle ne deviennent pas pour autant
un checkpoint portable complet. Les décisions NO-GO de coût et la gate
Windows restent des dépendances de la roadmap.
