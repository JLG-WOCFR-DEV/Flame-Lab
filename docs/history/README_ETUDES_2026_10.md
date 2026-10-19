# README des études — octobre 2026

> Repère [C26](../refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

Archive intégrale du README racine avant le lot C7 de la refonte, le 17 octobre 2026.
Les études, identifiants, résultats et limites ci-dessous décrivent leurs états
historiques respectifs ; ils ne qualifient pas le nouveau cœur Flame Core v2.
Seuls les liens relatifs ont été recalculés depuis ce dossier. Aucun document
existant n'a été déplacé ou renommé.

Pour l'entrée actuelle, lire le [README](../../README.md) et l'[index documentaire](../README.md).
Les anciennes commandes de lancement ci-dessous sont conservées comme historique ;
utiliser désormais le lancement Portly décrit dans le README courant.

---

# Flame Lab

[Bougie et allumette — cible de réalisme](../../docs/BOUGIE_ALLUMETTE_REALISME_2026_10_14.md) : la vidéo EmberGen fournie définit désormais la scène à atteindre : flamme calme à base bleue, réaction locale puis allumage persistant d’un objet déplacé. Deux scènes de départ Safe/Équilibré sont préparées et leurs fichiers relus sur CPU ; rendu, base bleue et allumage au contact restent à développer et qualifier. Prochaine intention : flamme calme dans un domaine resserré, puis couleur/rendu ; runtime ace9/6334 conservé.

[Coût de la moyenne temporelle](../../docs/COUT_MOYENNE_TEMPORELLE_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré MC + vie, 24 fenêtres/13 363 rAF/13 411 traces et 168 paires initiales relus ; 12/12 Safe conformes. Équilibré dispersé, horloge 0,815–0,864 ; couleurs nominales +15,7 Mio, textures suivies Three.js +18,3 Mio. Sans vidéo ni coût causal isolé ; prototype QA, runtime ace9/6334 conservé, options/cadence/native/exports/Windows ouverts.

[Moyenne en mouvement et reset de caméra](../../docs/MOUVEMENT_ET_RESET_MOYENNE_TEMPORELLE_R2_2026_10_14.md) : Jet Safe, quatre cycles/quatre vidéos, 1 452 traces de simulation et 388 de caméra ; seize PNG et 63 paires de champs relus. Résidu du mur 15 → 1 code RGB avec 96 resets de vue ; deux resets FOV à un code près. 664 marqueurs/36 illustrations et quatre planches vues, sans approbation continue. Candidate au coût, runtime ace9/6334 conservé ; native/options/exports/Windows ouverts.

[Grain temporel à champs figés](../../docs/COMPARAISON_GRAIN_TEMPOREL_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré MC + vie à 3 s, 64 PNG/32 A/A/28 paires de champs et quatre miroirs/retours/références exacts relus. Quatre planches vues : grain Safe atténué, stries persistantes ; gain Équilibré discret avec légère baisse de luminosité. Moyenne retenue pour un pilote de mouvement ; runtime ace9/6334 conservé, cadence/traînées/coût/native/exports/Windows ouverts.

[Moyenne temporelle](../../docs/MOYENNE_TEMPORELLE_NUMERIQUE_R2_2026_10_14.md) : 96 cas/96 A/A et 3 288 frames GPU relus ; sonde indépendante de stockage half, 352 canaux. Refus nearest-even conservé, modèle observé vers zéro exact, tolérances inchangées. Prototype QA seulement ; look, traînées, coût et intégration native ouverts, runtime ace9/6334 conservé.

[Coût natif du déplacement borné](../../docs/COUT_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 16 cohortes/96 fenêtres, 53843 rAF et 560 paires initiales de sept champs relus ; départs à 3 s par préparation lente compensée. 48/48 Safe conformes, Équilibré sans SLA ; contrastes par cohorte, machine partagée, sans coût causal isolé. Prototype retiré, ace9/6334 restauré exactement ; look/relecture continue, exports du candidat, physique et Windows ouverts.

[Cycles natifs du déplacement borné](../../docs/MOUVEMENT_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 32 cycles/32 vidéos et 5 728 traces CPU relus, 5024 marqueurs et 256 illustrations dérivées ; seize planches vues, look mitigé. Refus de démarrage conservé, prototype retiré et ace9/6334 restauré exactement. Coût natif et relecture continue ouverts ; aucune promotion, physique/Windows ouverts.

[Matrice native du déplacement borné](../../docs/MATRICE_NATIVE_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 16 cohortes Torche/Jet Safe/Équilibré × SL/MC × vie off/on, 32 pauses/192 PNG/96 A/A/32 retours et 224 paires de hashes relus ; 941 359 104 Float32 contrôlés finis. Seize planches vues, corps plus plein mais détail/silhouette modifiés et grain Safe persistant ; look mitigé. Prototype figé rejoué puis retiré, ace9/6334 restauré exactement. Cycles/coût natifs, exports/physique et Windows ouverts.

[Pilote natif du déplacement borné](../../docs/PILOTE_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) : Jet Safe MC + durée de vie à 3,267/6,300 s, 12 PNG/six A/A, deux retours et quatorze paires de hashes relus ; reprise +1,133 s simulée. Corps plus plein, détail adouci et grain persistant ; look mitigé. Contrat de snapshot corrigé, refus conservés ; prototype retiré et ace9/6334 restauré exactement. Matrice native complète, mouvement/coût, exports/physique et Windows ouverts.

[Déplacement borné en boucle moteur](../../docs/MOUVEMENT_ET_COUT_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 16 cohortes Torche/Jet Safe/Équilibré × SL/MC × vie off/on, 32 cycles/192 PNG/96 A/A et 32 vidéos indexées ; 96 fenêtres/54200 rAF relus. Seize planches vues : corps souvent plus plein, stries réduites mais détail/silhouette modifiés, grain Safe persistant. Coût publié par cohorte sur machine partagée, sans gain causal ni promotion. Runtime ace9/6334 conservé ; relecture continue, intégration native, exports/physique et Windows ouverts.

[Matrice du déplacement borné](../../docs/MATRICE_DEPLACEMENT_BORNE_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré, SL/MC et vie off/on à 3/6 s, 32 états/512 PNG/256 A/A ; 64 miroirs/64 retours/32 références et 224 paires de champs relus. 125 952 positions GPU et plans actifs vérifiés, limite 4 dans la borne. Huit planches relues, Jet plus plein/stries réduites mais détail/luminosité changés ; 4 cellules retenue pour mouvement/coût, look final ouvert. Runtime ace9/6334 conservé, native/exports/physique et Windows ouverts.

[Déplacement borné](../../docs/PILOTE_DEPLACEMENT_BORNE_CELLULES_R2_2026_10_14.md) : Jet MC Safe 3 s, 12 288 positions GPU/28 PNG et copie sans limite exacte ; bornes 1/2/4 cellules relues. Stries réduites, détail adouci, grain Safe persistant ; limite 4 candidate à comparaison plus large, look mitigé. Runtime ace9/6334 conservé ; Torche/Équilibré/3–6 s, mouvement/coût/native et Windows ouverts.

[Diagnostic des stries](../../docs/DIAGNOSTIC_STRIES_JET_R2_2026_10_14.md) : Jet MC Safe 3 s, trois volumes décodés/4 718 592 valeurs, 12 288 positions GPU et 32 PNG/16 A/A relus. Fuel nul ; stries présentes dans le gaz seul, sampler de température fortement déplacé. Plans actifs et gains neutres contrôlés ; erreur d’arguments QA reproduite/corrigée, refus conservés. Cause complète/look ouverts, runtime ace9/6334 conservé ; déplacement de rendu borné à isoler, coût/mouvement/native et Windows ouverts.

[Raffinement du rayon actif](../../docs/PILOTE_RAFFINEMENT_RAYON_ACTIF_R2_2026_10_14.md) : Jet MC Safe 3 s, 54 cas numériques/neuf compteurs GPU, 14 PNG/sept A/A ; retour/référence et quatorze paires de champs conservés. Douze fenêtres/480 frames de rendu figé relues, coût dispersé sans gain causal ; rendu proche du contrôle 80, stries persistantes, NO-GO de promotion. Runtime ace9/6334 conservé ; diagnostic des champs/contributions à isoler, mouvement/native/physique et Windows ouverts.

[Deux sites par intervalle](../../docs/PILOTE_ECHANTILLONNAGE_DOUBLE_RAYON_R2_2026_10_14.md) : pilote Jet MC Safe 3 s, 18 cas shader/CPU en RGBA32F et 12 PNG/six A/A, retour/référence et sept paires de champs relus. Médiants équivalents au contrôle 80 apparié à un code RGB près ; Gauss ne fournit pas un gain de look décisif. NO-GO de promotion, runtime ace9/6334 conservé ; coût/mouvement/native et Windows ouverts.

[Alignement en boucle moteur](../../docs/MOUVEMENT_ET_COUT_ALIGNEMENT_VIE_R2_2026_10_14.md) : hôte QA Torche/Jet Safe/Équilibré, huit cycles/48 PNG/24 A/A, huit vidéos indexées ; 24 fenêtres/12 864 rAF relus après correction du seul nettoyage QA des queries. Cibles de rendu et samplers observés ; Équilibré +0,7–1,9 % Torche/+0,2–1,7 % Jet d’intervalles moyens, machine partagée. Grain/look mitigé, NO-GO de promotion ; native/exports/physique et Windows ouverts, runtime ace9/6334 conservé.

[Alignement du sampler de vie](../../docs/ALIGNEMENT_ECHANTILLONNAGE_VIE_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré à 3/6 s, 96 PNG/48 A/A/16 retours, 56 paires de champs et 768 réponses d’interpolation relus. Volume préservé, certaines langues du Jet gagnent en lisibilité ; Torche change de silhouette et grain Safe persiste. Look mitigé, aucune promotion ; mouvement/coût, native et Windows ouverts, runtime ace9/6334 conservé.

[Échantillonnage spatial](../../docs/DIAGNOSTIC_ECHANTILLONNAGE_SPATIAL_R2_2026_10_14.md) : Jet MC Safe 3 s, bypass du déplacement de rendu, 12 PNG/six A/A, 32 réponses optiques identiques et sept paires de champs relus. Corps adouci mais langues fines perdues et grain persistant ; NO-GO de promotion, runtime ace9/6334 conservé. Alignement du sampler de vie à isoler ; mouvement/coût/native et Windows ouverts.

[Grille d’émission optique](../../docs/PILOTE_GRILLE_EMISSION_OPTIQUE_2026_10_14.md) : Jet MC Safe 3 s, 224 centres actifs/192 fallbacks, 12 PNG/six A/A, deux retours et sept paires de champs relus ; gaz/film/HDR et rollback dans l’enveloppe. Erreur TSL de callbacks If reproduite puis corrigée dans le prototype. Détail perdu/grain persistant, NO-GO de promotion ; runtime ace9/6334 inchangé, autres scènes/profils/coût/native/Windows ouverts.

[Transport natif et lissage MC](../../docs/TRANSPORT_DYE_NATIF_COMPLET_2026_10_14.md) : Torche/Jet Safe/Équilibré, 16 cycles/96 PNG/48 A/A et 84 fenêtres/47 935 rAF, 42 Safe conformes. Équilibré MC + vie : intervalles moyens +30–40 % Torche/+21–23 % Jet, machine partagée. [Lissage classique](../../docs/LISSAGE_EMISSION_MC_ET_FALLBACK_2026_10_14.md) : 112 PNG/56 A/A, fallback optique exact ; détail perdu, aucune promotion. Runtime ace9/6334 inchangé ; physique/Windows ouverts.

[Transport des scènes et pilote natif](../../docs/TRANSPORT_DYE_SCENES_ET_PILOTE_NATIF_2026_10_14.md) : Torche/Jet Safe/Équilibré à 3/6 s, 144 PNG/72 A/A/280 paires de champs ; Jet Safe natif, quatre cycles/24 PNG/12 A/A et 21 fenêtres/12 584 rAF, seuils Safe conformes. Vidéo originale indexée ; grain/bandes et changement de panache, aucune promotion. Runtime ace9/6334 inchangé ; autres campagnes natives, look/options et Windows ouverts.

[Bilan et roadmap du 14 octobre](../../docs/BILAN_RECHERCHE_ET_ROADMAP_2026_10_14.md) : état courant, références Fire Pro/Houdini/EmberGen/Niagara/Axiom et priorités. Couverture native Torche/Jet Safe/Équilibré, 16 cycles/96 PNG et 84 fenêtres relus ; essais de lissage et déplacement de rendu refusés dans leurs portées. Défaut conservé, look/options complètes/physique et gate Windows ouverts.


[Transport des scalaires](../../docs/DIAGNOSTIC_TRANSPORT_SCALAIRES_R3A_2026_10_13.md) : 48 cas/384 payloads Float32/14 paires de champs restaurés, vie R32F/dye RGBA16F ; modèle observé dans les bornes, six refus de l’oracle initial conservés. Diffusion en fixture, cause du look non prouvée ; aucun runtime modifié. Prochaine expérience : chemins dye existants Torche/Jet F1 on/off, mouvement et coût.

[Baseline courante](../../docs/BASELINE_DEFAUT_COURANT_R0B_2026_10_13.md) : ace9/6334, 80 fenêtres/97 JSON/89871 rAF, 40 Safe conformes ; Équilibré sans SLA, machine partagée. [Exports](../../docs/EXPORTS_DEFAUT_COURANT_R5_2026_10_13.md) : 35 réceptions fraîches/315 fichiers/1 440 PNG. [Intégration](../../docs/INTEGRATION_DEFAUT_COURANT_R5C_2026_10_13.md) : 35 paires partagées/245 hashes/175 PNG et 35 consommateurs compilés/70 fichiers/140 PNG. Défaut uniquement ; look, options complètes, physique et Windows ouverts.

[Coordonnée de palette](../../docs/COORDONNEE_PALETTE_FLAMME_R2_2026_10_13.md) : Torche/Jet Safe/Équilibré à 3/6 s et fumée, 240 PNG/120 A/A/40 retours, 70 paires de champs et 432 cas GPU relus ; teinte dorée mais détail insuffisant, variante retirée. [Radiance de référence](../../docs/RADIANCE_REFERENCE_DUREE_VIE_R2_2026_10_13.md) : pilote Jet Safe 3 s, 24 PNG/12 A/A/quatre retours et 332 cas GPU, NO-GO visuel. Runtime ace9/6334 restauré exactement ; prochaine action, matrices natives du défaut. Coût/mouvement des candidats et Windows ouverts.

[Luminance de la rampe](../../docs/NORMALISATION_LUMINANCE_RAMPE_R2_2026_10_13.md) : normalisation de la rampe seule/puis refroidissement : deux pilotes Jet Safe à 3 s, 80 PNG/40 A/A/seize retours exacts, quatorze paires de hashes de sept champs et 28 sorties numériques GPU relus. Look NO-GO dans cette portée ; prototype retiré, runtime ace9/6334 restauré exactement. Émission température/durée de vie à isoler ensuite ; coût/mouvement, matrices générales et Windows ouverts.

[Palette et réponse natives](../../docs/PALETTE_ET_REPONSE_NATIVE_R2_2026_10_13.md) : ace9/6334 inchangé ; palettes Torche/Jet Safe/Équilibré et témoin fumée : 378 PNG/189 A/A/27 retours exacts ; pilote lampe Jet Safe : 26 PNG/13 A/A/trois retours exacts. Dix planches relues, look NO-GO ; normalisation de luminance de la rampe à isoler ensuite. Aucun preset ni défaut changé ; coût/mouvement, matrices générales et Windows ouverts.

[Absorption compensée native](../../docs/ABSORPTION_COMPENSEE_NATIVE_R2_2026_10_13.md) : ace9/6334 inchangé ; 260 PNG/130 A/A et vingt retours exacts relus. Absorption isolée à émission compensée ; Fumée froide à chaleur positive distincte du témoin zéro. 30 fenêtres/12 679 rAF ; Équilibré compensé +10,6 à 11,3 % à 128 pas, machine partagée. Look NO-GO, défaut et matrices générales/Windows ouverts.

[Budget du jet ](../../docs/BUDGET_RAYMARCH_JET_R2_2026_10_13.md) : ace9/6334 inchangé, 168 PNG/84 A/A et douze retours exacts ; 30 fenêtres/13 766 rAF relus. 128 pas atténue le grain Safe ; Équilibré +20,8 à 23,7 % d’intervalles moyens sous charge partagée. Défaut conservé, look/mouvement/options complètes, matrices générales et Windows ouverts.

[Commandes stables et mouvement des options](../../docs/MOUVEMENT_OPTIONS_ET_BARRE_STABLE_R1_R0A_2026_10_13.md) : build courant **ace9/6334**, largeur des libellés réservée ; 32 états natifs relus, 12 cycles/quatre vidéos et 72 PNG/36 A/A exactes. Vidéos originales indexées sans accélération ; look non approuvé, coût et matrices courants/Windows ouverts. Les preuves eb36/1597 restent historiques.

[Coût à viewport complet](../../docs/COUT_PLEIN_VIEWPORT_R0B_R1_R2_2026_10_13.md) : eb36/1597 inchangé, 60 fenêtres/35 327 rAF relus, canvas constant par profil et 30 Safe conformes. Durée de vie Équilibré : intervalles moyens +8,5 à 11,0 % ; machine partagée, aucun surcoût causal isolé ni promotion. Mouvement/look, matrices générales et Windows ouverts.

[État conservé pendant les captures](../../docs/PRESERVATION_ETAT_CAPTURES_LOOK_R0A_2026_10_13.md) : build historique **eb36/1597**, refresh séparé des changements physiques ; cinq profils GPU/280 paires de textures/100 paires du film exactes, puis quatre parcours natifs/44 PNG/16 A/A relus. Coût plein viewport depuis mesuré dans la portée liée ci-dessus ; coût isolé, look et matrices générales ouverts. Les preuves 5213/602d restent historiques.

[Durée de vie et éclairage en pause](../../docs/CALIBRATION_VIE_FLAMME_ET_PAUSE_R1_2026_10_13.md) : build historique **5213/602d**, 304 PNG/152 A/A exactes et 24 fenêtres/11 507 rAF relus. Look non approuvé ; coût mesuré avec profiler ouvert, plein viewport et matrices générales courantes ouverts. Les preuves 8756/5d71 et bf4c/fe60 restent historiques.

[Gel de caméra et cycles Torche/Jet](../../docs/GEL_CAMERA_ET_CYCLE_VISUEL_R1_2026_10_13.md) : build historique **8756/5d71**, 224 PNG/100 A/A exactes et quatre vidéos QA reçus et relus PASS. Look, mouvement avec option active, coût et matrices générales courantes ouverts ; les preuves bf4c/fe60 ci-dessous restent historiques.

[Intégration du défaut bf4c/fe60](../../docs/INTEGRATION_DEFAUT_LISSAGE_R5C_2026_10_13.md) : 35 paires natives archivées, 245 paires de hashes GPU/175 PNG et 35 consommateurs compilés/70 téléchargements/140 PNG relus PASS. Défaut uniquement ; cycle visuel Torche/Jet, options actives, cache et Windows ouverts.

[Exports natifs du défaut bf4c/fe60](../../docs/EXPORTS_DEFAUT_LISSAGE_R5_2026_10_12.md) : sept recettes × cinq profils, 35 nouvelles réceptions/315 téléchargements/1 440 PNG relus PASS ; scène 9, configuration 1, bundle 2, lissage off. SDK du défaut depuis qualifié ; options actives, cache natif, look et Windows ouverts.

[Baseline native du défaut bf4c/fe60](../../docs/BASELINE_DEFAUT_LISSAGE_R0B_2026_10_12.md) : 80 fenêtres, 97 JSON et 93835 intervalles rAF relus PASS ; 40 Safe conformes, p95 agrégé 18.2–18.3 ms. Équilibré mesuré sans SLA. Exports du défaut depuis qualifiés ; SDK du défaut depuis qualifié ; options complètes, look et Windows ouverts.

[Qualification native du lissage](../../docs/QUALIFICATION_NATIVE_LISSAGE_EMISSION_R2_2026_10_12.md) : build bf4c/fe60, défaut off, scène/autosave 9. Sept recettes Safe/Équilibré, 168 PNG/84 A/A, rollback et restauration/reprise PASS. Coût natif : 24 fenêtres/11 176 rAF relus, sans promotion ; baseline et exports du défaut depuis qualifiés ; SDK du défaut depuis qualifié ; options complètes, cycle visuel complet et Windows ouverts. Les preuves c9f0/4465 ci-dessous restent historiques.

[Grille d’émission du jet](../../docs/PRECLASSIFICATION_EMISSION_JET_R2_2026_10_12.md) : 324 PNG figés, 250 de mouvement et 1 200 frames de coût relus PASS ; grain Safe atténué, variante linéaire candidate à une option expérimentale. Surcoût Safe et qualification native ouverts ; c9f0/4465 inchangé.

[Diagnostic de densité du jet](../../docs/DENSITE_ET_DEPLACEMENT_JET_R2_2026_10_12.md) : 324 PNG/48 identités exactes et 1 200 frames de coût relus PASS ; variantes NO-GO de promotion, c9f0/4465 inchangé. Détail ouvert ; prochaine hypothèse, ordre interpolation/émission.

[Étude de température du jet](../../docs/RECONSTRUCTION_TEMPERATURE_JET_R2_2026_10_12.md) : 216 PNG et 960 frames de coût contrôlés ; reconstruction filtrée à huit échantillons NO-GO de promotion. c9f0/4465 inchangé ; prochaine hypothèse, densité et déplacement par la vitesse.

[Intégration alpha des sept recettes](../../docs/INTEGRATION_ALPHA_7_RECETTES_R5C_2026_10_12.md) : 35 couples sur cinq profils, 245 paires de hashes GPU/175 PNG et 35 consommateurs compilés/70 téléchargements/140 PNG relus PASS. Main c9f0/4465 inchangé ; détail, cache natif, coût et Windows ouverts.

[Bilan comparatif et roadmap du 12 octobre](../../docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md) : Fire Pro, Houdini Pyro, EmberGen et moteurs GPU ; état courant, priorités de rendu/fluidité et critères de sortie. Intégration Three.js historique c9f0/4465 qualifiée ; option de détail native sur bf4c/fe60 ; baseline et exports du défaut qualifiés, SDK du défaut qualifié ; lot visuel Torche/Jet ouvert.

[Exports alpha natifs sur cinq profils](../../docs/EXPORTS_ALPHA_NATIFS_5_PROFILS_R5_2026_10_12.md) : c9f0/4465, sept recettes, 35 couples, 315 téléchargements et 1 440 PNG reçus/relus PASS ; trois reçus Safe du même build réutilisés et vérifiés. Défaut uniquement ; cache natif, intégration actuelle, look, coût et Windows ouverts.


[Baseline native du build alpha](../../docs/BASELINE_ALPHA_ROADMAP_2026_10_12.md) : c9f0/4465, 80 fenêtres, 97 JSON et 94260 intervalles rAF relus PASS ; 40 Safe conformes, Équilibré sans SLA. Défaut uniquement ; exports de sept recettes sur cinq profils qualifiés séparément ; options, coût complet et Windows ouverts.


[Couverture alpha des exports](../../docs/COUVERTURE_ALPHA_EXPORTS_R2_R5_2026_10_12.md) : c9f0/4465, décors sombres et fumée non éclairée
préservés ; 24 PNG des trois formats, 35 cas cache de développement et trois
scènes guidées natives Safe PASS. Les preuves db3b/a188 restent historiques ;
R0b du défaut recertifié et exports sept recettes/cinq profils qualifiés ; fonctions runtime complètes, détail/coût, cache natif et Windows ouverts.


Flame Lab est un laboratoire React/WebGPU consacré aux flammes, à la fumée, aux fluides et aux interactions entre volumes et géométries 3D.

Le dépôt contient deux backends complémentaires :

- **Volume3D** — simulation volumétrique Three.js/TSL, import GLB/GLTF, émetteurs surfaciques, collisions voxelisées, diagnostics et persistance de scène ;
- **Planar2D** — solveur WebGPU natif fondé sur une grille MAC, BFECC borné, multigrille, obstacles SDF et shaders Slang compilés en WGSL.

Version active : **`0.6.6-alpha.3`**.

[Exports du moteur avec cache actif](../../docs/EXPORTS_CACHE_ECLAIRAGE_R2D_R5_2026_10_12.md) :
35 recettes/profils, 140 images, 210 buffers bruts et 4 410 hashes de
restauration relus PASS. Runtime db3b/a188 inchangé, défaut off/coût NO-GO ;
matte, look, cache natif/réimport GPU et Windows ouverts.

[Intégration des scènes guidées R5c](../../docs/INTEGRATION_SCENES_GUIDEES_R5C_2026_10_12.md) :
quinze paires natives sur cinq profils, replays de 3 s, 105 paires de hashes
GPU niveau 0, états VFX et 75 PNG relus PASS ; trois consommateurs compilés
Safe et annulations/retraits PASS. Runtime inchangé ; cache, matte, look, coût
et Windows ouverts.


[Exports natifs des scènes guidées R5](../../docs/EXPORTS_SCENES_GUIDEES_R5_2026_10_12.md) :
Nappe/Bois/Pièce × cinq profils par défaut, 15 parcours, 135 téléchargements
et 960 PNG sur 32 s reçus/relus PASS ; modèles et stills restaurés vérifiés.
R1 dirty après capture conservé, v2 observe l’état stable sans correctif runtime.
Alpha par luminosité : matte des décors, cache, intégration guidée et Windows ouverts.


[Éclairage de l’exemple Three.js](../../docs/ECLAIRAGE_HOTE_INTEGRATION_R5C_2026_10_12.md) :
spot blanc et routage temporaire layer 10, fumée froide lisible ; 20 cas,
440 PNG/200 A/A et 60 paires de champs niveau 0 exactes. Deux consommateurs
compilés et exception/réimport PASS. Main db3b/a188 inchangé ; coût, autres
scènes/cache et Windows ouverts.

[Exports natifs des cinq profils R5](../../docs/EXPORTS_NATIFS_5_PROFILS_R5_2026_10_12.md) :
db3b/a188 inchangé, quatre sources × cinq profils par défaut, 20 parcours,
180 téléchargements et 480 PNG reçus/relus PASS. R1 a échoué en capture UI,
trois probes PASS et R2 complet PASS ; timeout non expliqué, aucune correction
runtime prétendue. Scènes guidées, options/cache lumineux et Windows ouverts.

[Exports et intégration R5 du 12 octobre](../../docs/EXPORTS_INTEGRATION_R5_2026_10_12.md) :
db3b/a188 inchangé, quatre sources × cinq profils GPU, 20 checkpoints + quatre
longues et 20+2 intégrations PASS. Jet/Fumée Safe : 18 téléchargements, 48 PNG,
lecteurs HTML/Blender et deux consommateurs compilés PASS. Portée native
limitée à ces deux recettes Safe ; caches opt-in, autres profils natifs,
qualité visuelle finale et Windows restent ouverts.

[Matrice native historique db3b/a188](../../docs/BASELINE_ROADMAP_2026_10_12.md) : db3b/a188,
80 fenêtres/97 JSON et 93 611 intervalles rAF relus. Safe PASS ; Équilibré
mesuré sans SLA. [Coût R2d ancré](../../docs/COUT_JET_ANCRE_ECLAIRAGE_R2D_2026_10_12.md) :
4 840 frames à champs tenus, dispersion/NO-GO ; prototype off, coût complet ouvert.

[Volume sans lampe analytique](../../docs/VOLUME_SANS_LAMPE_R2_2026_10_12.md) :
correction transmittance db3b/a188, rouge/vert et rollback reçus ; 320 PNG relus.
Moteur réel jet/fumée rejoué, matrice native du défaut recertifiée ci-dessous.

[Jet ancré et lumière R2d](../../docs/JET_ANCRE_ECLAIRAGE_R2D_2026_10_11.md) :
176 PNG reçus, champs/RGB du cache vérifiés ; contexte Safe sans lampe
analytique isolé. Prototype conservé off, runtime inchangé.

[Matrice native historique](../../docs/BASELINE_ROADMAP_2026_10_11.md) : 80 fenêtres
sur 64a3/6d4b, 97 JSON relus indépendamment. Safe exact-rAF PASS ; Équilibré
mesuré sans SLA, ralentissements turbulence/huit émetteurs conservés. Défaut
uniquement ; cinq profils complets, options et Windows restent ouverts.

[Filtre léger](../../docs/FILTRE_LEGER_R2_2026_10_11.md) : nouvelle option manuelle
dans Rendu et la palette, avec pas/résolution demandés conservés. Safe/Équilibré,
40 A/A du filtre et 20 du parcours complet passent sur 64a3/6d4b. Le surcoût
Safe mesuré conserve le défaut actuel ; qualification globale et Windows ouverts.

[Bilan Fire Pro et Houdini du 11 octobre](../../docs/BILAN_FIREPRO_HOUDINI_2026_10_11.md)
et [roadmap de reprise](../../docs/ROADMAP_REPRISE_2026_10_11.md) : six captures,
configuration du lance-flammes reçue, état des acquis et priorités.
La [répétabilité Look A/A](../../docs/CAPTURE_LOOK_FRAMES_R0A_2026_10_11.md) est
corrigée localement : 180 paires A/A identiques et cinq A/B différentes sur
cab8/2b21 ; restauration et reprise natives passent.
L’[étude du grain du jet](../../docs/ETUDE_GRAIN_JET_R2_2026_10_11.md) conserve le
rendu actuel : 252 PNG et 720 frames mesurées, décalages non retenus. Le détail reste ouvert.

[Comparateur de prises](../../docs/COMPARAISON_PRISES_R5A_2026_10_11.md) : capturer A/B
en pause, comparer les sources, forces et paramètres, puis exporter les PNG
et réglages en ZIP. Parcours natif et fichiers reçus PASS sur 1c91/903d ;
les prises restent en session et ne constituent pas un checkpoint.

[Prévisualisation des recettes](../../docs/SOURCES_DIRECTIONNELLES_R5A_2026_10_11.md) :
la bibliothèque se replie au lancement et reste accessible au clavier.
Cinq parcours natifs et dix captures PASS sur le build historique e9f8/41b8 ;
validations finales ouvertes.

[Calibration du jet et de la fumée](../../docs/CALIBRATION_SOURCES_VISUELLES_R1_2026_10_11.md) :
panache froid sans lampe chaude, halo du jet réduit et cadrage horizontal de face.
Douze états Safe/Équilibré, 168 PNG et parité de trois champs avant/après ;
recettes natives et deux séquences reçues PASS sur le build d2df/1a4d. Le coût
est dispersé ; ces preuves restent attachées à ce build historique.
Les gates finales restent ouvertes.

Reprise du **11 octobre 2026** : [sources directionnelles et recettes](../../docs/SOURCES_DIRECTIONNELLES_R5A_2026_10_11.md)
dans Bibliothèque → Sources, avec réglages dans Sélection. Jet animé, Vortex,
Impulsion et Fumée soufflée se chargent en pause ; les [forces nommées](../../docs/FORCES_R5A_2026_10_11.md)
restent dans Fluide. Scène/autosave 8, lecteurs 1–7 et bundle 2.
CPU, onze cas GPU, quatre mélanges et huit replays Safe/Équilibré passent ;
40 PNG reçus et parcours natif PASS, exports et régressions inclus.
La comparaison visuelle, la qualification native des cinq profils, la matrice finale et Windows/NVIDIA restent ouverts.

Les [bakes et leur provenance de source](../../docs/PROVENANCE_SOURCES_BAKE_R5B_2026_10_11.md)
conservent désormais les paramètres de chaque émetteur au départ froid.
Quatre recettes × cinq profils passent pour le checkpoint ; quatre séquences
longues Safe, jet/fumée natifs et lecture Blender passent. Ce résultat ne
remplace pas la qualification visuelle et la matrice finale de performance.

L’[intégration des sources dans Three.js](../../docs/INTEGRATION_SOURCES_R5C_2026_10_11.md)
passe sur quatre recettes × cinq profils avec renderer/device partagés ; les
fichiers natifs jet/fumée passent aussi le chargement et le réexport de l’exemple
compilé. Ce sont des preuves de redémarrage et de lifecycle, sans SLA de fluidité.

Recherche du **10 octobre 2026** :
[applications de feu et fonctionnement de Houdini Pyro](../../docs/ETAT_ART_APPLICATIONS_FEUX_HOUDINI_2026_10_10.md),
avec [roadmap proposée](../../docs/ROADMAP_FLAME_LAB_2026_10_10.md).
L’[audit Fire Pro](../../docs/AUDIT_FIRE_PRO_2026_10_10.md) ajoute des captures
actuelles, l’export JSON reçu et les choix de rendu/fluidité issus des sources.
Fire Pro devient la référence navigateur prioritaire pour ces tranches.
La [roadmap IA et effort](../../docs/ROADMAP_IA_EFFORT_2026_10_10.md) est mise en
exécution ; le [journal](../../docs/EXECUTION_ROADMAP_IA_2026_10_10.md) suit ses preuves.
Les [comparaisons Nappe / Bois / Pièce](../../docs/COMPARAISON_SCENES_GUIDEES_R1B_2026_10_10.md)
conservent les prises off/on sur deux profils et leurs limites.
La [calibration par recette](../../docs/CALIBRATION_RECETTES_R1B_2026_10_10.md) réduit
l’apport de chaleur et conserve 108 prises ; les coûts variables empêchent une promotion générale.
La [fusion des sorties de flamme](../../docs/FUSION_SORTIES_FLAMME_2026_10_10.md) conserve les champs bit à bit,
mais son coût ne justifie pas une promotion ; elle reste désactivée.
L’[annulation des exports](../../docs/ANNULATION_EXPORTS_R5B_2026_10_10.md) est testée
par bouton et Échap, avec restauration de la nappe et réception native des fichiers.
Les [séquences PNG](../../docs/SEQUENCES_PNG_R5B_2026_10_10.md) sont disponibles en ZIP :
24 images / 12 s reçues et lues, annulation et restauration exactes, import Blender vérifié.
Le [checkpoint de bake R5b](../../docs/BAKE_CHECKPOINT_R5B_2026_10_10.md) conserve
les champs transitoires sur le GPU et rejoue la source continue du jet dans
l’export. Restauration des champs, des pixels et continuation locale vérifiées
sur cinq scènes × cinq profils ; checkpoint intramoteur, sans nouveau format portable.
La [configuration R5c](../../docs/CONFIGURATION_INTEGRATION_R5C_2026_10_10.md) exporte
un JSON et son bundle. L’[exemple Three.js](../../examples/threejs-integration/README.md)
partage le renderer/device de l’hôte, repart en pause et conserve le décor au retrait.
25 cas locaux et parcours compilé passent ; deux réceptions natives passent,
avec un premier écart de temps natif non reproduit encore consigné.
Le [prototype d’éclairage R2d](../../docs/PROTOTYPE_ECLAIRAGE_R2D_2026_10_10.md) partage
la couleur mesurée du gaz entre décor et volume, entièrement sur le GPU.
Il reste expérimental, désactivé par défaut ; le jet et la qualification complète sont ouverts.
La [collecte amortie R4a](../../docs/COLLECTE_AMORTIE_R4A_2026_10_10.md) conserve
les champs sur deux profils. Deux replays gagnent sur les supports localisés,
mais coûtent 15–20 % de plus sur le plein : défaut dense conservé, sparse non ouvert.
Le [diagnostic du mouvement R3a](../../docs/DIAGNOSTIC_MOUVEMENT_R3A_2026_10_10.md)
isole transport et pression sur quatre cas. Le confinement essayé ne remplit
pas son garde de gain ; le défaut 0 est conservé, sans nouveau solveur.
Priorités : références reproductibles, calibration des flammes, rendu,
puis qualification des scènes et exports. Le sparse reste conditionné
à un gain mesuré ; la gate Windows/NVIDIA demeure inchangée.

Reprise du **9 octobre 2026** : F1–F5 du champ flamme restent expérimentaux
et désactivés par défaut. Le rejeu Chrome/Apple Metal confirme la parité
locale F6, mais son coût reste **NO-GO** (1,21× à 1,92× le dense).
`npm run flame-field:campaign` archive désormais les phases GPU, les mesures
brutes, les empreintes des sources et le nettoyage du runtime ; il exige
un serveur de développement géré par Portly. Voir le
[bilan de reprise](../../docs/HANDOFF_GROK.md) et le
[diagnostic F6](../../docs/DIAGNOSTIC_COUT_CHAMP_FLAMME_F6.md).
La gate Windows/NVIDIA et la matrice 8×2 restent ouvertes.

Exécution du **10 octobre** : calibration Torche/jet à temps fixe et variante
optique de durée de vie testées sur Chrome/Apple Metal. La variante reste
désactivée par défaut ; rollback et restauration sans flamme sont vérifiés.
Grain, profils, exports et coût global restent à qualifier. Voir le
[journal d’exécution](../../docs/EXECUTION_ROADMAP_IA_2026_10_10.md).

L’[état de l’art et la roadmap des expériences de feu](../../docs/ROADMAP_EXPERIENCE_FEUX_2026_10_02.md)
suivent les améliorations de l’atelier, des flammes et des scènes guidées.
Une restauration avec champs reconstruit désormais la grille d’occupation
avant le rendu en pause. La couleur corps noir utilise une fenêtre artistique
de refroidissement pour réduire les rouges périphériques ; sa température
reste un contrôle VFX, sans calibration physique. La recette Nappe utilise
une palette plus orangée, revue sur champs figés, et distingue film brillant
et résidu mat. Le film chaud bénéficie d’une atténuation basse moins forte
pour laisser monter ses premières langues. Grain, forme des flammes, écoulement, consommation physique du
bois et ventilation restent à améliorer.

### Laboratoire liquide 2D — expérimental

Les modes **2D et 3D restent dans cette application et ce dépôt**, avec leurs
modules partagés. En 2D, choisir **Liquides** pour verser eau ou carburant dans
un bac. Le débit et le rayon se règlent dans le panneau ; les flèches déplacent
la cible clavier, Espace/Entrée versent. **Pause**, **Pas** et **Capturer le
bilan** permettent d'observer la simulation. Le bilan reste figé jusqu'à la
capture suivante. L'import/export v2 sauvegarde la scène initiale.

Le choix **Chaleur et combustion · expérimental** ajoute l'allumeur et les
inventaires thermiques. La combustion et l'extinction par eau ne sont pas
encore qualifiées. Les versements courts passent leurs contrôles ; le premier
essai de bac rempli au repos s'est arrêté, puis une correction du flux a permis
un essai froid **64 × 48 sur 60,064 s simulées** sans arrêt. La masse et les
fractions restent dans les bornes de cet essai ; l'hydrostatique, les autres
grilles et la chauffe demandent encore leurs validations.
Une première campagne de chauffe avec carburant et allumeur est **NO-GO** après
210 pas ; le replay situe le refus dans l'inventaire local d'oxygène. Après
correction d'enthalpie, une reprise courte passe **171/171 contrôles** et
observe 196,4 mg de carburant consommé, dont 116,1 mg après l'arrêt de
l'allumeur. Des températures extrêmes subsistent dans des traces de carburant ;
une source ultérieure les ramène à environ 2 056 K dans sa campagne de chauffe.
Sur cette source, une paire eau/témoin appariée observe l'extinction du **modèle
réduit** avec 78,67 % du carburant liquide restant. Une paire ultérieure après
échange thermique borné passe individuellement mais échoue à la précondition
d'état identique du comparateur ; un essai d'interactions échoue sur la
borne CFL. La [roadmap active](../../docs/ROADMAP_ACTIVE.md) consigne ensuite,
après correction du pas et intégration du pilotage explicite, 126/126
contrôles d'interactions et 18/18 pour une comparaison appariée. Ces deux
résultats restent limités à leurs fixtures et à leur source. La qualification
globale de combustion et d'extinction physique reste ouverte.
Voir la [roadmap](../../docs/ROADMAP_FLAME_LAB_2D_2026_09_25.md),
le [modèle](../../docs/LIQUID_MODEL.md) et les
[résultats navigateur](../../docs/LIQUID_BROWSER_VALIDATION.md).

Le [bilan du 13 septembre 2026](../../docs/AUDIT_2026_09_13.md) décrit l’état du
worktree, les corrections de sauvegarde du carburant et de préchauffage,
ainsi que les validations locales et les gates restantes.

RV1–RV7 sont livrés. V3 Safe 5× est recertifié en exact-raf après le cap de
rattrapage ; voir [HANDOFF_GROK.md](../../docs/HANDOFF_GROK.md). La gate
Windows/NVIDIA reste
`0.6.6-browser-scripted-rigid-motion-campaign-validation`.

Le [bilan produit, UX et rendu du 8 septembre 2026](../../docs/AUDIT_PRODUCT_2026_09_08.md)
documente les corrections locales, les captures comparatives et les prochaines
fonctionnalités proposées.

## Démarrage

Prérequis : Node.js 22.12 ou supérieur et un navigateur WebGPU accessible sur `localhost` ou en HTTPS.

```bash
npm install
npm run validate:project
npm run typecheck
npm run build
npm run dev
```

La chaîne Slang du backend Planar2D reste séparée :

```bash
SLANGC=/chemin/vers/slangc npm run shader:build
```

### Application macOS Electron

Une cible Electron 44 ARM64 emballe le même build WebGPU dans une application
macOS dont le renderer Chromium est sandboxé :

```bash
npm run desktop:build
npm run desktop:smoke
npm run desktop:package   # release-electron/mac-arm64/Flame Lab.app
npm run desktop:dist      # DMG + ZIP ARM64
```

Le banc de rendu local mesure la cadence active et capture deux images après
pause explicite, sans ajouter de readback à la boucle par frame :

```bash
npm run volume-look:diagnose -- --label macos-current
```

La baseline d’interaction pré-V0 GPU se lance dans Electron visible avec un
profil isolé :

```bash
npm run interaction-performance:gate
npm run interaction-baseline:run -- --scenario stationary-emission --quality balanced --repetition 1
npm run interaction-baseline:aggregate -- --scenario stationary-emission --quality balanced
node scripts/run-interaction-performance-baseline-electron.mjs --matrix
```

Le script court `interaction-performance:gate` vérifie la télémétrie et le
lifecycle Balanced, sans SLA FPS. Balanced publie toujours p95/p99. Le contrat
Safe impose 55 FPS p50 et 20 ms p95 ; pour le tester :

```bash
npm run interaction-baseline:run -- --scenario stationary-emission --quality safe --repetition 1 --assert-interactive
```

### Preuves Apple Metal du 5 septembre 2026

Méthode `exact-raf-intervals-v1`, schéma de campagne 3. Un rebuild produit
une nouvelle identité ; ne pas recopier un hash après recompilation.

- **Safe stationnaire 5×20 s** (build `05c194bfb7737eca…`) : pass. 5972
  intervalles rAF, FPS p50 59,952, p95 17,60 ms. Budget Safe 55 FPS p50 /
  20 ms p95 conservé. Non rejoué après le cap de rattrapage.
- **V3 Safe 5×** (build `a98b50ef46c4e184…` / sorties `3968906e69566df0…`) :
  pass. 217/217 gestes, premier geste p50 68 ms, burst p95 17,5 ms, idle-after
  p95 17,5 ms, pic 78/512, device lost 0. Les cinq répétitions passent,
  y compris le repos après rafale. Seuils inchangés. Ce n’est pas un A/B
  contrôlé contre le NO-GO RV6 (build différent).
- **Matrice huit scénarios × Safe/Balanced** : non rejouée au 5 septembre.
  Les 80 fenêtres sous `da1a35382cdb1583` restent historiques (HUD ~2 Hz,
  build non attesté).
- **Windows 11 / NVIDIA** : inchangé.

Le 19 septembre 2026, un Safe VFX 5× passe sur les builds
`5867c7d887b5f95d…` et `ffb7eb1a9b28d4c5…`. Une archive de 12 fenêtres sur 80
existe seulement pour `5867c7d887b5f95d…` et ne se reprend pas sur le build
suivant. Le détail est dans [HANDOFF_GROK.md](../../docs/HANDOFF_GROK.md). Ces
passes couvrent ces builds. L’arbre de travail du 30 septembre 2026 n’a pas
de matrice 8×2 rejouée.

Le 29 septembre 2026, `npm run build-provenance:check` échoue : le `dist/`
présent a la recette web `base: "/"` (Node v26.5.1, build
`6a437ccca94445cd…`). La cible de ce contrôle reste le build desktop
`vite build --base ./`. Le contrôle n’est pas assoupli. Le 30 septembre 2026,
`npm run desktop:build` puis `npm run build-provenance:check` passent sur
Node v22.16.0 : recette `base: "./"`, build `5095fcdcff82ebb0…`, sorties
`31e4441e84496a93…` (49 fichiers, après retrait de `dist/.DS_Store`).
Cette identité est neuve. Les passes Safe et les
archives de matrice des builds précédents ne la couvrent pas.

Sur ce Mac/Metal, la correction historique du profil Balanced (ombre interne
interactive, ombre volumétrique complète conservée en Référence/Cinéma) a
fait passer cinq runs stationnaires de 38,71 à 59,95 FPS p50 et de 34,10 à
17,60 ms de frame p95. C’est une observation locale, pas un SLA multi-GPU.
Balanced varie selon la charge et reste un profil de mesure.

Le transport V0 des interactions locales se vérifie séparément :

```bash
npm run interaction-capsules:behavior
npm run floor-stain:behavior
```

Il teste un layout v2 de huit capsules de 48 octets, l’allocation Three paresseuse, le
drain borné et la libération par master flag. V1 les lit maintenant dans une
variante du resolve qui remplace la passe historique uniquement pendant un
geste : chaleur, refroidissement et combustible sont localisés, mais restent
des effets VFX sans extinction ou combustion physique. Le pont objet entier
reste le fallback. V2 ajoute un pool fixe de 512 quads instanciés pour les
gouttes, étincelles et braises : un draw maximum lorsqu’il est actif, aucun
draw à vide, et une densité adaptée au profil de qualité. L’activation d’un
outil préchauffe le rendu et toutes les passes optionnelles avant le premier geste. Vérifications :

```bash
npm run interaction-particles:behavior
npm run interaction-vfx:run -- --quality safe --repetition 1
npm run interaction-vfx:aggregate -- --quality safe
```

La campagne V3 macOS/Metal 5× archivée sous l’empreinte source `bc7bd713f14fd140`
reste historique : 250 gestes sur 250, premier geste médian 46 ms, 59,95 FPS
p50, 18,50 ms de frame p95 échantillonné (~2 Hz) et +0,38 % de variation
pendant la rafale. La [review du 2026-09-05](../../docs/CODE_REVIEW_2026_09_05.md)
a rouvert cette certification (build non attesté, frames sous-échantillonnées,
agrégateur trop permissif). RV1–RV5 ont corrigé ces contrats ; RV6 a rejoué V3 Safe 5× en exact-raf et a
produit un **NO-GO** (repos après rafale, répétition 4) sur
`05c194bfb7737eca…`. Après le cap de rattrapage, V3 Safe 5× **passe** sur
`a98b50ef46c4e184…` (idle-after p95 17,5 ms). Les nombres HUD historiques
ne remplacent pas ce verdict.

La [provenance des builds](../../docs/BUILD_PROVENANCE.md) est implémentée et
vérifiée par un smoke Electron. Les rapports v3 exigent un manifeste, les
mêmes options de compilation, un handshake renderer et des intervalles rAF
exacts. Les anciennes mesures v1/v2 ne deviennent pas attestées
rétroactivement. Avant une nouvelle campagne :

```bash
npm run desktop:build
npm run build-provenance:check
```

Désactiver les nouveaux gestes locaux dans le build :

```bash
VITE_INTERACTIVE_MATERIALS=0 npm run desktop:build
```

Le carburant déjà déposé ou restauré continue sa réaction VFX ; ce flag ne
restaure pas les shaders pré-carburant. Un reset vide les champs.
Voir la [roadmap IA / effort de publication](../../docs/ROADMAP_RELEASE_IA_2026_09_13.md).

Le développement réutilise le serveur Vite géré par Portly sur le port 5199 :

```bash
portly status --json
npm run desktop:dev
```

Voir [`docs/ELECTRON_MACOS.md`](../../docs/ELECTRON_MACOS.md) pour le modèle de
sécurité, la signature/notarisation et les limites de validation.

En Volume3D, les menus compacts **Qualité** et **Réalisme** sont indépendants.
**Économe** est le profil de survie (petite grille, sans IBL ni film TSL au
sol ; les taches d’eau et de carburant restent une albedo CPU, et Allumer
embrase visuellement la nappe connectée). **Fluide**
reste le défaut des sessions interactives. Le dernier profil choisi est
mémorisé dans ce navigateur ; une campagne ou `?quality=` reste prioritaire.
Un adaptateur WebGPU de repli, un GPU logiciel ou une RAM très faible peut
basculer automatiquement vers Économe. La palette ⌘K propose aussi Économe.
Sans IBL, les deux lumières de surface existantes rendent les objets froids
lisibles avant l’allumage. Ce fill de présentation conserve l’exposition et
le budget du profil ; les lumières des flammes restent distinctes.
Le niveau Visuel est actuellement le seul moteur actif ; demander Matériau ou
Réactif conserve l’intention dans la scène mais affiche un fallback explicite.
L’overlay **Scène** garde l’ajout de flamme direct et rassemble primitives,
fixture et imports dans le menu compact **+ Objet**.
L’onglet **Sélection** sépare maintenant **Matière** de **Source VFX** : preset,
charge initiale et humidité sont sauvegardés dans le document logique v6 (lecteurs v1–v5 conservés),
tandis que les coefficients avancés restent repliés en mode Labo. Les scènes
v1/v2 sans champ matière migrent vers une matière non combustible, sans
activation physique implicite. RV4 ignore les clés matière futures présentes
dans une ancienne scène et RV5 protège le preset Non combustible des
overrides contradictoires. Le conteneur `.flame-scene` reste
en version 2.
La **Bibliothèque** propose maintenant deux parcours : **Effets** pour un look,
et **Scènes** pour une nappe de carburant, un foyer de bois ou une pièce en coupe.
Chaque scène arrive froide et en pause, avec son décor et son cadrage. Le guide
permet d’allumer, couper les sources et repréparer ; Annuler retrouve le document
précédent en réinitialisant les champs GPU. Les décors sont embarqués dans les
exports `.flame-scene` existants. Ces démonstrations sont VFX : pas d’écoulement
de la nappe, de consommation physique des bûches ou de ventilation du bâtiment.
La pièce v2 ajoute un plafond et une façade masqués à l’écran, mais présents
dans le champ collision statique. Porte et fenêtre restent ouvertes ; seul
le mobilier émet. La préparation attend le champ prêt avant de rendre
l’allumage disponible. Les anciens décors v1 restent lisibles et immuables.
Les frontières SDF sont approximatives : cette recette ne certifie ni
étanchéité, couche de fumée sous plafond ni propagation d’incendie
(roadmap, section 34).
La nouvelle recette Nappe prépare un stock fini avec le mode versionné
`finite-floor-film-source-v1`. Son allumage chauffe un bord ; seul le film
chaud restant alimente le gaz. Il remplace la source uniforme de cette recette.
Une plaque de présentation fixe au sol montre le stock froid, la chaleur
locale et le résidu sombre, indépendamment du disque du décor. Le carburant
froid présente un reflet de studio dépendant de la caméra ; le résidu sec
devient mat, et l’eau peut le remouiller sans recharger son stock. Ce sont
des choix de présentation artistique, sans réfraction ni écoulement.
La couleur du feu utilise désormais un pic artistique de 2600 plutôt que
3800 dans cette recette. Les comparaisons natives en pause Économe/Fluide
réduisent la grande zone crème sans changer l’intensité ou l’exposition.
Ce réglage de couleur n’est pas la température du gaz ; les scènes Bois et
Pièce conservent leur palette actuelle.
Le mode VFX `hot-film-bounded-floor-sponge-v1` réduit l’atténuation de vitesse
près du sol pendant l’émission du film chaud. Son facteur bas reste borné
entre 0,35 et 1 ; le prédicat inactif retrouve le graphe historique. Il agit
sur la bande basse commune du volume : les scènes mixtes demandent une revue.
Les observations locales Économe/Fluide montrent un front qui se soulève,
sans qualification physique ni baseline de performance (roadmap, section 29).
Le rendu transmittance réserve désormais les pas du rayon à la boîte du
domaine (`domain-slab-segment-v1`), au lieu de couvrir aussi le trajet vide
depuis la caméra. Une comparaison locale à champs figés améliore la précision
à 40 pas ; le mode classique reste disponible et la forme diffuse demeure
ouverte (roadmap, section 30).
Dans **Fluide**, le choix **Transport** propose Stable (semi-lagrangien,
défaut) ou Détaillé (MacCormack expérimental), en Création comme en Labo.
Le mode Détaillé peut préserver des structures plus fines, avec deux passes
supplémentaires par sous-pas et un bruit parfois plus visible. Les replays
locaux ne qualifient pas son coût ni sa fidélité physique (section 31).
Après l’arrêt de la source, le gaz advecté continue
de se dissiper ; il ne reste plus figé dans le champ affiché. Cette présentation
reste VFX et son coût sur les profils de qualité doit encore être qualifié.
« Arrêter le front » retire la chaleur VFX ; « Repréparer » recharge le stock
froid. Le film est fixe en coordonnées monde, indépendamment du décor. Les
réglages **Préparer la nappe** proposent largeur, profondeur, réserve initiale,
allumage au bord/centre et rayon. Ils restent en brouillon jusqu’à
**Repréparer la nappe**, qui réinitialise la scène et son panache à froid ;
Annuler retrouve les réglages précédents. Une repréparation ordinaire conserve
la recette appliquée. La réserve affichée observe le champ CPU partagé dans
l’empreinte, relativement au dépôt initial et plafonné à 100 % ; ce n’est pas
une masse physique. Le décor peut être déplacé sans déplacer ce stock. Les
canaux dynamiques se reprennent en session, mais restent hors du bundle
portable ; son document v6 permet de repartir du stock froid. Les scènes
v1–v4 conservent leur source de surface, même avec une clé future de film.
Le changement de qualité conserve maintenant la caméra courante et le vol
libre dans le transfert de session. Cette pose n’est pas écrite dans le bundle
ou l’autosave logique ; les bookmarks restent le parcours de vue enregistrée.
Les guides proposent trois cadrages : **Ensemble**, **Surface/Bûches/Mobilier**
et **Panache**. Ils déplacent uniquement la caméra, en pause ou pendant la
séquence. Choisir une vue puis **Présentation** permet de lire le décor en
plein écran ; les bookmarks A/B/C gardent vos vues personnelles. Les cadrages
sont préparés pour les recettes d’origine (roadmap, section 33).
En Présentation 3D, **Photo** télécharge un PNG via la capture HQ existante ;
**Clip 5 s** enregistre la vue affichée à 30 images/s demandées et télécharge
un WebM. **Arrêter** termine le clip plus tôt. Revenir à l’édition, masquer
l’onglet ou quitter la page annule l’enregistrement et libère ses pistes.
L’enregistrement reste explicite, sans lecture des champs de simulation,
sans son ni changement d’horloge ; il n’est pas un bake reproductible.
Le helper borne toute durée demandée à 10 s et affiche l’indisponibilité
si le navigateur ne propose pas WebM. Les fichiers contiennent le canvas,
sans les boutons de l’interface.
Le **Foyer de bois** utilise maintenant `finite-wood-vfx-source-v1` : quatre
bûches s’allument successivement, leur réserve VFX diminue, leur surface
noircit puis reste en braises avant refroidissement. Le guide montre la
réserve, propose l’arrêt de la chauffe et une repréparation explicite.
La surface présente désormais des plaques de charbon mat et des fissures
incandescentes, projetées sans UV sur les bûches. La lueur suit la chaleur
VFX existante et disparaît au refroidissement ; le reset retrouve le bois
intact. La géométrie reste fixe (roadmap, section 32).
Stock, noircissement et chaleur se reprennent en session ; le bundle v2 et
l’autosave v6 sauvegardent seulement la recette auteur. Un document repris
à temps non nul sans checkpoint ne recharge pas le bois. Ce sont des phases
artistiques prescrites, sans pyrolyse, consommation de masse, érosion,
humidité active ou retour thermique du gaz vers le solide.
Voir [l’état de l’art et la roadmap](../../docs/ROADMAP_EXPERIENCE_FEUX_2026_10_02.md),
avec l’avancement et les réserves du premier lot.
**Importer une scène** présente le fichier vérifié avant de remplacer la scène
actuelle. Avec un état capturé, choisir sa reprise ou la réinitialisation du
feu et de la fumée. Le chargement reste en pause ; son message confirme les
champs réellement repris. La sauvegarde navigateur conserve les objets et
réglages, sans état volumétrique. Annuler le dialogue conserve la scène actuelle ;
Annuler dans l’historique réinitialise le volume.
La palette du viewport permet de viser un objet, le sol du domaine ou
l’intérieur du volume avec Allumer, Eau, Carburant ou Lance. Les gestes
s’appliquent pendant le maintien.
Le rayon apparaît en perspective sur la surface visée. La légende indique si
le geste vise le décor local ou allume la source VFX entière ; les dalles et
murs non émetteurs ne déclenchent plus cette source. L’action clavier vise les
surfaces émettrices sélectionnées, et le chargement efface les marqueurs du
geste précédent.
Le carburant déposé reste un film visuel
lisible au sol jusqu’à inflammation, y compris la nappe 2D connectée en Fluide
comme en Économe. L’allumage chauffe d’abord le rayon du geste ; la chaleur
avance ensuite de proche en proche au temps simulé. Chauffer en pause ne
dépense pas le stock : son recul commence avec les pas simulés.
Maintenir l’allumeur chauffe
aussi le film sans déplacer le pointeur. Pause fige cette évolution ; un
changement de Qualité reprend ce film en session. Cette progression concerne le
film déposé au sol et la réserve finie de la nappe guidée.
Le film déposé alimente maintenant une entrée VFX de chaleur et de fumée dans
le volume, seulement sur son stock chaud et peu mouillé. Cette entrée s’arrête
localement quand le stock devient insuffisant ; le gaz déjà injecté continue
de s’advecter et de se dissiper. Le raccord est unidirectionnel et artistique.
L’eau laisse une flaque visuelle sans
extinction physique ; le lance-flammes tient un jet collimaté jusqu’à
l’impact tant que le clic reste enfoncé, avec une lumière qui suit le
cœur. Le sol studio est sombre et plus miroir. Ce n’est pas une chimie C1 (pas
d’oxygène ni de pyrolyse). Les particules restent bornées et décoratives.
Voir [`docs/ADR_INTERACTIVE_REALISM_LEVELS.md`](../../docs/ADR_INTERACTIVE_REALISM_LEVELS.md)
et la [`roadmap d’interactions`](../../docs/ROADMAP_INTERACTIVE_MATERIALS.md).

> Les dépendances npm exactes sont installées et verrouillées. `validate:project`, le typecheck TypeScript 7 et le build Vite 8 passent sur macOS Apple Silicon. Un smoke Chrome/Metal couvre Volume3D, DialKit et Planar2D ; la compilation Slang réelle et la gate Windows 11 / NVIDIA restent à exécuter.

# Jalon 0.6.6-alpha.3

## Campagne scriptée de mouvement rigide

Le jalon ajoute une trajectoire déterministe et une campagne de validation répétée :

```text
smooth-out-and-back-rigid-trajectory-v1
scripted-relative-wall-trajectory-campaign-v1
```

Les cinq préréglages `translation-slow`, `translation-fast`, `rotation-slow`, `rotation-fast` et `combined` avancent selon le **temps simulé**. À plusieurs phases, le moteur déclenche les readbacks ponctuels du diagnostic de paroi mobile, compare la vitesse attendue à la vitesse mesurée, archive pénétration relative, flux entrant, fumée dans le solide, divergence et performances, puis restaure la scène et les champs `RGBA16F` lorsqu'ils ont pu être préservés.

```bash
npm run rigid-motion-trajectory:behavior
npm run rigid-motion-campaign:check
npm run rigid-motion-campaign:behavior
```

L'interface propose **Campagne de mouvement rigide**, **Lancer la trajectoire** et **Exporter JSON + PNG**. Le rapport autonome utilise `schemaVersion: 1`, le rapport runtime `schemaVersion: 25` et l'API navigateur `apiVersion: 10`. Les seuils actifs sont `calibrated-relative-wall-thresholds-macos-metal-v1` (baseline macOS Metal Balanced) ; `provisional-relative-wall-thresholds-v1` est legacy.

Voir [`docs/RIGID_MOTION_VALIDATION_CAMPAIGN.md`](../../docs/RIGID_MOTION_VALIDATION_CAMPAIGN.md).


## Diagnostic relatif à la paroi mobile

Le mode rigide sélectionné possède désormais une mesure propre aux frontières mobiles :

```text
warped-reference-sdf-relative-moving-wall-flux-v1
```

L'action **Mesurer flux relatif** effectue un readback ponctuel de la vitesse, de la fumée/température/âge et de la divergence, puis compare :

```text
flux absolu      u · n
flux relatif    (u - u_wall) · n
u_wall(x)        v + omega × (x - c)
```

Le rapport distingue pénétration absolue et pénétration relative, mesure le flux entrant, la vitesse relative dans le solide warpé, la fumée interne et la divergence à l'interface. Le calcul est exécuté dans un Worker et n'ajoute aucun readback par frame.

```bash
npm run rigid-motion-diagnostic:check
npm run rigid-motion-diagnostic:behavior
```

Formats associés : rapport autonome `schemaVersion: 1`, rapport runtime `schemaVersion: 25`, API navigateur `apiVersion: 10`.

Voir [`docs/RIGID_MOVING_WALL_DIAGNOSTICS.md`](../../docs/RIGID_MOVING_WALL_DIAGNOSTICS.md).


## Solide rigide mobile sélectionné

Volume3D peut maintenant conserver un champ collision voxelisé à une pose de référence, puis déplacer **un seul émetteur sélectionné** sans revoxelisation continue :

```text
reference-field-rigid-warp-moving-wall-v1
warped-sdf-face-fraction-v1
```

Le point monde courant est ramené dans le champ de référence par :

```text
x_reference = M_reference × inverse(M_current) × x_current
```

La condition de frontière utilise la vitesse cinématique de paroi :

```text
u_wall(x) = v + omega × (x - c)
```

La divergence mélange le flux fluide et le flux de paroi selon l'ouverture locale. La projection retire ensuite la composante de vitesse **relative** entrant dans le solide. Le contrôle de glissement reste interprété relativement à la paroi mobile.

Le mode est expérimental et opt-in. Il exige :

```text
source collision = Émetteur sélectionné seulement
mouvement = Rigide sélectionné · warp expérimental
translation / rotation
échelle uniforme constante
```

Le champ directionnel `packedApertures RGBA8` n'est pas tourné. Les ouvertures mobiles sont reconstruites depuis la fraction solide de la SDF warpée, ce qui reste une approximation et non une cut-cell géométrique mobile.

Les diagnostics historiques fondés sur la pose collision statique sont bloqués pendant le mode mobile. Les campagnes de baseline et de calibration repassent explicitement en mode `static`, puis restaurent la scène, afin de ne pas comparer une SDF warpée à un champ CPU non transformé.

Voir [`docs/RIGID_MOVING_SOLIDS.md`](../../docs/RIGID_MOVING_SOLIDS.md).

Commandes dédiées :

```bash
npm run rigid-motion:check
npm run rigid-motion:behavior
```

## Diagnostic de convergence de pression

Volume3D peut maintenant balayer plusieurs nombres d’itérations Jacobi à partir du **même état pré-projection** :

```text
velocityB du dernier sous-pas
→ RHS calculé une seule fois
→ pressureA sauvegardée GPU → GPU
→ 2 / 4 / 6 / 8 / 12 / 16 itérations
→ un readback de pression par point
→ résidus CPU à coefficients variables
→ restauration finale de pressureA
```

La méthode est identifiée par :

```text
same-rhs-same-warm-start-jacobi-iteration-sweep-v1
```

Elle garantit pour chaque point :

- le même RHS ;
- la même divergence ;
- le même warm start de pression ;
- la même géométrie cut-cell ou SDF ;
- le même mode de stabilisation des petites cellules.

Le rapport mesure :

- résidu `L1`, `L2` et `L∞` sur toutes les cellules fluides ;
- résidu restreint aux petites cellules ;
- variation de pression après retrait de la jauge additive ;
- réduction relative depuis le premier point ;
- hausses non monotones du résidu ;
- premier retour décroissant ;
- coût CPU et volume de readback.

La recommandation :

```text
lowest-iteration-within-residual-floor-tolerance-v1
```

choisit le premier point restant dans 15 % du meilleur résidu `L2` et 25 % du meilleur `L∞` mesurés. Elle est heuristique et propre à l’état simulé capturé.

Voir [`docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md`](../../docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md).

Commandes dédiées :

```bash
npm run pressure-convergence:check
npm run pressure-convergence:behavior
```

## Diagnostic runtime du RHS GPU

Le diagnostic précédent reste disponible et rejoue les deux opérateurs de stabilisation sur la même vitesse pré-projection :

```text
clamp
contre
redistribute-rhs
```

Sa méthode reste :

```text
dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1
threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1
```

Il effectue cinq readbacks ponctuels, compare la conservation globale du RHS, le miroir CPU à un anneau et les résidus de pression. Aucun readback n’est ajouté à la boucle par frame.

Voir [`docs/SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md`](../../docs/SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md).

## Redistribution GPU expérimentale du RHS

Le solveur conserve deux stratégies :

```text
clamp
└── mode historique, robuste et sélectionné par défaut

redistribute-rhs
└── open-face-weighted-pressure-rhs-gather-v1
   └── mode expérimental et opt-in
```

Le chemin TSL utilise `volume/divergence-raw` puis `volume/divergence-finalize`. Le **clamp reste le mode par défaut**. La redistribution ajoute un dispatch compute et ne redistribue ni fumée, ni température, ni vitesse, ni quantité de mouvement.

Voir [`docs/SMALL_CELL_GPU_RHS_REDISTRIBUTION.md`](../../docs/SMALL_CELL_GPU_RHS_REDISTRIBUTION.md).

## Oracle conservatif pour les petites cellules

La référence CPU de **Weighted State Redistribution** reste :

```text
open-face-priority-overlapping-neighborhood-v1
equal-ownership-weighted-state-redistribution-v1
```

Elle contrôle conservation pondérée, état constant, bornes, recouvrements et cellules non résolues. **Le solveur GPU expérimental reste distinct de cet oracle** : le premier utilise un gather à un anneau sur le RHS de pression, le second construit des voisinages recouvrants et des ownership weights sur CPU.

Voir [`docs/SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md`](../../docs/SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md).

## Apports géométriques hérités

Le mode expérimental `geometric-cutcell` produit un champ `packedApertures RGBA8` cohérent :

```text
R  ouverture partagée +X
G  ouverture partagée +Y
B  ouverture partagée +Z
A  fraction fluide géométrique de la cellule
```

Les méthodes actives restent :

```text
shared-face-boolean-union-divergence-volume-v2
plane-contour-even-odd-boolean-union-shared-face-v2
vertical-decomposition-even-odd-or-union-v1
rgba8-shared-face-cell-volume-operator-consistency-v1
```

Les surfaces ouvertes, non-manifold, non orientables ou volumétriquement incohérentes déclenchent un **fallback automatique vers `sdf`**.

Voir :

- [`docs/POLYGON_BOOLEAN_COPLANAR_UNION.md`](../../docs/POLYGON_BOOLEAN_COPLANAR_UNION.md) ;
- [`docs/PACKED_CUTCELL_CONSISTENCY.md`](../../docs/PACKED_CUTCELL_CONSISTENCY.md) ;
- [`docs/GEOMETRIC_CELL_VOLUME_FRACTIONS.md`](../../docs/GEOMETRIC_CELL_VOLUME_FRACTIONS.md) ;
- [`docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md`](../../docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md).

## Schémas et gate active

```text
rapport runtime général                schemaVersion: 25
rapport géométrique autonome           schemaVersion: 2
rapport diagnostic RHS GPU             schemaVersion: 1
rapport convergence de pression        schemaVersion: 1
API navigateur                         apiVersion: 10
```

La gate active est :

```text
0.6.6-browser-scripted-rigid-motion-campaign-validation
```

Elle doit exécuter le sweep de convergence et le diagnostic clamp/redistribution sur Windows 11, Chrome/Edge et NVIDIA, puis comparer résidus, conservation globale, pénétration, fumée dans le solide et coût compute GPU.

# Historique — jalon 0.6.3-alpha.2

## Champ d’apertures explicitement partagé

Le solveur Volume3D utilise maintenant un troisième champ collision `RGBA8` consacré aux faces :

```text
R  ouverture de la face +X
G  ouverture de la face +Y
B  ouverture de la face +Z
A  fraction fluide grossière de la cellule
```

Une face interne est représentée une seule fois après quantification, puis relue par les deux cellules adjacentes. La divergence, le Jacobi à coefficients variables et la projection utilisent donc un même coefficient de face, y compris lorsque la grille collision et la grille de simulation ne sont pas commensurables.

Trois constructeurs sont disponibles :

| Mode | Méthode | Statut |
|---|---|---|
| `sdf` | reconstruction continue depuis la distance signée | mode par défaut |
| `geometric-supersampled` | voxelisation d’occupation 2× puis agrégation | expérimental |
| `geometric-contour` | intersections triangle/plan, contours fermés et règle pair/impair | expérimental |

Le mode demandé et le mode réellement actif sont distincts dans les métriques :

```text
requestedMode
activeMode
fallbackApplied
fallbackReason
```

Si le constructeur par contours rencontre des chaînes ouvertes, des nœuds non-manifold, des scanlines impaires ou des triangles non finis, le moteur **repasse automatiquement aux apertures SDF**. Un champ géométrique non fiable ne peut donc pas être injecté silencieusement dans la projection.

Voir :

- [`docs/SHARED_FACE_APERTURE_FIELDS.md`](../../docs/SHARED_FACE_APERTURE_FIELDS.md) ;
- [`docs/GEOMETRIC_APERTURE_SOLVER_MODE.md`](../../docs/GEOMETRIC_APERTURE_SOLVER_MODE.md) ;
- [`docs/GEOMETRIC_CONTOUR_SOLVER_APERTURES.md`](../../docs/GEOMETRIC_CONTOUR_SOLVER_APERTURES.md).

## Référence géométrique indépendante

L’action **Comparer actif / référence géométrique** construit, dans un Worker dédié, un second champ de référence :

```text
triangle soup collision courant
→ intersections avec les plans cartésiens
→ assemblage de contours 2D
→ classification des boucles imbriquées
→ règle pair/impair
→ fractions ouvertes partagées X/Y/Z
```

Le rapport compare ensuite cette référence à deux candidats :

1. les apertures SDF reconstruites depuis le champ de distance ;
2. **le champ RGBA8 effectivement consommé par le solveur**, après quantification et décodage.

Les métriques incluent :

- MAE, RMSE, erreur maximale et biais signé ;
- ratios dans ±1 % et ±5 % ;
- faces partielles dans la référence et le candidat ;
- désaccords ouvert/fermé ;
- boucles fermées, chaînes ouvertes et nœuds non-manifold ;
- mode demandé, mode actif et éventuel fallback.

Le rapport autonome utilise `schemaVersion: 2`. Le rapport runtime général utilise `schemaVersion: 25`.

Cette opération est déclenchée par l’utilisateur. Elle ne s’exécute jamais par frame et n’ajoute aucun readback GPU récurrent. Le triangle soup est copié avant transfert au Worker ; les textures GPU ne sont pas lues pour construire la référence.

La référence reste limitée :

- elle est surtout interprétable sur des meshes fermés, non auto-intersectants et suffisamment résolus ;
- les recouvrements coplanaires sont désormais traités par union booléenne 2D ; l’union 3D générale des meshes reste absente ;
- elle ne fournit ni fraction volumique exacte, ni fusion de petites cellules, ni conservation locale cut-cell.

Voir [`docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md`](../../docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md).

## API de test navigateur

L’API étroite passe à `apiVersion: 10` :

```js
await window.__FLAME_LAB_TEST_API__.waitUntilReady();

const report = await window.__FLAME_LAB_TEST_API__
  .runGeometricApertureReference();

console.log(report.activeSolver);
console.log(report.activeSolverComparison.meanAbsoluteError);
```

Résultats également disponibles via :

```text
window.__FLAME_LAB_GEOMETRIC_APERTURE_RESULT__
flame-lab:geometric-aperture-reference-complete
```

La même API conserve les campagnes de baseline et le sweep de stabilisation des petites cellules.

### Bake déterministe et variations

Deux outils de production reproductibles sont également exposés par l’API navigateur :

```js
const bake = await window.__FLAME_LAB_TEST_API__.downloadDeterministicFlipbook({
  frameCount: 16,
  fps: 24,
  startTime: 0,
  columns: 4,
  seed: 42,
});

const variations = window.__FLAME_LAB_TEST_API__.createParameterVariations({
  seed: 42,
  count: 8,
  simulationTime: 1.25,
  camera: {
    position: [2, 3, 4],
    quaternion: [0, 0, 0, 1],
    fov: 45,
  },
  parameters: [
    { key: 'temperature', minimum: 7, maximum: 12 },
    { key: 'windStrength', minimum: 1, maximum: 8 },
  ],
});
```

Le bake avance uniquement par pas fixes de simulation, fixe la graine de rendu et la caméra courante, puis télécharge un atlas PNG et un sidecar JSON contenant les temps demandés et réellement simulés, la géométrie de l’atlas et l’empreinte des contrôles. La scène et les champs `RGBA16F` sont sauvegardés puis restaurés autour de l’opération. Le readback reste explicitement déclenché par l’utilisateur.

L’alpha `black-plate-max-channel-unpremultiply-v1` est un détourage export sur fond noir, pas une transmittance physique. Le laboratoire de variations génère un plan stratifié déterministe à seed, caméra et temps fixes ; il ne modifie pas la scène et ne lance pas de simulations en arrière-plan.

```bash
npm run deterministic-bake:behavior
```

## Collisions et projection actuelles

Le pipeline collision reste :

```text
extraction world-space coopérative et annulable
→ cache SHA-256/LRU ou Worker CPU
→ overlap triangle/voxel par SAT
→ fermeture morphologique optionnelle
→ remplissage intérieur optionnel
→ filtrage de composantes
→ distance euclidienne anisotrope
→ normales et fraction solide sous-voxel
→ champ d’apertures partagées
→ upload de trois textures RGBA8
```

La projection utilise :

- des flux pondérés par ouverture de face ;
- un Jacobi à coefficients variables ;
- un gradient centré ou unilatéral selon les faces ouvertes ;
- une fraction fluide minimale configurable ;
- un retrait de la composante de vitesse entrant dans le solide ;
- un push-out SDF des backtraces.

Ce modèle reste une approximation cartésienne. Il ne constitue pas encore une formulation cut-cell géométrique conservative.

## Fonctions déjà présentes dans Volume3D

- domaine physique configurable et métrique anisotrope ;
- profils Safe, Balanced, Reference et High ;
- jusqu’à huit émetteurs indépendants ;
- import local GLB/GLTF et résolution des ressources sélectionnées ;
- sélection de primitives combustibles ;
- échantillonnage surfacique pondéré par aire ;
- accumulation atomique point fixe ;
- lifecycle `off / igniting / burning / extinguishing` ;
- timeline à pas fixe ;
- sauvegarde locale et bundle `.flame-scene` v2 avec SHA-256 par chunk ;
- undo/redo logique et purge contrôlée des assets ;
- migration `reset`, `stretch` ou `conservative` des champs ;
- diagnostics XY/XZ/YZ ;
- validation collision déclenchée à la demande ;
- baseline navigateur automatisable ;
- timestamp queries compute/render lorsqu’elles sont disponibles ;
- obstacle rigide sélectionné avec warp du champ de référence et vitesse de paroi mobile.

## Commandes de validation

```bash
npm run validate:static
npm run rigid-motion:check
npm run rigid-motion:behavior
npm run geometric-faces:check
npm run geometric-faces:behavior
npm run geometric-faces:benchmark
npm run contour-aperture:behavior
npm run polygon-boolean:behavior
npm run cutcell-packed:behavior
npm run polygon-boolean-cutcell:check
npm run cutcell:behavior
npm run shared-aperture:behavior
npm run aperture-calibration:behavior
npm run aperture-oracle:behavior
npm run solid:behavior
npm run collision-validation:behavior
npm run browser-baseline:behavior
npm run integrity:check
```

`geometric-faces:benchmark` et `solid:benchmark` sont des benchmarks CPU Node sur des fixtures synthétiques. Ils ne mesurent ni le Worker dans Chrome, ni l’upload Three.js, ni le coût GPU.

## Garanties et limites

### Vérifié dans ce paquet

- contrats des 20 shaders WGSL Planar2D ;
- architecture MAC/BFECC/multigrille/CFL/SDF ;
- trois textures collision synchronisées ;
- quatre modes d’apertures ;
- union booléenne coplanaire exacte en 2D par face ;
- packing `RGBA8` contrôlé par le packer runtime et un oracle CPU borné ;
- fallback contour → SDF ;
- décodage du champ actif et comparaison à la référence ;
- absence de readback volumique par frame ;
- scripts de scène, bundle, checksum, migration, historique et cache ;
- transpilation syntaxique des sources TypeScript/TSX ;
- tests purs et typechecks ciblés.

### À vérifier sur la machine cible

- `npm install`, `package-lock.json` et `npm ci` ;
- typecheck avec les véritables paquets ;
- build Vite ;
- compilation TSL réelle ;
- Worker et upload des trois textures sur WebGPU ;
- exactitude des métriques sur Chrome/Edge ;
- coût compute GPU des quatre modes ;
- stabilité de dix minutes ;
- Windows 11 + NVIDIA ;
- compilation Slang réelle de Planar2D.

## Portée physique

Le moteur reste un simulateur VFX incompressible. L’arrêt d’un émetteur signifie :

```text
arrêt de l’injection
→ refroidissement
→ persistance puis dissipation de la fumée
```

Le carburant et l’eau des interactions restent des effets VFX réduits. Il
n’existe pas encore de réaction avec oxygène, produits, enthalpie, pyrolyse,
eau/vapeur physique ou extinction thermochimique.

## Gate historique de 0.6.3

Cette gate a ensuite été remplacée par les validations RHS, puis par la gate active `0.6.6-browser-scripted-rigid-motion-campaign-validation`. Le protocole historique était :

```text
build reproductible
→ Windows 11 + Chrome/Edge + NVIDIA
→ SDF / occupation 2× / contours
→ cube fermé / plan ouvert / théière / GLB
→ comparaison à la référence géométrique
→ pénétration / divergence / fumée interne
→ timings CPU/GPU
→ 50 reconstructions
→ soak 10 minutes
```

Les fractions cut-cell mobiles exactes, plusieurs parois mobiles et la fusion conservative des petites cellules restent des jalons séparés.

## Gate active

Prochaine gate : `0.6.6-browser-scripted-rigid-motion-campaign-validation`.

Elle doit valider le warp rigide, la vitesse de paroi, le free-slip/no-slip relatif, les clamps cinématiques et l’absence de revoxelisation par frame sur Windows 11 avec Chrome/Edge et NVIDIA, puis archiver les rapports JSON, captures PNG, mesures CPU/GPU et un soak de dix minutes.

## Gate active

```text
0.6.6-browser-scripted-rigid-motion-campaign-validation
```

Cette gate doit exécuter les cinq préréglages sur Windows 11, Chrome/Edge et NVIDIA, archiver les rapports JSON et PNG, vérifier la restauration et effectuer un soak de dix minutes.

### Intégrité reproductible

Le manifeste racine vérifie les **sources**, y compris après un clone sans les
sorties locales. Les paquets ont un manifeste séparé dans un staging exact :
voir [la politique CI](../../docs/CI_POLICY.md) et [le protocole d’intégrité](../../docs/REPRODUCIBILITY.md#9-deux-périmètres-dintégrité).
Le [plan de relais Grok du 8 septembre](../../docs/HANDOFF_GROK_2026_09_08.md) décrit
les prochaines tranches UX et les précautions de capture A/B.
