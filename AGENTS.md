# AGENTS.md — Flame Lab

## État du projet

- 17 octobre — [filtre Fluide des cartes 3.3](docs/journal/PLAN_CODEX_3.3_FILTRE_FLUIDE.md) : les sept cartes reprennent le défaut temporel du profil ; le reset réapplique au vrai pass l’échelle annoncée, au lieu de conserver une ancienne baisse Auto. Deux rouge/vert, sept filtres réellement actifs et exports/réimports, six historiques A/A, Économe sans filtre et ancienne Bougie conservée PASS. Présentation : 59,88 fps médians/p95 18,4 ms, 40 pas et vraie échelle 0,42 ; poids 0,84 et deux cibles 537×357 vérifiés. [Calibrage exploratoire](docs/journal/PLAN_CODEX_3.3_CALIBRAGE.md) non promu : première planche au filtre coupé remplacée par une série Bois correcte, ancienne amplification ×8 non promue ; [palette Bois recalibrée](docs/journal/PLAN_CODEX_2.3_2.4_BOIS.md) depuis retenue pour les nouveaux looks et scènes Bois (A/B améliorées, C inchangée ; 59,88 fps/p95 18,3–18,4 ms, six anciens A/A exacts) ; Panache à 58,6/63,3 % du domaine à 3/6 s, hausse de flottabilité refusée. [Livraison 3.3](docs/journal/PLAN_CODEX_3.3_LIVRAISON.md) depuis vérifiée : douze médias recalibrés, Bougie et reçu conservés, sept exports/réimports et six anciens A/A exacts ; 59,88 fps/p95 18,3–18,4 ms dans la bibliothèque. [Foyer 3.1](docs/journal/PLAN_CODEX_3.1_FOYER.md) à 54,7 % de hauteur moyenne ; correction de relecture : bûches réellement réduites de 4,8 à 3,6 unités par le chargeur, look livré conservé ; look global, autres hauteurs et Windows ouverts.

- 17 octobre — [préparation 3.3](docs/journal/PLAN_CODEX_3.3.md) : chaque carte charge sa propre scène/source, sans héritage des bûches ni minimum chaud du bouton générique. Sept exports/configurations v1/bundles v2 et réimports natifs, six Annuler/Rétablir par la palette et six anciens A/A PASS ; 59,94 fps/p95 18,4 ms avec aperçu public animé sur canvas 879×784. Six nouveaux atlas de 48 images préparés mais NO-GO visuel : feu faible/rouge et Panache court ; quatorze WebP publics et sidecar inchangés, Bougie retenue conservée. Recalibrage 3.3, plein viewport et Windows ouverts.

- 17 octobre — [plan fun et réalisme](docs/PLAN_CODEX_FUN_REALISME_2026_10_16.md) : 2.1, [lumière 2.6](docs/journal/PLAN_CODEX_2.6.md) et [braises 2.7](docs/journal/PLAN_CODEX_2.7.md) livrés. [Lance 4.1](docs/journal/PLAN_CODEX_4.1.md) : attaque/relâchement, étincelles et lumière d’impact au temps simulé, nappe froide allumée au pointeur, option de tremblement ; six anciens rendus et deux bakes/reprises exacts, 59,9 fps/p95 17,5 ms. [Allumette 4.2](docs/journal/PLAN_CODEX_4.2.md) : petite flamme Bougie à 0,4, dose CPU bois/tissu et témoins froids natifs PASS, bake/reprise et six anciens A/A exacts ; 59,9 fps/p95 17,7 ms, aucun readback de volume pendant les contacts. [Consommation 4.3](docs/journal/PLAN_CODEX_4.3.md) : réserve CPU optionnelle bois/tissu/plastique, théière et GLB douze surfaces, extinction automatique, fichiers au milieu de séquence et annulation natifs PASS ; document/autosave 10, lecteurs 1–9 et bundle 2 conservés. Bake présenté et reprise douze pas exacts, 59,9 fps/p95 18,6 ms ; aucun readback par frame, séquence VFX prescrite. [Eau 4.4](docs/journal/PLAN_CODEX_4.4.md) : baisse d’enveloppe au temps simulé, vapeur froide et impulsions bornées ; trois scènes, pointeur, sol froid et huit forces protégées natifs PASS. Bake/reprise douze pas et six anciens A/A exacts ; 59,9 fps/p95 18,4 ms, zéro lecture de volume durant les gestes. Effet prescrit, formats 10/1/2 et gate Windows conservés. [Souffle 4.5](docs/journal/PLAN_CODEX_4.5.md) : glissé orienté au relâchement, impulsion 0,4 s, huit forces auteur protégées ; souris/clavier, écran étroit, bake/reprise et six anciens A/A natifs PASS. Projet/types/build/React Doctor PASS. Fluide 59,9 fps/p95 18,2 ms ; aucun readback durant le geste, formats inchangés. [Boum 4.6](docs/journal/PLAN_CODEX_4.6.md) : événements de timeline au pas simulé, débit ×6/0,25 s, impulsion, 120 étincelles et flash ; trois scènes, B, historique, réimport/replay et bake/reprise natifs PASS ; projet/types/build/React Doctor PASS, six anciens A/A exacts. Document/autosave 11, lecteurs 1–10, bundle 2/configuration 1 ; Fluide 59,9 fps/p95 18,4 ms, zéro readback durant le geste. [Son 4.7](docs/journal/PLAN_CODEX_4.7.md) : synthèse originale sur enveloppes CPU, démarrage au geste, coupure/volume mémorisés ; trois scènes, cinq WAV réels, Lance/rechargement/autorun et barre 390 px PASS. Projet/types/build/Doctor PASS ; six anciens A/A exacts, 59,9 fps/p95 18,4 ms ; audition subjective et campagnes/visibilité natives ouvertes. [Défis 4.8](docs/journal/PLAN_CODEX_4.8.md) : trois parcours natifs au pointeur, échec de la théière, progression 3/3 après reload sans tentative reprise, rollback et clavier/390 px PASS ; bake actif/reprise douze pas et six anciens A/A exacts. Matériau des faces non sélectionnées corrigé pour les primitives multi-groupes. Fluide 59,9 fps/p95 18,3 ms sur canvas de jeu 879×782 ; projet/types/build/Doctor PASS, réussite en Présentation mémorisée ; plein viewport et Windows ouverts. [Photo/clip 4.9](docs/journal/PLAN_CODEX_4.9.md) livré en Présentation : trois PNG et six anciens A/A exacts, clip de 5 s décodé, arrêt manuel/Échap et lifecycle PASS ; critère relatif +6,72 % sur la moyenne, p95 enregistré 33 ms sur machine partagée, visibilité native ouverte. [Cadrage 3.1](docs/journal/PLAN_CODEX_3.1.md) préparé : neuf recettes, repères bois/torche, fond du volume isolé et bookmarks A ; six anciens rendus exacts, bake/reprise et projet/TS/Chrome PASS, React Doctor sans problème. Fluide 59,9 fps/p95 18,4 ms sur machine partagée ; [source de mèche bornée](docs/journal/PLAN_CODEX_3.1_ANCRAGE.md) corrige la lueur sous le manche pour les nouvelles torches, ancien mode et bake exacts (59,9 fps/p95 18,6 ms). Profils bas Braise/Fumée froide et stock fini Nappe confirmés par l’utilisateur ; [scènes guidées isolées](docs/journal/PLAN_CODEX_3.1_SCENES_ISOLEES.md) depuis corrigées pour ne plus hériter de Panache/Bougie : trois exports/réimports, historique, cinq cas de qualité et six anciens A/A exacts, 59,88 fps/p95 18,3 ms. [Hauteurs guidées](docs/journal/PLAN_CODEX_3.1_HAUTEURS_GUIDEES.md) depuis calibrées : Bois 55,5 %, Nappe 53,9 %, Pièce 50,8 %, bakes/reprises et six anciens A/A exacts, 59,88 fps/p95 18,3 ms ; ancien fichier Pièce conservé. [Sources isolées](docs/journal/PLAN_CODEX_3.1_SOURCES_ISOLEES.md) depuis corrigées : quatre exports/réimports et historiques, six anciens A/A exacts, vrais budgets Fixe 16/0,28 et 56/0,7 ; Jet 59,88 fps/p95 18,4→18,5 ms. [Hauteurs finales](docs/journal/PLAN_CODEX_3.1_HAUTEURS_FINALES.md) depuis retenues : treize replays, dix cibles à 50–65 %, onze exports/réimports et six anciens A/A exacts ; Jet 59,88 fps/p95 18,5 ms, deux médias Brasier recapturés et Bougie exacte. [Vues rapprochées](docs/journal/PLAN_CODEX_3.1_CAMERAS_PROCHES.md) depuis retenues pour Torche/Brasier/Foyer/Bois : huit paires/retours exacts, dix exports/réimports et treize contrôles natifs du repère A ; 59,88 fps/p95 18,4 ms, six médias recapturés et Bougie exacte. GO du cadrage des six recettes/trois scènes ; look global et baseline finale ouverts. [Détail 2.2](docs/journal/PLAN_CODEX_2.2.md) et [AgX 2.4](docs/journal/PLAN_CODEX_2.4.md) sans promotion, [couleur 2.3](docs/journal/PLAN_CODEX_2.3.md) ouverte ; essai unique [warp 2.5](docs/journal/PLAN_CODEX_2.5.md) NO-GO retiré, coefficient 0,15/ACES conservés. [Bougie 3.2](docs/journal/PLAN_CODEX_3.2.md) : préparation initiale NO-GO ; [petit domaine](docs/journal/PLAN_CODEX_3.2_PETIT_DOMAINE.md) 2×3×2,5, éclat et ambiance persistants donnent une candidate visible, pointes 50,8–63,3 %, six anciens A/A et bake/reprise exacts, projet/TS/Chrome PASS (59,9 fps/p95 18,3 ms). Look Bougie retenu par l’utilisateur le 17 octobre ; [carte et médias publics livrés](docs/journal/PLAN_CODEX_3.2_CATALOGUE.md), atlas de 48 images, six anciens reçus/douze médias exacts, Chrome 59,9 fps/p95 18,5 ms. Forme/grain/couleur, ouverture <3 s, exports actifs et Windows ouverts, preuves ace9/6334 historiques.

- 16 octobre — phase 1 du [plan fun et réalisme](docs/PLAN_CODEX_FUN_REALISME_2026_10_16.md) livrée : lots 1.1–1.5 (préférence Économe, aperçu, accueil Bois, barre, Simple/Expert), projet/TS/Chrome PASS ; accueil allumé à +1,54 s après première image, Simple à sept contrôles et 59,9 fps/p95 18,6 ms sur 10 s, machine partagée. Grain 2.1 suivant ; preuves ace9/6334 historiques, cible globale d’ouverture <3 s et gate Windows ouvertes.

- 16 octobre — phase 0 du [plan fun et réalisme](docs/PLAN_CODEX_FUN_REALISME_2026_10_16.md) : sauvegarde locale sur `wip/etat-2026-10-16`, priorité produit à ce plan ; études R2 grain/déplacement gelées sauf nouvelle hypothèse, invariants et gate Windows conservés.

- 14 octobre — cible vidéo Bougie/Allumette : 24 images distinctes à temps décodés connus ; deux scènes Safe/Équilibré préparées, quatre fichiers et quatre catalogues de formes relus CPU, document 9/bundle 2 inchangés. Aucun rendu/allumage au contact qualifié ; accès automatisé au navigateur local refusé par sa politique. Priorité locale : flamme calme dans la scène resserrée, puis enveloppe bleue/cœur jaune et geste ; couplage causal R6 et gate Windows inchangés. Voir `docs/BOUGIE_ALLUMETTE_REALISME_2026_10_14.md` ;

- 14 octobre — coût de la moyenne : Torche/Jet Safe/Équilibré MC + vie, 24 fenêtres/13 363 rAF/13 411 traces/168 paires initiales relus, 12/12 Safe conformes. Équilibré dispersé, horloge 0,815–0,864 ; couleurs +15,7 Mio et estimation Three.js +18,3 Mio. Prototype QA, ace9/6334 conservé ; options/cadence/native/exports/Windows ouverts. Voir docs/COUT_MOYENNE_TEMPORELLE_R2_2026_10_14.md.

- 14 octobre — moyenne en mouvement : Jet Safe, quatre cycles/quatre vidéos, 1 452 traces de simulation/388 caméra ; seize PNG et 63 paires de champs relus. Résidu du mur 15 → 1 code RGB avec 96 resets de vue, deux resets FOV à un code près. 664 marqueurs/36 illustrations et quatre planches vues, look continu/coût/native/options/exports/Windows ouverts ; runtime ace9/6334 conservé. Voir docs/MOUVEMENT_ET_RESET_MOYENNE_TEMPORELLE_R2_2026_10_14.md.

- 14 octobre — grain temporel à champs figés : Torche/Jet Safe/Équilibré MC + vie à 3 s, 64 PNG/32 A/A/28 paires de champs et quatre miroirs/retours/références exacts relus. Quatre planches vues ; grain Safe atténué, stries persistantes, léger assombrissement Équilibré. Candidate au mouvement seulement, ace9/6334 conservé ; cadence/traînées/coût/native/exports/Windows ouverts. Voir docs/COMPARAISON_GRAIN_TEMPOREL_R2_2026_10_14.md.

- 14 octobre — moyenne temporelle QA : 96 cas/96 A/A et 3 288 frames GPU relus ; sonde half indépendante, 352 canaux. Refus nearest-even conservé, modèle observé vers zéro exact sans élargir les tolérances. Aucun import app/preset changé, runtime ace9/6334 conservé ; look/traînées/coût/native/Windows ouverts. Voir docs/MOYENNE_TEMPORELLE_NUMERIQUE_R2_2026_10_14.md.

- 14 octobre — coût natif du déplacement borné : 16 cohortes/96 fenêtres, 53843 rAF/560 paires initiales relus ; préparation lente compensée à 3 s. 48/48 Safe conformes, Équilibré sans SLA ; coût causal/look/relecture continue non qualifiés. Prototype retiré, ace9/6334 restauré exactement ; exports/physique/Windows ouverts. Voir docs/COUT_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md ;

- 14 octobre — cycles natifs du déplacement borné : 32 vidéos/5 728 traces CPU, 5024 marqueurs et 256 illustrations relus ; seize planches vues, look mitigé. Refus initial conservé, prototype retiré, ace9/6334 restauré exactement ; coût natif/relecture continue/physique/Windows ouverts. Voir docs/MOUVEMENT_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md ;

- 14 octobre — matrice native déplacement borné : 16 cohortes Torche/Jet Safe/Équilibré × SL/MC × vie off/on, 32 pauses/192 PNG/96 A/A/32 retours et 224 paires de hashes relus ; 941 359 104 Float32 contrôlés finis. Seize planches relues, look mitigé et grain Safe persistant ; aucun défaut promu. Prototype R3 rejoué sans recompilation puis retiré ; quatre fichiers/62 sorties restaurés, ace9/6334 exact. Cycles/coût natifs, exports/physique et Windows ouverts. Voir docs/MATRICE_NATIVE_DEPLACEMENT_BORNE_R2_2026_10_14.md ;

- 14 octobre — pilote natif déplacement borné : Jet Safe MC + vie, 3,267/6,300 s, 12 PNG/six A/A/deux retours et quatorze paires de hashes relus ; 39 845 888 Float32 contrôlés finis, reprise +1,133 s. Refus d’architecture/loader/contrat de snapshot conservés puis corrigés ; probe v3 séparé, formats/API10 inchangés. Look mitigé, prototype retiré ; quatre fichiers/62 sorties restaurés, ace9/6334 exact. Matrice native/mouvement/coût/exports/physique et Windows ouverts. Voir docs/PILOTE_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md ;

- 14 octobre — déplacement borné en boucle moteur : 16 cohortes/32 cycles/192 PNG/96 A/A/32 retours et 224 paires de champs, 32 vidéos/256 illustrations/seize planches relues ; 96 fenêtres/54200 rAF/54392 observations CPU et 672 paires de champs relus. Look mitigé, grain Safe persistant ; coût encadré sur machine partagée, aucune promotion. Runtime ace9/6334 conservé ; relecture continue/native/exports/physique et Windows ouverts. Voir docs/MOUVEMENT_ET_COUT_DEPLACEMENT_BORNE_R2_2026_10_14.md ;

- 14 octobre — matrice déplacement borné : Torche/Jet Safe/Équilibré × SL/MC × vie off/on × 3/6 s, 32 états/512 PNG/256 A/A ; 64 miroirs/64 retours/32 références et 224 paires de champs relus. 125 952 positions/47 978 gates, 96 A/A de probes, 61 931 520 valeurs de sélection relues ; erreur CPU max 9,54e−6 cellule, limite 4 dans la borne. Huit planches relues, corps plus plein/stries réduites mais détail/luminosité changés ; 4 retenue pour mouvement/coût, look final ouvert. Runtime ace9/6334 conservé ; native/exports/physique et Windows ouverts. Voir docs/MATRICE_DEPLACEMENT_BORNE_R2_2026_10_14.md ;

- 14 octobre — déplacement de rendu borné : Jet MC Safe 3 s, 12 288 positions/2 975 gates actifs, 28 PNG/14 A/A/deux miroirs/deux retours/deux références et sept paires de champs relus. Copie/optique exactes ; limites 1/2/4 observées, erreur CPU max 7,63e−6 cellule. Stries réduites, détail adouci et grain Safe persistant ; 4 cellules candidate à comparaison plus large, look mitigé, runtime ace9/6334 conservé. Torche/Équilibré/3–6 s, mouvement/coût/native/exports/physique et Windows ouverts. Voir docs/PILOTE_DEPLACEMENT_BORNE_CELLULES_R2_2026_10_14.md ;

- 14 octobre — diagnostic des stries Jet MC Safe 3 s : trois volumes décodés/4 718 592 valeurs, 12 288 positions GPU, 32 PNG/16 A/A/deux retours/deux références et sept paires de champs relus. Dye brut exact, optique max 7,45e−8 ; fuel nul, gaz seul strié ; sampler T déplacé sur 2 973 positions, max 10,34375. Coupes z=76/78/80 et gains neutres vérifiés, luminance écran non appariée ; erreur d’arguments QA reproduite/corrigée et refus conservés. Cause/look ouverts, runtime ace9/6334 conservé ; limiter le déplacement visuel en cellules à examiner. Coût/mouvement/native/exports/physique et Windows ouverts. Voir `docs/DIAGNOSTIC_STRIES_JET_R2_2026_10_14.md` ;

- 14 octobre — raffinement du rayon actif : Jet MC Safe 3 s, 54 cas numériques/neuf compteurs GPU, 14 PNG/sept A/A/un retour/une référence et quatorze paires de champs relus ; douze fenêtres/480 frames de rendu figé, coût dispersé sans gain causal. Rendu proche du contrôle 80, stries persistantes, NO-GO de promotion ; dérivé QA MIT, runtime ace9/6334 conservé. Localiser les stries dans les champs/contributions avant un nouvel opérateur ; mouvement/native/exports/physique et Windows ouverts. Voir `docs/PILOTE_RAFFINEMENT_RAYON_ACTIF_R2_2026_10_14.md` ;

- 14 octobre — deux sites par intervalle de rayon : Jet MC Safe 3 s, 18 cas du véritable shader/36 pixels RGBA32F, erreur discrète max 1,61e−7 ; 12 PNG/six A/A/un retour/une référence et sept paires de champs relus. Médiants à un code RGB du contrôle 80 apparié, gain Gauss non décisif ; NO-GO de promotion. Dérivé QA MIT hors runtime, ace9/6334 conservé. Raffinement borné des portions actives à examiner ; autres scènes/profils/coût/mouvement/native/physique et Windows ouverts. Voir `docs/PILOTE_ECHANTILLONNAGE_DOUBLE_RAYON_R2_2026_10_14.md` ;

- 14 octobre — alignement en boucle moteur QA : Torche/Jet Safe/Équilibré, huit cycles/48 PNG/24 A/A/huit retours, huit vidéos/1 028 marqueurs/64 illustrations ; 24 fenêtres/12 864 rAF relus. Équilibré +0,7–1,9 % Torche/+0,2–1,7 % Jet face aux références, machine partagée. Nettoyage QA des queries corrigé via attente native existante, refus R2 conservé ; runtime ace9/6334 inchangé. Grain/look mitigé, NO-GO de promotion ; échantillonnage le long du rayon à isoler, native/exports/physique et Windows ouverts. Voir `docs/MOUVEMENT_ET_COUT_ALIGNEMENT_VIE_R2_2026_10_14.md` ;

- 14 octobre — alignement optique sur le déplacement du dye : Torche/Jet Safe/Équilibré à 3/6 s, 96 PNG/48 A/A/16 retours, 56 paires de champs et 768 réponses CPU/GPU d’interpolation relus ; 256 volumes identiques entre variantes. Look mitigé, Torche changée/grain Safe persistant, aucune promotion. Lecteur corrigé après faute de variable, collecte GPU conservée ; runtime ace9/6334 inchangé. Mouvement/coût dans hôte QA à examiner ; UI native, exports/SDK, physique et Windows ouverts. Voir `docs/ALIGNEMENT_ECHANTILLONNAGE_VIE_R2_2026_10_14.md` ;

- 14 octobre — échantillonnage spatial : Jet MC Safe 3 s, bypass du déplacement de rendu, 12 PNG/six A/A/deux retours, 32 réponses optiques identiques/32 retours de samplers et sept paires de champs relus ; langues fines perdues et grain persistant, NO-GO de promotion. Runtime ace9/6334 conservé ; alignement du sampler de vie à isoler, autres scènes/profils/mouvement/coût/native/physique et Windows ouverts. Voir `docs/DIAGNOSTIC_ECHANTILLONNAGE_SPATIAL_R2_2026_10_14.md` ;

- 14 octobre — grille d’émission optique temporaire : Jet MC Safe 3 s, 224 centres actifs/192 fallbacks, 12 PNG/six A/A et sept paires de champs relus ; film/HDR/rollback dans l’enveloppe. Callback If TSL reproduit puis corrigé hors runtime. Détail perdu/grain persistant, NO-GO de promotion ; ace9/6334 inchangé. Accord spatial des échantillonnages à isoler ; autres scènes/profils/coût/native/physique et Windows ouverts. Voir `docs/PILOTE_GRILLE_EMISSION_OPTIQUE_2026_10_14.md` ;

- 14 octobre — transport natif Torche/Jet Safe/Équilibré : 16 cycles/96 PNG/48 A/A, 84 fenêtres/47 935 rAF et 42 Safe conformes relus ; Équilibré MC + vie +30–40 % Torche/+21–23 % Jet, machine partagée. Lissage MC classique : 112 PNG/56 A/A/28 paires de champs, huit fallbacks optiques exacts ; détail perdu, aucune promotion. Harness corrigé après référence de contrôles réutilisée, runtime ace9/6334 inchangé ; reconstruction optique à isoler, physique/Windows ouverts. Voir `docs/TRANSPORT_DYE_NATIF_COMPLET_2026_10_14.md` et `docs/LISSAGE_EMISSION_MC_ET_FALLBACK_2026_10_14.md` ;

- 14 octobre — transport des scènes : Torche/Jet Safe/Équilibré à 3/6 s, 144 PNG/72 A/A/280 paires de champs et huit replays froids exacts ; pilote natif Jet Safe, quatre cycles/24 PNG/12 A/A, 21 fenêtres/12 584 rAF Safe conformes, vidéo originale indexée. Grain/bandes et panache changé, aucune promotion ; runtime ace9/6334 inchangé. Autres campagnes natives, options/look/physique et Windows ouverts. Voir `docs/TRANSPORT_DYE_SCENES_ET_PILOTE_NATIF_2026_10_14.md` ;

- 14 octobre — pilote transport dye Jet Safe à trois secondes : cinq replays/18 PNG/neuf A/A, 35 paires de hashes de sept champs et un replay froid exact relus ; MacCormack change fortement densité/chaleur/panache, sans promotion. Runtime ace9/6334 inchangé ; Torche/Équilibré, mouvement/coût, native/options et Windows ouverts. Voir `docs/PILOTE_TRANSPORT_DYE_JET_2026_10_14.md` et `docs/BILAN_RECHERCHE_ET_ROADMAP_2026_10_14.md` ;

- 13 octobre — scalaires : 48 cas/384 payloads Float32/14 paires restaurées, 192 échantillons filtre/stockage ; vie R32F/dye RGBA16F. Modèle observé dans les bornes, six refus RNE conservés ; diffusion en fixture, cause du look ouverte. ace9/6334 inchangé ; voir `docs/DIAGNOSTIC_TRANSPORT_SCALAIRES_R3A_2026_10_13.md`. Prochaine expérience : chemins dye existants Torche/Jet F1 on/off ; R3b/physique/Windows gardent leurs gates.

- 13 octobre — socle courant ace9/6334 : 80 fenêtres/97 JSON/89871 rAF, 40 Safe conformes ; exports 35 couples/315 fichiers/1 440 PNG et SDK partagé/compilé 35+35 consommateurs relus. Défaut uniquement, machine partagée ; look, options complètes et Windows ouverts. Voir `docs/BASELINE_DEFAUT_COURANT_R0B_2026_10_13.md`, `docs/EXPORTS_DEFAUT_COURANT_R5_2026_10_13.md`, `docs/INTEGRATION_DEFAUT_COURANT_R5C_2026_10_13.md`.

- 13 octobre — palette et amplitude séparées : prototypes retirés, ace9/6334 restauré ; palette 240 PNG/120 A/A/40 retours/432 cas GPU, radiance 24 PNG/12 A/A/quatre retours/332 cas GPU. Teinte améliorée, détail refusé ; prochaine action, R0b natif courant puis exports/SDK. Voir `docs/COORDONNEE_PALETTE_FLAMME_R2_2026_10_13.md` et `docs/RADIANCE_REFERENCE_DUREE_VIE_R2_2026_10_13.md`. Look/mouvement/coût des candidats et Windows ouverts.

- 13 octobre — luminance de la rampe : normalisation de la rampe seule/puis refroidissement : deux pilotes Jet Safe à 3 s, 80 PNG/40 A/A/seize retours exacts, quatorze paires de hashes de sept champs et 28 sorties numériques GPU relus. Look NO-GO dans cette portée ; prototype retiré, runtime ace9/6334 restauré exactement. Émission température/durée de vie à isoler ensuite ; coût/mouvement, matrices générales et Windows ouverts. Voir `docs/NORMALISATION_LUMINANCE_RAMPE_R2_2026_10_13.md` ;
- 13 octobre — palette et réponse natives : ace9/6334 inchangé ; palettes Torche/Jet Safe/Équilibré et témoin fumée : 378 PNG/189 A/A/27 retours exacts ; pilote lampe Jet Safe : 26 PNG/13 A/A/trois retours exacts. Dix planches relues, look NO-GO ; normalisation de luminance de la rampe à isoler ensuite. Aucun preset ni défaut changé ; coût/mouvement, matrices générales et Windows ouverts. Voir `docs/PALETTE_ET_REPONSE_NATIVE_R2_2026_10_13.md` ;
- 13 octobre — absorption compensée native : ace9/6334 inchangé ; 260 PNG/130 A/A et vingt retours exacts relus. Absorption isolée à émission compensée ; Fumée froide à chaleur positive distincte du témoin zéro. 30 fenêtres/12 679 rAF ; Équilibré compensé +10,6 à 11,3 % à 128 pas, machine partagée. Look NO-GO, défaut et matrices générales/Windows ouverts. Voir `docs/ABSORPTION_COMPENSEE_NATIVE_R2_2026_10_13.md` ;
- 13 octobre — Budget du jet : ace9/6334 inchangé, 168 PNG/84 A/A et douze retours exacts ; 30 fenêtres/13 766 rAF relus. 128 pas atténue le grain Safe ; Équilibré +20,8 à 23,7 % d’intervalles moyens sous charge partagée. Défaut conservé, look/mouvement/options complètes, matrices générales et Windows ouverts. Voir `docs/BUDGET_RAYMARCH_JET_R2_2026_10_13.md` ;
- 13 octobre — barre stable et mouvement des options : build courant ace9/6334 ; delta runtime CSS seulement, 32 états natifs/quatre largeurs/deux profils et 12 cycles/quatre vidéos/72 PNG/36 A/A relus ; vidéos indexées sans accélération, look non approuvé, coût/matrices courants et Windows ouverts ; preuves eb36/1597 historiques ; voir `docs/MOUVEMENT_OPTIONS_ET_BARRE_STABLE_R1_R0A_2026_10_13.md` ;
- 13 octobre — coût à viewport complet : eb36/1597 inchangé, 60 fenêtres/35 327 rAF relus ; 30 Safe conformes, Équilibré durée de vie +8,5 à 11,0 % d’intervalles moyens ; machine partagée, aucun coût causal isolé ni promotion ; voir `docs/COUT_PLEIN_VIEWPORT_R0B_R1_R2_2026_10_13.md` ;
- 13 octobre — build historique eb36/1597 : refresh de capture distinct des changements physiques ; cinq profils GPU, 280 paires de textures/100 paires du film exactes et quatre parcours natifs/44 PNG/16 A/A relus. Restauration froide Safe à métrique identique PASS ; coût plein viewport, look, matrices du défaut et Windows ouverts ; voir `docs/PRESERVATION_ETAT_CAPTURES_LOOK_R0A_2026_10_13.md`.
- 13 octobre — build historique 5213/602d : éclairage de source/geste conservé en pause ; Torche/Jet Safe/Équilibré, 304 PNG/152 A/A exactes et 24 fenêtres/11 507 rAF relus. Look non approuvé, coût avec profiler ouvert seulement ; plein viewport, baseline/exports/SDK courants et Windows ouverts ; voir `docs/CALIBRATION_VIE_FLAMME_ET_PAUSE_R1_2026_10_13.md`.
- 13 octobre — build historique 8756/5d71 : caméra gelée pendant les comparaisons Look ; Torche/Jet Safe/Équilibré, 224 PNG/100 A/A exactes et quatre vidéos QA relus PASS. Look, option active en mouvement, coût, baseline/exports/SDK courants et Windows ouverts ; bf4c/fe60 historique ; voir `docs/GEL_CAMERA_ET_CYCLE_VISUEL_R1_2026_10_13.md`.

- R5c bf4c/fe60 du 13 octobre : 35 paires natives archivées, 245 paires de hashes GPU/175 PNG et 35 consommateurs compilés/70 téléchargements/140 PNG relus PASS, défaut uniquement. Cycle visuel Torche/Jet, options actives, cache et Windows ouverts ; voir `docs/INTEGRATION_DEFAUT_LISSAGE_R5C_2026_10_13.md`.

- R5 exports du défaut bf4c/fe60 : sept recettes × cinq profils, 35 nouvelles réceptions/315 téléchargements/1 440 PNG relus PASS ; scène 9, configuration 1, bundle 2, lissage off. SDK courant, options actives, cache natif, look et Windows ouverts ; voir `docs/EXPORTS_DEFAUT_LISSAGE_R5_2026_10_12.md`.

- R0b du défaut bf4c/fe60 du 12 octobre : 80 fenêtres/97 JSON/93835 rAF relus PASS ; 40 Safe conformes, Équilibré sans SLA. Lissage off, exports du défaut depuis qualifiés ; autres options/profils, SDK courant, cycle visuel complet et Windows ouverts ; voir `docs/BASELINE_DEFAUT_LISSAGE_R0B_2026_10_12.md`.

- R2 qualification native du lissage du 12 octobre : build bf4c/fe60, option `world-emission-linear-half-hdr-fallback-v1` off par défaut ; sept recettes Safe/Équilibré, 168 PNG/84 A/A, rollback et restauration/reprise PASS. Admission de capture sur métadonnées moteur fraîches, attente bornée 8 s ; 24 fenêtres/11 176 rAF de coût natif relus, sans promotion ; baseline et exports du défaut depuis qualifiés ; SDK du défaut depuis qualifié ; options complètes/cycle visuel complet et Windows ouverts. Scène/autosave 9, bundle 2/configuration 1 ; voir `docs/QUALIFICATION_NATIVE_LISSAGE_EMISSION_R2_2026_10_12.md`. Les preuves 55e5/cea6 et c9f0/4465 restent historiques.

- version active : `0.6.6-alpha.3` ;
- R2 grille d’émission du jet du 12 octobre : 288 comparaisons GPU/half, 324 PNG figés, 250 de mouvement et 1 200 frames de coût relus PASS ; linéaire candidate à une option opt-in, grain Safe atténué avec surcoût, HDR/lifecycle général/sauvegarde/native ouverts ; c9f0/4465 et défaut inchangés ; voir `docs/PRECLASSIFICATION_EMISSION_JET_R2_2026_10_12.md` ;
- R2 densité du jet du 12 octobre : quatre variantes à champs figés, 324 PNG/48 A/A/48 identités/12 rollbacks et 1 200 frames de coût relus PASS ; grain persistant et perte de luminosité sans déplacement, NO-GO de promotion ; c9f0/4465 inchangé, détail/cache natif/coût/Windows ouverts ; voir `docs/DENSITE_ET_DEPLACEMENT_JET_R2_2026_10_12.md` ;
- R2 température du jet du 12 octobre : fixture huit échantillons filtrés, 592 comparaisons CPU/GPU, 216 PNG/36 A/A/12 rollbacks et 960 frames de coût relus PASS ; gain visuel faible, coût dispersé, NO-GO de promotion ; c9f0/4465 inchangé, détail/cache natif/coût/Windows ouverts ; voir `docs/RECONSTRUCTION_TEMPERATURE_JET_R2_2026_10_12.md` ;
- R5c alpha du 12 octobre : sept recettes/cinq profils, 35 paires natives dans un hôte partagé, 245 paires de hashes GPU/175 PNG et 35 consommateurs compilés/70 téléchargements/140 PNG relus PASS ; c9f0/4465 inchangé, cache natif/détail/coût/Windows ouverts ; voir `docs/INTEGRATION_ALPHA_7_RECETTES_R5C_2026_10_12.md` ;
- bilan comparatif et roadmap du 12 octobre : `docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md` ; intégration Three.js historique c9f0/4465 qualifiée ; SDK bf4c/fe60 du défaut depuis qualifié ; prochaine intention, lot visuel Torche/Jet ; gate Windows et mandat R0–R7 inchangés ;
- R5 alpha du 12 octobre : sept recettes × cinq profils natifs, 35 couples/315 téléchargements/1 440 PNG relus PASS ; trois reçus Safe du même build réutilisés ; runtime c9f0/4465 inchangé, cache natif/SDK/look/coût/Windows ouverts ; voir `docs/EXPORTS_ALPHA_NATIFS_5_PROFILS_R5_2026_10_12.md` ;
- R0b alpha du 12 octobre : défaut courant c9f0/4465, 80 fenêtres/97 JSON/94260 rAF relus, 40 Safe PASS et Équilibré sans SLA ; exports sept recettes/cinq profils qualifiés séparément, options/coût/Windows ouverts ; voir `docs/BASELINE_ALPHA_ROADMAP_2026_10_12.md` ;
- R2/R5 alpha du 12 octobre : build courant c9f0/4465, couverture des décors et fumée en exports ; 24 PNG/35 cas cache de développement/trois scènes natives Safe PASS, lifecycle possédé 0 vivant ; R0b courant et exports sept recettes/cinq profils depuis qualifiés ; fonctions runtime complètes/cache natif/look/coût/Windows ouverts ; voir `docs/COUVERTURE_ALPHA_EXPORTS_R2_R5_2026_10_12.md` ;
- R2d/R5 du 12 octobre : cache activé uniquement dans 35 cas de développement issus de fichiers natifs, exports/restauration/continuation PASS ; 140 images et 210 buffers relus, 4 410 hashes exacts ; runtime db3b/a188 inchangé, défaut off et coût NO-GO, cache natif/réimport GPU, matte/look et Windows ouverts ; voir `docs/EXPORTS_CACHE_ECLAIRAGE_R2D_R5_2026_10_12.md` ;
- R5c scènes guidées du 12 octobre : quinze paires natives/cinq profils dans un hôte partagé, replays de 3 s, 105 paires de hashes GPU niveau 0 et 75 PNG relus PASS ; trois consommateurs compilés Safe, lifecycle/annulations/assets PASS ; runtime db3b/a188 inchangé, payloads GPU bruts non conservés, cache/matte/look/coût/Windows ouverts ; voir `docs/INTEGRATION_SCENES_GUIDEES_R5C_2026_10_12.md` ;
- R5 scènes guidées du 12 octobre : Nappe/Bois/Pièce × cinq profils par défaut, 15 parcours/135 téléchargements/960 PNG sur 32 s reçus et relus PASS, assets SHA-256 et stills exacts ; R1 dirty post-capture conservé, readiness v2 bornée sans correction runtime ; db3b/a188 inchangé, matte alpha de luminosité/cache/intégration guidée/Windows ouverts ; voir `docs/EXPORTS_SCENES_GUIDEES_R5_2026_10_12.md` ;
- R5c éclairage hôte du 12 octobre : exemple avec spot blanc/routage layer 10 seulement durant renderEffect, masque restauré même en exception ; 20 cas/440 PNG/60 paires de champs niveau 0, deux consommateurs compilés et exception/réimport PASS ; runtime principal db3b/a188 inchangé, exemple compilé 1c8759f6… ; coût/scènes/cache/Windows ouverts ; voir `docs/ECLAIRAGE_HOTE_INTEGRATION_R5C_2026_10_12.md` ;
- R5 exports natifs du 12 octobre : db3b/a188 inchangé, quatre sources × cinq profils par défaut, 20 parcours/180 téléchargements/480 PNG reçus et relus PASS ; R1 timeout UI conservé, trois probes et R2 complet PASS, cause inconnue ; portée exports seulement, autres scènes/options/cache/Windows ouverts ; voir `docs/EXPORTS_NATIFS_5_PROFILS_R5_2026_10_12.md` ;
- R5 du 12 octobre : db3b/a188 inchangé, quatre sources × cinq profils GPU, 20 checkpoints + quatre longues et 20+2 intégrations PASS ; Jet/Fumée natifs Safe, 18 téléchargements/48 PNG, lecteurs HTML/Blender et deux consommateurs compilés PASS ; couverture native restante, caches opt-in, qualité visuelle et Windows ouverts ; voir `docs/EXPORTS_INTEGRATION_R5_2026_10_12.md` ;
- R0b du 12 octobre : db3b/a188, 80 fenêtres/97 JSON, 93 611 intervalles rAF relus ; 40 Safe PASS, p95 agrégé 18,2–18,4 ms ; Équilibré mesuré sans SLA ; coût ancré R2d 4 840 frames/40 fenêtres, dispersion/NO-GO, prototype off ; voir `docs/BASELINE_ROADMAP_2026_10_12.md` et `docs/COUT_JET_ANCRE_ECLAIRAGE_R2D_2026_10_12.md` ;
- build historique du 12 octobre : `db3b82f32f6de02c…`, sources `a188e48c703b41c6…` ; compilé/provenance et R0b natif défaut 80 fenêtres/97 JSON PASS, autres profils natifs/options/exports restants/Windows ouverts ;
- 12 octobre — volume sans lampe : correction transmittance sur sources a188, rouge/vert/rollback du matériau réel, 320 PNG/160 A/A relus et 45 réponses du cache exactes ; seuls le wrapper de contexte vide et le rollback interne changent, legacy/lampe présente inchangés dans les fixtures ; R0b 64a3/6d4b historique, défaut db3b/a188 recertifié, native/exports/coût R2d et Windows ouverts ; voir `docs/VOLUME_SANS_LAMPE_R2_2026_10_12.md` ;
- R2d jet ancré du 11 octobre : sources 6d4b inchangées, 176 PNG / 88 A/A et 45 réponses GPU relus ; champs/rollback/palette/coupure chaude/reset PASS ; RGB fumée nul, artefact Safe sans lampe analytique éliminé par clé visible zéro ; surface delta max deux codes 8 bits, pas de promotion ; native/coût courant/exports/autres profils ouverts ; voir `docs/JET_ANCRE_ECLAIRAGE_R2D_2026_10_11.md` ;
- R0b du 11 octobre : matrice native 8×2/80 fenêtres et 97 JSON relus PASS sur 64a3/6d4b ; Safe agrégé p95 18,2–18,3 ms, 40 fenêtres Safe sous seuils ; Équilibré sans SLA, turbulence/huit émetteurs ralentis ; défaut uniquement, cinq profils/options et Windows ouverts ; voir `docs/BASELINE_ROADMAP_2026_10_11.md` ;
- build historique du 11 octobre : `64a3659359eb8bee…`, sources `6d4b5b84b5b8d0de…` ; Filtre léger manuel, pas/résolution demandés conservés et défaut inchangé ; 40 A/A du filtre + 20 du parcours complet natifs PASS, 80 PNG reçus, sauvegarde/restauration explicite et reprise depuis temps enregistré PASS ; coût complet 360 frames, surcoût Safe ; aucune modification shader/simulation/format ; R0b natif défaut PASS, R2 restant, cinq profils et Windows ouverts ; voir `docs/FILTRE_LEGER_R2_2026_10_11.md` ;
- étude du grain du jet du 11 octobre : 252 PNG à champs figés, 48 A/A exactes et 720 frames de coût Safe/Équilibré PASS ; décalages centrés/médian NO-GO visuel, défaut inchangé sur cab8/2b21 ; grain/détail, matrice finale et Windows ouverts ; voir `docs/ETUDE_GRAIN_JET_R2_2026_10_11.md` ;
- build historique du 11 octobre : `cab8f4c648bcbd935…`, sources `2b21ec254d6d9770…` ; captures Look sur frames Three distinctes, 180 A/A et cinq A/B, restitution et reprise natives PASS ; simulation/formats inchangés ; grain/détail du jet, matrice finale et Windows ouverts ; voir `docs/CAPTURE_LOOK_FRAMES_R0A_2026_10_11.md` ;
- build historique du 11 octobre : `1c91f6b016378465…`, sources `903d74670ac79f43…` ; prises A/B en pause avec documents 8, paramètres/temps/caméra, rapport 1 et ZIP deux PNG ; native jet Safe/vortex Équilibré, erreurs/annulation/focus et reçu exact PASS ; texte du rapport borné, 20 refus CPU, Look A/A après canvas stable PASS et écart sans stabilisation au suivi ; aucune ressource GPU/per-frame ajoutée, images de session sans modèles/champs ; détail, matrice finale et Windows ouverts ; voir `docs/COMPARAISON_PRISES_R5A_2026_10_11.md` ;
- build de prévisualisation du 11 octobre : `e9f8376161cb308c…`, sources `41b8d872f9a4cedb…` ; panneau Bibliothèque replié au lancement des recettes, réouverture/focus clavier et restart à zéro ; cinq parcours natifs / dix PNG PASS ; formats 8/1/2 inchangés, anciennes preuves calibration/exports conservées sur d2df/1a4d ; comparateur de prises, détail, matrice finale et Windows ouverts ; voir `docs/SOURCES_DIRECTIONNELLES_R5A_2026_10_11.md` ;
- build de calibration du 11 octobre : `d2dfc1b09f3bb59c…`, sources `1a4d4e9c59d8f9ad…` ; calibration de présentation du jet et de la fumée, lampe froide désactivée, caméra horizontale dans la salle ; douze états / 168 PNG Safe-Équilibré, trois champs niveau 0 identiques à b141, quatre recettes natives et deux séquences PNG reçues PASS ; coût dispersé, bibliothèque pouvant masquer la source, comparaison de prises, détail, matrice finale et Windows ouverts ; voir `docs/CALIBRATION_SOURCES_VISUELLES_R1_2026_10_11.md` ;
- build précédent du 11 octobre : `de3f1f4cc9ae3a69…`, sources `b1412b51933da423…` ; provenance froide de source v1 dans les sidecars, document 8/bundle 2 inchangés ; quatre recettes × cinq profils pour le checkpoint et continuation douze sous-pas PASS, quatre séquences longues Safe et native jet/fumée + lecture Blender PASS ; forces et exports par défaut rejoués PASS ; comparaison visuelle, checkpoint portable, qualification native cinq profils, performance finale et Windows ouverts ; voir `docs/PROVENANCE_SOURCES_BAKE_R5B_2026_10_11.md` ;
- R5c sources du 11 octobre : quatre recettes × cinq profils dans un hôte renderer/device partagés, 300 pas et réimport à champs froids PASS sur sources `b1412b51933da423…` ; deux paires natives jet/fumée reçues et relues par l’exemple compilé PASS ; sept observations de champs niveau 0, 44 PNG, 22 bundles, annulations/lifecycle ; validation visuelle, matrice finale et Windows ouverts ; voir `docs/INTEGRATION_SOURCES_R5C_2026_10_11.md` ;
- build de la première tranche de sources du 11 octobre : `9faf459a6854feac…`, sources `dcda386b327b24f3…` ; sources directionnelles/balayage, quatre recettes, writer/autosave 8 et lecteurs 1–7 ; onze cas GPU, quatre mélanges, huit replays Safe/Équilibré et parcours natif PASS ; forces et séquences PNG par défaut rejouées en natif PASS ; comparaison visuelle, cinq profils, checkpoint/séquence longue propres aux sources animées, matrice finale et Windows ouverts ; voir `docs/SOURCES_DIRECTIONNELLES_R5A_2026_10_11.md` ;
- RV1–RV7 livrés ; V3 Safe 5× historique sur `a98b50ef46c4e184…` ; matrice 8×2 complète du 10 octobre, 80 fenêtres exact-rAF PASS sur build `206829bca056d260…`, sources `7769753d8430233f…` (Safe p95 18,2–18,4 ms ; Balanced mesuré sans SLA) ; preuve attachée à ce build, à rejouer après changements runtime ; voir `docs/BASELINE_ROADMAP_2026_10_10.md` et `docs/HANDOFF_GROK.md` ;
- build historique du 10 octobre : `ba937ca40bbfdd04…`, sources `0ada19f8df9288e9…` ; prototype de lampes R2d GPU numérique/rollback/lifecycle PASS, coût NO-GO, défaut désactivé ; jet, qualification visuelle/native/exports du cache et matrice finale ouverts ; séquence PNG et import Blender restent qualifiés sur le build historique `495c661719ed7655…` ; fusion flamme toujours opt-in et défaut false ; Windows/NVIDIA non exécuté ; voir `docs/PROTOTYPE_ECLAIRAGE_R2D_2026_10_10.md`, `docs/SEQUENCES_PNG_R5B_2026_10_10.md` et `docs/FUSION_SORTIES_FLAMME_2026_10_10.md` ;
- R5b checkpoint intramoteur du 10 octobre : cinq scènes × cinq profils GPU, champs/pixels exacts et continuation douze pas PASS ; preuve GPU sur les sources historiques `d17970ecf0a97a05…` ; formulaire natif Safe/par défaut, 24 PNG reçus et annulations PASS sur les builds attestés ; checkpoint portable, matrice finale et Windows restent ouverts ; voir `docs/BAKE_CHECKPOINT_R5B_2026_10_10.md` ;
- R5c du 10 octobre : configuration JSON v1 + bundle v2 et exemple Three.js à renderer/device partagés ; cinq scènes × cinq profils, réimport à champs froids, annulations/lifecycle et exemple compilé PASS ; deux réceptions natives PASS, premier écart de temps natif non reproduit à suivre ; aucune matrice finale ni preuve Windows ; voir `docs/CONFIGURATION_INTEGRATION_R5C_2026_10_10.md` ;
- R3a du 10 octobre : diagnostic GPU Torche/Jet Safe/Équilibré PASS, 212 champs / 92 PNG reçus ; confinement 0,25 NO-GO de gain, coût mixte, défaut 0 ; R3b reste conditionnel ; voir `docs/DIAGNOSTIC_MOUVEMENT_R3A_2026_10_10.md` ;
- R4a du 10 octobre : collecte amortie dans le dye, deux replays locaux de couverture/parité PASS ; gains localisés mais surcoût plein 15–20 %, NO-GO de promotion, défaut false/dense ; native Safe/par défaut exports et restauration PASS sur le build courant ; R4b non ouvert, matrice finale et Windows restent ouverts ; voir `docs/COLLECTE_AMORTIE_R4A_2026_10_10.md` ;
- Première tranche R5a du 11 octobre (preuve historique avant sources directionnelles) : Vent/Vortex/Impulsion éditables, huit forces maximum, calendrier simulé fixe ; writer/autosave 7, lecteurs 1–6 et bundle 2 ; contrats CPU, douze cas shader et six replays Torche Safe/Équilibré PASS sur sources `a0ef607744131b6a…` ; vignettes réellement recapturées ; parcours natif PASS, recettes/source animées, matrice finale et Windows ouverts ; voir `docs/FORCES_R5A_2026_10_11.md` ;
- backend par défaut : `Volume3D` alpha ;
- backend conservé : `Planar2D` v0.3 ;
- source machine-readable : `project-status.json` ;
- roadmap active : `docs/ROADMAP_ACTIVE.md` ;
- décision du 25 septembre 2026 : conserver les modes 2D et 3D ensemble, dans ce dépôt et avec leurs modules partagés ; ne pas reprendre les extractions abandonnées sous `artifacts/split-2026-09-25/Flame-Lab-*` ;
- évolution liquide 2D : `docs/ROADMAP_FLAME_LAB_2D_2026_09_25.md`, avec oracles CPU dans `scripts/liquids/reference/` ; les preuves CPU ne certifient pas le runtime GPU ;
- prochaine gate : `0.6.6-browser-scripted-rigid-motion-campaign-validation`, exécution réelle du warp rigide, de la vitesse de paroi et des conditions relatives sur Windows 11/Chrome/Edge/NVIDIA.

Les anciens documents de handoff sont archivés dans `archive/handoff-v2/` et ne sont plus normatifs.

## Ordre de lecture

1. `README.md`
2. `project-status.json`
3. `docs/MILESTONE_0_6_ALPHA.md`
4. `docs/RIGID_MOVING_SOLIDS.md`
5. `docs/SHARED_FACE_APERTURE_FIELDS.md`
6. `docs/GEOMETRIC_CONTOUR_SOLVER_APERTURES.md`
7. `docs/GEOMETRIC_CELL_VOLUME_FRACTIONS.md`
8. `docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md`
9. `docs/SMALL_CELL_GPU_RHS_REDISTRIBUTION.md`
10. `docs/SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md`
11. `docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md`
12. `docs/SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md`
13. `docs/APERTURE_CALIBRATION_AND_CPU_ORACLE.md`
14. `docs/FACE_APERTURE_PRESSURE_PROJECTION.md`
15. `docs/FACE_TRIANGLE_CLIPPING_REFERENCE.md`
16. `docs/SOLID_VOXELIZATION_AND_COLLISIONS.md`
17. `docs/VOLUME3D_RUNTIME.md`
18. `docs/SCENE_SERIALIZATION_AND_PROFILE_MIGRATION.md`
19. `docs/SCENE_BUNDLE_FORMAT.md`
20. `docs/CONSERVATIVE_FIELD_MIGRATION.md`
21. `docs/SCENE_HISTORY_AND_ASSET_GC.md`
22. `docs/MULTI_EMITTER_TIMELINE.md`
23. `docs/VOLUME_DOMAIN_AND_METRICS.md`
24. `docs/ROADMAP_ACTIVE.md`
25. `docs/VALIDATION_0_6_ALPHA.md`
26. `THIRD_PARTY_NOTICES.md`

## Invariants

- npm et TypeScript strict ;
- un seul `GPUDevice` par backend actif ;
- aucune ressource de simulation dans React state ;
- aucun readback GPU → CPU par frame ; les snapshots, validations et sweeps sont explicitement déclenchés par l’utilisateur ;
- la validation collision reste explicitement déclenchée par l’utilisateur ; aucune lecture volumique ne doit être ajoutée à la boucle par frame ;
- les flux normaux sont des estimations de l’interface voxelisée et ne doivent jamais être décrits comme des flux cut-cell conservatifs ;
- le mode `geometric-contour` peut alimenter le solveur, mais reste une quadrature huit scanlines et non un clipping polygonal exact ;
- le mode demandé et le mode actif d’aperture doivent rester distincts ; un contour non fiable déclenche un fallback SDF explicite ;
- la référence géométrique indépendante compare la SDF et le champ actif quantifié, sans s’exécuter par frame ;
- les presets Précis/Équilibré/Robuste restent provisoires avant baseline GPU ;
- le clamp reste le mode par défaut ; `redistribute-rhs` (one-ring) et `redistribute-rhs-ownership` (CSR gather) sont opt-in, expérimentaux et réversibles ; le CSR ownership se rebuild uniquement à la révision collision, avec fallback clamp ;
- le miroir CPU du gather GPU doit conserver la parité scatter/gather et la somme globale du RHS pré-normalisé ;
- le diagnostic runtime du RHS doit comparer clamp et redistribution depuis la même `velocityB` pré-projection, sauvegarder/restaurer `pressureA` et détruire son scratch dans un `finally` ;
- les cinq readbacks du diagnostic sont autorisés uniquement sur action utilisateur et ne doivent jamais migrer dans la boucle par frame ;
- le diagnostic de convergence doit calculer une seule divergence, restaurer le même `pressureA` avant chaque budget, retirer la jauge additive pour les comparaisons et restaurer l’état final dans un `finally` ;
- les readbacks du sweep Jacobi sont autorisés uniquement sur action utilisateur ; la recommandation est heuristique et spécifique à l’état capturé ;
- le miroir CPU du diagnostic doit utiliser le RHS brut relu et quantifié en `RGBA16F`, pas une valeur TSL supposée ;
- l’oracle Weighted State Redistribution reste CPU, déclenché par l’utilisateur et distinct du gather GPU à un anneau ;
- toute extension GPU future doit préserver les invariants annoncés, documenter les dispatches et conserver un rollback vers le clamp ;
- la recommandation de calibration reste heuristique, spécifique à une fixture/profil/GPU et doit être marquée obsolète après changement structurel ;
- l’oracle CPU de pression ne doit pas être présenté comme une validation de compilation TSL ou de convergence GPU ;
- la référence polygonale indépendante reste un oracle déclenché par l’utilisateur ; elle ne doit pas être confondue avec la quadrature contour active ;
- lifecycle explicite, y compris pendant une initialisation asynchrone annulée ;
- huit émetteurs maximum, un volume et un accumulateur partagés ;
- une seule résolution atomique d’émission par sous-pas ;
- la timeline avance avec le temps simulé fixe ;
- documents de scène et bundles versionnés, validés avant allocation GPU ;
- les exports `.flame-scene` utilisent le bundle v2 et un SHA-256 par chunk ; le lecteur v1 reste accepté ;
- les checksums, offsets, tailles, champs et références d’assets sont validés avant la première mutation du store ;
- un import ou restore asynchrone ancien ne doit jamais écraser une opération plus récente ;
- `reset`, `stretch` et `conservative` sont trois politiques distinctes ;
- `stretch` reste un nearest-neighbour non conservatif ;
- `conservative` ne conserve que la masse intégrée globale de densité de fumée, pas la quantité de mouvement, l’énergie ni les moments locaux ;
- undo/redo porte sur le document logique et réinitialise les champs GPU ;
- une purge d’assets est toujours précédée d’une analyse et protège scène active, autosave, branches undo/redo et références explicites ;
- la confirmation de purge réanalyse les références et intersecte les orphelins courants avec la liste attendue ;
- duplication d’émetteur ne duplique pas les fichiers d’assets ; renommage conserve un nom non vide ;
- les collisions utilisent trois textures `RGBA8` distinctes de la grille fluide : occupation/SDF/fraction, normales/validité et apertures +X/+Y/+Z/fraction fluide ;
- sa construction est une opération CPU bornée, annulable et exécutée dans un Worker lorsque disponible ;
- un champ marqué `dirty`, `building` ou `error` ne doit jamais rester actif dans le solveur ;
- toute transformation, sélection de modèle, modification du domaine ou réglage structurel pertinent invalide le champ solide ;
- les collisions restent statiques par défaut ; le mode `selected-rigid` autorise un seul émetteur sélectionné à translater ou tourner par warp du champ de référence, tandis qu’un changement d’échelle déclenche une reconstruction ;
- la source collision peut être `all`, `combustible` ou `selected-emitter` ;
- l’extraction géométrique doit rester coopérative, annulable et déterministe ;
- la fermeture morphologique et le filtre de composantes doivent rester optionnels et documenter leurs effets ;
- le cache collision est SHA-256, LRU, session-local et doit retourner des copies immuables ;
- le risque de fuite est heuristique et ne doit jamais être présenté comme une preuve topologique ;
- la distance signée est euclidienne et anisotrope relativement aux sites frontière voxelisés, mais reste approximative vis-à-vis des triangles ;
- la fraction solide alpha reste heuristique en modes SDF/contour ; en mode `geometric-cutcell`, le canal alpha est géométrique mais reste expérimental et non conservatif au sens production ;
- `geometric-cutcell` exige une surface fermée, orientée et manifold et doit repasser à SDF lorsque les contrôles de cohérence échouent ;
- le push-out SDF et la correction normale-aware doivent conserver un fallback sûr lorsque la normale est invalide ;
- les conditions solides sont discrètes et approximatives, sans cut-cells ni vitesse de paroi mobile ;
- Planar2D reste disponible ;
- TSL reste la référence Volume3D jusqu’à la baseline runtime ;
- le port Slang 3D ne commence qu’après parité et diagnostics ;
- provenance tierce et notices mises à jour avec toute adaptation ;
- « arrêt d’émission » ne doit jamais être présenté comme « extinction physique ».

## Procédure de modification

1. exécuter `npm run validate:project` avant et après la modification ;
2. limiter chaque changement à une intention technique ;
3. conserver un rollback clair pour les modifications GPU ;
4. mettre à jour les schemas et migrations lors de toute modification sérialisée ;
5. ajouter un test de corruption à toute évolution du bundle ;
6. ajouter un test de masse à toute évolution du remapping conservatif ;
7. ajouter un cas géométrique et une borne de coût à toute évolution de la voxelisation ;
8. protéger les références d’assets de toute nouvelle branche historique ou cache persistant ;
9. documenter les tests réellement exécutés et ceux non exécutés ;
10. ne pas inventer de résultat de build, navigateur, performance ou validation physique ;
11. régénérer `MANIFEST.sha256` avant un paquet livrable.

## Conditions d’arrêt

Rapporter le blocage plutôt que contourner silencieusement en cas de :

- API absente de la version Three.js pinée ;
- erreur shader ou pipeline non reproductible ;
- perte de device ou fuite GPU reproductible ;
- bundle non versionné, checksum ambigu ou migration non déterministe ;
- purge pouvant supprimer un asset encore référencé ;
- correction de masse qui produit des valeurs non finies ou négatives ;
- voxelisation dépassant les limites de triangles, de voxels ou de tests candidats ;
- champ solide obsolète impossible à désactiver avant reconstruction ;
- changement de licence ou provenance incertaine ;
- besoin de mélanger baseline navigateur, collisions mobiles, chimie et port Slang 3D dans une seule tranche.

## Tranche active 0.6.6-alpha.3 — obstacle rigide sélectionné

Le mode mobile actif est limité à `collisionMotionMode = selected-rigid` et `collisionSourceMode = selected-emitter`.

Invariants supplémentaires :

- conserver `reference-field-rigid-warp-moving-wall-v1` et `warped-sdf-face-fraction-v1` comme identifiants versionnés ;
- ne jamais revoxeliser à chaque frame ;
- ne jamais lire le volume à chaque frame ;
- appliquer la condition de frontière relativement à `u_wall = v + omega × (x-c)` ;
- refuser ou reconstruire après une échelle non uniforme ou modifiée ;
- ne pas présenter cette tranche comme plusieurs solides mobiles, cut-cell mobile exacte ou couplage bidirectionnel ;
- exécuter `npm run rigid-motion:check` et `npm run rigid-motion:behavior` après toute modification liée aux collisions mobiles.

## Tranche active `0.6.6-alpha.3` — campagne scriptée

- préserver `smooth-out-and-back-rigid-trajectory-v1` et `scripted-relative-wall-trajectory-campaign-v1` ;
- la trajectoire doit rester indexée par le temps simulé ;
- les readbacks sont permis uniquement aux phases explicites ;
- la campagne doit restaurer la scène et les champs disponibles ;
- la prochaine gate est `0.6.6-browser-scripted-rigid-motion-campaign-validation`.

## Development servers

- Always use Portly (`portly ...`) to start, stop, restart, inspect, or keep local development servers running.
- Start with `portly status --json`. Reuse a healthy managed server; if an in-scope server is running outside Portly, register it and use `portly take-over <project/server> --json`.
- Never launch persistent development servers directly, in the background, or through another supervisor.
