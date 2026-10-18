# Flamme 2D, liquides et extinction — état de l’art

Recherche effectuée le **25 septembre 2026** pour préparer l’évolution de
Flame Lab et son laboratoire 2D. Document de recherche, sans implémentation ni
certification de performance. Voir la
[roadmap et la répartition des lots](./ROADMAP_FLAME_LAB_2D_2026_09_25.md).

## 1. Conclusion pour ce projet

Une flamme interactive convaincante, un liquide qui remplit un bac et une
extinction expliquée par les transferts thermiques sont trois problèmes
distincts. Les références étudiées couvrent ces problèmes à des niveaux de
fidélité différents ; aucune des sources examinées ne constitue un moteur
WebGPU 2D directement intégrable réunissant toutes les exigences de Flame Lab.
Ce constat porte sur ce corpus, pas sur l’inexistence d’un tel projet.

La direction recommandée est de conserver le moteur de gaz MAC existant,
d’étudier un transport conservatif du liquide sur grille, puis de coupler
évaporation et réaction gazeuse. **VOF/PLIC est le candidat principal ; le choix
définitif dépend d’un prototype comparé et mesuré.** PIC/FLIP reste une alternative
crédible si les jets détachés et les éclaboussures prennent la priorité.

Cette recommandation est notre synthèse pour le code actuel. Elle ne prétend
pas qu’une méthode domine universellement les autres.

## 2. Méthode et limites de la recherche

Le corpus associe publications et pages d’auteurs, dépôts GitHub, documentation
officielle, articles techniques de développeurs et messages sociaux de leurs
auteurs. Les recherches ont notamment porté sur :

- `2D fire simulation WebGPU liquid combustion github` ;
- `fire simulation fuel water 2D github liquid` ;
- `2D fire fluid simulation WebGPU demo youtube` ;
- FLIP/APIC, VOF, SPH, évaporation, combustion de gouttes et suppression par eau ;
- annonces de développeurs sur Reddit, YouTube, Bluesky et recherche sur X.

Les pages accessibles ont été lues. Les dépôts ont été examinés au niveau de
leurs descriptions, exigences et licences affichées, sans audit complet du
code. Les démonstrations n’ont pas été exécutées ni chronométrées. Les vidéos
sont des références identifiées par leurs pages et descriptions, pas une
analyse image par image. Les chiffres de popularité et performances annoncées
par les auteurs ne servent pas de critères de sélection.

Le message Bluesky d’Unity a été retrouvé dans l’index de recherche ; son
ouverture directe a échoué. Son contenu technique est recoupé avec l’article
primaire signé par Sørb. La recherche sur X n’a pas fourni de source primaire
suffisamment vérifiable retenue ici. La bande-annonce YouTube de The Fluid Toy
n’a pas pu être ouverte ; le dépôt et le message de l’auteur restent accessibles.
Les dates de crawl ne sont jamais assimilées aux dates de publication.

## 3. Ce que le code possède déjà

| Domaine | État observé dans Flame Lab | Conséquence |
|---|---|---|
| Gaz 2D | WebGPU natif, MAC, BFECC borné, multigrille, obstacles SDF | Base à conserver dans le projet commun |
| Réaction | Fuel, température, suie, oxygène ; oxygène relaxé localement vers 1, refroidissement empirique et clamps dans `shaders/react_obstacle.slang` | Une base graphique existe, sans inventaire thermochimique complet ; ce réapprovisionnement doit être remplacé dans le modèle réactif |
| Source | `shaders/inject_mac.slang` réapprovisionne le fuel par un `max` local | Le débit actuel n’est pas une quantité versée dans une réserve finie |
| Liquide | Aucun champ de remplissage, surface libre ou masse liquide dédié dans `FlameMacSolver` | Le bac et son contenu demandent un nouveau sous-système |
| Temps | `effectiveDt` est réduit par le CFL sur GPU ; le temps CPU publié reste demandé | Toute comptabilité future doit utiliser le pas réellement intégré |
| Sauvegarde 2D | Paramètres localStorage v1 | Créer un document de scène 2D et distinguer scène initiale/snapshot dynamique |
| Gestes eau/carburant | Fonctionnalités Volume3D décrites comme VFX | Elles ne prouvent ni transport de liquide ni extinction physique 2D |

Sources locales : [solveur](../src/simulation/FlameMacSolver.ts),
[injection](../shaders/inject_mac.slang),
[réaction](../shaders/react_obstacle.slang),
[pas effectif](../shaders/common.slang),
[persistance](../src/components/planarControlPersistence.ts),
[statut](../project-status.json).

## 4. Recherche scientifique : ce qu’elle apporte

### Flamme et combustion

**Nguyen, Fedkiw et Jensen — Physically Based Modeling and Animation of Fire,
SIGGRAPH 2002.** Référence graphique structurante pour distinguer combustible
et produits chauds et faire évoluer une flamme par les champs de simulation.
Elle aide à concevoir le couplage et le rendu ; elle ne fournit pas un moteur
de bac eau–carburant pour navigateur.
[Page des auteurs](https://www-graphics.stanford.edu/papers/fire-sg02/).

**Fire-X — Wrede et al., ACM TOG / SIGGRAPH Asia 2025.** Le système couple gaz
eulérien, liquide SPH, espèces et chaleur liée à la stœchiométrie. Il constitue
une référence directe pour évaporation et suppression par l’eau. Son §7 limite
cependant chaque simulation à un type de liquide et de carburant, et décrit
plusieurs approximations thermiques. Il ne démontre donc pas à lui seul notre
cas eau + carburant immiscibles simultanés. La publication date de décembre
2025 ; aucune disponibilité d’un moteur WebGPU réutilisable n’est attestée ici.
[Projet](https://helgewrede.github.io/firex/),
[article, notamment §7](https://helgewrede.github.io/firex/data/FireXExtinguishingFireWithStoichiometricHeatRelease.pdf).

**Cipriano et al. — Coupling Volume-Of-Fluid and Chemical Kinetics for Direct
Numerical Simulations of Droplet Combustion, 2025.** Référence exigeante pour
VOF, changement de phase et réaction. L’évaporation modifie les contraintes
de vitesse : la vitesse d’interface et la vitesse du fluide ne se confondent
pas. Cela interdit d’appeler « low-Mach validé » un ajout de chaleur sur notre
projection incompressible inchangée. Les exemples axisymétriques ne constituent
pas une validation directe d’un monde 2D plan. La date bibliographique de la page
auteur diffère de celle de l’éditeur ; on retient ici l’année 2025.
[DOI](https://doi.org/10.1016/j.ijheatmasstransfer.2025.127586),
[PDF institutionnel](https://re.public.polimi.it/retrieve/78c09f9b-1fcd-4fe7-841b-d93bcc9bbd06/1-s2.0-S0017931025009238-main.pdf),
[code et cas de l’auteur](https://basilisk.fr/sandbox/ecipriano/README).

**Malan et al., 2020 — évaporation avec VOF.** Les cas de changement de phase,
dont Stefan et goutte évaporante, offrent des vérifications ciblées avant toute
flamme. Notre adaptation devra respecter la géométrie et les hypothèses de
chaque solution de référence.
[Prépublication des auteurs](https://arxiv.org/abs/2001.03477).

**Sikanen, VTT, 2017 — transport, évaporation et combustion de liquides.** Cette
thèse replace la combustion de nappe dans le bilan des transferts thermiques,
notamment au sein du liquide. Elle aide à identifier les mécanismes absents d’un
simple curseur `burnRate`.
[Thèse](https://publications.vtt.fi/pdf/science/2017/S169.pdf).

**NIST — feux de nappe et suppression.** Les mesures de feux de nappe permettent
de préparer une validation ultérieure du débit de combustion et des transferts
thermiques. Les travaux sur les propriétés extinctrices de l’eau montrent
qu’il faut définir les mécanismes modélisés, plutôt que décrémenter une intensité
de flamme. Les expériences 3D ne seront pas comparées directement à une coupe
plane sans justification.
[Feux de nappe](https://www.nist.gov/el/fcd/structure-medium-scale-pool-fires),
[rapport NISTIR 6191, 1998](https://www.nist.gov/publications/fire-fighting-properties-nistir-6191).

### Représenter et transporter le liquide

| Famille | Apport | Coût ou limite pour notre scénario | Source primaire |
|---|---|---|---|
| MAC + VOF/PLIC | Fraction liquide et flux conservatifs sur grille régulière | Reconstruction de l’interface, pression adaptée, traitement des cellules contenant plusieurs phases | [Basilisk VOF](https://basilisk.fr/src/vof.h), [transport masse–quantité de mouvement](https://basilisk.fr/src/momentum.h) |
| Level set / particle level set | Distance à la surface, normales, suivi géométrique | Le bilan de masse demande une attention spécifique ; ne pas confondre surface bien dessinée et volume conservé | [Enright, thèse](https://web.stanford.edu/group/fpc/Publications/Enright%20Thesis.pdf) |
| PIC/FLIP/APIC | Particules pour l’advection et grille pour la pression ; bon candidat pour coulées et fragments | Transferts, binning, reconstruction, reseeding ; conservation thermique à construire séparément | [Jiang et al., APIC, 2015](https://www.math.ucla.edu/~cffjiang/research/apic/paper.pdf) |
| SPH / DFSPH | Gouttes et liquide représentés par des particules | Recherche de voisins et itérations ; couplage au gaz MAC à concevoir | [Tutoriel SPH des auteurs](https://arxiv.org/abs/2009.06944) |
| Automates / falling sand | Beaucoup de matières et gestes dans un bac à sable | Dynamique définie par les règles ; objectif différent d’une validation de surface libre | [Petri Purho, Noita, GDC 2019](https://gdcvault.com/browse/gdc-19/play/1025695) |

Les appréciations de coût et de pertinence dans ce tableau sont des choix
d’ingénierie pour Flame Lab. Elles ne sont pas des benchmarks comparatifs.

## 5. GitHub et démonstrations techniques

| Référence | Ce que l’on peut en apprendre | Limite / réutilisation |
|---|---|---|
| [Andrew Chan — Simulating Fluids, Fire, and Smoke](https://andrewkchan.dev/posts/fire.html) | Exposé interactif advection, pression, turbulence, combustion graphique et rendu | Son modèle de combustion est volontairement simplifié ; il n’établit pas le remplissage d’un bac ni l’extinction par eau. Texte et algorithmes à étudier, droits du code à vérifier séparément |
| [Pavel Dobryakov — WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) | Réactivité du pinceau et présentation de fluides en navigateur | MIT affichée ; ne pas prendre une densité colorée pour une surface libre liquide |
| [Bercon — Roquefort](https://github.com/bercon/roquefort) et [démo](https://bercon.github.io/roquefort/) | Démo WebGPU de fluides avec paramètres fuel/température/ignition et vues de diagnostic | Référence volumétrique voisine, pas solution 2D eau–fuel ; AGPL-3.0 affichée, aucune copie prévue |
| [metarapi — fluid-sim-webgpu](https://github.com/metarapi/fluid-sim-webgpu) | PIC/FLIP 2D, PCG, visualisation particules/grille et traitement du volume | MIT affichée ; son README requiert `subgroups`. Ses performances et affirmations de conservation restent à vérifier sur nos cas |
| [Victor2266 — The Fluid Toy](https://github.com/Victor2266/The-Fluid-Toy) | SPH 2D multiphase, outils de versement, obstacles, matières et température | Unity/C#/HLSL ; MIT affichée. L’auteur décrit son feu comme une approximation graphique, utile pour l’ergonomie mais pas comme oracle thermochimique |
| [Sebastian Lague — Fluid-Sim](https://github.com/SebLague/Fluid-Sim) | Organisation pédagogique d’une simulation particulaire et recherche de voisins | Unity ; MIT affichée ; aucun couplage combustion validé déduit de ce dépôt |
| [The Powder Toy](https://github.com/The-Powder-Toy/The-Powder-Toy) | Catalogue de matériaux, expérimentation, outils et partage de scènes | C++/SDL, GPL-3.0 affichée ; référence de produit, pas remplacement transparent du MAC |

Les licences indiquées sont les mentions observées sur les dépôts. Toute
adaptation future exige une inspection du fichier concerné, de ses dépendances
et de sa provenance à une révision précise. Aucun code externe n’est incorporé
par cette étude ; elle ne constitue pas une analyse juridique de compatibilité.

Pour PIC/FLIP, les accumulations GPU doivent aussi être conçues pour les
capacités réelles de la cible. La spécification WGSL consultée décrit des
atomiques entières : ne pas supposer un `atomicAdd<f32>` disponible. Le choix
gather/binning ou accumulation quantifiée doit faire partie du prototype.
[Spécification WGSL](https://www.w3.org/TR/WGSL/#atomic-types).

## 6. Réseaux sociaux et pratiques de développeurs

**Ignitement / Sørb.** L’article signé du 23 avril 2026 décrit une simulation 2D,
un rendu donnant de la profondeur et une carte de lumière issue de la réaction.
C’est une piste pour améliorer la présence visuelle d’une flamme à coût contenu.
Le système lit aussi des données GPU vers le CPU pour le gameplay : ce choix
ne sera pas transposé à la boucle de Flame Lab, dont les invariants diffèrent.
Il n’apporte pas de validation de combustion de nappe.
[Article primaire Unity](https://unity.com/blog/real-time-fluid-simulation-fire-vfx-ignitement-breakdown),
[explication du développeur sur Reddit](https://www.reddit.com/r/IndieDev/comments/1nv09t0/because_you_guys_ask_for_it_small_breakdown_of/),
[relais Bluesky indexé, ouverture directe indisponible](https://bsky.app/profile/unity.com/post/3mkprlfra2h2m).

**The Fluid Toy.** L’auteur explique sur Reddit utiliser SPH avec température
et réglages de mouvement pour le feu, sans suivre étroitement un modèle
scientifique de combustion. Ce retour évite de confondre une démonstration
convaincante avec une validation physique. L’intérêt principal pour nous est
l’interaction entre outils, matières et récipients.
[Message et réponses de l’auteur](https://www.reddit.com/r/GraphicsProgramming/comments/1kixse9/).

**PIC/FLIP WebGPU de metarapi.** Le fil présente le projet et discute des
transferts particules–grille et du coût des scans. Il motive un essai de
portabilité, sans fournir une garantie sur Apple Metal ou Windows/NVIDIA.
[Annonce technique](https://www.reddit.com/r/webgpu/comments/1k4clyo/).

**Vidéos pédagogiques.** Le tutoriel FLIP de Matthias Müller relie explicitement
particules, cellules d’air et cellules d’eau ; celui de Sebastian Lague expose
la construction d’un solveur particulaire. Utiles pour décomposer un prototype,
ils ne remplacent pas les mesures de masse et d’énergie.
[Ten Minute Physics, épisode 18 et code](https://matthias-research.github.io/pages/tenMinutePhysics/index.html),
[Sebastian Lague, 8 octobre 2023](https://www.youtube.com/watch?v=rSKMYc1CQHE).

**Fire & Sand WebGPU.** Le devlog annonce deux simulations et des interactions
de monde de jeu. Il confirme l’intérêt d’outils immédiats, mais son annonce
seule ne permet pas de qualifier le modèle de combustion ou sa conservation.
[Publication de l’auteur](https://www.reddit.com/r/GraphicsProgramming/comments/1g4cdsz/).

## 7. Décisions qui en découlent

1. Conserver 2D et 3D dans le même dépôt et développer le laboratoire liquide
   comme module interne ; garder le moteur 2D actuel comme référence
   reproductible. Cette décision remplace la proposition initiale d'extraction.
2. Comparer un prototype de liquide conservatif VOF/PLIC et une alternative
   PIC/FLIP bornée ; arrêter le choix avant la thermochimie GPU.
3. Construire d’abord un bac froid qui conserve ce qui est versé.
4. Vérifier l’évaporation et son coût énergétique sans réaction, puis ajouter
   une combustion gazeuse alimentée par un stock fini.
5. Réserver un lot propre aux deux liquides simultanés : partition des phases,
   propriétés, miscibilité choisie et déplacements.
6. Faire dépendre l’extinction de l’état calculé ; conserver combustible restant
   et possibilité de réallumage lorsque le scénario les autorise.
7. Améliorer ensuite éclairage, petites structures et particules secondaires,
   avec des paramètres de rendu séparés des bilans de matière.

Le premier produit vise un **modèle interactif réduit, inspiré de la physique**.
Une prétention prédictive sur des carburants réels nécessiterait des données,
une calibration et une validation propres. Les références 3D et axisymétriques
servent à choisir les mécanismes ; elles ne certifient pas la physique d’une
coupe 2D plane.

## 8. Contributions et preuves

- **Astra (`gpt-6-astra`, high)** : publications primaires, comparaison des
  méthodes, bilans et limites du couplage liquide–gaz–combustion.
- **Sol (`gpt-6-sol`, high)** : lecture du dépôt, frontière entre moteurs,
  couplages entre modules et lacunes du modèle liquide.
- **Agent principal** : corpus GitHub/web/social, confrontation des propositions
  au projet et rédaction de la roadmap.

Les deux analyses ont été effectivement déléguées pendant cette session.
Grok n’a pas été sollicité pour trancher le modèle physique. Les lots simples
optionnels et les prompts de reprise sont définis dans la roadmap.

## 9. Complément après le premier essai de bac rempli

Le code VOF de Basilisk précise que sa garantie de conservation
multidimensionnelle dépend d'une vitesse exactement sans divergence.
Cette condition mérite une vérification distincte avec une projection GPU
approchée. [Source primaire : VOF Basilisk](https://basilisk.fr/src/vof.h).

OpenFOAM 13 annonce un limiteur MULES dont les bornes ne dépendent plus de la
convergence des itérations. C'est une piste méthodologique pour nos contrôles
de flux ; aucun code OpenFOAM n'a été repris dans Flame Lab.
[Annonce officielle](https://openfoam.org/release/13/).

Notre essai de repos s'arrête à 0,208333 s sur une fraction trop élevée malgré
une divergence sous le seuil : la limitation des corrections du transport
ne garantit pas que son état de base est admissible. Le correctif doit être
établi par un contre-exemple CPU puis une nouvelle campagne GPU, en conservant
les transferts de masse entre cellules. Voir le
[rapport de validation local](./LIQUID_BROWSER_VALIDATION.md).
