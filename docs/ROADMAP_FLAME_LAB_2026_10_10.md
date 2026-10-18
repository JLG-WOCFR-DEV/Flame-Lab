# Roadmap Flame Lab

Proposition du **10 octobre 2026**, fondée sur l’
[étude des applications et de Houdini Pyro](./ETAT_ART_APPLICATIONS_FEUX_HOUDINI_2026_10_10.md)
et l’état local de `0.6.6-alpha.3`. Complétée avec l’
[audit exécuté de Fire Pro](./AUDIT_FIRE_PRO_2026_10_10.md) : rendu, fluidité,
recettes animées et export de configuration.

## Direction

Construire un atelier navigateur où l’on prépare une scène, règle un feu,
compare ses variantes et exporte un résultat reproductible. Garder les modes
2D et 3D dans la même application et partager leurs outils de scène, de
diagnostic et de preuve. Développer ensuite les expériences de combustion
quantifiée sur une voie explicitement qualifiée.

Cette proposition ordonne les prochaines tranches produit. Elle conserve la
gate normative **`0.6.6-browser-scripted-rigid-motion-campaign-validation`**
sur Windows 11, Chrome/Edge et NVIDIA. Elle ne certifie ni cette gate, ni la
matrice de performance courante, ni un nouveau modèle physique.
Le détail normatif reste dans la [roadmap active](./ROADMAP_ACTIVE.md).

## Actualisation du 11 octobre

La première tranche de forces R5a ajoute Vent, Vortex et Impulsion en temps
simulé, huit forces maximum. Writer/autosave 7, lecteurs 1–6, bundle 2.
La qualification locale CPU/GPU est distincte des recettes animées et de
la matrice finale ; voir le [dossier de forces](./FORCES_R5A_2026_10_11.md). Les anciens
bilans du point de départ ci-dessous restent datés du 10 octobre.
Les expériences R2b/R2c/R4a en NO-GO conservent leur défaut désactivé.

Les [sources directionnelles R5a](./SOURCES_DIRECTIONNELLES_R5A_2026_10_11.md)
ajoutent maintenant le jet à balayage, le vortex, l’impulsion et la fumée
soufflée. Writer/autosave courant 8, lecteurs 1–7 ; contrats, campagnes GPU
Safe/Équilibré et parcours natif passent. Comparaisons visuelles, profils
restants, checkpoint/séquence longue et matrice finale restent ouverts.

## Point de départ

| Sujet | État acquis | Travail restant |
| --- | --- | --- |
| Champ flamme | F1–F5 implémentés, tests locaux et campagne GPU ; défaut désactivé. | Calibration combinée, scènes/profils et coût de frame entière. |
| Domaine actif | F6a : parité locale, coût NO-GO, désactivé. | Démontrer un bénéfice complet avant d’ouvrir F6b. |
| Rendu | Température, transmittance, bornage du rayon, éclairages et surfaces VFX. | Forme moins diffuse, stabilité du détail, cohérence entre aperçu et export. |
| Atelier | Bibliothèques Effets/Scènes, guides Nappe/Bois/Pièce et cadrages. | Comparaison, chapitres, réception des exports et qualification des recettes. |
| Persistance | Document/autosave v6, lecteurs v1–v5, bundle v2. | Décider du contrat des nouveaux champs avant tout checkpoint complet. |
| Physique | Oracles CPU et preuves GPU limitées à des fixtures documentées. | Convergence, bilans longs, cas appariés et limites explicites. |

Les réserves VFX de bois et de film sont déjà présentes. Elles ne sont pas à
réimplémenter sous un nouveau nom. Une future source causale devra apporter
un comportement et des bilans supplémentaires.

## Ordre des lots

Les tailles sont relatives : **S** correspond à une expérience isolée,
**M** à une fonctionnalité et sa campagne, **L** à une évolution de modèle ou
d’architecture. Ce ne sont pas des engagements calendaires.

| Lot | Priorité et taille | Livrable | Dépendance | Preuve de sortie |
| --- | --- | --- | --- | --- |
| **R0 — Références reproductibles** | P0 · M | Recettes/caméras/temps fixes et mesures du build courant ; campagne Windows rigide conservée. | État actuel. | Provenance du build et du renderer, captures et mesures brutes ; matrice 8×2 complète avant toute nouvelle affirmation globale de performance. |
| **R1 — Calibration des flammes** | P1 · M | Torche et jet de référence, puis variantes Nappe/Bois/Pièce utilisant F1–F5. | R0 local. | Ablations à temps identique, résultats visuels approuvables, coût total par profil et retour au réglage actuel. |
| **R2 — Rendu et fluidité** | P1 · M/L en sous-lots | Émission/absorption, reconstruction ciblée, rendu réduit avec profondeur et lumière du décor. | Recettes R1 et référence locale R0. | Comparaisons à champs figés, pause/restore/import/reset, géométrie correctement composée, coût et mémoire mesurés. |
| **R3 — Détail de mouvement** | P2 · M/L | Une amélioration ciblée du transport ou d’une force, choisie après diagnostic. | R1 et diagnostic de pression ; gate normative avant extension du solveur. | Détail durable sans dérive excessive, contrôle de divergence/résidu, mémoire et coût bornés, défaut historique disponible. |
| **R4 — Domaine actif rentable** | P2 · L | Collecte amortie des bornes, si l’expérience démontre un gain ; F6b conditionnel. | R0 et diagnostic F6a. | Parité, couverture du support et gain de coût complet reproductible, y compris cas défavorable. |
| **R5 — Scènes et sorties** | P1 après R1/R2 · M ; intégration P2 | Trois scènes qualifiées, recettes animées, comparaison et sorties fiables ; configuration Three.js ensuite. | Recettes et rendu stabilisés. | Aller-retour de scène, réception et lecture des fichiers, bake annulable, historique/migrations et lifecycle de l’intégration. |
| **R6 — Sources de surface causales** | P3 · L | Propagation et consommation de surface avec inventaires définis, avant couplage physique 3D. | R5, gate normative et oracle CPU. | Même état initial, stock borné, non-négativité, convergence et parité CPU/GPU selon le contrat choisi. |
| **R7 — Qualification scientifique** | P3 · L | Modèle thermique/réactif borné, cas de référence et rapports de validation. | R6 et gates numériques spécifiques. | Bilans masse/énergie, comparaison eau/témoin appariée, convergence spatiale/temporelle et domaine de validité publié. |

L’ordre de travail recommandé est **R0 → R1 → R2 → R5** pour obtenir un gain
utilisateur rapidement. R3 et R4 sont des expériences séparées, engagées sur
la base d’un diagnostic. R6/R7 demandent leurs propres gates ; ils ne doivent
pas bloquer les améliorations visuelles qualifiées.

## R0 Références reproductibles

Figer une recette, un seed, un temps simulé, une caméra, une résolution et un
profil pour chaque capture. Attester les sources et le renderer qui les
exécute. Séparer les mesures de compute, de rendu et de frame entière.
Pour la comparaison Fire Pro, mesurer aussi le temps simulé par seconde
réelle, les pas effectués et le temps abandonné ; son API limite l’avancement
à un pas fixe par appel. Aligner pixels réellement rendus, taille de voxel,
grilles de vitesse/fumée, éclairage et états pause/profiler. Un nombre de
FPS ou un budget maximal de voxels ne suffit pas à établir une équivalence.
La campagne locale du 9 octobre reste une preuve de parité et de coût de
phase ; elle ne devient pas rétroactivement une baseline globale.

Rejouer la matrice 8 scénarios × 2 profils sur l’arbre courant. Conserver le
budget existant de Safe : médiane au moins 55 FPS et frame p95 au plus 20 ms
dans son protocole ; Balanced reste mesuré sans SLA. Les certifications
historiques restent attachées à leurs empreintes.
[Automatisation navigateur](./BROWSER_BASELINE_AUTOMATION.md),
[handoff et limites](./HANDOFF_GROK.md).

La campagne rigide Windows doit exécuter le warp réel, la vitesse de paroi et
les conditions relatives, avec restauration de scène et champs disponibles.
Une passe CPU ou un replay Apple Metal ne clôt pas cette gate.
[Campagne rigide](./RIGID_MOTION_VALIDATION_CAMPAIGN.md).

## R1 Calibration des flammes

Commencer par torche et jet, puis par les trois scènes existantes. Comparer
successivement durée de vie, chaleur, fumée, expansion, shredding et maintien
du jet, avant de combiner leurs effets. Utiliser les mêmes instants simulés
et cadrages ; conserver une variante avec chaque ajout désactivé.

Les critères visuels sont : pied du feu lisible, langues qui se détachent,
fumée qui subsiste après coupure de la source, jet initial reconnaissable,
panache contenu dans le domaine. Une hausse du nombre de voxels ou des pas
de raymarch ne doit pas masquer l’effet du réglage évalué.

Premier livrable : quelques recettes comparables, avec images, paramètres,
coût et limites. Si la parabole fixe de fumée empêche une séparation utile,
ouvrir ensuite un lot isolé de plages/rampes indépendantes. Toute nouvelle
valeur persistée demande schéma, migration et tests de restauration.
F1–F5 deviennent des candidats au défaut seulement après qualification.
[Roadmap du champ flamme](./ROADMAP_FLAMME_FIREPRO_HOUDINI_2026_10_05.md).

## R2 Rendu de flamme

Évaluer un masque optionnel de durée de vie pour limiter l’émission lumineuse,
tout en conservant la température pour la couleur lorsque cela convient.
Régler séparément l’intensité, la palette et l’absorption de fumée. Ce sont des
contrôles artistiques tant qu’aucune calibration radiométrique n’est faite.
Houdini utilise lui aussi la température par défaut : son intérêt est la
séparation des contrôles, pas une obligation d’utiliser `flame` partout.

Les champs flamme actuels ne sont pas sauvegardés. Un import/restore doit donc
conserver une voie de rendu définie lorsque ce champ manque. Tester également
l’occupation utilisée pour accélérer le rayon : une nouvelle zone émissive ne
doit pas disparaître parce qu’elle contient peu de fumée. Décider séparément
de la sérialisation ; ne pas changer le bundle à l’occasion d’un réglage shader.

Comparer à champs figés les fonds clair/sombre, trois cadrages, les profils
et les chemins d’export. Mesurer scintillement, saturation, silhouette et
coût. Garder le rendu actuel comme rollback.

L’audit Fire Pro précise ce lot en quatre expériences indépendantes :

| Sous-lot | Intention | Validation et rollback |
| --- | --- | --- |
| **R2a — Émission et absorption** | Évaluer la durée de vie comme masque d’émission et une absorption cohérente avec cette émission. | Même état optique, pas de saturation incontrôlée ; occupation et fallback des snapshots sans flamme ; voie actuelle conservée. |
| **R2b — Reconstruction** | Tester un filtre plus doux ciblé sur la flamme, avec traitement séparé de la fumée. | Comparaison trilinear/filtre candidat, détail et halos aux bords, échantillons et coût complets ; pas de hausse cachée du budget. |
| **R2c — Rendu réduit** | Prototyper un raymarch interactif réduit, avec reprise/composition tenant compte de la profondeur opaque. | Géométrie devant/dans/derrière, plans fins, caméra et resize ; API Three.js pinée disponible, allocations/libération bornées, gain de frame entière ; rendu actuel et captures haute qualité disponibles. |
| **R2d — Lumière du décor** | Harmoniser lumière volumétrique, objets et surfaces ; étudier un cache grossier avec invalidation explicite. | Sources mobiles et coupure, stabilité temporelle, coût mémoire/dispatch ; aucune réduction GPU relue par frame, éclairage actuel conservé. |

Commencer par R2a, puis R2b. Évaluer R2c si le rendu domine les mesures R0 ;
R2d reste un lot distinct. Les choix de Fire Pro sont des hypothèses à tester,
pas une prescription de recopier ses coefficients ou sa politique de readback.

## R3 Détail et pression

Identifier d’abord si la perte de structure vient du transport, de la
projection, des sources ou du rendu. Le MacCormack existant est déjà une
variante expérimentale coûteuse ; comparer ses artefacts avant d’ajouter
une autre méthode. Les diagnostics de pression existants permettent un
sweep depuis le même RHS et la même initialisation.
[Convergence de pression](./PRESSURE_CONVERGENCE_DIAGNOSTICS.md).

Une disturbance masquée ou un confinement de vorticité peut former une
première expérience bornée. L’advection-reflection et une projection multigrille
3D sont des études ultérieures : mémoire supplémentaire, stabilité, collisions
et parité doivent être spécifiées. Une seule intention technique par tranche,
sans combiner nouveau solveur, collisions mobiles et chimie.

Fire Pro fournit également une référence pour séparer résolution de flamme,
fumée et vitesse/pression. Cette multirésolution appartient à un futur lot
R3 distinct : interfaces de transport/projection, transferts entre grilles,
collisions et critères de convergence sont à spécifier. Elle ne s’ajoute pas
au prototype de rendu réduit R2c et ne modifie pas le solveur par défaut.

## R4 Domaine actif

F6a reste **NO-GO** : son calcul de bornes et son transport coûtent davantage
que le dense dans les fixtures mesurées. La prochaine expérience cherche à
amortir la collecte dans une passe déjà utile, sans nouveau readback par frame.
Elle ne doit pas démarrer directement une allocation sparse complète.

Spécifier le support nécessaire aux sources, à la flamme, au transport et à
la vitesse, ses marges de déplacement et ses interactions avec les collisions.
Une boîte fondée uniquement sur le visible est insuffisante. Le caractère
global de la pression interdit de présumer qu’un solveur tronqué est équivalent.
Tester support immobile, mobile, déconnecté, plein, voisin d’un bord, reset
et restore. Borner le pool et prévoir le retour dense en cas de dépassement.

La décision demande plusieurs replays valides, coût de collecte inclus,
gain de compute supérieur à la variabilité mesurée et absence de régression
matérielle de frame p95. Définir les seuils avant la campagne et publier aussi
le cas défavorable. Si le bénéfice manque, conserver le dense et clore cette
expérience. F6b reste conditionné à cette preuve.
[Diagnostic F6](./DIAGNOSTIC_COUT_CHAMP_FLAMME_F6.md).

## R5 Scènes et exports

Qualifier Nappe, Bois et Pièce avec les recettes R1/R2, les cadrages existants
et des étapes simples : préparation, allumage, développement, coupure de
source et refroidissement visuel. Ajouter une comparaison de prises qui
conserve leurs paramètres et leur temps simulé.

**R5a** étend les recettes avec des actions claires et des forces nommées :
source directionnelle animée, vortex, impulsion et fumée autonome. Réutiliser
les émetteurs, la timeline et l’historique existants. Chaque nouveau paramètre
persistant a son schéma et ses migrations ; les trajectoires de démonstration
suivent le temps simulé. Une source animée ne qualifie pas à elle seule une
collision mobile. Préserver le mode de création simple et rendre les
réglages détaillés accessibles sans saturer le viewport.

Priorité aux séquences d’images et flipbooks utilisables dans un outil cible.
Vérifier dimensions, alpha, durée, cadence, numérotation et lecture effective
du fichier. Ne pas conclure à une exportation réussie à partir du seul clic.
Tester annulation et erreur ; restaurer la scène et les champs disponibles.
Un checkpoint complet devra aussi définir le sort de la flamme transitoire
et de l’état des sources, sans inventer une continuité après restauration.

L’export VDB est une tranche ultérieure : métadonnées des champs, transformée
monde, budget mémoire et validation d’import dans un destinataire. Les lectures
GPU nécessaires restent explicites. Une compression de volumes précalculés
ne remplace pas cette qualification.

**R5c**, après qualification des sorties existantes en R5b, évalue un export de
configuration puis un exemple d’intégration à une scène Three.js. Le runtime
réutilise le renderer/device du backend actif et garde un lifecycle explicite.
Définir le chargement des assets et le traitement des champs transitoires ;
tester réception, réimport, version incompatible et initialisation annulée.
Ce lot garde le bundle `.flame-scene` versionné et le dépôt 2D/3D commun.
L’export Fire Pro sert de référence de parcours, sans extraction des anciens
projets abandonnés ni reprise de son format comme format Flame Lab.

## R6 et R7 Sources et modèle physique

La première évolution de surface sépare réseau de propagation, stock restant
et quantité source injectée dans le gaz. Définir si ces quantités sont
artistiques ou physiques. Pour un modèle quantifié, préciser unités,
transfert thermique, pertes et conversion du combustible avant l’implémentation
GPU. L’oracle CPU est une étape de vérification, pas une certification runtime.

Le laboratoire liquide 2D est le premier terrain pour les bilans longs,
l’hydrostatique, la convergence et les paires eau/témoin depuis le même état.
Ses résultats actuels sont limités aux fixtures ; ils ne qualifient pas un
couplage liquide/flamme 3D. Une extension réactive 3D devra suivre carburant,
oxygène, produits et enthalpie, avec non-négativité et bilans explicites.
[Roadmap liquide](./ROADMAP_FLAME_LAB_2D_2026_09_25.md),
[modèle](./LIQUID_MODEL.md), [preuves](./LIQUID_BROWSER_VALIDATION.md).

Avant de parler d’extinction physique, montrer une réaction qui cesse selon
le modèle, une comparaison appariée et des bornes de convergence. Avant de
parler de ventilation d’incendie, qualifier les parois, ouvertures et flux de
la pièce. Les références FDS servent à concevoir des comparaisons compatibles,
sans transformer Flame Lab en outil d’ingénierie incendie par déclaration.

## Travaux différés

F6b sparse complet, plusieurs solides mobiles, géométries déformables,
cut-cells mobiles exactes, liquide 3D et port Slang 3D attendent leurs
prérequis. Les réglages physiques, le solveur et le rendu restent des tranches
distinctes. Aucun readback volumique ni rebuild collision par frame n’est
ajouté ; diagnostics et campagnes sont explicitement déclenchés.

## Vérification de cette livraison

Cette livraison porte sur l’étude et la planification. Le contrôle
`npm run validate:project` a réussi avant la modification. Le contrôle final
et l’intégrité du manifeste sont consignés après rédaction. Aucun essai
comparatif des applications concurrentes, nouveau build runtime, benchmark
GPU ou résultat de validation physique n’est produit par cette étude.
