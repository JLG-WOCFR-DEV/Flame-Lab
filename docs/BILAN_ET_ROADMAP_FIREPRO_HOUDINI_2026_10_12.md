# Bilan et roadmap de Flame Lab après Fire Pro et Houdini

[Grille d’émission optique](./PILOTE_GRILLE_EMISSION_OPTIQUE_2026_10_14.md) : Jet MC Safe 3 s, 224 centres actifs/192 fallbacks, 12 PNG/six A/A, deux retours et sept paires de champs relus ; gaz/film/HDR et rollback dans l’enveloppe. Erreur TSL de callbacks If reproduite puis corrigée dans le prototype. Détail perdu/grain persistant, NO-GO de promotion ; runtime ace9/6334 inchangé, autres scènes/profils/coût/native/Windows ouverts.

[Transport natif et lissage MC](./TRANSPORT_DYE_NATIF_COMPLET_2026_10_14.md) : Torche/Jet Safe/Équilibré, 16 cycles/96 PNG/48 A/A et 84 fenêtres/47 935 rAF, 42 Safe conformes. Équilibré MC + vie : intervalles moyens +30–40 % Torche/+21–23 % Jet, machine partagée. [Lissage classique](./LISSAGE_EMISSION_MC_ET_FALLBACK_2026_10_14.md) : 112 PNG/56 A/A, fallback optique exact ; détail perdu, aucune promotion. Runtime ace9/6334 inchangé ; physique/Windows ouverts.

[Transport des scènes et pilote natif](./TRANSPORT_DYE_SCENES_ET_PILOTE_NATIF_2026_10_14.md) : Torche/Jet Safe/Équilibré à 3/6 s, 144 PNG/72 A/A/280 paires de champs ; Jet Safe natif, quatre cycles/24 PNG/12 A/A et 21 fenêtres/12 584 rAF, seuils Safe conformes. Vidéo originale indexée ; grain/bandes et changement de panache, aucune promotion. Runtime ace9/6334 inchangé ; autres campagnes natives, look/options et Windows ouverts.

[Bilan et roadmap du 14 octobre](./BILAN_RECHERCHE_ET_ROADMAP_2026_10_14.md) : état courant, références Fire Pro/Houdini/EmberGen/Niagara/Axiom et priorités. Pilote Jet Safe des chemins dye : 18 PNG/neuf A/A, 35 paires de champs conservés ; MacCormack change fortement le panache, sans promotion. Mouvement/coût et gate Windows ouverts.


[Transport des scalaires](./DIAGNOSTIC_TRANSPORT_SCALAIRES_R3A_2026_10_13.md) : 48 cas/384 payloads Float32/14 paires de champs restaurés, vie R32F/dye RGBA16F ; modèle observé dans les bornes, six refus de l’oracle initial conservés. Diffusion en fixture, cause du look non prouvée ; aucun runtime modifié. Prochaine expérience : chemins dye existants Torche/Jet F1 on/off, mouvement et coût.

[Baseline courante](./BASELINE_DEFAUT_COURANT_R0B_2026_10_13.md) : ace9/6334, 80 fenêtres/97 JSON/89871 rAF, 40 Safe conformes ; Équilibré sans SLA, machine partagée. [Exports](./EXPORTS_DEFAUT_COURANT_R5_2026_10_13.md) : 35 réceptions fraîches/315 fichiers/1 440 PNG. [Intégration](./INTEGRATION_DEFAUT_COURANT_R5C_2026_10_13.md) : 35 paires partagées/245 hashes/175 PNG et 35 consommateurs compilés/70 fichiers/140 PNG. Défaut uniquement ; look, options complètes, physique et Windows ouverts.

[Coordonnée de palette](./COORDONNEE_PALETTE_FLAMME_R2_2026_10_13.md) : Torche/Jet Safe/Équilibré à 3/6 s et fumée, 240 PNG/120 A/A/40 retours, 70 paires de champs et 432 cas GPU relus ; teinte dorée mais détail insuffisant, variante retirée. [Radiance de référence](./RADIANCE_REFERENCE_DUREE_VIE_R2_2026_10_13.md) : pilote Jet Safe 3 s, 24 PNG/12 A/A/quatre retours et 332 cas GPU, NO-GO visuel. Runtime ace9/6334 restauré exactement ; prochaine action, matrices natives du défaut. Coût/mouvement des candidats et Windows ouverts.

[Luminance de la rampe](./NORMALISATION_LUMINANCE_RAMPE_R2_2026_10_13.md) : normalisation de la rampe seule/puis refroidissement : deux pilotes Jet Safe à 3 s, 80 PNG/40 A/A/seize retours exacts, quatorze paires de hashes de sept champs et 28 sorties numériques GPU relus. Look NO-GO dans cette portée ; prototype retiré, runtime ace9/6334 restauré exactement. Émission température/durée de vie à isoler ensuite ; coût/mouvement, matrices générales et Windows ouverts.

[Palette et réponse natives](./PALETTE_ET_REPONSE_NATIVE_R2_2026_10_13.md) : ace9/6334 inchangé ; palettes Torche/Jet Safe/Équilibré et témoin fumée : 378 PNG/189 A/A/27 retours exacts ; pilote lampe Jet Safe : 26 PNG/13 A/A/trois retours exacts. Dix planches relues, look NO-GO ; normalisation de luminance de la rampe à isoler ensuite. Aucun preset ni défaut changé ; coût/mouvement, matrices générales et Windows ouverts.

[Absorption compensée native](./ABSORPTION_COMPENSEE_NATIVE_R2_2026_10_13.md) : ace9/6334 inchangé ; 260 PNG/130 A/A et vingt retours exacts relus. Absorption isolée à émission compensée ; Fumée froide à chaleur positive distincte du témoin zéro. 30 fenêtres/12 679 rAF ; Équilibré compensé +10,6 à 11,3 % à 128 pas, machine partagée. Look NO-GO, défaut et matrices générales/Windows ouverts.

[Diagnostic natif du budget de rendu](./BUDGET_RAYMARCH_JET_R2_2026_10_13.md) : ace9/6334 inchangé, 168 PNG/84 A/A et douze retours exacts ; 30 fenêtres/13 766 rAF relus. 128 pas atténue le grain Safe ; Équilibré +20,8 à 23,7 % d’intervalles moyens sous charge partagée. Défaut conservé, look/mouvement/options complètes, matrices générales et Windows ouverts.

Actualisation du **13 octobre 2026**, avec relecture des documentations officielles et nouvelle visite du lance-flammes et de son panneau Quality dans Fire Pro. Les illustrations archivées restent celles des visites du 10 et du 11 octobre ; la visite ne constitue pas un benchmark comparatif. La direction reste un atelier de scènes
de feu dans le navigateur : réglages immédiats, silhouettes lisibles, mouvement
contrôlable et exports réutilisables. Fire Pro est la référence navigateur ;
Houdini éclaire l’organisation des champs et du look ; EmberGen fournit un
modèle d’itération et de sortie. La priorité est de qualifier le socle courant,
puis d’améliorer le détail du jet et la cohérence des scènes à coût mesuré.


## Décisions après les expériences du 13 octobre

La séparation absorption/émission, les budgets de rayon, la luminance de la
rampe, la radiance de référence et la coordonnée de palette ont chacun été
isolés. Les derniers prototypes sont refusés pour le look et retirés ; le
défaut ace9/6334 est conservé. Le gain de teinte ne constitue pas un gain de
détail. La diffusion du transport reste une hypothèse à mesurer.

| Ordre | Effort IA | Livraison | Sortie attendue |
| --- | --- | --- | --- |
| 1. Socle courant | M | Baseline native du défaut ace9/6334, huit scénarios × deux profils × cinq fenêtres. | 80 fenêtres/97 JSON relus, seuils Safe conservés, provenance avant/après ; charge partagée publiée. |
| 2. Réutilisation | L | Exports et consommateurs Three.js courants à partir de fichiers natifs reçus. | Sept recettes/cinq profils, relecture, réimport, continuation et destruction des ressources. |
| 3. Détail | M diagnostic, L conditionnel | Mesurer séparément le transport des scalaires contre une référence analytique. | Erreur GPU quantifiée et coût complet ; choisir ensuite une correction avec rollback. |
| 4. Mouvement et lumière | L | Cycle Torche/Jet à vitesse normale, puis source devant receveurs neutres. | Silhouette lisible, résidu cohérent, absence de scintillement introduit, coût mesuré. |
| 5. Création | L | Recettes complètes, puis burst/ignition différée dans une tranche distincte. | Temps simulé reproductible, prises A/B, historique et migrations vérifiés. |
| 6. Architecture | XL conditionnel | Multirésolution/activité sparse uniquement après diagnostic. | Gain de frame entière incluant préparation, parité et rollback ; prérequis R4b respecté. |

Les efforts sont relatifs et incluent les preuves, sans estimation de délai.
Windows/NVIDIA demeure une gate séparée ; R6/R7 suivent leurs contrats et
prérequis. Aucun de ces lots n'est déclaré terminé par la seule recherche.

## État du développement

La version active reste **0.6.6-alpha.3**. Le build courant **ace9/6334** stabilise les libellés de transport : 32 états natifs relus ; douze cycles/quatre vidéos, 72 PNG/36 A/A et retours exacts. Les vidéos restent à leur cadence d’origine ; le look garde grain/bandes et enveloppe sombre, sans approbation globale. [Preuve actuelle](./MOUVEMENT_OPTIONS_ET_BARRE_STABLE_R1_R0A_2026_10_13.md). Les matrices natives du défaut courant sont désormais qualifiées dans leur portée ; le coût et le runtime des options actives restent ouverts. Le build historique **eb36/1597** conserve les états du domaine pendant les captures : cinq profils GPU, 280 paires de textures/100 paires du film exactes, puis 44 PNG/16 A/A et quatre A/B natifs relus. [Preuve de cette correction](./PRESERVATION_ETAT_CAPTURES_LOOK_R0A_2026_10_13.md). [Coût en plein viewport](./COUT_PLEIN_VIEWPORT_R0B_R1_R2_2026_10_13.md) depuis mesuré : 60 fenêtres/35 327 rAF, 30 Safe conformes ; durée de vie Équilibré +8,5 à 11,0 % d’intervalles moyens. Machine partagée, aucune qualification causale isolée ; look et matrices générales restent ouverts. Le build historique **5213/602d** conserve l’éclairage de source/geste en pause. Torche/Jet Safe/Équilibré : 304 PNG/152 A/A exactes, trois durées de vie et rollbacks reçus et relus ; 24 fenêtres/11 507 rAF mesurés avec profiler ouvert. Le Jet Équilibré allonge ses intervalles moyens de 3,2–4,8 % avec l’option. Le viewport réduit du profiler ne qualifie pas le coût à la taille des images ; look, mouvement à vitesse normale et matrices générales restent ouverts. [Preuve historique 5213/602d](./CALIBRATION_VIE_FLAMME_ET_PAUSE_R1_2026_10_13.md). Le cycle 224 PNG/100 A/A et quatre vidéos reste attaché au build historique [8756/5d71](./GEL_CAMERA_ET_CYCLE_VISUEL_R1_2026_10_13.md). Les acquis suivants sont attachés au build historique **bf4c/fe60**. L’option de lissage est qualifiée dans son interface native sur le build **bf4c/fe60** : sept recettes Safe/Équilibré, 168 PNG/84 A/A, rollback et persistance/reprise. Le coût natif est mesuré sur 24 fenêtres/11 176 rAF, sans promotion du défaut ; la matrice générale du défaut est ensuite qualifiée sur 93835 rAF/80 fenêtres, 40 Safe conformes ; exports et intégration du défaut sur cinq profils depuis qualifiés. La preuve GPU initiale reste attachée à 55e5/cea6. Les matrices **bf4c/fe60** et **c9f0/4465** sont historiques ; le défaut ace9/6334 est qualifié dans les nouveaux documents liés ci-dessus. Volume3D et Planar2D restent
dans le même dépôt. Chaque preuve conserve son empreinte et sa portée.

| Sujet | Acquis | Travail restant |
| --- | --- | --- |
| Création | Bibliothèque, quatre sources directionnelles/animées, forces nommées, scènes Nappe/Bois/Pièce, prises A/B. | Qualifier le mouvement et le look des recettes sur une séquence complète. |
| Rendu | Transmittance et couverture des exports transparents corrigées ; prototypes de durée de vie, optique, détail et lumière présents. | Grain du jet, langues fines, lumière sur le décor et coût des options. |
| Fluidité | Matrice native ace9/6334 : 80 fenêtres/89871 rAF, 40 Safe conformes, machine partagée. | Équilibré sans SLA ; options actives et fonctions des cinq profils ouvertes. |
| Sorties | ace9/6334 : sept recettes/cinq profils, 35 réceptions fraîches, 315 fichiers, 1 440 PNG ; SDK partagé/compilé qualifié dans sa portée. | Options/cache actifs, checkpoint portable et runtime complet ouverts. |
| Contrats | Scène/autosave 9, configuration 1, bundle 2 ; assets vérifiés avant mutation. | Toute nouvelle donnée sauvegardée demande une migration. |
| Plateformes | Preuves natives macOS/Apple Metal dans leur protocole. | Gate Windows 11/Chrome/Edge/NVIDIA des obstacles rigides mobiles. |

La baseline historique bf4c/fe60 a un p95 agrégé de **18,2 à 18,3 ms** selon les scénarios.
Ces intervalles rAF ne mesurent pas la présentation à l’écran. Les cinq profils
d’export qualifiés ne constituent pas une certification de toutes les fonctions
runtime. [Baseline historique bf4c/fe60](./BASELINE_DEFAUT_LISSAGE_R0B_2026_10_12.md),
[exports historiques bf4c/fe60](./EXPORTS_DEFAUT_LISSAGE_R5_2026_10_12.md). Les preuves courantes ace9/6334 sont liées au début du document.

## Applications de référence

Les produits couvrent trois usages : atelier VFX, création intégrée dans une
scène 3D et effet interactif pour navigateur/jeu. Les fonctions documentées
ci-dessous guident les choix ; elles ne fournissent pas un classement de vitesse.

| Application | Usage et apport | Enseignement pour Flame Lab |
| --- | --- | --- |
| [Fire Pro](https://github.com/dgreenheck/threejs-fire-pro) | Éditeur et bibliothèque Three.js/WebGPU ; scènes complètes, sources/forces/colliders, budgets distincts et configuration exportable. | Faire de chaque recette un point de départ exploitable avec cadrage, décor et contrôles immédiats. |
| [Houdini Pyro](https://www.sidefx.com/docs/houdini/pyro/background.html) | Champs volumétriques, sources, transport, forces et projection de pression. | Diagnostiquer séparément source, dynamique et rendu. |
| [Axiom](https://www.theoryaccelerated.com/) | Solveur volumétrique sparse GPU dans Houdini, utilisant CUDA/OpenCL/Metal et OpenVDB. | Étudier l’activité spatiale dans une expérience d’architecture isolée. |
| [Niagara Fluids](https://dev.epicgames.com/documentation/en-us/unreal-engine/niagara-fluids-in-unreal-engine) | Templates 2D pour le jeu, 3D pour la cinématique ; bake en flipbook. | Donner un budget adapté à l’usage et une sortie précalculée pour les effets répétés. |
| [NVIDIA Flow](https://docs.omniverse.nvidia.com/kit/docs/flow/latest/overview.html) | Feu/fumée sparse en temps réel, intégration USD et rendu RTX. | Traiter simulation, intégration dans l’hôte et éclairage comme des contrats distincts. |
| [Blender, simulation de gaz](https://docs.blender.org/manual/en/5.2/physics/fluid/introduction.html) | Domaine, objets émetteurs, obstacles, matériau et cache de simulation dans une scène complète. | Garder préparation de scène, simulation et rendu compréhensibles séparément. |

EmberGen distingue notamment temps de simulation, temps de rendu, résolution du viewport et cadence de l'interface. Ses modes de travail permettent de réduire le coût du shading pendant l'édition ; son aperçu d'export permet de contrôler les canaux et la lecture des images. Pour Flame Lab, ces distinctions justifient un parcours court « régler, comparer, exporter, relire ». [Interface EmberGen](https://docs.jangafx.com/embergen/pages/references/ui_reference.html).

Cinema 4D, FumeFX et Zibra complètent le
[panorama du 10 octobre](./ETAT_ART_APPLICATIONS_FEUX_HOUDINI_2026_10_10.md).
Ces références permettent de fixer les priorités actuelles.

## Ce que Fire Pro apporte concrètement

La visite du 13 octobre retrouve le lance-flammes et son panneau Quality.
La buse, son balayage, le décor et la commande d’émission rendent la source
compréhensible immédiatement. Les captures des visites précédentes montrent
aussi l’apport des bûches et du sol éclairé au feu de camp.
[Visite illustrée du 11 octobre](./BILAN_FIREPRO_HOUDINI_2026_10_11.md).

Le preset lance-flammes observé expose voxel **0,05 m**, briques **16**,
vitesse/fumée à demi-résolution, reconstruction quadratique, **128 pas de
rayon**, lumière au quart et rendu à demi-résolution. Ces valeurs montrent
plusieurs budgets indépendants ; les transférer tels quels à notre moteur
n’établirait ni parité ni gain. Le HUD ponctuel de 60 FPS ne constitue pas un
benchmark apparié.

Les sources publiques décrivent une simulation sparse, du transport corrigé,
une séparation flamme/fumée et des exports app/module/configuration. Leur pas
fixe avance au plus d’une fois par appel : sous charge, le temps simulé ralentit.
Le budget de voxels peut couper du contenu. Ces compromis doivent accompagner
toute comparaison de fluidité. [Contrat et limites de Fire Pro](https://github.com/dgreenheck/threejs-fire-pro#limitations).

Quatre décisions produit en découlent :

1. **Scènes complètes.** Associer source, forces, caméra, décor et présentation.
2. **Look séparé du solveur.** Régler silhouette, opacité, couleur et fumée en
   conservant d’abord les mêmes champs GPU.
3. **Budgets visibles.** Mesurer simulation, pixels, lumière et image complète,
   avec temps simulé par seconde réelle et mémoire estimée.
4. **Sortie exploitable.** Recevoir les fichiers, les relire puis rejouer la
   configuration dans un hôte Three.js partageant renderer et device.

La lecture détaillée des shaders reste attachée au commit
`c284f0b13ed2234752087b8dce24f0cb38854147` de l’
[audit du 10 octobre](./AUDIT_FIRE_PRO_2026_10_10.md).
Le déploiement GitHub Pages n’est pas attesté à ce commit. Aucun code ou asset
Fire Pro n’est adapté dans cette actualisation.

### Transferts prioritaires vers Flame Lab

Les prochaines expériences proposées ci-dessous partent des fonctions déjà présentes dans Flame Lab. Chaque ligne produit une décision utilisable, même si la variante testée est refusée.

| Sujet | État local | Prochaine expérience et critère de sortie |
| --- | --- | --- |
| Silhouette et détail | Lissage linéaire opt-in livré, défaut off ; essais de température et densité refusés. | Comparer le jet sur un cycle complet, à caméra/exposition fixes : langues fines conservées, grain réduit, aucune instabilité aux bords. Vérifier séparément rendu figé et mouvement. |
| Vie de la flamme | Durée de vie, sorties et shredding expérimentaux présents. | Torche puis jet : varier un seul contrôle et observer sa conséquence attendue sur longueur, détachement et fumée résiduelle. Conserver les contrats d'unités et le rollback. |
| Décor éclairé | Scènes guidées et prototypes de lampes/cache présents ; coût sans promotion. | Déplacer puis couper la source devant des receveurs neutres. Vérifier cohérence volume/surfaces, invalidation du cache, scintillement et coût complet. |
| Fluidité | Safe qualifié sur la machine locale ; Équilibré sans SLA. | Comparer les budgets avec pixels, couverture écran, pas exécutés, secondes simulées par seconde réelle et coût de frame entière. Conserver les seuils de baseline existants. |
| Création | Sources animées, vent/vortex/impulsion et prises A/B disponibles. | Qualifier d'abord les recettes existantes, puis livrer séparément burst, ignition différée et forces ciblées : temps simulé reproductible, undo/redo, migration et erreurs d'import. |
| Réutilisation | Configuration et bundle versionnés ; intégration historique qualifiée. | Rejouer l'hôte Three.js courant à partir des fichiers natifs effectivement reçus, avec un renderer/device partagé, annulation d'initialisation et destruction des ressources. |

Une comparaison de vitesse avec Fire Pro reste à exécuter : même machine, navigateur, taille de canvas et DPR, scènes d'intention visuelle comparable, une seule application active pendant chaque mesure. Le protocole doit publier les différences de grilles, résolution de rendu, horloge et budgets. Les scores FPS seuls ne suffisent pas à choisir une architecture.

## Comment Houdini fabrique les flammes

### Des champs transportés par le gaz

Pyro conserve une vitesse `vel`, des suies `density`, une chaleur `temperature`,
une durée restante `flame` et une divergence cible pour l’expansion. Le pas
de simulation transporte les champs, applique sources et forces puis corrige
la vitesse par projection de pression. Les collisions combinent masque et
vitesse de paroi. [Fonctionnement du solveur](https://www.sidefx.com/docs/houdini/pyro/background.html).

La température du champ est normalisée : les températures ambiante et de référence donnent sa correspondance en kelvins. Séparer cette conversion du réglage artistique de couleur évite de modifier le mouvement lorsqu'on ajuste seulement le rendu.

### Une durée de vie qui organise le feu et le panache

Dans le workflow moderne, `flame` est alimenté à la source, advecté et réduit
avec le temps. Pour une durée L, une valeur initiale f s’épuise en L × f secondes.
La fusion Maximum rafraîchit la source sans accumulation illimitée. Chaleur,
suies et expansion ont chacune leurs plages et rampes : un réactif jeune peut
chauffer, puis produire des suies plus tard. Le pipeline historique
`fuel → burn → heat` possède un autre contrat.
[Champ flame et sorties](https://www.sidefx.com/docs/houdini/pyro/flames.html).

```mermaid
flowchart LR
  S[Source] --> F[Durée de vie transportée]
  F --> O[Chaleur, suies, expansion]
  O --> V[Vitesse et pression]
  V --> F
  F --> R[Rendu volumétrique]
  O --> R
```

### Du détail dans le mouvement et dans le rendu

Le workflow SideFX règle d’abord source et mouvement global, puis les
opérateurs de forme. Disturbance perturbe la vitesse, shredding réoriente le
flux, turbulence ajoute des structures plus grandes. Des champs de contrôle
localisent leur effet. Le contraste des langues dépend aussi de la plage
d’émission et de la correspondance entre chaleur et couleur.
[Look development Pyro](https://www.sidefx.com/docs/houdini/pyro/lookdev.html).

Le shader distingue fumée et émission ; Pyro Bake Volume peut précalculer une
approximation de diffusion interne. La densité peut masquer l’émission pour
faire apparaître le feu entre les suies. Les paramètres liés rapprochent
aperçu et rendu, avec des limites explicites de visualisation.
[Shading Pyro](https://www.sidefx.com/docs/houdini/pyro/shading.html).

Le composant Fire du shader utilise `temperature` par défaut pour intensité et couleur ; `flame` peut servir à l'émission de la visualisation ou à un masque. La durée de vie simulée et le champ choisi par le shader sont donc deux décisions distinctes. La diffusion interne précalculée est une approximation destinée au rendu, avec un compromis de coût et de contrôle artistique.

### Plusieurs chemins de calcul

Le sparse classique limite le calcul à des régions actives avec marge pour le
transport ; son masque doit préserver fumée et flamme. Le mode Minimal OpenCL
du workflow SOP a des restrictions, dont une simulation dense. COP Pyro fournit
un chemin distinct de simulation 3D sparse GPU, avec réglages live, caches et
résolution pouvant dépendre de la couverture caméra. Ces contrats doivent
rester distincts. [Sparse classique](https://www.sidefx.com/docs/houdini/pyro/sparsity.html),
[Minimal OpenCL](https://www.sidefx.com/docs/houdini/pyro/lookdev.html#minimal-opencl-solve),
[COP Pyro](https://www.sidefx.com/docs/houdini/pyro/copintro.html).

Flame Lab possède déjà un champ expérimental
`advected-flame-lifetime-outputs-v1`, ses sorties et un réglage de shredding,
désactivés par défaut. Le travail utile consiste à calibrer ce modèle sur nos
recettes, vérifier les champs GPU puis qualifier détail et coût. Ses lois
bornées restent VFX ; elles ne valident pas une combustion physique.
[Oracle local](../src/volume/flameField.ts),
[opérations GPU](../src/volume/engine/volumeFlameOps.ts).

## Roadmap de reprise

S/M/L/XL expriment l’effort relatif, validation comprise : S pour une correction
bornée, M pour une expérience isolée, L pour un parcours et sa campagne, XL
pour une évolution de moteur. Les outils IA peuvent préparer code, fixtures et
lecteurs ; les verdicts de rendu, coût GPU et compatibilité exigent leurs
exécutions réelles. Le mandat et les dépendances
[R0–R7](./ROADMAP_IA_EFFORT_2026_10_10.md) restent ouverts.

| Ordre | Lot et effort | Livrable et sortie attendue |
| --- | --- | --- |
| Acquis bf4c/fe60 | R0b | Baseline du défaut bf4c/fe60 : 80 fenêtres, 97 JSON, 40 Safe conformes ; Équilibré mesuré sans SLA. |
| Acquis bf4c/fe60 | R5c · L | Les 35 paires natives fraîches bf4c/fe60 passent dans l'hôte partagé : 245 paires de hashes GPU/175 PNG, puis 35 consommateurs compilés/70 téléchargements/140 PNG. Assets, paramètres, replays, annulations et lifecycle contrôlés ; défaut uniquement. |
| **2 en cours** | R2 / R1 · M | Température et densité NO-GO ; grille d’émission : 324 PNG figés, 250 de mouvement et 1 200 frames de coût. Linéaire candidate opt-in : option runtime et sauvegarde 9 intégrées avec rollback/HDR ; UI native sept recettes × deux profils, 168 PNG/84 A/A et persistance/reprise PASS sur bf4c/fe60. Coût natif sur 24 fenêtres/11 176 rAF relu : Safe près de 60 Hz, Équilibré plus lent de 1,1–2,0 % dans les comparaisons encadrées ; défaut off. Baseline et SDK du défaut bf4c/fe60 qualifiés ; matrices du build courant, cycle complet et options actives ouverts. |
| **1 visuel** | R1 / R5a · L | Qualifier Torche, Jet, Foyer, Fumée, Nappe, Bois et Pièce comme scènes complètes : démarrage, régime, arrêt d’émission, panache résiduel, contrôles et cadrage. |
| **4** | R2d · L | Qualifier lumière du volume et du décor : source mobile/coupée, receveurs devant/dans/derrière, coût et invalidation ; cache natif, réimport GPU et rollback. Aucun readback par frame. |
| **5** | R5a / R5b · L | Étendre la création après le socle : émission en burst, ignition différée et forces ciblées. Définir chaque contrat, migrations et recettes. Étudier séparément le checkpoint portable et ses champs/checksums. |
| **6** | R3 / R4 · XL conditionnel | Transport, pression, multirésolution ou sparse : une hypothèse isolée, parité/convergence/couverture puis gain de frame entière. R4b reste fermé tant que son prérequis de gain manque. |
| **7** | R6 / R7 · XL conditionnel | Sources de surface causales, inventaires et bilans masse/énergie ; oracles, convergence puis GPU. Dépendances numériques et Windows respectées. |

La campagne **R0c Windows 11/Chrome/Edge/NVIDIA** constitue un axe indépendant
dès que la machine cible est disponible. La gate normative reste
`0.6.6-browser-scripted-rigid-motion-campaign-validation` : warp rigide,
vitesse de paroi relative, trajectoire en temps simulé et restauration réellement
exécutés. Chaque évolution runtime retenue impose la recertification applicable.

La [première calibration de durée de vie](./CALIBRATION_VIE_FLAMME_ET_PAUSE_R1_2026_10_13.md) passe pour ses reçus : le grain et l’enveloppe sombre restent visibles, le défaut est conservé. Le premier lot visuel reste borné à **Torche et Jet, Safe/Équilibré** : démarrage, régime, coupure puis résidu, trois cadrages et fonds clair/sombre. La sortie exige une revue des séquences à vitesse normale et des détails à champs figés, une mesure de coût et une recette sauvegardée/rejouée. L'extension aux scènes Nappe/Bois/Pièce et aux trois autres profils suit ce verdict. Une belle image isolée ne clôt pas R1.

L’[étude de température du jet](./RECONSTRUCTION_TEMPERATURE_JET_R2_2026_10_12.md)
conserve le défaut c9f0/4465 : le lissage est faible, le grain Safe reste visible
et le coût n’établit pas de gain stable. Cette expérience ne qualifie pas encore
le lot de détail ni une nouvelle recette.

Le [diagnostic de densité et de déplacement](./DENSITE_ET_DEPLACEMENT_JET_R2_2026_10_12.md)
conserve lui aussi le défaut : filtrer la densité change peu le rendu, retirer
son déplacement assombrit le jet et le grain demeure. Le contrôle de densité
nulle porte sur le sample partagé ; les lectures d’éclairage restent d’origine.
La cause du grain et le lot de détail restent ouverts.

La [grille d’émission](./PRECLASSIFICATION_EMISSION_JET_R2_2026_10_12.md) atténue
visiblement le grain Safe sur les captures et les replays testés. La variante
linéaire est retenue pour préparer une option expérimentale ; elle ajoute de
la mémoire et du coût Safe. L’intégration et la qualification native du contrôle sont depuis livrées
sur bf4c/fe60 ; le défaut reste off. La qualification générale, le cycle visuel
complet et les limites de la mesure de coût sont suivies dans la preuve native.

## Décisions de qualité et de livraison

Les expériences quadratique, profondeur réduite, collecte amortie et lampes
ont déjà rencontré des décisions de coût NO-GO. Elles restent désactivées
jusqu’à une hypothèse nouvelle et une preuve complète. Le rendu half-resolution
de Fire Pro constitue une référence de compromis, sans annuler ces résultats.

Un essai de look commence à champs figés ; un essai de dynamique fixe source,
seed et temps simulé. Les mesures comprennent pixels réels, rAF, pas simulés,
coût compute/rendu, frame entière et lifecycle. Bloom et exposition ne doivent
pas masquer le grain, une perte de langues ou une pénétration du décor.

Une configuration redémarre une simulation ; un checkpoint intramoteur
restaure son état local ; un fichier volumétrique exporté possède encore un
autre contrat. Par exemple, l’export VDB EmberGen comprend les volumes traités
en amont, tandis que shading et éclairage calculés plus tard restent séparés.
[Contrat VDB EmberGen](https://docs.jangafx.com/embergen/pages/references/How-To%20Guides/exportVDB.html).

Toute tranche conserve `validate:project` avant/après, le rollback, les
migrations requises, les tests propres au changement et les reçus réels.
Portly gère les serveurs/jobs ; le manifeste est régénéré avant livraison.
La [qualification R5c historique c9f0/4465](./INTEGRATION_ALPHA_7_RECETTES_R5C_2026_10_12.md)
est livrée dans sa portée. L’[intégration historique bf4c/fe60](./INTEGRATION_DEFAUT_LISSAGE_R5C_2026_10_13.md) est depuis qualifiée dans sa portée. La conservation des états vérifiés passe dans sa portée. La mesure courante conserve le plein viewport par profil avec le profiler fermé. Les vidéos courantes sont indexées sans accélération. La prochaine intention isole le budget de marche du rayon sur les champs figés du Jet ; approbation visuelle continue, coût et matrices courants restent ouverts.

[Tranche runtime R2 livrée](./OPTION_LISSAGE_EMISSION_R2_2026_10_12.md) : contrôle manuel, migration sûre, émission canonique préservée et reconstruction dérivée ; preuve GPU initiale bornée sur 55e5/cea6, [qualification native du contrôle](./QUALIFICATION_NATIVE_LISSAGE_EMISSION_R2_2026_10_12.md) sur bf4c/fe60 ; coût natif mesuré sans promotion, baseline du défaut qualifiée, qualification complète des options ouverte ; baseline, exports et SDK du défaut qualifiés.
