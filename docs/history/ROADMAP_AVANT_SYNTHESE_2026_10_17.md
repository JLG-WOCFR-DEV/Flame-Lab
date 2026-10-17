# Roadmap archivée avant synthèse — 17 octobre 2026

Archive de résultats ; [roadmap actuelle](../ROADMAP_ACTIVE.md). Aucune preuve historique n’est reportée sur un build ultérieur.

# Roadmap active — Flame Lab

Priorité produit du 16 octobre : [plan Codex fun et réalisme](.././PLAN_CODEX_FUN_REALISME_2026_10_16.md), en six phases, avec validation visuelle allégée.
Les études R2 de grain et de déplacement sont gelées sauf nouvelle hypothèse ; leurs preuves historiques restent conservées.
Les invariants d’AGENTS.md, le couplage causal R6/R7 et la gate Windows restent inchangés.

## Priorité produit Bougie et Allumette

La [vidéo de référence et sa roadmap](.././BOUGIE_ALLUMETTE_REALISME_2026_10_14.md) deviennent la cible de la reprise : flamme calme avec base bleue, réaction locale et objet qui reste allumé après retrait. Les deux scènes de départ Safe/Équilibré passent la préparation et la relecture CPU des fichiers, sans verdict de rendu ni allumage au contact. La prochaine intention locale règle la flamme calme dans le domaine resserré ; la couleur et le rendu suivent. La moyenne temporelle reste candidate, mais son extension immédiate aux matrices Torche/Jet passe derrière cette scène. Les anciens résultats ci-dessous restent attachés à leur portée. R0c Windows et les dépendances R6/R7 demeurent inchangés.

## Résultats conservés

[Coût de la moyenne temporelle](.././COUT_MOYENNE_TEMPORELLE_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré MC + vie, 24 fenêtres/13 363 rAF/13 411 traces et 168 paires initiales relus ; 12/12 Safe conformes. Équilibré dispersé, horloge 0,815–0,864 ; couleurs nominales +15,7 Mio, textures suivies Three.js +18,3 Mio. Sans vidéo ni coût causal isolé ; prototype QA, runtime ace9/6334 conservé, options/cadence/native/exports/Windows ouverts.

[Moyenne en mouvement et reset de caméra](.././MOUVEMENT_ET_RESET_MOYENNE_TEMPORELLE_R2_2026_10_14.md) : Jet Safe, quatre cycles/quatre vidéos, 1 452 traces de simulation et 388 de caméra ; seize PNG et 63 paires de champs relus. Résidu du mur 15 → 1 code RGB avec 96 resets de vue ; deux resets FOV à un code près. 664 marqueurs/36 illustrations et quatre planches vues, sans approbation continue. Candidate au coût, runtime ace9/6334 conservé ; native/options/exports/Windows ouverts.

[Grain temporel à champs figés](.././COMPARAISON_GRAIN_TEMPOREL_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré MC + vie à 3 s, 64 PNG/32 A/A/28 paires de champs et quatre miroirs/retours/références exacts relus. Quatre planches vues : grain Safe atténué, stries persistantes ; gain Équilibré discret avec légère baisse de luminosité. Moyenne retenue pour un pilote de mouvement ; runtime ace9/6334 conservé, cadence/traînées/coût/native/exports/Windows ouverts.

[Moyenne temporelle](.././MOYENNE_TEMPORELLE_NUMERIQUE_R2_2026_10_14.md) : 96 cas/96 A/A et 3 288 frames GPU relus ; sonde indépendante de stockage half, 352 canaux. Refus nearest-even conservé, modèle observé vers zéro exact, tolérances inchangées. Prototype QA seulement ; look, traînées, coût et intégration native ouverts, runtime ace9/6334 conservé.

[Coût natif du déplacement borné](.././COUT_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 16 cohortes/96 fenêtres, 53843 rAF et 560 paires initiales de sept champs relus ; départs à 3 s par préparation lente compensée. 48/48 Safe conformes, Équilibré sans SLA ; contrastes par cohorte, machine partagée, sans coût causal isolé. Prototype retiré, ace9/6334 restauré exactement ; look/relecture continue, exports du candidat, physique et Windows ouverts.

[Cycles natifs du déplacement borné](.././MOUVEMENT_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 32 cycles/32 vidéos et 5 728 traces CPU relus, 5024 marqueurs et 256 illustrations dérivées ; seize planches vues, look mitigé. Refus de démarrage conservé, prototype retiré et ace9/6334 restauré exactement. Coût natif et relecture continue ouverts ; aucune promotion, physique/Windows ouverts.

[Matrice native du déplacement borné](.././MATRICE_NATIVE_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 16 cohortes Torche/Jet Safe/Équilibré × SL/MC × vie off/on, 32 pauses/192 PNG/96 A/A/32 retours et 224 paires de hashes relus ; 941 359 104 Float32 contrôlés finis. Seize planches vues, corps plus plein mais détail/silhouette modifiés et grain Safe persistant ; look mitigé. Prototype figé rejoué puis retiré, ace9/6334 restauré exactement. Cycles/coût natifs, exports/physique et Windows ouverts.

[Pilote natif du déplacement borné](.././PILOTE_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) : Jet Safe MC + durée de vie à 3,267/6,300 s, 12 PNG/six A/A, deux retours et quatorze paires de hashes relus ; reprise +1,133 s simulée. Corps plus plein, détail adouci et grain persistant ; look mitigé. Contrat de snapshot corrigé, refus conservés ; prototype retiré et ace9/6334 restauré exactement. Matrice native complète, mouvement/coût, exports/physique et Windows ouverts.

[Déplacement borné en boucle moteur](.././MOUVEMENT_ET_COUT_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 16 cohortes Torche/Jet Safe/Équilibré × SL/MC × vie off/on, 32 cycles/192 PNG/96 A/A et 32 vidéos indexées ; 96 fenêtres/54200 rAF relus. Seize planches vues : corps souvent plus plein, stries réduites mais détail/silhouette modifiés, grain Safe persistant. Coût publié par cohorte sur machine partagée, sans gain causal ni promotion. Runtime ace9/6334 conservé ; relecture continue, intégration native, exports/physique et Windows ouverts.

[Matrice du déplacement borné](.././MATRICE_DEPLACEMENT_BORNE_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré, SL/MC et vie off/on à 3/6 s, 32 états/512 PNG/256 A/A ; 64 miroirs/64 retours/32 références et 224 paires de champs relus. 125 952 positions GPU et plans actifs vérifiés, limite 4 dans la borne. Huit planches relues, Jet plus plein/stries réduites mais détail/luminosité changés ; 4 cellules retenue pour mouvement/coût, look final ouvert. Runtime ace9/6334 conservé, native/exports/physique et Windows ouverts.

[Déplacement borné](.././PILOTE_DEPLACEMENT_BORNE_CELLULES_R2_2026_10_14.md) : Jet MC Safe 3 s, 12 288 positions GPU/28 PNG et copie sans limite exacte ; bornes 1/2/4 cellules relues. Stries réduites, détail adouci, grain Safe persistant ; limite 4 candidate à comparaison plus large, look mitigé. Runtime ace9/6334 conservé ; Torche/Équilibré/3–6 s, mouvement/coût/native et Windows ouverts.

[Diagnostic des stries](.././DIAGNOSTIC_STRIES_JET_R2_2026_10_14.md) : trois volumes décodés, 12 288 positions GPU/32 PNG relus ; fuel nul, stries dans le gaz seul, T du sampler fortement déplacée. Plans actifs/gains neutres contrôlés, cause complète et look ouverts ; runtime ace9/6334 conservé. Prochaine intention R2 : déplacement visuel par la vitesse borné en cellules, avec rollback et probes avant look/mouvement/coût. Native/exports/physique et Windows ouverts.

[Raffinement du rayon actif](.././PILOTE_RAFFINEMENT_RAYON_ACTIF_R2_2026_10_14.md) : 54 cas numériques/neuf compteurs GPU, 14 PNG/sept A/A et douze fenêtres/480 frames figées relus. Rendu proche du contrôle 80, stries persistantes, coût dispersé sans gain causal ; NO-GO de promotion, runtime ace9/6334 conservé. Prochaine intention R2 : coupes/probes des champs et contributions de rendu pour localiser les stries. Mouvement/native/exports/physique et Windows ouverts.

[Deux sites par intervalle](.././PILOTE_ECHANTILLONNAGE_DOUBLE_RAYON_R2_2026_10_14.md) : Jet MC Safe 3 s, 18 cas shader/CPU et 12 PNG/six A/A ; retour/référence/champs conservés. Gain synthétique de Gauss, mais rendu proche du contrôle classique de budget équivalent ; NO-GO de promotion, runtime ace9/6334 conservé. R2 : raffinement borné des portions actives à examiner avec coût complet ; native/exports/physique et Windows ouverts.

[Alignement en boucle moteur QA](.././MOUVEMENT_ET_COUT_ALIGNEMENT_VIE_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré, huit cycles/48 PNG/huit vidéos indexées, 24 fenêtres/12 864 rAF ; budgets/cibles/samplers observés. Coût repris après nettoyage QA des queries, runtime ace9/6334 conservé. Grain et look mitigé, NO-GO de promotion ; prochaine intention R2, échantillonnage le long du rayon à champs/lois figés. Native, exports/SDK, physique et Windows ouverts.

[Alignement du sampler de vie](.././ALIGNEMENT_ECHANTILLONNAGE_VIE_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré à 3/6 s, 96 PNG/48 A/A/16 retours, 56 paires de champs et 768 réponses d’interpolation relus. Volume préservé ; look mitigé, aucune promotion. Mouvement et coût du graphe à examiner avant intégration ; UI native/exports/physique et Windows ouverts. Runtime ace9/6334 conservé.

[Échantillonnage spatial](.././DIAGNOSTIC_ECHANTILLONNAGE_SPATIAL_R2_2026_10_14.md) : Jet MC Safe 3 s, bypass du déplacement, 12 PNG/six A/A/deux retours, 32 réponses optiques identiques et sept paires de champs relus. Détail perdu/grain persistant, NO-GO de promotion ; alignement du sampler de vie à isoler, défaut ace9/6334 conservé. Mouvement/coût/native et Windows ouverts.

[Grille d’émission optique](.././PILOTE_GRILLE_EMISSION_OPTIQUE_2026_10_14.md) : Jet MC Safe 3 s, 224 centres actifs/192 fallbacks, 12 PNG/six A/A, deux retours et sept paires de champs relus ; gaz/film/HDR et rollback dans l’enveloppe. Erreur TSL de callbacks If reproduite puis corrigée dans le prototype. Détail perdu/grain persistant, NO-GO de promotion ; runtime ace9/6334 inchangé, autres scènes/profils/coût/native/Windows ouverts.

[Transport natif et lissage MC](.././TRANSPORT_DYE_NATIF_COMPLET_2026_10_14.md) : Torche/Jet Safe/Équilibré, 16 cycles/96 PNG/48 A/A et 84 fenêtres/47 935 rAF, 42 Safe conformes. Équilibré MC + vie : intervalles moyens +30–40 % Torche/+21–23 % Jet, machine partagée. [Lissage classique](.././LISSAGE_EMISSION_MC_ET_FALLBACK_2026_10_14.md) : 112 PNG/56 A/A, fallback optique exact ; détail perdu, aucune promotion. Runtime ace9/6334 inchangé ; physique/Windows ouverts.

[Transport des scènes et pilote natif](.././TRANSPORT_DYE_SCENES_ET_PILOTE_NATIF_2026_10_14.md) : Torche/Jet Safe/Équilibré à 3/6 s, 144 PNG/72 A/A/280 paires de champs ; Jet Safe natif, quatre cycles/24 PNG/12 A/A et 21 fenêtres/12 584 rAF, seuils Safe conformes. Vidéo originale indexée ; grain/bandes et changement de panache, aucune promotion. Runtime ace9/6334 inchangé ; autres campagnes natives, look/options et Windows ouverts.

[Bilan et roadmap du 14 octobre](.././BILAN_RECHERCHE_ET_ROADMAP_2026_10_14.md) : état courant, références Fire Pro/Houdini/EmberGen/Niagara/Axiom et priorités. Couverture native Torche/Jet Safe/Équilibré, 16 cycles/96 PNG et 84 fenêtres relus ; essais de lissage et déplacement refusés dans leurs portées. Défaut conservé, look/options complètes/physique et gate Windows ouverts.


## Prochaines tranches produit

La reprise s’appuie sur le [bilan Fire Pro / Houdini](.././BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md). L’effort comprend l’exécution des preuves ; S/M/L/XL sont relatifs, sans délai promis.

| Priorité | Effort | Résultat attendu | Critère de sortie |
| --- | --- | --- | --- |
| Options actives et autres profils runtime | L | Étendre les preuves aux options/cache actifs et fonctions des cinq profils, en lots séparés. | Champs/replays, exports, lifecycle et coût complet de chaque option ; défaut courant qualifié séparément. |
| Détail dans les scènes | M puis L conditionnel | Apparier les chemins dye existants Torche/Jet F1 on/off ; diffusion isolée mesurée, cause du look ouverte. | Champs/temps, mouvement normal et coût complet ; limites de somme/barycentre publiées, aucun nouvel opérateur avant ses gates. |
| Coût à taille réelle | M | Comparer courant, lissage et durée de vie sur Torche/Jet Safe/Équilibré, panneau profiler fermé. | Pixels constants, intervalles complets, références encadrant les options ; charge concurrente publiée. Une mesure sous charge ne clôt pas la baseline isolée. |
| Mouvement et look | L | Revoir démarrage, régime, coupure d’injection et résidu à vitesse normale, puis langues fines sur champs figés. | Caméra/exposition fixées, silhouette lisible, absence de scintillement introduit et rollback exact ; défaut conservé tant que le look est refusé. |
| Scènes et lumière | L | Étendre le verdict aux sept recettes et rendre cohérent le feu avec le décor. | Source déplacée/coupée, receveurs neutres, cache invalidé, coûts complets et fichiers natifs relus. |
| Socle courant | L | Maintenir les matrices du défaut après tout changement runtime retenu. | ace9/6334 qualifié dans sa portée ; nouvelle empreinte et nouveau défaut exigent leurs preuves. |
| Architecture | XL conditionnel | Multirésolution, transport ou sparse selon un diagnostic de coût établi. | Gain de frame entière avec préparation incluse, parité et rollback ; R4b reste fermé sans son prérequis. |

L’axe Windows 11 / Chrome / Edge / NVIDIA reste indépendant : aucune preuve Apple Metal ne clôt la gate des obstacles rigides mobiles. Les contrats thermiques/physiques R6/R7 suivent leurs dépendances numériques et cette gate.

## Preuves récentes

[Transport des scalaires](.././DIAGNOSTIC_TRANSPORT_SCALAIRES_R3A_2026_10_13.md) : 48 cas/384 payloads Float32/14 paires de champs restaurés, vie R32F/dye RGBA16F ; modèle observé dans les bornes, six refus de l’oracle initial conservés. Diffusion en fixture, cause du look non prouvée ; aucun runtime modifié. Prochaine expérience : chemins dye existants Torche/Jet F1 on/off, mouvement et coût.

[Baseline courante](.././BASELINE_DEFAUT_COURANT_R0B_2026_10_13.md) : ace9/6334, 80 fenêtres/97 JSON/89871 rAF, 40 Safe conformes ; Équilibré sans SLA, machine partagée. [Exports](.././EXPORTS_DEFAUT_COURANT_R5_2026_10_13.md) : 35 réceptions fraîches/315 fichiers/1 440 PNG. [Intégration](.././INTEGRATION_DEFAUT_COURANT_R5C_2026_10_13.md) : 35 paires partagées/245 hashes/175 PNG et 35 consommateurs compilés/70 fichiers/140 PNG. Défaut uniquement ; look, options complètes, physique et Windows ouverts.

[Coordonnée de palette](.././COORDONNEE_PALETTE_FLAMME_R2_2026_10_13.md) : Torche/Jet Safe/Équilibré à 3/6 s et fumée, 240 PNG/120 A/A/40 retours, 70 paires de champs et 432 cas GPU relus ; teinte dorée mais détail insuffisant, variante retirée. [Radiance de référence](.././RADIANCE_REFERENCE_DUREE_VIE_R2_2026_10_13.md) : pilote Jet Safe 3 s, 24 PNG/12 A/A/quatre retours et 332 cas GPU, NO-GO visuel. Runtime ace9/6334 restauré exactement ; prochaine action, matrices natives du défaut. Coût/mouvement des candidats et Windows ouverts.

[Luminance de la rampe](.././NORMALISATION_LUMINANCE_RAMPE_R2_2026_10_13.md) : normalisation de la rampe seule/puis refroidissement : deux pilotes Jet Safe à 3 s, 80 PNG/40 A/A/seize retours exacts, quatorze paires de hashes de sept champs et 28 sorties numériques GPU relus. Look NO-GO dans cette portée ; prototype retiré, runtime ace9/6334 restauré exactement. Émission température/durée de vie à isoler ensuite ; coût/mouvement, matrices générales et Windows ouverts.

[Palette et réponse natives](.././PALETTE_ET_REPONSE_NATIVE_R2_2026_10_13.md) : ace9/6334 inchangé ; palettes Torche/Jet Safe/Équilibré et témoin fumée : 378 PNG/189 A/A/27 retours exacts ; pilote lampe Jet Safe : 26 PNG/13 A/A/trois retours exacts. Dix planches relues, look NO-GO ; normalisation de luminance de la rampe à isoler ensuite. Aucun preset ni défaut changé ; coût/mouvement, matrices générales et Windows ouverts.

[Absorption compensée native](.././ABSORPTION_COMPENSEE_NATIVE_R2_2026_10_13.md) : ace9/6334 inchangé ; 260 PNG/130 A/A et vingt retours exacts relus. Absorption isolée à émission compensée ; Fumée froide à chaleur positive distincte du témoin zéro. 30 fenêtres/12 679 rAF ; Équilibré compensé +10,6 à 11,3 % à 128 pas, machine partagée. Look NO-GO, défaut et matrices générales/Windows ouverts.

[Budget du jet](.././BUDGET_RAYMARCH_JET_R2_2026_10_13.md) : ace9/6334 inchangé, 168 PNG/84 A/A et douze retours exacts ; 30 fenêtres/13 766 rAF relus. 128 pas atténue le grain Safe ; Équilibré +20,8 à 23,7 % d’intervalles moyens sous charge partagée. Défaut conservé, look/mouvement/options complètes, matrices générales et Windows ouverts.

[Commandes stables et mouvement des options](.././MOUVEMENT_OPTIONS_ET_BARRE_STABLE_R1_R0A_2026_10_13.md) : build courant **ace9/6334**, largeur des libellés réservée ; 32 états natifs relus, 12 cycles/quatre vidéos et 72 PNG/36 A/A exactes. Vidéos originales indexées sans accélération ; look non approuvé, coût et matrices courants/Windows ouverts. Les preuves eb36/1597 restent historiques.


[Coût à viewport complet](.././COUT_PLEIN_VIEWPORT_R0B_R1_R2_2026_10_13.md) : eb36/1597 inchangé, 60 fenêtres/35 327 rAF relus, canvas constant par profil et 30 Safe conformes. Durée de vie Équilibré : intervalles moyens +8,5 à 11,0 % ; machine partagée, aucun surcoût causal isolé ni promotion. Mouvement/look, matrices générales et Windows ouverts.


[État conservé pendant les captures](.././PRESERVATION_ETAT_CAPTURES_LOOK_R0A_2026_10_13.md) : build historique **eb36/1597**, refresh séparé des changements physiques ; cinq profils GPU/280 paires de textures/100 paires du film exactes, puis quatre parcours natifs/44 PNG/16 A/A relus. Coût plein viewport depuis mesuré dans la portée liée ci-dessus ; coût isolé, look et matrices générales ouverts. Les preuves 5213/602d restent historiques.

[Durée de vie et éclairage en pause](.././CALIBRATION_VIE_FLAMME_ET_PAUSE_R1_2026_10_13.md) : build historique **5213/602d**, 304 PNG/152 A/A exactes et 24 fenêtres/11 507 rAF relus. Look non approuvé ; coût mesuré avec profiler ouvert, plein viewport et matrices générales courantes ouverts. Les preuves 8756/5d71 et bf4c/fe60 restent historiques.

[Gel de caméra et cycles Torche/Jet](.././GEL_CAMERA_ET_CYCLE_VISUEL_R1_2026_10_13.md) : build historique **8756/5d71**, 224 PNG/100 A/A exactes et quatre vidéos QA reçus et relus PASS. Look, mouvement avec option active, coût et matrices générales courantes ouverts ; les preuves bf4c/fe60 ci-dessous restent historiques.

[Intégration du défaut bf4c/fe60](.././INTEGRATION_DEFAUT_LISSAGE_R5C_2026_10_13.md) : 35 paires natives archivées, 245 paires de hashes GPU/175 PNG et 35 consommateurs compilés/70 téléchargements/140 PNG relus PASS. Défaut uniquement ; cycle visuel Torche/Jet, options actives, cache et Windows ouverts.

[Exports natifs du défaut bf4c/fe60](.././EXPORTS_DEFAUT_LISSAGE_R5_2026_10_12.md) : sept recettes × cinq profils, 35 nouvelles réceptions/315 téléchargements/1 440 PNG relus PASS ; scène 9, configuration 1, bundle 2, lissage off. SDK du défaut depuis qualifié ; options actives, cache natif, look et Windows ouverts.

[Bilan et roadmap après Fire Pro et Houdini](.././BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md) : actualisation documentaire du 13 octobre, transferts prioritaires et premier lot visuel Torche/Jet ; baseline/exports/SDK du défaut courant ace9/6334 qualifiés dans leurs portées ; options, look et Windows ouverts. Les lots R0–R7 et la gate Windows restent ouverts.

[Baseline native du défaut bf4c/fe60](.././BASELINE_DEFAUT_LISSAGE_R0B_2026_10_12.md) : 80 fenêtres, 97 JSON et 93835 intervalles rAF relus PASS ; 40 Safe conformes, p95 agrégé 18.2–18.3 ms. Équilibré mesuré sans SLA. Exports du défaut depuis qualifiés ; SDK du défaut depuis qualifié ; options complètes, look et Windows ouverts.

[Qualification native du lissage](.././QUALIFICATION_NATIVE_LISSAGE_EMISSION_R2_2026_10_12.md) : build bf4c/fe60, défaut off, scène/autosave 9. Sept recettes Safe/Équilibré, 168 PNG/84 A/A, rollback et restauration/reprise PASS. Coût natif : 24 fenêtres/11 176 rAF relus, sans promotion ; baseline et exports du défaut depuis qualifiés ; SDK du défaut depuis qualifié ; options complètes, cycle visuel complet et Windows ouverts. Les preuves c9f0/4465 ci-dessous restent historiques.

[Grille d’émission du jet](.././PRECLASSIFICATION_EMISSION_JET_R2_2026_10_12.md) : 324 PNG figés, 250 de mouvement et 1 200 frames de coût relus PASS ; grain Safe atténué, variante linéaire candidate à une option expérimentale. Surcoût Safe et qualification native ouverts ; c9f0/4465 inchangé.

[Diagnostic de densité du jet](.././DENSITE_ET_DEPLACEMENT_JET_R2_2026_10_12.md) : 324 PNG/48 identités exactes et 1 200 frames de coût relus PASS ; variantes NO-GO de promotion, c9f0/4465 inchangé. Détail ouvert ; prochaine hypothèse, ordre interpolation/émission.

[Étude de température du jet](.././RECONSTRUCTION_TEMPERATURE_JET_R2_2026_10_12.md) : 216 PNG et 960 frames de coût contrôlés ; reconstruction filtrée à huit échantillons NO-GO de promotion. c9f0/4465 inchangé ; prochaine hypothèse, densité et déplacement par la vitesse.

[Intégration alpha des sept recettes](.././INTEGRATION_ALPHA_7_RECETTES_R5C_2026_10_12.md) : 35 couples sur cinq profils, 245 paires de hashes GPU/175 PNG et 35 consommateurs compilés/70 téléchargements/140 PNG relus PASS. Main c9f0/4465 inchangé ; détail, cache natif, coût et Windows ouverts.

[Bilan comparatif et roadmap du 12 octobre](.././BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md) : Fire Pro, Houdini Pyro, EmberGen et moteurs GPU ; état courant, priorités de rendu/fluidité et critères de sortie. Intégration Three.js historique c9f0/4465 qualifiée ; option de détail native sur bf4c/fe60 ; baseline et exports du défaut qualifiés, SDK du défaut qualifié ; lot visuel Torche/Jet ouvert.

[Exports alpha natifs sur cinq profils](.././EXPORTS_ALPHA_NATIFS_5_PROFILS_R5_2026_10_12.md) : c9f0/4465, sept recettes, 35 couples, 315 téléchargements et 1 440 PNG reçus/relus PASS ; trois reçus Safe du même build réutilisés et vérifiés. Défaut uniquement ; cache natif, intégration actuelle, look, coût et Windows ouverts.


[Baseline native du build alpha](.././BASELINE_ALPHA_ROADMAP_2026_10_12.md) : c9f0/4465, 80 fenêtres, 97 JSON et 94260 intervalles rAF relus PASS ; 40 Safe conformes, Équilibré sans SLA. Défaut uniquement ; exports de sept recettes sur cinq profils qualifiés séparément ; options, coût complet et Windows ouverts.


[Couverture alpha des exports](.././COUVERTURE_ALPHA_EXPORTS_R2_R5_2026_10_12.md) : c9f0/4465, décors sombres et fumée non éclairée
préservés ; 24 PNG des trois formats, 35 cas cache de développement et trois
scènes guidées natives Safe PASS. Les preuves db3b/a188 restent historiques ;
R0b du défaut recertifié et exports sept recettes/cinq profils qualifiés ; fonctions runtime complètes, détail/coût, cache natif et Windows ouverts.


[Exports du moteur avec cache actif](.././EXPORTS_CACHE_ECLAIRAGE_R2D_R5_2026_10_12.md) :
35 recettes/profils, 140 images, 210 buffers bruts et 4 410 hashes de
restauration relus PASS. Runtime db3b/a188 inchangé, défaut off/coût NO-GO ;
matte, look, cache natif/réimport GPU et Windows ouverts.

[Intégration des scènes guidées R5c](.././INTEGRATION_SCENES_GUIDEES_R5C_2026_10_12.md) :
quinze paires natives sur cinq profils, replays de 3 s, 105 paires de hashes
GPU niveau 0, états VFX et 75 PNG relus PASS ; trois consommateurs compilés
Safe et annulations/retraits PASS. Runtime inchangé ; cache, matte, look, coût
et Windows ouverts.


[Exports natifs des scènes guidées R5](.././EXPORTS_SCENES_GUIDEES_R5_2026_10_12.md) :
Nappe/Bois/Pièce × cinq profils par défaut, 15 parcours, 135 téléchargements
et 960 PNG sur 32 s reçus/relus PASS ; modèles et stills restaurés vérifiés.
R1 dirty après capture conservé, v2 observe l’état stable sans correctif runtime.
Alpha par luminosité : matte des décors, cache, intégration guidée et Windows ouverts.


[Éclairage de l’exemple Three.js](.././ECLAIRAGE_HOTE_INTEGRATION_R5C_2026_10_12.md) :
spot blanc et routage temporaire layer 10, fumée froide lisible ; 20 cas,
440 PNG/200 A/A et 60 paires de champs niveau 0 exactes. Deux consommateurs
compilés et exception/réimport PASS. Main db3b/a188 inchangé ; coût, autres
scènes/cache et Windows ouverts.

[Exports natifs des cinq profils R5](.././EXPORTS_NATIFS_5_PROFILS_R5_2026_10_12.md) :
db3b/a188 inchangé, quatre sources × cinq profils par défaut, 20 parcours,
180 téléchargements et 480 PNG reçus/relus PASS. R1 a échoué en capture UI,
trois probes PASS et R2 complet PASS ; timeout non expliqué, aucune correction
runtime prétendue. Scènes guidées, options/cache lumineux et Windows ouverts.

[Exports et intégration R5 du 12 octobre](.././EXPORTS_INTEGRATION_R5_2026_10_12.md) :
db3b/a188 inchangé, quatre sources × cinq profils GPU, 20 checkpoints + quatre
longues et 20+2 intégrations PASS. Jet/Fumée Safe : 18 téléchargements, 48 PNG,
lecteurs HTML/Blender et deux consommateurs compilés PASS. Portée native
limitée à ces deux recettes Safe ; caches opt-in, autres profils natifs,
qualité visuelle finale et Windows restent ouverts.

Version active : **`0.6.6-alpha.3`**.

## Baseline native historique db3b/a188 et coût R2d

[Matrice db3b/a188](.././BASELINE_ROADMAP_2026_10_12.md) : 80 fenêtres,
97 JSON / 93 611 intervalles rAF relus. Tous les Safe PASS ; Équilibré
avec ralentissements, sans SLA. [Coût ancré R2d](.././COUT_JET_ANCRE_ECLAIRAGE_R2D_2026_10_12.md) :
40 fenêtres / 4 840 frames, dispersion et NO-GO ; prototype off, coût complet
natif/simulation et autres profils ouverts. Prochaine intention : qualification
restante des exports et intégration sur le build figé. Windows reste normatif.

## Volume sans lampe analytique — R2

[Correction du 12 octobre](.././VOLUME_SANS_LAMPE_R2_2026_10_12.md) : a188,
contexte vide évalué en transmittance ; rouge/vert et rollback réels,
320 PNG/160 A/A et parité moteur/caches relus. Défaut db3b/a188 recertifié ;
matrice 64a3/6d4b historique. R2d reste off et sans promotion de coût.

## Jet ancré et lumière — R2d

[Diagnostic sur receveurs neutres](.././JET_ANCRE_ECLAIRAGE_R2D_2026_10_11.md) :
176 PNG / 88 A/A et 45 réponses GPU relus sur sources 6d4b, champs exacts.
La recette Jet a une ancre ; fumée froide RGB zéro. Le contexte sans lampe
analytique Safe produit un composite erroné, supprimé par une clé visible
d’intensité nulle. Apport de surface faible ; défaut off, native/coût/exports
ouvert. Preuve 6d4b historique ; correction ultérieure liée ci-dessus.

## Baseline native historique

[Matrice R0b du 11 octobre](.././BASELINE_ROADMAP_2026_10_11.md) : 64a3/6d4b,
80 fenêtres et 97 JSON relus indépendamment PASS. Safe respecte ses seuils
sur les 40 fenêtres ; Équilibré conserve ses ralentissements, sans SLA.
Rendu par défaut uniquement ; options, cinq profils et Windows non qualifiés.

## Filtre léger — build historique

[Option R2](.././FILTRE_LEGER_R2_2026_10_11.md) : 64a3/6d4b, 40 A/A du filtre et
20 du parcours complet natifs PASS ; 80 PNG reçus, restauration explicite après
reload et reprise depuis temps enregistré. Pas/résolution demandés et défaut
conservés. 360 frames de coût sur sources courantes : surcoût Safe, pas de gain
Équilibré retenu. Simulation, shaders et formats inchangés. Gates ouvertes.

## Captures Look corrigées — build historique

[Frames de capture R0a](.././CAPTURE_LOOK_FRAMES_R0A_2026_10_11.md) : cab8/2b21,
180 paires A/A identiques et cinq A/B différentes ; 290 PNG minimaux reçus
et décodés. Le parcours complet prises/resize passe, avec erreurs réelles,
restitution du still et reprise de l’horloge. Simulation et formats inchangés,
aucune lecture volumique par frame. Matrice finale et Windows restent ouverts.

## Reprise du 11 octobre — sources et forces R5a

[Sources directionnelles et quatre recettes](.././SOURCES_DIRECTIONNELLES_R5A_2026_10_11.md)
avec balayage en temps simulé ; [Vent, Vortex et Impulsion](.././FORCES_R5A_2026_10_11.md)
restent éditables. Writer/autosave 8, lecteurs 1–7, bundle 2.
CPU, onze cas shader, quatre mélanges, huit replays Safe/Équilibré et parcours
natif passent. Les exports par défaut et les forces ont un rejeu natif PASS.
Build historique `9faf459a6854feac…`, sources `dcda386b327b24f3…`.
Comparaison visuelle indépendante, séquence longue et checkpoint propres aux
sources animées, matrice finale, cinq profils et Windows/NVIDIA restent ouverts.
Les preuves 8×2 du 10 octobre sont historiques après ces changements runtime.

## Comparaison de prises — build historique

[Prises R5a](.././COMPARAISON_PRISES_R5A_2026_10_11.md) : 1c91/903d, deux images
indépendantes avec paramètres/temps/caméra/profil. Native jet Safe/vortex
Équilibré, reçu ZIP/PNG, annulations et régression Look A/A PASS. Rapport 1,
scène 8/configuration 1/bundle 2 inchangés ; images de session, sans checkpoint
ni fichiers de modèles. Les preuves plus anciennes gardent leurs builds.

## Prévisualisation des recettes — build historique

[Parcours R5a](.././SOURCES_DIRECTIONNELLES_R5A_2026_10_11.md) : e9f8/41b8,
bibliothèque repliée au lancement, focus clavier, restart à zéro et
préférence après reload ; cinq parcours natifs / dix PNG PASS. Le solveur,
les recettes et les formats restent inchangés. Les preuves d2df/1a4d
ci-dessous gardent leur build ; aucune matrice finale héritée.

## Calibration visuelle des sources — build historique

[Jet et fumée](.././CALIBRATION_SOURCES_VISUELLES_R1_2026_10_11.md) : d2df/1a4d,
lampe de source froide supprimée, réglages lumineux et caméra de face dans la
salle. Douze états / 168 PNG et trois champs niveau 0 identiques à la baseline
b141. Quatre recettes natives, deux séquences PNG et lecteurs PASS. Le coût
reste dispersé ; les anciennes preuves de checkpoint/intégration gardent leurs
builds, sans promotion de budget ni preuve physique.

## Prochaine intention locale

Le runtime courant c9f0/4465 corrige la couverture des exports transparents.
Les trois formats, la restauration avec cache dans 35 cas de développement
et les scènes guidées natives Safe passent dans leur portée documentée.
R0b du défaut est maintenant recertifié ; les sept recettes passent sur les
cinq profils d’export natifs. Leur intégration dans l’hôte partagé et les 35 consommateurs compilés
courants est maintenant qualifiée. L’étude de température à huit échantillons
est NO-GO de promotion. Le diagnostic de densité et de déplacement est également
NO-GO de promotion. La grille d’émission étudiée ensuite atténue le grain Safe ;
sa variante linéaire est candidate à une option expérimentale, avec surcoût.
La prochaine intention prépare cette option réversible, son domaine HDR,
son invalidation et sa sauvegarde, avant qualification native. Le
détail des flammes, la lumière du décor, le coût complet et les sorties avec
cache restent ouverts.

Les preuves db3b/a188, dont les 80 fenêtres natives, gardent leur valeur
historique sans certifier le runtime courant. La comparaison Fire Pro reste
qualitative. Windows/NVIDIA demeure normatif, avec les dépendances R6/R7
inchangées ; le mandat R0–R7 ne se réduit pas à ces exports. Voir le
[bilan Fire Pro/Houdini](.././BILAN_FIREPRO_HOUDINI_2026_10_11.md).

## Reprise R5c — sources dans un hôte Three.js

[Qualification des sources dans l’exemple partagé](.././INTEGRATION_SOURCES_R5C_2026_10_11.md) :
quatre recettes × cinq profils, replay de 300 pas, paramètres et forces conservés ;
paires natives jet/fumée lues et réexportées par l’exemple compilé. Runtime b141
et build d’entrée de3f conservés ; aucune qualification visuelle, SLA ou preuve
Windows déduite. Les 25 cas de scènes historiques gardent leur ancien runtime.

## Reprise R5b — provenance et séquences des sources

[Provenance froide des sources et checkpoint](.././PROVENANCE_SOURCES_BAKE_R5B_2026_10_11.md) :
20 cas sur cinq profils, quatre séquences longues Safe, 48 PNG natifs jet/fumée,
lecteurs indépendants et imports Blender PASS. Le sidecar garde ses réglages
globaux et ajoute un document froid par émetteur, versionné. Build historique
`de3f1f4cc9ae3a69…`, sources `b1412b51933da423…` ; les preuves `9faf459a…`
ci-dessus restent historiques. Cinq profils sont qualifiés pour ce checkpoint,
pas pour tout le parcours natif ou la performance. Comparaison visuelle,
checkpoint portable, matrice native finale et Windows/NVIDIA restent ouverts.

## Recherche et priorités produit — 10 octobre 2026

[État de l’art des applications et de Houdini Pyro](.././ETAT_ART_APPLICATIONS_FEUX_HOUDINI_2026_10_10.md)
et [roadmap proposée R0–R7](.././ROADMAP_FLAME_LAB_2026_10_10.md).
Complément : [Fire Pro exécuté et sources inspectées](.././AUDIT_FIRE_PRO_2026_10_10.md).
Mandat d’exécution : [roadmap IA / effort](.././ROADMAP_IA_EFFORT_2026_10_10.md),
suivie dans le [journal des lots](.././EXECUTION_ROADMAP_IA_2026_10_10.md).
La [matrice native du 10 octobre](.././BASELINE_ROADMAP_2026_10_10.md) compte
80 fenêtres attestées sur `206829bca056d260…` : Safe exact-rAF PASS,
Balanced mesuré sans SLA ; toute modification runtime exige un nouveau rejeu.
Les [scènes guidées](.././COMPARAISON_SCENES_GUIDEES_R1B_2026_10_10.md) ont une campagne
numérique sur deux profils ; les [exports annulables](.././ANNULATION_EXPORTS_R5B_2026_10_10.md)
passent le moteur et le build natif `7fe94561bf02bf6b…`, sans matrice finale de ce build.
La [fusion des sorties](.././FUSION_SORTIES_FLAMME_2026_10_10.md) retire un dispatch
à champs identiques ; absence de gain général et dispersion Équilibré :
NO-GO de promotion, défaut historique conservé.
Fire Pro devient la référence navigateur prioritaire. R2 est précisé en
émission/absorption, reconstruction ciblée, rendu réduit avec profondeur et
lumière du décor ; le [prérequis R2c de profondeur](.././PROTOTYPE_PROFONDEUR_R2C_2026_10_10.md)
passe localement les captures/shaders mais refuse la promotion de coût.
La [sortie séquence R5b](.././SEQUENCES_PNG_R5B_2026_10_10.md) livre des PNG numérotés
en ZIP, un bake long terminé, les rejets/restaurations et une lecture/import
Blender réellement exécutés sur le build `495c661719ed7655…`. Qualification
locale Safe/Torche et nappe ; profils supplémentaires, checkpoint complet,
forces/comparaisons R5a et intégration R5c restent ouverts.
Le [checkpoint R5b](.././BAKE_CHECKPOINT_R5B_2026_10_10.md) complète la sauvegarde
transitoire intramoteur : 25 cas sur cinq profils/scènes, pixels et champs
restitués exactement, continuation de douze pas et lifecycle contrôlés.
Le jet continu est rejoué dans les séquences. Le checkpoint portable complet,
forces/comparaisons R5a et qualification globale de R5c gardent leurs lots distincts.
La [configuration/intégration R5c](.././CONFIGURATION_INTEGRATION_R5C_2026_10_10.md)
livre une recette JSON v1 + bundle v2, avec exemple Three.js et renderer/device
partagés. 25 cas locaux, rejeu après réimport, annulations, assets et lifecycle
passent ; exemple compilé et réception native contrôlés. Le premier écart de
temps natif non reproduit reste au suivi ; checkpoint portable complet, R5a,
matrice finale et Windows restent ouverts.
Le [prototype de lampes R2d](.././PROTOTYPE_ECLAIRAGE_R2D_2026_10_10.md) mesure
le gaz sur le GPU et partage son RGB entre volume et décor. Allocation bornée,
cadence simulée et rollback CPU ; candidat désactivé. Le jet sans émetteur,
la calibration visuelle et la qualification globale empêchent de clore R2d.
Le [diagnostic R3a](.././DIAGNOSTIC_MOUVEMENT_R3A_2026_10_10.md) reçoit 212 champs
et 92 PNG sur Torche/Jet Safe/Équilibré : perte de structure plus forte au
transport qu’à la projection dans ces états, candidat confinement 0,25 NO-GO.
Coût complet mixte (4 840 frames), défaut 0 ; R3b garde ses dépendances.
La [collecte amortie R4a](.././COLLECTE_AMORTIE_R4A_2026_10_10.md) retire une passe
à champs identiques sur les cas locaux. Les deux replays refusent la promotion
à cause du support plein (+15–20 %) ; variante désactivée, dense conservé,
R4b non ouvert. Les gains localisés ne qualifient pas une frame entière.
R5 ajoute les recettes animées et une étude d’export de
configuration/intégration Three.js. FPS et vitesse du temps simulé seront
mesurés séparément. Les readbacks automatiques de Fire Pro ne sont pas repris.
La recherche distingue notamment le sparse SOP/DOP, le GPU dense Minimal
OpenCL et le sparse GPU 3D COP Pyro de Houdini. Elle précise les formulations
des études antérieures sans transformer leurs résultats historiques.

Ordre produit proposé : références du build courant → calibration F1–F5 →
rendu séparant émission/couleur/absorption → scènes et exports qualifiés.
Les travaux de détail du mouvement et de domaine actif restent des
expériences distinctes ; F6a est désactivé et F6b conditionnel. Propagation
de surface et qualification physique viennent avec leurs bilans et gates.
Cette planification conserve la prochaine gate normative Windows/NVIDIA :
`0.6.6-browser-scripted-rigid-motion-campaign-validation`.

## Reprise du champ flamme — 9 octobre 2026

F1–F5 sont codés et testés localement, toujours opt-in. F6a reste désactivé :
le rejeu Chrome/Apple Metal confirme la parité mais refuse son coût
(1,21× à 1,92× le dense). La
[campagne automatisée](.././DIAGNOSTIC_COUT_CHAMP_FLAMME_F6.md) archive désormais
résultats bruts, empreintes des sources et nettoyage du runtime, via
`npm run flame-field:campaign`. Le [bilan](.././HANDOFF_GROK.md) détaille les preuves.
Suite bornée : démontrer une collecte des bornes amortie dans une passe
existante avant de modifier le solveur ou d'ouvrir les tuiles F6b.
La gate Windows/NVIDIA normative ci-dessous reste inchangée.

## Laboratoire 2D dans le projet commun — 25 septembre 2026

[Roadmap 2D : liquides, carburant et eau](.././ROADMAP_FLAME_LAB_2D_2026_09_25.md),
avec [état de l’art scientifique, GitHub et social](.././ETAT_ART_FLAMME_2D_2026_09_25.md).
Les lots complexes sont affectés à Sol et Astra ; Grok intervient éventuellement
sur la documentation et les fixtures approuvées. La séparation est annulée à la demande de l’utilisateur : modes 2D et 3D,
modules partagés et dépôt GitHub restent communs. Les essais d’extraction sont
arrêtés et non intégrés. La gate Windows/NVIDIA 3D ci-dessous reste active.

Le module interne `src/liquids/` et le choix Flamme/Liquides sont intégrés.
Le candidat froid conserve son bilan sur de courtes campagnes Chrome à deux
résolutions ; versement simultané, pause, gestes, import et retour 2D/3D passent
leurs contrôles dédiés. La durée longue et la convergence restent à qualifier.
Le premier essai de bac rempli visant 60 s s'est arrêté à 0,208333 s sur une
fraction excessive. Après correction du flux, la [reprise froide 64 × 48](../../artifacts/liquids/browser-64-rest-flux-repair/report.json)
atteint 60,064 s et 7 207 pas sans arrêt, avec les bornes de masse et de
fractions respectées pour cette fixture. Hydrostatique, autres grilles et
convergence restent à qualifier.
Le port thermique compile sur GPU et passe un versement à température ambiante ;
la [première chauffe réactive avec carburant](.././LIQUID_BROWSER_VALIDATION.md)
est **NO-GO** après 210 pas / 1,550766 s, avec un refus local d'oxygène gazeux
au replay instrumenté. Une [reprise après correction d'enthalpie](../../artifacts/liquids/browser-64-thermal-enthalpy-repair/report.json)
réussit **171/171 contrôles** jusqu'à 486 pas / 2,794386 s ; 196,4 mg de
carburant sont consommés, dont 116,1 mg après l'allumeur. Les températures de
trace restent extrêmes dans cette version. Une source thermique ultérieure
réussit [171 contrôles de chauffe](../../artifacts/liquids/browser-64-thermal-ftz-guard/report.json)
avec maximum historique d'environ 2 056 K ; sa [paire eau/témoin](../../artifacts/liquids/water-control-first-comparison.json)
appariée observe l'extinction du modèle réduit avec 78,67 % de carburant
liquide restant. Après ajout d'un échange thermique borné, les deux campagnes
eau/témoin passent isolément mais leur [comparaison finale](../../artifacts/liquids/water-control-final-comparison.json)
échoue historiquement faute d'état avant intervention identique. L’ancien
[essai d’interactions](../../artifacts/liquids/browser-64-interactions-final/report.json)
échouait aussi sur le CFL. Après correction du pas et intégration du pilotage
explicite revu avec Grok, les interactions passent 126/126 et la
[comparaison appariée](../../artifacts/liquids/grok-explicit-comparison.json)
passe 18/18. Ces preuves restent limitées à leurs fixtures et sources.

Le 26 septembre, le cœur du [rendu Visuel/Diagnostic](.././LIQUID_VISUAL_RENDERING.md)
est intégré par Codex : reconstruction lisse, palette thermique et halo sans
écriture dans les champs simulés. Grok Expert reçoit la notice, le protocole
et la préparation des planches comparatives. Les résultats post-rendu sont
consignés dans la validation navigateur ci-dessous ; la parité Fire-X et la
qualification de performance restent ouvertes.
Contrat et limites : [modèle liquide](.././LIQUID_MODEL.md).
Les [premières mesures Chrome](.././LIQUID_BROWSER_VALIDATION.md) consignent les
bilans froids et le coût mesuré à deux résolutions ; la 128 × 96 reste lente.

Références locales reproductibles : `npm run liquid-reference:behavior`
(16 cas numériques, 4 dynamiques, revue arithmétique PLIC) et
`npm run liquid-thermal:behavior` (7 cas thermiques CPU). Ensemble réussi via
Portly `tmp_f18fb5b6` ; ces résultats ne remplacent pas une validation GPU.

Stabilisation et publication de l'alpha :
[roadmap IA / effort du 13 septembre 2026](.././ROADMAP_RELEASE_IA_2026_09_13.md).
Elle conserve la gate Windows/NVIDIA normative ci-dessous.

## Lisibilité, bibliothèque et fluidité — 19 septembre 2026

[Roadmap qualité : lots, IA/effort, preuves et relais Grok](.././ROADMAP_QUALITY_2026_09_19.md).
Cette tranche produit conserve les certifications historiques et la gate Windows/NVIDIA.

## UX / UI / rendu (propositions)

État de l’art et roadmap du 2 octobre 2026 :
[interface, flammes et scènes nappe/bois/pièce en feu](.././ROADMAP_EXPERIENCE_FEUX_2026_10_02.md).
Lecture du 5 octobre 2026, Fire Pro et Pyro Houdini, pour le lot de mouvement E5 :
[champ flamme, déchiquetage, expansion, puis seulement le domaine clairsemé](.././ROADMAP_FLAMME_FIREPRO_HOUDINI_2026_10_05.md).
Cette lecture ne déplace pas la gate Windows et ne remplace pas les scènes Nappe, Bois et Pièce.
Premier lot intégré : bibliothèque Effets/Scènes, trois décors VFX froids avec
cadrage, guide d’allumage/coupure/repréparation et retour par historique.
La source volumétrique de repli suit les surfaces sélectionnées, sans inclure
les murs ou le socle non émetteurs. E1/E2/E6/E8/E11 restent partiels ; rendu,
export et consommation causale demandent leurs qualifications propres.
Le foyer E8 dispose maintenant d’une réserve VFX prescrite par bûche,
d’un allumage décalé, du noircissement et de braises refroidissantes ; le guide
montre la réserve et protège la reprise de session. Document/autosave v6,
lecteurs v1–v5 et bundle v2. Ce lot garde la géométrie intacte et ne câble pas
l’oracle de pyrolyse CPU. Voir la section 25 de la roadmap d’expérience.
La préparation E6 expose maintenant taille, réserve et allumage de la nappe
en brouillon, avec application à froid et retour par historique. Un support
monde indépendant du décor affiche ses dimensions et sa réserve CPU partagée.
Le rendu distingue film brillant, résidu mat et résidu remouillé ; le reflet
reste un éclairage de studio artistique (section 27 de la roadmap).
Écoulement, cas mouillés/séparés complets et bord de domaine restent ouverts.
Le front de la recette Nappe reçoit une couleur plus orangée (pic artistique
2600), revue à champs figés en Économe/Fluide. Ce réglage ne change ni
l’intensité ni l’exposition et ne représente pas une température du gaz.
Bois et Pièce conservent leur palette ; E4 reste partiel (section 28).
Le film chaud bénéficie désormais d’une atténuation basse moins forte,
bornée et désactivée lorsque sa source n’émet plus. Les premières langues
apparaissent dans les observations locales Économe/Fluide ; la forme reste
diffuse et les scènes mixtes ainsi que le coût demandent qualification
(section 29 de la roadmap d’expérience).
En transmittance, le rayon est maintenant borné à la boîte du domaine avant
ses pas. La comparaison locale Fluide 40/128 à champs figés donne un écart
image réduit, sans augmenter le budget ; le mode classique garde le segment
historique. E4 demeure partiel : la forme diffuse et les autres scènes/profils
ainsi que leur performance restent à qualifier (section 30).
Le choix de transport Stable/Détaillé est accessible dans Fluide en Création
et Labo. Le défaut semi-lagrangien reste conservé ; MacCormack demeure
expérimental et ajoute deux passes par sous-pas. Son accès, le clavier natif,
le retour depuis Rendu et un replay froid Nappe sont vérifiés localement ;
les scènes, profils, coût et artefacts demandent une campagne (section 31).
Le bois VFX reçoit des plaques mates et des fissures incandescentes de surface,
avec un masque de rendu partagé projeté sans UV. La lueur utilise la chaleur
prescrite existante ; géométrie, stock et source restent inchangés. E8 reste
partiel, sans pyrolyse ni érosion, avec coût et autres profils à qualifier
(section 32).
Les trois guides disposent maintenant de cadrages Ensemble, détail et
Panache, par la commande caméra existante. Ils conservent le temps, les
sources et les bookmarks personnels. E7 reste partiel : chapitres, comparaison
et qualification des sorties demandent leurs lots (section 33).
La pièce v2 ajoute une enveloppe statique avec plafond et façade masqués
pour la coupe, porte et fenêtre ouvertes ; le mobilier seul émet. La
préparation attend le champ prêt, et le décor v1 reste immuable. E11 reste
partiel : probes CPU sur trois grilles et observations natives Économe/Fluide,
avec pénétration et fumée dans solide non nulles au diagnostic ponctuel.
Étanchéité, couche de fumée, ventilation et bâtiment ne sont pas qualifiés
(section 34).
La gate normative et les modèles actifs restent inchangés.

Bilan produit et cible « meilleur workbench navigateur » :
[`docs/ROADMAP_PRODUCT.md`](.././ROADMAP_PRODUCT.md).

Roadmap dédiée (transport unifié, désencombrement, look vs simu, caméra) :
[`docs/ROADMAP_UX_RENDER.md`](.././ROADMAP_UX_RENDER.md).  
Ne se mélange pas aux gates physiques Windows/NVIDIA.

Roadmap matières interactives et réalisme réglable :
[`docs/ROADMAP_INTERACTIVE_MATERIALS.md`](.././ROADMAP_INTERACTIVE_MATERIALS.md).
F3 et le premier châssis UX Visuel sont livrés : strokes bornés, raycast CPU,
palette accessible et pont source entière. V0 livre le transport fixe de huit
capsules dans une ressource Three paresseuse, désactivée par défaut et sans
dispatch au repos. V1 lit désormais ces capsules dans une variante paresseuse
du resolve : chaleur, refroidissement et combustible VFX locaux, sans causalité
physique. La QA Electron/Metal compile et exécute ce chemin ; V2 (particules)
ajoute maintenant un pool fixe de 512 sprites instanciés pour jet/gouttes,
étincelles et braises, avec un draw maximum et zéro draw à vide. V3 préchauffe
les pipelines au choix de l’outil. Sa campagne Safe 5× historique (HUD ~2 Hz,
build non attesté) rapporte 250/250 gestes, 59,95 FPS p50 et 18,50 ms de p95
échantillonné ; RV6 a d’abord produit un **NO-GO** exact-raf au repos après
rafale, puis V3 Safe 5× a été recertifié sur `a98b50ef46c4e184…`. UX4 est également livré : l’overlay **Scène** conserve l’ajout
direct de flamme et regroupe les autres sources dans **+ Objet**.
F5b et UX5 sont livrés sans nouvelle physique : le document logique v3 a
introduit une matière auteur bornée par émetteur. Le schéma écrit aujourd’hui
est le v4, les lecteurs v1–v3 sont conservés, et le bundle reste v2.
L’inspecteur sépare **Matière** de **Source VFX**. RV4 et RV5 ont corrigé la
migration v1/v2 et l’invariant Non combustible.
Les moteurs Matériau/Réactif restent absents et soumis aux gates physiques.

La baseline pré-V0 GPU dispose de résultats historiques : huit scénarios × Safe/Balanced × cinq
runs visibles de 20 s, soit 80 fenêtres sous l’empreinte `da1a35382cdb1583`.
L’agrégateur v1 rapporte `pass`, mais la méthode ne certifie ni les queues de
frametime ni l’identité du build exécuté. Balanced reste `measure-only`, sans
SLA implicite. Ces nombres Apple Metal ne remplacent pas la gate Windows.

### Priorité issue de la review du 2026-09-05

[`CODE_REVIEW_2026_09_05.md`](.././CODE_REVIEW_2026_09_05.md) décrit cinq constats
reproduits : sources/build désynchronisés, p95/p99 de frames sous-échantillonnés,
agrégation V3 susceptible de faux succès, migration v1/v2 interprétant les
champs matière futurs, overrides incompatibles avec Non combustible.

La phase **RV1–RV7** de la roadmap d’interactions est close le 2026-09-05 :
provenance → métriques → agrégation → contrats matière → recampagne →
documentation. F1 n’a recertifié que le stationnaire Safe. V3 Safe 5× a
d’abord été un NO-GO RV6, puis a été recertifié après le cap de rattrapage.
Le découpage a inclus Terra, Luna, Sol et Astra. Aucun de ces
correctifs n’exige Windows. La voie Matériau macOS statique est une
proposition N0, pas un amendement adopté : **la prochaine gate normative
ci-dessous est inchangée**.

**RV1–RV7 livrés (2026-09-05).** Safe stationnaire 5× recertifié avec
`exact-raf-intervals-v1` sur `05c194bfb7737eca…` (p95 17,60 ms). V3 Safe 5×
a d’abord échoué au repos après rafale (RV6), puis **passe** sur
`a98b50ef46c4e184…` (burst et idle-after p95 17,5 ms) après le cap à 2
sous-pas hors vsync. Seuils inchangés. Matrice 8×2 non exécutée. Voir
[HANDOFF_GROK.md](.././HANDOFF_GROK.md).
Ces nombres Apple Metal ne remplacent pas la gate Windows.

## État macOS local (figé, non multi-plateforme)

| Rôle produit | Qualité | Campagne | Seuils |
|---|---|---|---|
| **Interactif / agent** | Safe | lite v2 | `quality-aware-safe-perf-headroom-macos-metal-v1` |
| **Validation paroi** | Balanced | lite v2 | `calibrated-relative-wall-thresholds-macos-metal-v1` |

- Baseline locale : `npm run rigid-motion-campaign:baseline -- --url http://127.0.0.1:4180`
- Pointeur : `validation-artifacts/LATEST_MACOS_BASELINE.json`
- Runbook : [`docs/RUNBOOK_MACOS_RIGID_MOTION_CAMPAIGN.md`](.././RUNBOOK_MACOS_RIGID_MOTION_CAMPAIGN.md)
- Tracking offline : `npm run rigid-motion-campaign:tracking -- <dir>`
- **Ne remplace pas** la gate Windows 11 / NVIDIA ci-dessous.

### Prochaines étapes (sans Win)

1. ~~Conserver Safe comme défaut interactif~~ (fait).
2. ~~Tracking Safe combined~~ → `npm run rigid-motion-campaign:tracking`.
3. ~~Diagnostics WebGPU user-triggered (pressure / small-cell RHS)~~  
   → `npm run volume-diagnostics:browser` (macOS Safe+Balanced smoke exécuté).
4. ~~Warmup diagnostics + fixture aggressive~~ (impulse pure-write operator-consistent ;
   smoke refuse un RHS trivial ; plus d’overwrite boost post-raw).
5. ~~Extension rigid cache/rebuild~~ (`getCollisionCacheStatus`,
   `rebuildCollisionForRigidReference`, signature rigid-ref-scale sans pose).
6. ~~Matrice Safe/Balanced/Reference × 4 apertures~~  
   → `validation-artifacts/macos-m4-volume-diagnostics-matrix-20260804b`
   (`setFaceApertureMode` ; contour/cutcell → fallback SDF sur théière).
7. ~~Coûts dispatch / readback diagnostics~~  
   → instrument seed/readback/dispatch + `npm run volume-diagnostics:cost` ;
   smoke `macos-m4-volume-diagnostics-cost-20260804c` (Safe/Balanced/Reference SDF).
8. ~~Clamp vs gather GPU vs oracle WSR~~  
   → `npm run small-cell-tri-compare:browser` ;
   smoke `macos-m4-small-cell-tri-compare-20260804d` (oracle **fluid-resampled** non vacuous ;
   collision reste vacuous ; Balanced GPU=oracle=495 small cells).
9. ~~Oracle WSR sur grille fluide resamplée~~ (`grid: 'fluid-resampled'`) ;
   agent debug snapshot v2 (`lastDiagnostics`, hints collision/aperture/RHS).
10. **Pas** multi-émetteurs rigides dans cette tranche (toujours un seul selected-rigid).
11. ~~Soak campagne lite~~ → `npm run rigid-motion-campaign:soak`
    (`macos-m4-soak-safe-lite-20260804`, 9 runs, worst=conditional-go, no device lost) ;
    `getRuntimeHealth()` entre campagnes.
12. ~~Doc test distant Windows via Tailscale~~ (WebGPU = client ; HTTPS ou
    localhost requis ; `preview:lan` + `getRuntimeHealth().page/adapter`).
13. ~~Handoff Windows/NVIDIA~~ → [`docs/WINDOWS_NVIDIA_GATE_HANDOFF.md`](.././WINDOWS_NVIDIA_GATE_HANDOFF.md)
    + `npm run windows-nvidia:pack` (manifest adapter, pas Electron pour la gate).
14. ~~Soak 10 min mur Balanced lite~~ →
    `validation-artifacts/macos-m4-soak-10m-balanced-lite-20260804`
    (~25 runs, worst=no-go sample-count + 1 timeout warmup, **deviceLost=false** ;
    perf variable GPU p50 20–400 ms sous charge machine — honesty, pas claim 60 Hz).
15. ~~Windows différé~~ (utilisateur sans temps) — handoff doc/pack restent prêts.
16. ~~Étude plan voisinages GPU préconstruit~~ → `gpuPrebuildFeasibility` dans
    l’oracle petites cellules (`csr-…-feasibility-v1`, rebuild on collision revision only).
17. ~~Prototype ownership CSR sur RHS extensif (CPU)~~ →
    `csr-ownership-weighted-pressure-rhs-gather-v1` + diagnostic
    `runSmallCellOwnershipCsrDiagnostic` ; soak warmup timeout élargi (45s min / 45×).
18. ~~Bind CSR → TSL opt-in ownership gather~~ →
    mode `redistribute-rhs-ownership` + layout
    `csr-recipient-gather-offsets-sources-weights-v1` dans
    `volume/divergence-finalize` ; clamp défaut ; fallback clamp si CSR absent.
19. ~~UI + parité GPU ownership~~ →
    `clamp-one-ring-csr-ownership-gpu-divergence-parity-v2` ;
    bouton « Valider ownership CSR » ; readback raw+divergence vs miroir CPU ;
    `window.__FLAME_LAB_OWNERSHIP_CSR_RESULT__`.
20. ~~Scène 3D par défaut flamme au sol~~ (`ground-flame`, plus de théière au boot).
21. ~~**Profilage + performances** (sans Win)~~ — **clos localement**
    - outils : HUD FPS + frametime rAF p50/p95, `getRuntimeHealth` v3, `getPerformanceSnapshot`
      (+ `qualityProfile` budget) ;
    - Safe interactif : ray **10** / scale **0,50** / pression 2 / samples 2k ;
      denoise+bloom off ; `shadowsEnabled=false` ; `cheapVolumeSampling` ;
      DPR ≤ 1,5 ; max 4 sous-pas ; skip AABB/`setFromObject` pose stable ;
      skip resolve emission si 0 write ; timestamp 250 ms ;
    - observation Metal :
      `validation-artifacts/macos-m4-interactive-perf-20260805/` +
      `LATEST_MACOS_INTERACTIVE_PERF.json` ;
      GPU render p95 ~46 → ~19–21 ms ; FPS ~60 headless ;
    - **stop rule** : plateau vsync ; pas de claim multi-GPU ;
    - ~~look polish Safe + Planar~~ ; ~~panel chrome + look restraint~~ ;
      modes Performance / Équilibré / Référence / Cinéma ;
      émetteurs graphite (pas orange) ; 2D moins vorticity.
22. ~~**Debug + advice perf + SOTA**~~ — HUD bottleneck, health **v3**, snapshot
    **v2** + `performanceAdvisor` ; early-out scatter densité ; compteurs
    émission frame ; doc [`STATE_OF_THE_ART_VOLUME_FIRE.md`](.././STATE_OF_THE_ART_VOLUME_FIRE.md).
23. ~~**Blue-noise + ray throttle**~~ — tile 64² + pas effectifs adaptatifs sous
    charge ; métriques `effectiveRaySteps` / `adaptiveRayActive`.
24. ~~**Hybrid CPU/GPU budget**~~ — `hybridBudget.ts` : pression/scale/sous-pas
    + ray pilotés par timestamps ; overlap lumières après compute.
    Extension macOS 2026-08-29 : signal p95 après trois mesures, préchauffage
    scène/post-traitement avant `ready`, verrou Auto/Fixe direct et chargement
    différé des surfaces Labo/Profiler (-10,7 % sur le chunk initial gzip local).
25. ~~**Empty-space sample + metrics cache + hybrid v2**~~ — warp/snoise si dense ;
    scene info metrics path ; émission dans le classifier.
26. Gate Win hors chemin (handoff prêt).
27. Pistes : RB-GS / MG 3D si `hybridMode=gpu-compute` stable Win/NVIDIA ;
    coarse occupancy empty-space skip.

## Roadmap amélioration — profilage, debugging et qualité d’itération

Cette piste reste distincte de la gate Windows/NVIDIA et ne modifie pas les
seuils physiques. Les mesures locales restent comparables uniquement sur une
même machine, un même navigateur, un même profil et une même scène.

| Priorité | Tranche | IA / effort | Livrable et critère de sortie |
|---|---|---|---|
| **P0 — fait** | Session de profilage HUD | **Terra · high** | `flame-lab-performance-session-v1` : buffer borné, repères, p05/p95, incidents, copie/export ; test déterministe et zéro readback ajouté. |
| **P1 — fait** | Registre d’événements runtime | **Terra · high** | Bus CPU borné (200 événements) pour contrôle structurel, opérations scène, backend/profil, rebuild/diagnostics et device lost ; injection dans la session et 40 derniers événements dans le dump agent. |
| **P1 — fait** | Comparateur A/B de sessions | **Luna · high** | Import borné de deux rapports v1, contexte enrichi adapter/backend/profil/grille/viewport/scénario, deltas absolus et relatifs CPU/GPU/FPS ; comparaison refusée dès qu’un contexte publié diverge, anciens rapports explicitement indicatifs. |
| **P1 — fait** | User Timing CPU | **Terra · high** | Scopes opt-in `simulation + soumission` et `rendu + postprocess` 2D/3D, 2 400 durées max, p50/p95 et nettoyage immédiat des entrées ; aucun instrument GPU supplémentaire. |
| **P1 — fait** | Viewport responsive et menus lisibles | **Sol · high** | Zones haute/basse sans positionnements concurrents, repli piloté par la largeur réelle du viewport, hauteurs `dvh`, panneau mobile scrollable et menus DialKit opaques/bornés. Fond local partagé 2D/3D : cinq couleurs, choix libre et motifs Aucun/Grille/Points/Damier ; le compose Planar réutilise son uniforme et sa passe existants. Contrat `responsive-layout:check` ; T3 vérifié à 360×640 et 1280×800 sans collision ni overflow horizontal. |
| **P2 — partiel** | Coûts GPU par groupes de passes | **Sol · xhigh** | Capture utilisateur d’un sous-pas compute : maintenance, advection/divergence, pression, projection/scalaires et émission. Les tableaux sont marqués comme compute pour les UID r185 ; le découpage temporaire est signalé. Raymarch/ombre/denoise/bloom restent agrégés, faute de labels publics stables dans `PostProcessing` r185. |
| **P2 — partiel** | Registre ressources / reallocations | **Sol · high** | Compteurs bornés create/destroy observés, resize explicite, mémoire/pic/RT/textures/buffers via `renderer.info`, sans référence GPU dans React. Couverture annoncée `Three-managed` : les ressources WebGPU natives du solveur Planar restent à instrumenter. |
| **P2 — fait** | Parité Planar2D timestamp GPU | **Sol · high** | Compute p50/p95 par paires de queries sommées sur les soumissions MAC d’une frame échantillonnée ; render p50/p95 via Three r185. Résolution toutes les 500 ms au plus, fallback `unavailable/error` explicite et aucun mapping par frame. |
| **P2 — compatibilité runtime validée** | Raymarch manuel 256 | **Luna · high** | Limite unique 8–256 partagée par descriptor, scène v1 et capture HQ ; profils conservateurs inchangés, Auto adaptatif et Fixe exact. Le smoke T3/Apple Metal a atteint 256 pas effectifs, timestamps actifs, sans erreur WebGPU ni perte de device (render p50 ≈ 42,2 ms, p95 ≈ 113,4 ms ; compute p95 ≈ 28,0 ms). Ces timings restent indicatifs car l'aperçu masqué nécessitait un shim rAF ; la campagne Chrome visible/native reste requise avant toute promesse de FPS. |
| **P3 — fait** | Bundle de diagnostic en un clic | **Terra · high** | `flame-lab-diagnostic-bundle-v1` : JSON local borné à 4 Mio avec environnement, snapshot perf, dernière session, dump agent, 80 événements et 40 erreurs filtrées ; manifeste visible, aucun asset de scène, stockage local, champ GPU ni readback ajouté. |
| **P3 — fait** | Baselines locales versionnées | **Luna · high** | Bibliothèque IndexedDB dédiée par adapter/navigateur/backend/profil/grille/viewport-DPR/scénario, versions d’application et médiane ; comparaison locale éligible après 5 répétitions validées de chaque côté, sans claim statistique ni SLA multi-GPU. |
| **P3 — partiel** | Légendes des vues debug | **Terra · medium** | Les vues 2D/3D indiquent désormais unité, plage, zéro, saturation et source du champ, dans une légende compacte qui reste disponible à 360 px. Restent les raccourcis clavier et la sérialisation dans le workspace. |
| **P4** | Drawer Profiler du workbench | **Terra · xhigh** | Sortir les sessions longues du HUD vers le drawer prévu par `UI_WORKBENCH_SPEC.md`, conserver le HUD comme alerte compacte, navigation clavier et vue mobile viewer. |
| **P4** | Campagnes performance reproductibles | **Sol · xhigh** | Caméra et interactions scriptées, warmup borné, 5 répétitions minimum, médiane/p95, artefacts JSON+PNG ; matrice macOS puis gate Windows/NVIDIA séparée. |

### Ordre exécuté et suites restantes

1. **Fait — P1 registre + User Timing** : explique les spikes CPU et corrèle les hitches
   avec les actions utilisateur sans toucher au GPU.
2. **Fait — P1 comparateur A/B** : transforme les optimisations en décisions mesurées.
3. **Partiel — P2 groupes GPU + reallocations** : APIs Three r185 vérifiées et
   agrégats conservés ; raymarch/postprocess restent volontairement agrégés et
   les ressources WebGPU natives Planar ne sont pas encore toutes instrumentées.
4. **Fait — P1 responsive** : les overlays du viewport partagent désormais des
   zones de layout ; les menus DialKit restent opaques, bornés et scrollables.
5. **Fait — P3 bundle + baselines locales** : facilite les rapports reproductibles et
   la correction des régressions.
6. **Partiel — P3 légendes** : échelles documentées et layout mobile livré ;
   raccourcis et workspace restent à faire.
7. **À faire — P4 drawer + campagnes** : évolution de surface et validation multi-machine,
   à ne pas mélanger avec la gate physique des collisions mobiles.

### Stop rules

- aucun readback volumique, mapping timestamp ou allocation de query par frame ;
- aucune ressource GPU, scène ou historique de simulation stocké dans React ;
- ne pas additionner compute et render comme s’ils décrivaient nécessairement la
  même frame présentée ;
- ne pas comparer deux sessions dont adapter, backend, profil ou fixture diffèrent
  sans afficher un statut **non comparable** ;

### Implémenté : bundle de diagnostic local

```text
flame-lab-diagnostic-bundle-v1
```

- export JSON versionné depuis la session de profilage du HUD ;
- taille totale refusée au-delà de 4 Mio ;
- registre console CPU borné à 80 entrées, dont 40 au plus sont exportées ;
- toutes les erreurs et uniquement les avertissements liés à Flame Lab,
  WebGPU, Three, shaders, ressources ou collisions sont retenus ;
- doublons rapprochés coalescés, URL sans query/hash, secrets usuels et noms de
  comptes locaux expurgés ;
- environnement, snapshot performance, dernière session terminée, dump agent et
  événements runtime déjà publiés uniquement ;
- aucun document de scène, fichier importé, contenu IndexedDB/localStorage,
  texture ou champ GPU ; aucun readback déclenché ;
- contrat déterministe : `npm run diagnostic-bundle:behavior`.
- un instrument dont le coût perturbe de plus de 2 % la médiane de référence doit
  être désactivable et documenté ;
- aucun résultat local ne devient une promesse 60 Hz multi-plateforme.

### Implémenté : baselines locales versionnées

```text
flame-lab-local-performance-baseline-record-v1
flame-lab-local-performance-baseline-summary-v1
flame-lab-local-performance-baseline-export-v1
```

- base IndexedDB `flame-lab-performance-baselines`, séparée de
  `flame-lab-scene-assets` et ne contenant aucun asset ou document de scène ;
- rapports v1 systématiquement revalidés et clonés par
  `parsePerformanceSessionReport` à l’entrée, à la lecture, dans les médianes et
  dans les exports ;
- clé exacte : adaptateur + `userAgent` navigateur + backend + profil + grille +
  viewport/DPR + scénario ; toute divergence rend deux versions non comparables ;
- groupement des répétitions par version d’application, médiane affichable dès
  la première répétition, mais verdict interdit avant **5 rapports validés pour
  chacune** des deux versions ;
- verdict limité à une tendance ou une **régression possible**, sans
  significativité statistique et sans SLA multi-GPU ;
- LRU borné à 48 rapports et 24 Mio, avec suppression et export explicites ;
- fallback mémoire non persistant et motif quota/indisponibilité visibles dans
  l’interface ; aucun readback, timestamp ou travail GPU supplémentaire ;
- contrat pur : `npm run performance-baseline:behavior` (corruption, version
  future, médiane 5×5, contexte divergent, éviction et quota).

La logique pure, le fallback et les bornes sont testés. Le smoke navigateur du
2026-08-11 a aussi validé le chemin IndexedDB réel : ajout d'une répétition,
relecture après navigation/rechargement, export puis suppression explicite. Le
fallback de quota reste couvert par le test pur ; aucune saturation réelle du
quota navigateur n'a été provoquée.

### Architecture React et dette React Doctor

Les extractions déjà couvertes par leurs contrats ciblés séparent le
coordinateur atomique d’opérations, le workspace de scène, le contrôleur des
diagnostics, l’API agent v10, les catégories du panneau Volume3D et le registre
`ParameterDescriptor`. Elles ne placent ni moteur, ni ressource GPU, ni snapshot
volumique dans l’état React.

Scan **2026-08-13** : React Doctor **84/100**, 15 warnings, **0 erreur**,
**0 diagnostic actionnable** restant (7 `await` séquentiels + faux positif
Blob + P3 dialog/taille). Détail : [`docs/DEPENDENCY_STATUS.md`](.././DEPENDENCY_STATUS.md).

### Smoke fonctionnel roadmap — 2026-08-11

- `npm run validate:project`, `npm run typecheck` et `npm run build` : réussis ;
- Planar2D Apple Metal : preset **Fumée** puis accès direct **Performance**, une
  soumission par frame mesurée, timestamps compute/rendu actifs et aucune erreur
  applicative observée ;
- baselines locales : ajout, persistance après rechargement, export et suppression
  dans la base réelle `flame-lab-performance-baselines` ;
- DialKit : range natif associé, focus visible et `ArrowRight` vérifiés en runtime ;
- Volume3D : politique **Fixe**, 256 pas demandés et effectifs, timestamps actifs,
  `deviceLost: false`, puis restauration du profil Safe à 22 pas et échelle 0,52.

L'aperçu collaboratif était masqué et suspendait le rAF natif. Les frames ont été
avancées par un shim page-only ; les p95 GPU observés prouvent l'exécution des
passes mais ne constituent pas une baseline de performance comparable. Une
campagne dans un Chrome visible, avec rAF natif, cinq répétitions et artefacts
archivés reste la prochaine étape performance locale.

## Gate multi-plateforme — `0.6.6-browser-scripted-rigid-motion-campaign-validation`

Objectif : exécuter sur Windows 11, Chrome/Edge et NVIDIA les cinq trajectoires `smooth-out-and-back-rigid-trajectory-v1`, archiver les rapports `scripted-relative-wall-trajectory-campaign-v1`, vérifier la restauration de scène/champs et calibrer les seuils provisoires de pénétration, fumée interne, divergence et suivi de vitesse.

**Piste macOS** : smoke Metal figé localement (voir section ci-dessus). Les artefacts Apple Silicon **complètent** mais ne remplacent pas la matrice Windows/NVIDIA.

### Méthodes à valider

```text
reference-field-rigid-warp-moving-wall-v1
warped-sdf-face-fraction-v1
warped-reference-sdf-relative-moving-wall-flux-v1
```

La gate doit démontrer :

### Matrice de campagne rigide

- préréglages : translation lente/rapide, rotation lente/rapide et mouvement combiné ;
- profils : Safe, Balanced et Reference ;
- géométries : cube fermé, théière et GLB fermé utilisateur ;
- sorties : JSON schema 1, PNG, CPU/GPU, pénétration relative, flux, fumée solide, divergence et erreur de suivi ;
- répétitions : plusieurs campagnes consécutives puis soak de dix minutes ;
- restauration : document logique et champs `RGBA16F` lorsque disponibles.


- un champ collision de référence conservé pendant le mouvement ;
- aucune revoxelisation par frame ;
- translation et rotation cohérentes ;
- vitesse de paroi `v + omega × (x-c)` ;
- absence de pénétration relative macroscopique ;
- conservation de la distinction flux absolu / flux relatif ;
- fumée et vitesse relative à l’intérieur du solide warpé ;
- divergence à l’interface mobile ;
- free-slip et no-slip relatifs ;
- clamps de vitesse sans `NaN` ni impulsion au redémarrage ;
- invalidation et rebuild après changement d'échelle ;
- absence de readback volumique par frame ;
- stabilité de dix minutes.

### Build reproductible

```text
package-lock.json
npm ci
typecheck réel
build Vite
preview local
```

### Matrice minimale

Profils :

```text
Safe
Balanced
Reference
```

Fixtures mobiles :

```text
cube fermé
théière
GLB utilisateur fermé
```

Mouvements :

```text
translation lente / rapide
rotation lente / rapide
pause puis reprise
auto-rotation
changement d'échelle imposant un rebuild
```

Conditions de paroi :

```text
couplage 0 / 0,5 / 1
free-slip
no-slip relatif
```

Les modes statiques restent une matrice de régression :

```text
sdf
geometric-supersampled
geometric-contour
geometric-cutcell
```

avec :

```text
shared-face-boolean-union-divergence-volume-v2
open-face-priority-overlapping-neighborhood-v1
equal-ownership-weighted-state-redistribution-v1
open-face-weighted-pressure-rhs-gather-v1
redistribute-rhs
same-rhs-same-warm-start-jacobi-iteration-sweep-v1
2 / 4 / 6 / 8 / 12 / 16
```

### Mesures

- mode demandé, état actif et raison de fallback ;
- vitesses linéaire et angulaire, clamps et couplage ;
- pénétration et flux normaux relatifs à la paroi ;
- fumée et température dans le solide ;
- divergence à l'interface ;
- comparaison au même objet statique après rebuild ;
- résidu Jacobi et conservation du RHS comme contrôles de régression ;
- coût CPU de pose et coût compute GPU ;
- temps simulé abandonné et frames en surcharge ;
- cinquante mouvements, resets et rebuilds ;
- soak de dix minutes.

Critère de sortie : rapports JSON `schemaVersion: 25`, captures PNG et environnement documenté pour chaque cellule retenue de la matrice.

## 0.6.4 — fractions géométriques cohérentes

### Implémenté

- fractions polygonales partagées X/Y/Z ;
- union booléenne 2D des polygones coplanaires ;
- méthode `plane-contour-even-odd-boolean-union-shared-face-v2` ;
- volumes par clipping triangle/cellule et théorème de la divergence ;
- méthode `shared-face-boolean-union-divergence-volume-v2` ;
- correction de winding et cavités orientées ;
- contrôle `rgba8-shared-face-cell-volume-operator-consistency-v1` ;
- fallback cut-cell → SDF ;
- rapport runtime `schemaVersion: 25`.

### Restant

1. comparaison CPU/GPU effective du champ quantifié ;
2. validation de convergence du Jacobi TSL ;
3. calibration des seuils de fiabilité ;
4. comparaison `RGBA8` / format plus précis ;
5. archivage de la baseline navigateur.

## 0.6.5 — petites cellules et conservation

### Implémenté : oracle CPU

```text
open-face-priority-overlapping-neighborhood-v1
equal-ownership-weighted-state-redistribution-v1
```

- voisinages recouvrants ;
- ownership weights ;
- conservation pondérée ;
- état constant et bornes ;
- comparaison au clamp ;
- Worker, interface, export et API navigateur.

### Implémenté : première passe GPU expérimentale

```text
open-face-weighted-pressure-rhs-gather-v1
```

- `volume/divergence-raw` ;
- `volume/divergence-finalize` ;
- gather à un anneau ;
- poids par aperture partagée et fraction fluide destinataire ;
- mélange continu par force ;
- clamp conservé après redistribution ;
- un dispatch supplémentaire ;
- mode opt-in, clamp toujours par défaut ;
- miroir CPU et tests de conservation globale.

### Implémenté : diagnostic runtime utilisateur

```text
dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1
threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1
```

- même vitesse pré-projection pour les deux chemins ;
- sauvegarde et restauration GPU de `pressureA` ;
- cinq readbacks ponctuels `RGBA16F` ;
- conservation globale du RHS extensif ;
- comparaison au miroir CPU à un anneau ;
- résidus de pression globaux et petites cellules ;
- rapport autonome schema 1 ;
- rapport runtime `schemaVersion: 25` ;
- API navigateur `apiVersion: 10` ;
- aucun readback par frame.

### Implémenté : sweep de convergence de pression

```text
same-rhs-same-warm-start-jacobi-iteration-sweep-v1
lowest-iteration-within-residual-floor-tolerance-v1
```

- même `velocityB`, même RHS et même divergence pour tous les points ;
- même warm start `pressureA` restauré avant chaque budget ;
- budgets par défaut 2 / 4 / 6 / 8 / 12 / 16 ;
- résidus globaux et petites cellules ;
- comparaison de pression après retrait de la jauge additive ;
- détection des hausses non monotones et des retours décroissants ;
- recommandation heuristique du plus petit budget proche du plancher mesuré ;
- restauration finale de `pressureA` et du mode de stabilisation ;
- rapport autonome schema 1 ;
- intégration au rapport runtime `schemaVersion: 25` ;
- API navigateur `apiVersion: 10` ;
- aucun readback par frame.

### Étapes suivantes

1. ~~valider la compilation TSL et l’exécution WebGPU~~ (smoke macOS Metal) ;
2. ~~sweep convergence + RHS sur Safe, Balanced et Reference~~ (matrice 20260804b) ;
3. ~~plancher de résidu / recommandation Jacobi × 4 apertures~~ (matrice 20260804b ;
   contour/cutcell fallback SDF sur théière ; supersampled reste actif) ;
4. ~~conservation, miroir CPU, résidus clamp/redis × 4 apertures~~ (consR ~1e-6,
   mirrorR ~1e-6…2e-4 selon cellule) ;
5. ~~mesurer le coût du dispatch supplémentaire et des readbacks~~ (cost-20260804c ;
   production = raw+finalize toujours, pas de 3ᵉ dispatch redistribute ; Δ path
   redis vs clamp ~0–1 ms wall ; readbacks user-triggered 20–156 MiB) ;
6. ~~comparer clamp, gather GPU et oracle CPU~~ (tri-compare-20260804d ;
   conservation GPU ~1e-6 ; miroir one-ring ~1e-6…1e-5 ; WSR fluid mass ~1e-18,
   maxOverlap 8–13 ; collision baseline toujours vacuous) ;
7. ~~étudier un plan de voisinages GPU préconstruit~~ (faisabilité CSR dans
   `gpuPrebuildFeasibility` ; pas encore de kernel TSL) ;
8. ~~ownership pass CPU sur RHS extensif (CSR)~~ ; reste : prototype **TSL** opt-in ;
9. étendre séparément aux scalaires et à la quantité de mouvement ;
10. comparer redistribution, fusion de cellules et limitation locale de flux.

Le gather GPU ne doit devenir le défaut qu'après une baseline reproductible et une absence de régression sur les scènes ouvertes, fermées et sous-résolues.

## 0.6.6 — solides mobiles

### Implémenté dans `0.6.6-alpha.3`

- un émetteur sélectionné peut utiliser un champ collision de référence ;
- warp current→reference par matrices monde ;
- normales transformées vers la pose courante ;
- vitesse de paroi linéaire + angulaire ;
- divergence et projection relatives à la paroi ;
- apertures mobiles reconstruites depuis la SDF warpée ;
- clamps cinématiques et fallback après changement d'échelle ;
- aucun readback ni rebuild par frame.

### Restant

- plusieurs solides mobiles ;
- apertures directionnelles géométriques tournées ;
- solides déformables/skinnés ;
- couplage bidirectionnel fluide/rigide ;
- validation navigateur et GPU.


- vitesse de paroi ;
- reconstruction incrémentale ou voxelisation GPU ;
- objets animés et skinnés ;
- couplage de quantité de mouvement ;
- invalidation temporelle et cache ;
- tests de translation et rotation rigides.

## 0.7 — combustion et extinction physique

Champs cibles :

```text
fuel
oxygen
products
enthalpy / temperature
soot
water vapor
solid temperature
pyrolysis rate
char fraction
```

Étapes :

1. réaction globale fuel/O₂ ;
2. source de chaleur et densité variable ;
3. divergence low-Mach ;
4. suie et rendu physiquement informé ;
5. pyrolyse de solides ;
6. gouttelettes, évaporation et chaleur latente ;
7. extinction locale ;
8. validation Cantera/FDS/PeleLMeX.

## Track Planar2D

Le backend Planar2D reste dans cette application, aux côtés de Volume3D.
La [roadmap du 25 septembre 2026](.././ROADMAP_FLAME_LAB_2D_2026_09_25.md) définit
la progression : intégration interne, liquide froid, évaporation, combustion à stock
fini, deux liquides et extinction. Les objectifs scientifiques suivants restent
des extensions à qualifier dans le mode 2D du dépôt commun :

- métriques GPU et cas manufacturés ;
- low-Mach à densité variable ;
- tables Cantera `Z × c × Δh` ;
- transport conservatif ;
- validation scientifique.

### Prochaine tranche liquide 2D — préparation du 27 septembre

- Astra : [analyse de la silhouette et proposition d'advection MAC bornée](.././LIQUID_NEXT_VISUAL_STEP_2026_09_27.md), sans modification du solveur.
- Sol : [associations explicites des captures](.././LIQUID_VISUAL_CAPTURE_MANIFEST.md) intégrées à la galerie ; la série complète reste à produire.
- Grok : [grille de revue qualitative](.././LIQUID_VISUAL_REVIEW_GRID.md), relue localement.
- Variante de transport des vitesses optionnelle à 64 × 48 implémentée :
  [contrat et limites](.././LIQUID_VELOCITY_ADVECTION.md). Le chemin actuel reste
  le défaut. [Résultats](../../artifacts/liquids/advection-2026-09-27/RESULTATS.md) :
  oracle CPU 18/18, accord GPU ciblé 126/126, eau/témoin 22/22, replays à
  temps cible et allumeurs miroir réussis. Silhouette Fire-X non atteinte.
- Petit bac expérimental de 5 mL en thermique 64 × 48 : import borné et
  captures temporelles intégrés. [Résultats](../../artifacts/liquids/resolved-fuel-2026-09-27/RESULTATS.md) :
  622/622 contrôles, 10,154 s de chauffe et 2,026 s sans allumeur,
  37,460 mg brûlés au total. Rejeu segmenté/non segmenté identique à 512
  sous-pas ; ancien pilotage rAF conservé. La silhouette reste étroite.
- Suite du 28 septembre, sans changer le défaut : transport comparé à 0,5–2 s
  (`artifacts/liquids/advection-times-2026-09-28/`), coût GPU des passes
  (`artifacts/liquids/advection-cost-2026-09-28/`), et support de chauffe 100 W
  à 5 s (`artifacts/liquids/resolved-source-2026-09-28/`, largeur 3,97 mm
  contre 5,09 mm). Aucune activation par défaut.
- Étude de source à 5 s terminée : retrait gazeux fantôme corrigé, sonde GPU
  51/51, deux échecs initiaux rejoués avec succès, 28 replays temporels et
  comparaison 181/181. [Résultats et planche](../../artifacts/liquids/source-layout-2026-09-27/RESULTATS.md).
  Les quatre sources brûlent 58,7 % de fuel en moins pour un élargissement
  modeste des profils gazeux ; les images restent fines. Source centrale
  conservée comme référence. Régression eau/témoin 359/359/22 réussie sur
  l'ancienne scène ; extinction du petit bac encore à qualifier.
- Étape mouvement proposée par Astra : [confinement optionnel borné](.././LIQUID_VORTICITY_PROPOSAL.md),
  non implémenté. Grok Expert a livré trois lots de recherche publique,
  protocoles et lecteur temporel autonome. Les quatre fichiers originaux
  sont archivés ; revue statique effectuée, révision demandée sur les unités,
  stencils MAC, lacunes temporelles, validation et coût du lecteur.
  [Suivi des missions](../../artifacts/liquids/grok-dispatch-2026-09-27/README.md).
  Ces propositions ne sont pas encore intégrées au moteur.

## Règle de progression

```text
build et navigateur
→ validation petite cellule
→ solides mobiles
→ thermochimie
```
