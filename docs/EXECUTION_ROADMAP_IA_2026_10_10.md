# Exécution de la roadmap IA

La [cible Bougie/Allumette du 14 octobre](./BOUGIE_ALLUMETTE_REALISME_2026_10_14.md) réoriente la prochaine intention locale : obtenir d’abord une petite flamme calme dans une scène commune, puis sa base bleue et son interaction avec une tige. Vingt-quatre images de référence et deux scènes de départ sont préparées ; fichiers et primitives relus CPU, rendu/allumage non qualifiés. Les lots de lissage ci-dessous restent des candidats de rendu. Le couplage causal R6 suit R0c/R5 et ses gates ; aucun mandat R0–R7 n’est clôturé.

[Coût de la moyenne temporelle](./COUT_MOYENNE_TEMPORELLE_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré MC + vie, 24 fenêtres/13 363 rAF/13 411 traces et 168 paires initiales relus ; 12/12 Safe conformes. Équilibré dispersé, horloge 0,815–0,864 ; couleurs nominales +15,7 Mio, textures suivies Three.js +18,3 Mio. Sans vidéo ni coût causal isolé ; prototype QA, runtime ace9/6334 conservé, options/cadence/native/exports/Windows ouverts.

[Moyenne en mouvement et reset de caméra](./MOUVEMENT_ET_RESET_MOYENNE_TEMPORELLE_R2_2026_10_14.md) : Jet Safe, quatre cycles/quatre vidéos, 1 452 traces de simulation et 388 de caméra ; seize PNG et 63 paires de champs relus. Résidu du mur 15 → 1 code RGB avec 96 resets de vue ; deux resets FOV à un code près. 664 marqueurs/36 illustrations et quatre planches vues, sans approbation continue. Candidate au coût, runtime ace9/6334 conservé ; native/options/exports/Windows ouverts.

[Grain temporel à champs figés](./COMPARAISON_GRAIN_TEMPOREL_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré MC + vie à 3 s, 64 PNG/32 A/A/28 paires de champs et quatre miroirs/retours/références exacts relus. Quatre planches vues : grain Safe atténué, stries persistantes ; gain Équilibré discret avec légère baisse de luminosité. Moyenne retenue pour un pilote de mouvement ; runtime ace9/6334 conservé, cadence/traînées/coût/native/exports/Windows ouverts.

[Moyenne temporelle](./MOYENNE_TEMPORELLE_NUMERIQUE_R2_2026_10_14.md) : 96 cas/96 A/A et 3 288 frames GPU relus ; sonde indépendante de stockage half, 352 canaux. Refus nearest-even conservé, modèle observé vers zéro exact, tolérances inchangées. Prototype QA seulement ; look, traînées, coût et intégration native ouverts, runtime ace9/6334 conservé.

[Coût natif du déplacement borné](./COUT_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 16 cohortes/96 fenêtres, 53843 rAF et 560 paires initiales de sept champs relus ; départs à 3 s par préparation lente compensée. 48/48 Safe conformes, Équilibré sans SLA ; contrastes par cohorte, machine partagée, sans coût causal isolé. Prototype retiré, ace9/6334 restauré exactement ; look/relecture continue, exports du candidat, physique et Windows ouverts.

[Cycles natifs du déplacement borné](./MOUVEMENT_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 32 cycles/32 vidéos et 5 728 traces CPU relus, 5024 marqueurs et 256 illustrations dérivées ; seize planches vues, look mitigé. Refus de démarrage conservé, prototype retiré et ace9/6334 restauré exactement. Coût natif et relecture continue ouverts ; aucune promotion, physique/Windows ouverts.

Mandat actif : [roadmap IA et effort](./ROADMAP_IA_EFFORT_2026_10_10.md).
Départ : `0.6.6-alpha.3`, dépôt commun 2D/3D, F1–F5 opt-in, F6a désactivé.

## État initial

Le 10 octobre 2026, `validate:project` avant modification réussit sous
Node 22.16.0 via Portly `tmp_08531772` (exit 0). Le serveur du dépôt est géré
par Portly, port 5199. Les changements locaux antérieurs sont conservés.
La preuve flamme du 9 octobre reste historique ; matrice 8×2 et Windows/NVIDIA
restent ouverts.

| Lot | État initial | Preuve à produire |
| --- | --- | --- |
| R0a | Références de développement acquises ; build/renderer à attester | Références fixes et provenance. |
| R0b | 80 fenêtres et matrice native PASS sur build `206829bca056d260…` | Toute évolution runtime exige un nouveau rejeu final. |
| R0c | Plateforme à confirmer | Windows 11 / Chrome / Edge / NVIDIA. |
| R1a/R1b | R1a numérique exécuté ; calibration visuelle et R1b ouverts | Ablations torche/jet puis scènes guidées. |
| R2a–R2d | R2a opt-in exécuté ; R2b numérique pass, coût NO-GO v4 ; R2c prototype en campagne, R2d ouvert | Optique, reconstruction, rendu réduit et lumière. |
| R3a/R3b | Diagnostic puis dépendances | Coût/détail, pression et convergence. |
| R4a/R4b | Conditionnels | Gain complet avant sparse ; F6a reste NO-GO. |
| R5a–R5c | À exécuter | Scènes, prises, sorties et intégration. |
| R6/R7 | Après gates | Inventaires causaux et qualification scientifique. |

## Journal

### R2 — matrice native du déplacement borné, 14 octobre

[Matrice native du déplacement borné](./MATRICE_NATIVE_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 16 cohortes Torche/Jet Safe/Équilibré × SL/MC × vie off/on, 32 pauses/192 PNG/96 A/A/32 retours et 224 paires de hashes relus ; 941 359 104 Float32 contrôlés finis. Seize planches vues, corps plus plein mais détail/silhouette modifiés et grain Safe persistant ; look mitigé. Prototype figé rejoué puis retiré, ace9/6334 restauré exactement. Cycles/coût natifs, exports/physique et Windows ouverts.

### R2 — premier pilote natif du déplacement borné, 14 octobre

[Pilote natif du déplacement borné](./PILOTE_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) : Jet Safe MC + durée de vie à 3,267/6,300 s, 12 PNG/six A/A, deux retours et quatorze paires de hashes relus ; reprise +1,133 s simulée. Corps plus plein, détail adouci et grain persistant ; look mitigé. Contrat de snapshot corrigé, refus conservés ; prototype retiré et ace9/6334 restauré exactement. Matrice native complète, mouvement/coût, exports/physique et Windows ouverts.

### R2 — déplacement borné dans la boucle moteur, 14 octobre

[Déplacement borné en boucle moteur](./MOUVEMENT_ET_COUT_DEPLACEMENT_BORNE_R2_2026_10_14.md) : 16 cohortes Torche/Jet Safe/Équilibré × SL/MC × vie off/on, 32 cycles/192 PNG/96 A/A et 32 vidéos indexées ; 96 fenêtres/54200 rAF relus. Seize planches vues : corps souvent plus plein, stries réduites mais détail/silhouette modifiés, grain Safe persistant. Coût publié par cohorte sur machine partagée, sans gain causal ni promotion. Runtime ace9/6334 conservé ; relecture continue, intégration native, exports/physique et Windows ouverts.

Les contrôles portent sur la boucle QA de production, pas sur toute l’application native. Le candidat conserve son rollback et les témoins ; aucune simulation nouvelle ni promotion du défaut. Relecture continue puis intégration native conditionnelle, avant toute recertification d’un runtime modifié.

### R2 — matrice déplacement borné, 14 octobre

[Matrice du déplacement borné](./MATRICE_DEPLACEMENT_BORNE_R2_2026_10_14.md) : Torche/Jet Safe/Équilibré, SL/MC et vie off/on à 3/6 s, 32 états/512 PNG/256 A/A ; 64 miroirs/64 retours/32 références et 224 paires de champs relus. 125 952 positions GPU et plans actifs vérifiés, limite 4 dans la borne. Huit planches relues, Jet plus plein/stries réduites mais détail/luminosité changés ; 4 cellules retenue pour mouvement/coût, look final ouvert. Runtime ace9/6334 conservé, native/exports/physique et Windows ouverts.

Prévalidation, matrice, lecteur et figures passent dans leurs portées. Le candidat conserve les champs et le rollback ; aucune simulation nouvelle ni promotion du défaut. Suite : cycles et coût dans la boucle moteur, puis intégration native conditionnelle.

### R2 — déplacement de rendu borné, 14 octobre

[Déplacement borné](./PILOTE_DEPLACEMENT_BORNE_CELLULES_R2_2026_10_14.md) : Jet MC Safe 3 s, 12 288 positions GPU/28 PNG et copie sans limite exacte ; bornes 1/2/4 cellules relues. Stries réduites, détail adouci, grain Safe persistant ; limite 4 candidate à comparaison plus large, look mitigé. Runtime ace9/6334 conservé ; Torche/Équilibré/3–6 s, mouvement/coût/native et Windows ouverts.

Prévalidation, pilote, lecteur et figures passent dans la portée documentée. Limite 4 retenue pour la prochaine comparaison, sans promotion du défaut ou qualification de coût. Les contrôles original/copied et les références antérieures sont exacts.

### R2 — champs et contributions des stries, 14 octobre

[Diagnostic](./DIAGNOSTIC_STRIES_JET_R2_2026_10_14.md) : trois volumes décodés/4 718 592 valeurs, trois coupes actives/12 288 positions, 32 PNG/16 A/A/deux retours/deux références et sept paires de champs relus. Fuel nul, gaz seul strié ; température du sampler changée sur 2 973 positions. Plans actifs et gains des vues neutres contrôlés, avec luminance écran non appariée. Cause complète/look ouverts ; prochaine intention, déplacement de rendu borné en cellules. Runtime ace9/6334 et mandat R0–R7 conservés.

Erreur d’arguments TSL du wrapper QA reproduite en une frame puis corrigée par passage explicite ; première collecte refusée et bootstrap d’import erroné conservés. Prévalidation, contrôles verts, deux collectes corrigées et leurs lecteurs/figures passent dans les portées détaillées. Coût/mouvement/native/exports/physique et Windows ouverts.

### R2 — raffinement du rayon actif, 14 octobre

Jet MC Safe à 3 s : 54 cas numériques et neuf compteurs du shader relus, 14 PNG/sept A/A/un retour/une référence, sept paires de champs figés puis sept après coût. Douze fenêtres/480 frames de rendu complet à champs fixes, spans de queue dispersés ; aucune preuve de gain causal, de simulation active ou de SLA natif. Le gate central peut manquer une structure entre ses sites et coûte jusqu’à trois appels de chaque sampler par intervalle raffiné.

Rendu proche du contrôle 80, stries persistantes : NO-GO de promotion, défaut/runtime ace9/6334 conservés. [Méthode, images et reçus](./PILOTE_RAFFINEMENT_RAYON_ACTIF_R2_2026_10_14.md). Prévalidation `tmp_d61f583d`, pilote `tmp_22133dcf`, lecteur `tmp_bb52fc8e`, planche `tmp_f0e0d7d8`, tous sortie 0. Suite R2 : localiser les stries par champs/contributions explicitement relus. R0–R7 et Windows/NVIDIA restent ouverts.

### R1a — campagne de calibration à temps fixe

`npm run flame-calibration:campaign` utilise le serveur Portly sans boucle
rAF : sept ablations × deux sources × quatre phases (0, 1, 3, 4 s simulées).
La source est coupée à 3 s. Seuls les checkpoints relisent densité/température
et durée de vie. Douze sous-pas préalables compilent les chemins de chaque
variante, puis la fixture est réinitialisée avant les captures mesurées.
Caméras, domaine, Safe 64×64×128, pression 2, raymarch 40 et échelle 0,42
restent fixes. Les options sont transitoires ; aucun format de scène changé.

Le premier passage, Portly `tmp_914cefa5`, sort à 0 : 56 images et 112 champs
bruts gzip. Le contrôle des fichiers confirme leurs tailles et SHA-256.
Il révèle un cadrage trop proche ; ce passage reste archivé, sans promotion
visuelle. Le rejeu cadré, `tmp_fc6315a0`, sort également à 0. Rapport :
`output/playwright/flame-calibration/roadmap-2026-10-10-r2/report.json`.
Empreinte runtime + fixtures :
`84c33c57a000e2b4ef9636f5b45ee2ba72a8e967b106f38fae8fb178bb01f178`,
identique avant/après. Chrome 154.0.8037.98 visible, adaptateur Apple Metal 3
non fallback ; nettoyage et rollback confirmés pour les deux fixtures.

Les gains nuls conservent les octets de dye ; durée de vie, sorties,
expansion et shredding modifient les champs attendus. Aucun champ non fini
ou négatif observé ; durée de vie dans [0,1]. Ce verdict est numérique.
Le cadrage large permet de situer la scène mais ne qualifie pas le détail :
les comparaisons optiques devront inclure un cadrage rapproché. Grain,
forme et panache après coupure restent des points de calibration.

Les durées enregistrées mesurent encodage CPU + attente de la queue, hors
captures, sur un passage ; ni FPS, ni timestamps GPU isolés, ni certification
du build desktop. R1a visuel/profils et R0b/R0c restent ouverts. Ces preuves
ne justifient pas d’activer F1–F5 par défaut.

Le garde de rapport passe ses corruptions : source modifiée, adaptateur de
repli, phase/champ/image manquante, horloge/caméra/domaine modifiés, non-fini,
absence d’effet et nettoyage incomplet. Ce test est CPU, distinct du replay GPU.

`validate:project` après R1a, Portly `tmp_f7de61a7`, exit 0. Les 112 archives
et 56 PNG du rejeu cadré sont relus et leurs SHA-256 vérifiés.

### R2a — émission et absorption de durée de vie

Implémentation locale `lifetime-emission-absorption-v1`, séparée des gains de
simulation : opacity [0,4], brightness [0,32], défaut disabled. Huit lectures
R32F par sample actif, partagées entre émission et absorption, indépendantes
de l’occupation de fumée. Pas de texture ou dispatch de simulation ajouté.
Un toggle explicite de simulation efface la durée de vie. Un statut CPU
invalide le champ optique au reset/restore/clear ; seule l’étape flamme
encodée le rend disponible. Mode classique et absence de flamme utilisent
le rendu historique. API impérative raccordée ; valeurs non persistées.

`npm run flame-optics:campaign`, Portly `tmp_c48ddf17`, archive dans
`output/playwright/flame-optics/roadmap-2026-10-10-r5/`. Chrome 154 visible,
Apple Metal 3 non fallback, Safe. Empreinte avant/après identique :
`f4bda6b609597bc186bf503bd001c63ee1838a4aa7e5ec390fcbe082d2d614ab`.
24 intervalles homogènes exécutent le helper shader réel : erreur relative
maximale du poids d’intégration 1,60×10⁻⁷ face à l’oracle double indépendant.
Torche et jet à 1 s : champs dye/flame inchangés pendant le rendu ; rollback
et snapshot restauré sans flamme restituent exactement les mêmes pixels PNG.
La fixture sans fumée absorbe de façon monotone ; durée de vie nulle supprime
l’émission de gaz chaud dans la fixture dédiée. Reset désactive l’optique.
Aucune erreur GPU/page ; rollback et destruction confirmés.

Le premier contrôle avait rejeté la preuve car une lecture d’un canvas WebGPU
après présentation recevait parfois du noir. Les PNG reçus étaient identiques.
L’analyse utilise maintenant les octets du PNG effectivement capturé ; le
refus reste archivé en `roadmap-2026-10-10-r1/`, sans le compter comme un pass.
Le garde CPU teste corruption de clock/source/cas, poids GPU, champs modifiés,
rollback, disponibilité manquante, occupation et reset.

Revue des images : l’émission devient moins étendue et plus sombre ; grain et
bandes subsistent. **Aucune promotion visuelle ou par défaut**. Il reste les
autres profils, trois cadrages, fonds clair/sombre de scènes réelles, export,
coût de frame entière et mémoire. Cette preuve de sources de développement
ne certifie pas le renderer desktop ni la gate Windows/NVIDIA.

React Doctor avant/après raccord : 84/100, mêmes deux avertissements
préexistants sur CaptureWizard et ToolbarTools ; aucune régression détectée.

`validate:project` et typecheck après R2a : Portly `tmp_895858ba`, exit 0.
Les refus intermédiaires ont servi à conserver la forme historique du terme
film et à compléter la déclaration des deux méthodes API ; ils ne comptent
pas comme des validations réussies.

### R2b — reconstruction quadratique ciblée

`quadratic-bspline-flame-reconstruction-v1`, option de rendu `quadratic`
contre référence `linear`. Champ de durée de vie seulement ; la fumée et
son occupation restent inchangées. R32F non filtrable en WebGPU de base :
27 lectures explicites contre huit, sans texture, passe de filtrage ou
modification des champs de simulation. Aucun schéma de scène changé.

Commande : `npm run flame-optics:campaign -- --reconstruction quadratic
--compare-reconstruction`. Deux passes archivées. La première refuse la
comparaison numérique car l’oracle recevait les coordonnées demandées en
double, alors que le shader reçoit Float32. La reprise documente ces entrées
quantifiées, garde l’oracle double et la même tolérance 5×10⁻⁷. Constantes,
motif périodique, centre, bords et UVW hors domaine sont exécutés sur GPU :
14 samples, erreur absolue maximale **5,34×10⁻⁸**. La campagne optique complète
passe aussi ; les champs figés, fallback, rollback et nettoyage sont vérifiés.

Rapport : `output/playwright/flame-reconstruction/roadmap-2026-10-10-r2/report.json`,
Portly `tmp_212f5b3d`, exit **2** initialement présenté comme NO-GO de coût.
**Correction du 10 octobre : ce verdict de coût est retiré.** Le benchmark
enchaînait des appels entre deux ticks de renderer ; les PassNode de Three
peuvent réutiliser les passes intermédiaires pendant ce tick. Les chiffres
ci-dessous restent archivés, mais ne mesurent pas un rendu complet par appel.
La parité numérique et les comparaisons d’images restent des preuves distinctes.
Empreinte avant/après :
`0b126466fda84831fed687ababa001dd763441550ad4cb852bea5648532147fa`.
Chrome 154 visible, Apple Metal 3 non fallback, Safe.

Ancien protocole non qualifié : 12 appels de chauffe par mode, cinq blocs
de 30 appels, ordre alterné, temps CPU + attente queue. Le garde v2 rejette
désormais cette preuve. Le protocole corrigé réalise un rendu par tick rAF,
exige au moins trois appels de rendu et trois queries pour chaque frame,
et relit les timestamps GPU uniquement après chaque fenêtre explicite.
Son exécution est différée jusqu’à la fin de la matrice native, pour ne pas
ajouter une autre charge GPU pendant celle-ci.

| Support | Linéaire médiane | Quadratique médiane | Ratio |
| --- | ---: | ---: | ---: |
| Torche | 0,683 ms | 0,947 ms | 1,385 |
| Jet | 0,630 ms | 0,597 ms | 0,947 |
| Plein | 0,570 ms | 0,627 ms | 1,099 |

Le garde de promotion prédéfini exige au plus +10 % sur chaque support ;
le précédent « +38 % sur Torche » ne satisfait pas le protocole et n’est
plus une affirmation de performance. Les anciens timings restent conservés.
Les compteurs de ressources Three restent identiques avant/après chaque
benchmark ; ce n’est pas une mesure de VRAM du pilote.

Les images linéaire/quadratique changent, mais le gain visuel est faible et
les bandes demeurent. **Pas de promotion** : coût non qualifié, linéaire conservé, option
quadratique expérimentale et optique désactivée par défaut. Ce candidat ne
clôt pas la qualification des autres profils/cadrages ni les lots R2c/R2d.
Tests CPU : partition de l’unité, symétrie, constantes, impulse et bords ;
gardes de preuve : refus des timings avec passes cachées, frames distinctes,
recalcul des résumés depuis les timings bruts et données synthétiques de coût
pour le test CPU, sans les présenter comme une nouvelle exécution GPU.

`validate:project` + typecheck après intégration du filtre et de la garde de
composition : Portly `tmp_4b5e6cac`, exit 0. Rejeu shader/fallback quadratique
sans répéter le benchmark refusé : `tmp_1ff41604`, exit 0,
`output/playwright/flame-optics/roadmap-2026-10-10-r6/report.json`, empreinte
`62b88cadcbc2f72e0af03809b9f667f3d8bf25a5919956dce147f2467c7e8f53`
identique avant/après. Pas de promotion du coût.

### R0 — build figé et matrice native en cours

`integrity:write`, `integrity:check` et `desktop:build` via Portly
`tmp_80d50b18` : exit 0. Manifeste 845 fichiers au moment du build ; 53 outputs.
Build ID :
`206829bca056d260b833a663b8a8a14518ec25b1a77f037a4967f19539658106`.
Empreinte sources runtime :
`7769753d8430233fec04bdfa6418b08c14c5ba4ea4ce934c2d3d4988d618ad0b`.
Outputs :
`156eb2397db1bc35252289d15b8663e391e3a5844634c5f8bda64ca48ae224d6`.
L’avertissement de taille de chunks reste présent ; aucune erreur de build.

`npm run quality:campaign -- --resume`, Portly `tmp_eb5a8319`, lancé à
23:53:55 UTC le 9 octobre, soit 01:53:55 Europe/Paris le 10. Sources runtime
figées jusqu’à la fin : cinq fenêtres V3 Safe, puis matrice 8×2 avec cinq
répétitions par cellule. Chaque fenêtre atteste le renderer avant/après.
Sortie de pilotage :
`artifacts/quality-2026-09-19/performance-206829bca056d260.json` (dossier
historique réutilisé, contenu de ce build) ; rapports natifs sous
`validation-artifacts/interaction-performance-baseline/v3/206829bca056d260-156eb2397db1bc35/`.

Ne compter la matrice complète qu’après ses 80 fenêtres et son agrégat.
Les intervalles exact-rAF ne sont pas des timestamps de présentation écran.
Les temps GPU sont les métriques Three de la dernière frame résolue ; les
percentiles compute/render ne se somment pas pour former une latence.
Le temps simulé et le temps abandonné sont conservés dans les samples.
Machine Apple Metal : aucune clôture de la gate Windows 11/Chrome/Edge/NVIDIA.

### R0b — matrice reçue et attestée

Portly `tmp_eb5a8319` terminé à 00:35:09 UTC, exit 0. La
[baseline complète](./BASELINE_ROADMAP_2026_10_10.md) conserve les 80 fenêtres,
16 agrégats et la matrice SHA-256 `e89226e901e64a16…`. Vérification locale
des 80 identités source/build/renderer et des queues exact-rAF : PASS. Safe
p95 18,2–18,4 ms ; Balanced turbulence 48,78 FPS / 33,7 ms, huit émetteurs
53,50 FPS / 33,4 ms, mesurés sans SLA. Aucune durée GPU négative dans les
samples HUD de cette matrice ; aucune erreur renderer ou perte de device.
La certification reste attachée au build `206829bca056d260…`.

### R2b — timestamps internes rejetés, mesure indépendante

Le rejeu rAF v2, Portly `tmp_a397e87b`, exit 1, et le diagnostic v3,
`tmp_4fa7986a`, exit 1, restent archivés dans les dossiers `-r3` et `-r4`.
Leurs contrôles optiques/numériques passent mais la fixture plein support
produit des timestamps internes négatifs : une query `r:2:4:f…` par frame,
300 valeurs invalides sur le diagnostic. Aucune erreur shader/page rapportée.
La cause précise dans le backend/driver n’est pas certifiée ; une interaction
avec un contexte imbriqué est une hypothèse issue des identifiants observés.
Ni clamp des durées ni suppression du cas défavorable.

Le protocole v4 encadre tous les rendus soumis par deux marqueurs compute
indépendants sur la même queue GPU. Il utilise trois buffers bornés et un
query set de 60 entrées, détruits dans `finally`. Un rendu par tick, 30 frames
par fenêtre, cinq fenêtres alternées par mode et support. Readback uniquement
en fin de fenêtre explicite ; rien ne rejoint la boucle normale de l’app.
L’intervalle exclut le travail des marqueurs, inclut les espaces entre
soumissions : ce n’est ni un temps GPU actif isolé ni un FPS de l’app.
Les timestamps Three restent des diagnostics, exclus du verdict de coût.
Garde : frames distinctes, ticks de renderer complets, marqueurs monotones,
recalcul depuis les nanosecondes brutes, destruction et même seuil de +10 %.
Exécution terminée : `tmp_6f4d0b1d`, exit **2** (NO-GO de coût), dossier `-r5`.
900 frames réelles, marqueurs valides, scratch détruit, champs identiques et
contrôles optiques PASS. Sources + fixtures avant/après :
`d90377046c6f36945f6e3634dd48d1e93c86cc54157e558aafa27dcfaec224ef`.
Rapport SHA-256 `eabb9ee452d03d92…`.

| Support | Queue linéaire médiane | Queue quadratique médiane | Ratio |
| --- | ---: | ---: | ---: |
| Torche | 3,602 ms | 7,103 ms | 1,972 |
| Jet | 4,085 ms | 6,197 ms | 1,517 |
| Plein | 3,641 ms | 5,358 ms | 1,472 |

Ce refus est fondé sur les marqueurs indépendants, pas sur les anciennes
durées invalides. La reconstruction linéaire et l’optique disabled restent
les défauts. Le plein support conserve 300 timestamps internes négatifs dans
son diagnostic ; aucun n’alimente le coût. La mémoire Three reste identique
par support ; les 3 buffers / 60 queries explicites sont détruits. Les autres
profils, le goût visuel et les lots R2c/R2d restent ouverts.

### R2c — prérequis de profondeur opt-in

[Prototype et rapports](./PROTOTYPE_PROFONDEUR_R2C_2026_10_10.md). Validation
complète et typecheck avant : `tmp_fa10f747`, exit 0. Deux contrôles ciblés
typecheck/raymarch/optique passent : `tmp_3b4e92a9` et `tmp_f91be393`, exit 0.
Le shader de fraction et quinze comparaisons de plans passent ; la lumière
derrière le plan opaque passe également. La référence finale v3 utilise la
pose réelle après contraintes d’orbite : erreur max 0,001507, champs figés
identiques, 47 PNG vérifiés. Le passage ACES initial refusé reste archivé.

Coût `tmp_ce756047`, exit 2 : ratios plan devant/derrière/caméra dedans
2,489 / 1,234 / 1,067. Seuils prédéfinis conservés ; aucune promotion.
Le précédent oracle axial nominal reste distinct de l’oracle de pose réelle.
Défaut `depthMode=historical`, aucune évolution du document scène/bundle.
R2c complet reste ouvert : contours, coût, profils, export et native. Le build
R0b précédent ne certifie pas automatiquement ces nouveaux shaders.

Rejeu formel de caméra v3 : `tmp_3ba036af`, exit 0, sources + fixtures
`b722215bf746d104…`, runtime `ba89213b01110081…`, 47 SHA-256 PNG vérifiés.
Les valeurs demandées et les poses réelles restent dans le rapport ; l’oracle
indépendant emploie le rayon réellement rendu. Tests CPU de corruptions de
pose/champ/source/image/émission et fenêtres de queue : PASS. Le corpus de
coût v1 est conservé distinct du rapport graphique v3. Aucun nouveau coût
n’est synthétisé ou présenté comme une exécution GPU.

### Validation et build après R2c

Portly `tmp_524217db`, exit 0, terminé à 02:04:09 UTC : `validate:project`,
typecheck, intégrité écrite/vérifiée (854 fichiers), `desktop:build`.
Build `a0fb91b132449b4515af5c7225ff56cdb105057d59cf6b3ee58875e8b863cae2` ;
sources `bdbacff719152ceeb9a557d5d4a08e23bf2317ac7276afa2682f43615d8a1d60` ;
outputs `d689212e49387a702073bbb2dff38ffa82a23dcfaad041ddc91644423b7e0723`.
53 outputs ; avertissement de taille des chunks conservé. La matrice native
80 fenêtres du build précédent reste sa preuve historique, pas une
certification automatique de ce nouveau runtime.

### R5b — qualification des sorties existantes

Portly `tmp_43c30892`, exit 0 : cinq vrais DownloadItems complétés, deux PNG
1280×720, atlas quatre images et JSON, puis PNG après erreur injectée. PNG
reçus/décodés et SHA-256 conservés ; atlas et numérotation lus depuis le fichier,
cadence 24 FPS et pas simulés 360/365/370/375. L’alpha est estimé sur plaque
noire, sans revendication de transmittance exportée. L’erreur d’encodage est
propagée ; temps et budget restaurés. PNG avant/après : différence pixel
moyenne/max **0**, donc rollback exact dans cette fixture.

Rapport : `artifacts/export-qualification-2026-10-01/a0fb91b132449b45/report.json`,
SHA-256 `2891d00c707dc162…`. Dossier historique réutilisé, contenu du nouveau
build attesté avant/après. Effet Torche Safe avec options expérimentales off ;
ces résultats ne certifient pas leurs chemins d’export.

Portly `tmp_4062a918`, exit 0 : lecture réelle de `export-review.html` dans
Chrome isolé. Les quatre indices/temps s’affichent, pause et reprise passent,
et les captures alpha sur fond clair/sombre diffèrent. Rapport séparé
`consumer-report.json`, aucun pageerror. Ce lecteur ouvre les octets reçus,
sans relancer la simulation ni lire le GPU par frame.

R5 reste ouvert : annulation/bake long, séquences supplémentaires, scènes
R1b, comparaison/recettes animées, configuration et intégration partagée.
La gate Windows/NVIDIA et la matrice finale après les futurs changements
runtime restent requises ; l’objectif global n’est pas déclaré terminé.

### R1b — scènes guidées sur Safe et Équilibré

[Compte rendu](./COMPARAISON_SCENES_GUIDEES_R1B_2026_10_10.md) : Portly
`tmp_16988488`, exit 0, 72 PNG / 144 champs relus et hashés, 6 couples
scène/profil, restauration exacte des champs disponibles. Contrôle CPU des
fichiers reçus et neuf corruptions : PASS. Runtime `bdbacff719152cee…`,
sources + fixtures `218b32007afdf9f1…`, rapport `4cc3db1ec3462503…`.

La première campagne `tmp_7ce6c5e4` (exit 1) est exclue : remise à zéro
forcée par la fixture. Le protocole corrigé ne force plus les contrôles
entre les phases ; stock froid initial et collision prête sont exigés.
Aucune correction runtime n’est incorporée à cette preuve.

F1–F5 combiné développe Nappe/Bois, mais chauffe beaucoup trop la pièce
pour servir de réglage commun. Temps encodage CPU + queue simulation
observé : +21 à +31 %, une prise/variante, sans rendu ni FPS. Aucun défaut
n’est promu. R1b reste ouvert pour la calibration par recette et le coût
en frames réelles ; R5a, les autres lots et la gate Windows restent ouverts.

### R5b — annulation réelle et stock de nappe conservé

[Livraison](./ANNULATION_EXPORTS_R5B_2026_10_10.md) : ticks/encodage annulables,
bouton explicite et Échap dans le wizard ; contrôleur transitoire, sans format
portable modifié ni nouveau readback normal. Le bake et le restore ne forcent
plus un reset du domaine inchangé, qui effaçait le stock de nappe.

`tmp_4216c5a5` : annulations avant/pendant le moteur réel, interruption à
0,1083333333 s, erreur d’encodage et atlas de reprise ; hashes des champs
disponibles et du film, temps, contrôles et caméra restaurés exactement.
`tmp_cd514680` : bouton et Échap sur build natif `7fe94561bf02bf6b…`, zéro
téléchargement partiel, cinq fichiers reçus, PNG avant/après identiques.
`tmp_14b1a82f` : lecteur réellement animé, pause/reprise, fonds clair/sombre.
Tous exit 0. Runtime `c8177f894bc94b98…`, 54 outputs `fb46ad5aeb7ab770…`.
Rapport natif `5c0f09293c69c955…`, rapport moteur `a872f855c1ea2ac6…`.

Typecheck/validate, tests d’annulation CPU et build : PASS ; React Doctor
84 avant/après, mêmes deux avertissements existants. Le lecteur R1b ouvre
36 paires / 72 PNG (`tmp_1db5b600`, exit 0) ; validation/manifeste R1b
`tmp_4fc6a6db`, exit 0, 860 fichiers à ce checkpoint. Les résultats R1b
restent attachés à leur source antérieure `bdbacff…`, sans requalification
automatique du nouveau runtime.

R5 reste ouvert pour bake long terminé, séquences, recettes/forces,
configuration et intégration. R1/R2 demandent la calibration par recette,
R3/R4 leurs expériences isolées ; R6/R7 conservent leurs dépendances.
L’objectif a progressé ce tour et reste actif, avec matrice finale et
plateforme Windows/NVIDIA non exécutées.

### R1b — coefficients modérés par recette et frames réelles

[Calibration](./CALIBRATION_RECETTES_R1B_2026_10_10.md) : source runtime
`c8177f894bc94b98…` inchangée. `tmp_8974e7f4`, exit 0 : 108 PNG / 216
champs, 12 variantes par scène/profil dans les limites fixées avant campagne.
`tmp_5e74e89d`, exit 0 : fichiers vérifiés, statistiques recalculées et
quatre violations rejetées. Les sources/caméras/temps sont conservés.

`tmp_bde87d67`, exit 0 : coût v3, 10 890 vraies frames, 90 fenêtres et
90 captures finales, événements WebGPU archivés vides, champs/scène restaurés,
marqueurs détruits et compteurs mémoire suivis stables. Rapport `d242d15be3e61bde…`,
sources + fixtures `6217262717c57cb1…`. Ce pipeline fixe exclut React/UI et
le catch-up adaptatif ; aucune nouvelle certification native ou Windows.

Les coefficients suppriment l’excès de chaleur dans la pièce. La fumée seule
passe les seuils sur le dernier relevé ; le mouvement Bois Safe/Nappe
Équilibré reste NO-GO. Les fenêtres et les rejeux sont assez dispersés pour
interdire une promotion générale : le relevé précédent avait aussi des
dépassements pour la fumée seule. Les chiffres favorables sans cause
identifiée ne sont pas présentés comme des gains. Aucun défaut n’est promu.

Historique conservé : coût r1 exclu après lancement concurrent d’un contrôle
(le processus avait fini avant la demande d’arrêt), r2 erreur de nom dans
le rapport, r3 corpus préliminaire sans journal d’événements WebGPU. Le
contrôle d’archives initial sous Node par défaut n’a pas terminé ; son
processus a été arrêté, puis Node 22/Portly a terminé la vérification.

Intention suivante exécutée dans la section ci-dessous : étudier la fusion des sorties et du vieillissement de la
flamme, en gardant les textures de lecture/écriture distinctes et le commit
de dye nécessaire. Exiger parité bit à bit, compte de dispatch, coût répété
et rollback. R1b natif/caméras, R2d, R3/R4, R5 et les gates R6/R7 restent
ouverts. Le tour a produit des preuves nouvelles ; l’objectif global reste actif.

### R1/R3 — fusion des sorties et de la durée de vie

[Expérience isolée](./FUSION_SORTIES_FLAMME_2026_10_10.md), opt-in et défaut
false : une passe produit dyeB et flameA, commit dye conservé, lectures et
stores distincts, aucune nouvelle texture ou lecture par frame. Le fallback
historique et les gains nuls sont testés ; aucun schéma de scène changé.

`tmp_1b620208`, exit 0 : 24 cas synthétiques / quatre grilles et 52 checkpoints
Torche/Jet/Nappe/Bois/Pièce sur deux profils. Dye, vie et vitesse bit à bit ;
un dispatch retiré par sous-pas avec sorties. Runtime `8ba24834e125b868…`,
rapport `af1e80ccdb9b690b…`. Nettoyage et champs disponibles restaurés.

`tmp_a153e587`, exit 0 : 7 260 vraies frames, 60 fenêtres, 60 PNG, champs
finaux identiques, mémoire Three suivie stable, événements WebGPU vides.
Rapport `8707833db2264695…`. Le garde fixe avant mesure exige cinq paires,
dispersion ≤ 20 %, ratio ≤ 1,10 et budget Safe inchangé. Safe admissible mais
sans gain général ; Bois/Pièce Équilibré restent trop variables. **NO-GO de
promotion**, chemin historique conservé. `tmp_e7938e90`, exit 0 : archives
et timestamps relus, 16 corruptions rejetées entre les deux gardes.

Les preuves natives précédentes restent attachées à leurs builds. Ce lot
ne clôt pas R3/R4, ni la qualification visuelle et native R1/R2 ; R2d, R5,
les dépendances R6/R7 et la gate Windows restent ouvertes. L’objectif a
progressé et reste actif ; aucune accélération générale n’est annoncée.

Clôture de tranche : `tmp_134f92b6`, exit 0, validation projet/types/routages
et build `90f2508764d4d11c…`, 54 outputs `ff0e6cc1e5b0b0b7…`. Sources
`8ba24834e125b868…`, identiques à la campagne GPU. L’app normale conserve
le chemin historique. La réconciliation documentaire et le manifeste sont
vérifiés après cette livraison ; la matrice native actuelle reste à exécuter.

### R5b — séquence PNG ZIP et bake long terminé

[Livraison](./SEQUENCES_PNG_R5B_2026_10_10.md) : choix Animation / sortie
atlas ou séquence ZIP. 256 images / 256 Mio, writer ZIP local, CRC32 et
numérotation 0001… ; atlas v1 et scènes/bundle inchangés. Métadonnées API
alignées avec le JSON reçu ; annulation pendant le restore final refuse
encore le téléchargement. Aucun readback normal ajouté.

`tmp_a1f89113`, exit 0 : Nappe WebGPU à 24 instants réellement observés,
0,5–12 s ; champs/stock/temps/caméra/contrôles restaurés après succès et
quatre rejets. Torche Safe native : 24 images, 12 s de lecture, ZIP CRC
relu, sept fichiers reçus ; bouton/Échap, troisième PNG en erreur, pixels
restaurés exactement et atlas historique reçu. Build `495c661719ed7655…`,
sources `b7cdc13b0089e622…`, 54 outputs `0f37bf69ee020d61…`.

`tmp_88a973cb`, exit 0 : Blender 5.2.1 LTS charge les fichiers reçus comme
SEQUENCE/STRAIGHT, rend trois instants en Cycles CPU et rouvre le `.blend`.
`tmp_8cb3fb68`, exit 0 : lecture réelle, pause/reprise/fonds et cadence
observée 500,4 / 501,1 ms pour 500 ms demandés. Ces preuves ne qualifient
ni un rendu complet de 24 frames dans Blender, ni la physique ou Windows.

Tests ZIP indépendants, corruption/bornes/annulation, types et validations
projet/build passent ; React Doctor 84 avant/après, mêmes trois avertissements.
Les échecs et builds intermédiaires sont conservés et décrits dans la livraison.
Les fichiers reçus ont été décodés et les captures/rendus inspectés.

R5b avance sur les sorties par défaut ; profils/recettes supplémentaires et
checkpoint transitoire restent ouverts, comme R5a/R5c, R2d, R3/R4 et les
prérequis R6/R7. Matrice finale 8×2 et gate Windows non exécutées. Le tour
constitue une progression concrète ; l’objectif global reste actif.

### R2d — prototype de couleur de lampes sur GPU

Implémentation originale `gpu-resident-coarse-gas-radiance-lamps-v1` :
32³ samples, huit ancres et deux dispatches, 65 792 octets de payload ;
RGB partagé par `PointLight.colorNode`, zéro readback normal. Allocation
à l’activation explicite, cadence et mémoire sur temps simulé, invalidation
par domaine/ancres/contrôles/reset/restore, rollback et dispose explicites.
Options non persistées, défaut false, aucun contrôle UI. Le jet sans
émetteur garde son éclairage de remplissage historique, sans lampe du cache.

Validation avant modification : `tmp_051414ed`, exit 0. Rejeu final :
`tmp_8799987b`, exit 2 **NO-GO de coût**, numérique/lifecycle PASS.
Rapport `output/playwright/flame-scene-light/roadmap-2026-10-10-r8/report.json`,
SHA `76f08e5b55ec7f7b02b7da291d3a635dc80f7b43011d04dcc4a8119978fcf796`.
Runtime `dff14806718184a3…`, sources + fixtures `7f577bfdf49ada67…`,
identiques avant/après. 30 images off/on/off reçues, champs dye/velocity/life
identiques, pixels de rollback identiques ; max erreur normalisée 3,502×10⁻⁷.
NaN/Infinity, partition huit octants, égalités, domaine direct, cadence,
palette, source coupée chaude, reset froid, disable/dispose tardifs passent.
Aucun avertissement nouveau d’activation ni erreur GPU/page ; avertissements
de préparation du solveur conservés et leurs traces distinguées.

Coût v4 : 20 fenêtres × 121 frames, 2 420 frames, cinq paires par grille ;
horloge initiale identique, deux pas d’horloge par frame, deux dispatches
de cache inclus dans la queue autour du rendu complet. Phases de 60/61 frames
limitent les pools de queries ; résolution compute en fin explicite.
Safe ratio médian 1,123 / pire paire 1,387 ; Équilibré 1,008 / 1,157 :
NO-GO selon le garde fixé avant mesure. Pas de coût de simulation,
budgets Torche 40 / 0,42 conservés sur les deux grilles ; ni certification
FPS native, ni qualification des budgets complets. Le RGB reste artistique,
sans puissance physique, centre de radiance mesuré ni cache incident 3D.

`tmp_30205fcd`, exit 0 : garde CPU et 26 corruptions, décodage/hashes des
30 PNG, `validate:project`, `desktop:build` avec typecheck. Build
`d29aa4095a7220b8dfb56bea2dc8b1cf0e8b99d2121c0fe2b2e1014edb2bed2e` ;
54 outputs `ddfa249948e4c9ae7bdd883ce9b17b80ae52a0bef4f801125bb48ee5d5fd08a5`.
Avertissements build de chunks volumineux et import dynamique inefficace
de `bakeCancellation.ts` conservés, sans échec. Aucun React modifié dans
cette tranche ; pas de nouveau scan React Doctor déclaré.

Le [dossier R2d](./PROTOTYPE_ECLAIRAGE_R2D_2026_10_10.md) détaille les rejets
intermédiaires et les limites. **R2d complet et l’objectif R0–R7 restent
ouverts** : jet, receveurs neutres/calibration, budgets de profils, simulation,
natif, exports et autres profils ; R0b/R0c, R3/R4, R5a/R5c, R6/R7 conservent
leurs preuves et dépendances, sans promotion automatique de l’expérience.

`tmp_fd46a12b`, exit 0 : contrôle des fichiers du build et smoke Electron
natif Safe/Volume3D, Apple Metal 3 non fallback, runtime prêt. Cette
observation ne certifie ni le cache actif natif, ni l’identité exacte du
renderer d’une campagne, ni la performance native.


### R3a — diagnostic reçu, confinement existant refusé

[Protocole et résultats](./DIAGNOSTIC_MOUVEMENT_R3A_2026_10_10.md).
Aucun shader, défaut, format de scène ou contrôle UI modifié. Campagnes
explicitement lancées sur quatre cas Torche/Jet Safe/Équilibré : injection,
transport + bord, confinement isolé, budgets Jacobi identiques 2/4/8/16/32,
projection/scalaires, trajectoire 0–4 s avec coupure à 3 s, rendu à champs figés.
Sept textures natives restaurées, hashes canoniques inchangés, readbacks explicites.

`tmp_39832753`, exit 0 : validation projet avant modification.
`tmp_93579762`, driver exit 0 : deux sous-campagnes **exit 2 de NO-GO**,
numérique/cleanup PASS ; runtime `dff14806718184a3…` inchangé pendant les mesures.
`tmp_eae39287`, exit 0 : 212 fichiers de champs, 52 PNG diagnostic et 40 PNG
coût reçus et contrôlés, métriques/résidus/timestamps recalculés. Tests CPU
analytiques et 37 corruptions PASS ; sources de campagne exactes archivées.

Transport : perte intérieure d’enstrophie 6,2–8,0 % en un pas à 1 s,
projection environ 0,07 % supplémentaire, sans bilan physique certifié.
Confinement 0,25 à 3 s : Torche −3,25/−6,29 %, Jet +2,20/+2,16 % ; aucun
cas n’atteint +5 %. Coût complet 40 fenêtres / 4 840 frames : Torche Safe
et Jet Équilibré admissibles, Jet Safe et Torche Équilibré refusés ; compteurs
stables après préchauffage incluant la coupure. Deux warnings du pool Three
sont archivés ; les horloges indépendantes demeurent complètes. Prises
inspectées, cadrage Torche trop large pour qualifier les langues fines.

Le défaut reste 0. R3a livre cette étude bornée, R3b demeure conditionnel ;
R0b/R0c, R2d complet, R4, R5a/R5c et les qualifications R6/R7 restent ouverts.
Les nouveaux scripts npm changent l’empreinte du paquet après les campagnes ;
la qualification GPU n’est pas rétroactivement attribuée à ce paquet.
`tmp_caa2cb79`, exit 0 : comportement/métriques CPU, validation projet et
build desktop avec typecheck PASS. Build `0b0b8c8ad4be7c4c…`, sources
`697e0a3a1fa07b43…`, 54 outputs `65b9e7f1de0a421…`. Avis de taille de chunks
et import dynamique conservés ; aucun React modifié et aucun nouveau Doctor.
`tmp_9b51d218`, exit 0 : graphique Matplotlib généré et inspecté.
`tmp_9346a707`, exit 0 : fichiers de build vérifiés et smoke natif
Safe/Volume3D, Apple Metal 3 non fallback, runtime prêt sans perte de device.
Aucune attestation renderer exacte ni certification de performance native.
Le manifeste source est régénéré en clôture documentaire. L’objectif
complet R0–R7 demeure actif.

`tmp_40f4c664`, exit 0 : validation projet après réconciliation documentaire,
manifeste source régénéré et vérifié, 910 fichiers. Les mentions de preuves
sont contrôlées à nouveau et le manifeste réécrit après leur consignation.


### R5b — checkpoint transitoire intramoteur et exports sur cinq profils

[Dossier et limites](./BAKE_CHECKPOINT_R5B_2026_10_10.md). Une capture temporaire
copie les treize textures natives et leurs mips, buffers présents et compagnons
CPU avant reset du bake. Aucun readback de simulation dans ce chemin. Réservation
synchrone, scopes GPU, budget 512 Mio logique, cleanup et rollback explicites.
Le jet continu est rejoué à zéro ; film affiché et couleurs de particules
restaurés exactement. Formats scène 6/bundle 2/atlas et séquence 1 inchangés.

Validation préalable `tmp_9675758a`, exit 0. `tmp_8bc8de76`, exit 0 : r9,
25 cas (cinq scènes × cinq profils), sept retours par cas, 150 rejets attendus,
destruction précoce/tardive et continuation douze sous-pas PASS. Champs et pixels
exacts, aucune copie vivante/double destroy. Lecteur indépendant : 50 champs
scalaires, 100 PNG et 25 ZIP/CRC. Rapport SHA `7e7401a3142caff2…`,
runtime `d17970ecf0a97a05…`, sources+fixtures `a93a7edcbcd8e878…`, figés.
930 warnings de préparation conservés, aucune erreur page/GPU.

`tmp_5c79d8f0`, exit 0 : 16 cas mock et 29 corruptions CPU, validation projet,
types/build et formulaire natif sur `a9d57b495fde3b97…`, 54 outputs
`71edbc554e410451…`. Identité du renderer attestée ;
24 PNG / 12 s reçus, annulations bouton/Échap, erreur PNG, pixels restaurés,
atlas et sidecar API PASS. Natifs Safe/par défaut ; F1–F5 et les cinq profils
sont qualifiés localement dans la fixture Chrome, pas dans le formulaire natif.
Pas de nouveau React Doctor ; source de simulation inchangée dans les fixes
visuels, aucune promotion de coût ou de look.

Les tentatives r7/r8 passent les champs mais sont refusées par le lecteur pixel.
La nouvelle observation situe le film déplacé de 8 cm et le tableau de couleurs
détaché de la géométrie. Pilotes corrigés puis r9 passent ; lecteurs rejetés,
interruption d’un diff trop volumineux et erreurs de protocole sont documentés.

Checkpoint portable complet, R5a/R5c, R2d complet, R4 et R6/R7 demeurent ouverts,
ainsi que matrice native finale et gate Windows/NVIDIA. L’objectif R0–R7 reste
actif. `tmp_48c2f57d`, exit 0 : validation projet après réconciliation,
identité de build vérifiée, manifeste source de 919 fichiers régénéré et contrôlé.
La consignation de cette preuve est suivie d’une nouvelle écriture/lecture du manifeste.


### R5c — recette exportée et contexte Three.js partagé

[Dossier de preuves](./CONFIGURATION_INTEGRATION_R5C_2026_10_10.md).
Configuration v1 à deux fichiers, bundle 2/scène 6/API 10 conservés.
Validation avant allocation, recette à zéro en pause et champs vides,
assets embarqués, look et source maintenue versionnés. L’hôte garde
renderer/device, caméra, boucle et taille ; retrait du root avant fence,
cleanup des ressources propres et réservation synchrone du renderer.

Validation préalable `tmp_76be9be2`, exit 0. Pilotes Safe/cinq scènes et
High/Reference passent. r4/r5 refusés par un reload Vite pendant une édition
de l’exemple ; r6 se déroule avec tous les fichiers figés. `tmp_ec0b6cdb`
passe 25 cas et 25 reimports, huit gardes, trois corpus lifecycle : buffers
stables 7, textures 0, doubles destructions 0, mémoire driver non mesurée.
Rapport `a12e18ae52415403…`, sources runtime `58628ad8a3b40b5d…`,
campagne `2c273707dcfc0483…`. Lecteur : 50 PNG et 25 bundles,
assets/recettes décodés ; 17 corruptions de rapport et corruptions du format
CPU rejetées. 1 887 warnings de préparation, aucune erreur page/GPU.

Validation projet, types, desktop et exemple compilés PASS ; Doctor 84/100,
trois diagnostics préexistants. Build `7af579eecb0766e0…`, 57 outputs
`fa30959538b89ee8…`. Le parcours compilé reçoit les deux fichiers, réimporte,
refuse une version future sans mutation, annule une compute encore en attente,
retire pendant une fence retardée et conserve le décor ; layout 560 px/focus PASS.

Le job r6 termine exit 1 sur le premier contrôle de temps natif. Ce FAIL reste
archivé (6,966667 → 0,016667 s HUD), cause non établie. `tmp_e613f4af` et
`tmp_9553cd28`, exit 0 : replays natifs à 3,266667 et 8,033333 s, neuf fichiers
reçus chacun, 24 PNG/12 s, annulations, erreur PNG, atlas, métadonnées API,
temps et pixels exacts ; menu configuration activé au clavier et SHA apparié.
Le temps immédiat est correct dans les deux replays, sans expliquer le FAIL.
Lecture indépendante de la configuration reçue et contrôle des fichiers de build PASS.

R5c livre ce contrat/local exemple ; l’anomalie native, qualification globale,
checkpoint portable complet, R5a, R4, R6/R7, matrice finale et Windows restent
ouverts. L’objectif R0–R7 reste actif. Le manifeste est régénéré après ces
preuves, avec validation projet finale et contrôle de provenance.


### R4a Collecte amortie des bornes

[Dossier de preuves](./COLLECTE_AMORTIE_R4A_2026_10_10.md). Le corps dye
est partagé avec un nœud de collecte des mêmes champs A quantifiés, union
flamme/densité et vitesse globale. Barrières atteintes par les lanes de bord,
clear/finalisation historiques, un dispatch retiré au chemin F6 séparé.
Prototype transitoire désactivé ; dense, pression et collisions conservés.

Prévalidation `tmp_63d08d64`, exit 0. Type BitcastNode corrigé puis pilote
edge : neuf cas/shader/scheduler PASS ; le validateur complet refuse ce
pilote partiel avec exit 1. `tmp_2aabdaff` et `tmp_6844b73b`, exit 2 : deux
campagnes complètes figées, chacune 18 cas couverture, huit cas Torche/Jet
Safe/Équilibré et deux transports, trois routages/120 sous-pas. Cinq champs
bit-identiques, 24 PNG reçus/décodés, 14 corruptions rejetées, nettoyage des
cinq phases confirmé, aucune erreur page/GPU ni reload. Runtime
`0ada19f8df9288e9…`, campagne `05269ab60a245e87…`, 353 fichiers archivés.

81 séries de 80 soumissions par replay, coût dye+flamme et toute préparation :
ratios appariés localisés immobile/mobile 0,899/0,882 puis 0,907/0,872 ;
plein 1,198 puis 1,150. Critères de gain/bruit localisés PASS, plein NO-GO.
R4a clôt cette expérience en NO-GO de promotion ; R4b non ouvert.
Aucun p95 de frame entière ni gain Windows promis.

`tmp_a49a41cd` passe lecteur, projet/types/build web puis exit 1 sur la
base de build native attendue. `tmp_d15be71b`, exit 0 : compilation desktop
relative/provenance et parcours natif par défaut PASS, build
`ba937ca40bbfdd04…`, outputs `3db746c537dd9d76…`.
24 PNG/12 s, neuf téléchargements, temps 8,016667 s/pixels restaurés
exactement, annulations/erreur/atlas/configuration clavier PASS.
Ce natif n'active ni F1 ni R4a. L'anomalie historique R5c n'est pas expliquée.

R5a, qualification visuelle/native restante R1/R2, portable checkpoint,
matrice finale R0b et Windows R0c, puis gates R6/R7 restent ouverts.
L'objectif complet R0–R7 demeure actif.

### R5a — Forces de scène, reprise du 11 octobre

[Dossier de preuves](./FORCES_R5A_2026_10_11.md). Vent/Vortex/Impulsion, huit
forces maximum, horloge simulée et noyau historique inactif conservé.
Writer/autosave 7, lecteurs 1–6 et bundle2 ; parser, migrations, clones
historiques et corruption avant allocation testés. Vignettes anciennes
archivées, six recaptures réelles staged puis installées après fermeture.

Douze cas shader et six Torche/profil off/on/replay, 18 PNG reçus/décodés,
champs finis et replay exact, nombre de dispatches conservé ; GPU final
`tmp_c3735d87`, exit 0. Natifs intermédiaires permettent de corriger focus
à la limite8 et champs numériques trop étroits. Parcours final natif
`tmp_4a4f8fb3`, exit 0 : contrôles, histoire, sauvegarde/restauration
explicite, bake/horloge/pixels et six téléchargements/configuration PASS,
panneau560 mesuré. Validation/types/build `tmp_7d8f8541`, exit 0 ;
React Doctor84, trois warnings connus. Build `fee28554ee05e3af…`, runtime
`a0ef607744131b6a…`. La régression native par défaut Safe/Torche passe (`tmp_0e5f97ad`, exit 0) :
neuf téléchargements, 24 PNG/12 s reçus, annulations/erreur et restauration
exacte ; preuve distincte des exports avec forces.

R5a complet (sources/recettes animées, scènes et comparaisons), portable
checkpoint, qualification restante R1/R2, matrice finale R0b, Windows R0c
et gates R6/R7 restent ouverts. L'objectif entier R0–R7 demeure actif.

### R5a — sources directionnelles et recettes, 11 octobre

[Tranche et limites](./SOURCES_DIRECTIONNELLES_R5A_2026_10_11.md). Onze cas
élémentaires, quatre mélanges, huit cas Safe/Équilibré et 40 PNG reçus, replays
exacts de quatre champs et transforms inchangés. Quatre recettes dans la boucle
native, réglages, sauvegarde locale 8, historique, refus hors borne et vue
560 px passent. Six fichiers natifs reçus, bake avec temps/pixels restaurés.
Les forces existantes et le parcours PNG par défaut sont rejoués PASS :
24 PNG / 12 s, annulations bouton/Échap/erreur, atlas et configuration.
Tout est séquentiel sous Portly `tmp_988a4b0f`, exit 0, build `9faf459a6854feac…`,
sources `dcda386b327b24f3…`. Le build `tmp_04429989`, typecheck et contrats ciblés
passent. `validate:project` passe via `tmp_eb66d340` puis `tmp_c58c4c37` ; une
vérification finale suit la réconciliation documentaire. React Doctor reste
84/100, trois avertissements existants (`tmp_5d957c6a`).

Le premier lancement du vérificateur GPU est arrêté avant navigateur par un
import PNG absent ; le décodeur déjà disponible dans Playwright est ensuite
utilisé. Les images r2/r3 et les premiers essais natifs restent conservés.
Les vérifications natives attendent le retour de commande moteur et utilisent
un sélecteur d’en-tête limité à l’inspecteur sélection. Les sources runtime
ne changent pas pendant la campagne finale. Aucun résultat d’essai interrompu
n’est promu en PASS.

R5a reste ouvert pour la comparaison de prises et une qualification visuelle
indépendante (fumée peu contrastée sur studio sombre), la séquence longue et
la continuation du checkpoint propres aux sources animées. Matrice finale
8×2 et cinq profils non exécutés sur ce build ; Windows/NVIDIA non exécuté.
Le mandat R0–R7 reste entier, R6/R7 restent conditionnels aux gates annoncées.

Vérification finale R5a : `tmp_4b44995b`, exit 0, `validate:project`, typecheck,
identité de build et manifeste 964 fichiers PASS. Archive runtime/campagnes
720 fichiers ; empreinte runtime identique aux rapports GPU et au build natif.

### R5b — provenance de source et séquences longues, 11 octobre

Le sidecar global seul ne distinguait pas deux sources locales différentes.
Ajout de `bakeSource` v1 dans le JSON existant, avec document froid réel v8,
sans timestamp ni champs GPU. Lecteur des anciens fingerprints JSON et
refus de méthode/version/état/borne invalides. CPU et typecheck PASS après
prévalidation `tmp_7bed06ea` ; build complet `tmp_33a31411`, exit 0, sources
`b1412b51933da423…`, build `de3f1f4cc9ae3a69…`.

[Preuves et portée](./PROVENANCE_SOURCES_BAKE_R5B_2026_10_11.md) : vingt cas
quatre recettes × cinq profils, restaurations de tous les champs/buffers
initialisés et pixels exacts ; douze pas futurs égaux au témoin indépendant,
impulsion traversée à 2 s. Quatre séquences longues Safe, 96 PNG reçus.
Jet/fumée natifs : 48 PNG / deux séquences de 12 s, neuf téléchargements par
parcours, annulations et restauration PASS. `tmp_0afb4a10`, exit 0. Lecteurs
indépendants `tmp_c4bc04d8`, Blender 5.2.1 CPU `tmp_a9e44153`, exit 0, chacun
avec jet et fumée. Default/forces rejoués via `tmp_3e642399`, exit 0.

Le premier reçu pilot GPU passe ; son vérificateur clock strict échoue sur
l’arrondi flottant de 1 s. La comparaison conserve la tolérance déclarée
10⁻⁹ s et exige le même numéro de sous-pas, sans modifier les données reçues.
Garde CPU figée : vingt checkpoints et quatre séquences longues, vingt
corruptions refusées (`tmp_9a9291cc`), sans prétendre rejouer les shaders.
Les premiers reçus du lecteur sont archivés et leurs captures restent identiques.

Checkpoint portable, comparaison visuelle et fumée sombre, qualification
native cinq profils, performance native finale 8×2 et Windows/NVIDIA restent
ouverts. R6/R7 conservent leurs dépendances ; aucune qualification physique
n’est déduite de la copie byte-exacte ou des imports PNG.

Vérification finale R5b : Portly `tmp_579ab5ed`, exit 0, validation projet,
typecheck et identité du build de3f/b141/be268. Archive immuable de 728 fichiers
(runtime 352 + campagnes), empreinte runtime vérifiée ; détails et manifeste
dans le document de provenance ci-dessus.

### R5c — sources et intégration partagée, 11 octobre

[Preuves détaillées](./INTEGRATION_SOURCES_R5C_2026_10_11.md). Aucun changement
runtime : sources b141, build natif d’entrée de3f. Nouvelle campagne des quatre
recettes × cinq profils, 300 sous-pas (2,5 s), hashes de vitesse/dye et cinq
textures pression/flamme niveau 0 identiques au rejeu après réimport. Direction
indexée au temps, root statique, sources/forces préservées, huit gardes et
lifecycle PASS. Deux paires jet/fumée réellement téléchargées par l’app sont
lues sans substitution, options natives par défaut conservées.

L’exemple compilé reçoit ces mêmes paires par contrôle de fichiers, les lit,
exporte deux nouveaux fichiers et les réimporte. Version future, annulation
pendant compute soumise, root retiré avant fence et layout/focus 560 px PASS.
44 PNG / 22 bundles reçus et huit captures de l’exemple lus indépendamment ;
vingt corruptions de verdict rejetées. Qualification `tmp_9406e16d`, exit 0 ;
validation/compilation préalable `tmp_47989ffa`, gardes figées/types
`tmp_6bc54f11`, exit 0. Premier pilote sans caméra refusé ; runner corrigé,
pilote `tmp_a18ae4a3` PASS. Reçus échoués conservés.

Les 25 cas numériques historiques gardent leurs anciennes sources. Fumée
sombre peu contrastée, comparaison visuelle Fire Pro, checkpoint portable,
matrice finale de performance et Windows/NVIDIA ouverts ; pas de preuve
physique ou d’achèvement global R0–R7.

Validation finale `tmp_fe700e74`, exit 0 : projet complet, types et identité
du build principal inchangée. Archive runtime/campagnes/exemple de 737 fichiers,
empreinte runtime b141 vérifiée. La prochaine intention locale porte sur la
comparaison visuelle des sources avec Fire Pro ; la certification de performance
R0b sera rejouée sur le runtime final figé. Le mandat complet R0–R7 reste actif.

Rejeu R5c avec collecteur GPU : le reçu r1 omettait les callbacks internes du
fixture dans son verdict. Ajout de leur collecte après fence/événements, et
collecteur natif avant import des sources dans l’exemple compilé. Vingt cas
et deux consommateurs rejoués, `tmp_f53ccb08`, exit 0, tableaux d’erreurs
vides ; r1, première archive et premières validations restent historiques.
Le bootstrap Torche de l’exemple précède son collecteur ; aucune preuve
d’absence d’erreur de ce bootstrap n’est déduite du tableau natif.

Validation finale R5c r2 `tmp_ddd1046d`, exit 0 : projet complet, garde CPU
21 corruptions, types et identité du build principal. Archive r2 immuable
de 737 fichiers, runtime b141 vérifié ; détails dans le document R5c.

### Calibration visuelle des sources — 11 octobre

[Preuves et limites](./CALIBRATION_SOURCES_VISUELLES_R1_2026_10_11.md). Douze
états / 168 PNG, recette chargée pixel-identique au candidat choisi ; trois
champs niveau 0 identiques à la baseline b141. La fumée reste à chaleur/fuel
zéro, sa lampe chaude prescrite est supprimée. Jet 26/3,5, caméra de face à
l’intérieur de la salle. Ray budgets conservés, aucune modification shader.
Build d2df/1a4d via `tmp_f8a4747d`, exit 0. Visuel/coût PASS puis expiration
native : `tmp_b3eb3e5a`, exit 1. Deux replays de coût dispersés, aucun gain
global annoncé. `tmp_cf99f16a`, exit 0 : capture Electron, sauvegarde clavier,
quatre recettes et deux séquences de 24 PNG réellement reçues. Lecteurs
`tmp_45b339f0`, exit 0. Essais natifs r1/r2 conservés. La bibliothèque ouverte
masque une partie du début de la source : prochain travail UI/prises, avec
détail, matrice finale et Windows distincts. R0–R7 restent le mandat complet.

Vérification finale de calibration : `tmp_3f499e0b`, exit 0, validation
projet/types/identité du build. Archive actuelle 739 fichiers, runtime 1a4d
vérifié ; copie baseline b141 vérifiée séparément. Les valeurs sauvegardées
antérieures restent conservées. Le mandat R0–R7 demeure actif.

### R5a — prévisualisation dégagée au lancement

[Contrat et preuve native](./SOURCES_DIRECTIONNELLES_R5A_2026_10_11.md),
build e9f8/41b8. Un seul fichier d’interface modifié : le lancement replie
le panneau et conserve le focus sur son bouton ; réouverture et restart
restent disponibles. Validation avant `tmp_0baf68fd` et après/build/type
`tmp_00df81ab`, exit 0. React Doctor reste 84/100, trois avertissements anciens.
Native `tmp_a9d77b30`, exit 0 : cinq parcours, dix PNG, clavier et largeur
560 de test ; revue des reçus `tmp_4a9115a8`, exit 0. Premier échec de timing
de publication d’adaptateur conservé dans `native-r1`, sans modification
produit entre les deux passages. Sources figées pendant la campagne.

Le comparateur de prises reste à livrer ; l’A/B Look actuel n’en tient pas
lieu. Grain, détail, R0b final, R0c Windows et dépendances R6/R7 restent ouverts.
Aucune promotion de qualité ou preuve de fluidité/physique dans ce lot.

### R5a — comparateur de prises utilisateur

[Contrat et preuves](./COMPARAISON_PRISES_R5A_2026_10_11.md) : 018e/8965.
Deux photos en pause, documents de scène 8, sources/forces, caméra, profil et
temps simulé conservés. Rendu et palette proposent la comparaison, ses écarts
et le ZIP d’images/rapports v1. Session bornée à deux images CPU, sans modèle
ni continuité GPU prétendue. Aucun shader/solveur ou format de scène changé.

Avant `tmp_1e415232`, après/build `tmp_6cf05988`, native `tmp_7a9c01a4` :
exit 0. Dix-huit refus CPU, reçu ZIP CRC/SHA/décodage PNG, reference A et
restauration B exactes, concurrence refusée, erreur/Échap et clavier/560 px
PASS. React Doctor final 84/100, trois avertissements anciens. Le passage
fonctionnel r1 garde son build avant polish ; pas de résultat transféré.

R5a comparaison maintenant disponible localement. Détail, calibrations de
scènes/profils restantes, checkpoint portable, R0b final, Windows et R6/R7
restent dans le mandat complet. Aucun gain de FPS ou résultat physique déduit.

### R5a — texte exporté borné et suivi resize

Build 1c91/903d : le texte réellement écrit est borné et le refus du rapport
conserve les prises. La comparaison des paramètres est mémorisée par les
prises. `tmp_68d7f522` validation/types/build/Doctor, exit 0 ; 20 refus CPU.
Native complet `tmp_bf92f8a5`, exit 0. r3 avait vérifié les prises mais échoué
sur Look A/A immédiatement après resize ; r4 imposait une égalité CSS/buffer
incorrecte d’un pixel. Les rapports restent archivés. r5 attend cinq frames
stables du canvas et obtient A/A exact ; la cause sans stabilisation demeure
à diagnostiquer. Aucun changement moteur dans ce correctif.

## R0a — correction de répétabilité Look du 11 octobre

[Preuve détaillée](./CAPTURE_LOOK_FRAMES_R0A_2026_10_11.md) : le défaut existe
sans resize ; le candidat PassNode par rendu échoue par récursion et est
retiré. Le driver utilise ensuite les frames et callbacks publics de Three,
avec plaque CPU bornée et attente explicite. Le test d’attente était rouge
avant correction ; sept cas de lifecycle CPU passent après correction.

Build cab8/2b21, Portly tmp_42eb1620 : typecheck, build et provenance PASS.
Portly tmp_d71729f1 : 140 A/A, cinq A/B, 290 PNG reçus/décodés ; Portly
tmp_0bdb25a1 : 40 A/A après resize, erreur réelle d’encodage, refus pendant
resize, still restauré exact et boucle reprise. Le scénario des prises
reçoit de nouveau ses fichiers et passe focus/Escape à 560 pixels.
Traces privées/politiques expérimentales retirées ; formats/simulation
inchangés. La qualification physique, les cinq profils complets, la matrice
finale et Windows restent ouverts. Le mandat R0–R7 n’est pas terminé.

## R2 — étude du grain du jet à champs figés, 11 octobre

[Protocole et reçus](./ETUDE_GRAIN_JET_R2_2026_10_11.md) : quatre décalages de
départ des rayons, Safe/Équilibré, 1/3/8 secondes, fonds clair/sombre.
252 PNG, 48 A/A exactes, trois champs/horloge exacts, restauration et scratch
PASS. Coût : 720 frames complètes à deux sous-pas fixes, trois tours alternés ;
champs de fin/mémoire exacts, timestamps indépendants vérifiés.

NO-GO visuel : centrer/réduire le jitter échange du grain contre des stries
Safe et ne restitue pas le détail des langues. Aucun gain de coût stable
retenu. Runtime cab8/2b21, budgets/formats/défauts inchangés. Hypothèse suivante
à isoler : longueur utile échantillonnée dans le domaine. R2, baseline finale,
Windows et mandat complet R0–R7 restent ouverts.

## R2 — option Filtre léger du 11 octobre

[Étude et reçus](./FILTRE_LEGER_R2_2026_10_11.md) : mode transmittance réel déjà
borné, piste legacy retirée sans run GPU. 312 PNG à 1/3/8 s, 96 A/A et douze
rollbacks exacts sur sources 2b21 ; trois champs/horloge exacts. Le gaussien
0,18 est ajouté comme choix manuel, sans modifier les budgets demandés, la
configuration de bibliothèque ou le défaut. Nouveau catalogue séparé pour
préserver les empreintes attestées ; test initial de config refusé et conservé.

Build 64a3/6d4b, types/build/provenance PASS, Doctor 84 inchangé. Native r6 :
40 A/A et 80 PNG relus, clic/palette/560px forcés, sauvegarde et restauration
explicites après reload, reprise depuis temps logique enregistrée PASS. Rejeu
complet : vingt A/A supplémentaires, erreurs/resize/still/prises PASS. Coût
courant : 360 frames préchauffées, champs/mémoire exacts, surcoût Safe ; aucune
SLA/FPS ou preuve Windows déduite. R0b final, R2 restant et mandat R0–R7 ouverts.

## R0b — matrice native courante du 11 octobre

[Résultats et reçus](./BASELINE_ROADMAP_2026_10_11.md) : 64a3/6d4b inchangé,
80 fenêtres/16 cellules puis 97 JSON reçus et relus indépendamment PASS.
40 fenêtres Safe sous seuils ; agrégé p95 18,2–18,3 ms. Équilibré sans SLA,
turbulence 45,9 FPS / 44,0 s abandonnées et huit émetteurs 52,1 FPS / 14,4 s.
Pertes de device et erreurs renderer : zéro rapporté. Budgets/grilles effectifs,
rAF bruts, SHA-256, GPU/mémoire estimée et fenêtres non superposées vérifiés.

Portly `tmp_d76abfa6` avant, `tmp_bc25eb4f` campagne et `tmp_0522b2ca` lecteur,
exit 0. `tmp_650b3083` est une préparation refusée avant la première fenêtre,
dossier parent absent, reçu conservé. Aucun changement runtime. Défaut
uniquement ; le filtre manuel, autres options/profils, exports, R0c Windows
et mandat complet R0–R7 restent distincts et ouverts.

## R2d — jet ancré et contexte lumineux, 11 octobre

[Reçus et décisions](./JET_ANCRE_ECLAIRAGE_R2D_2026_10_11.md) : huit cas Jet
1/3/8 s + fumée 3 s Safe/Équilibré, deux contrôles Safe. 176 PNG / 88 A/A,
45 réponses GPU/double et trois champs niveau 0 relus PASS ; RGB fumée zéro.
Surface max deux codes, grands écarts composite Safe dus au contexte sans
lampe analytique, retirés par une clé visible zéro. Pilotes corrigés pour
objets de contrôle nouveaux et prise de scène seule, sans modification runtime.
6d4b et baseline R0b du défaut conservées. Défaut off, NO-GO de promotion ;
coût courant/native/exports/autres profils et mandat complet ouverts.

## 12 octobre — R2, contexte volumétrique vide

[Correction ciblée](./VOLUME_SANS_LAMPE_R2_2026_10_12.md) sur a188 : guard
NodeMaterial vide contourné par contexte TSL public, 320 PNG/160 A/A relus
et rollback réel. Moteur jet/fumée, 45 réponses exactes et champs inchangés.
Le nouveau runtime invalide la portée courante de R0b 64a3/6d4b ; prochaine
intention : qualification native et nouvelle matrice. R2d off, coût/exports
ouvert ; R0c et mandat R0–R7 ouverts.

## 12 octobre — recertification db3b/a188 et coût ancré

[Matrice native R0b](./BASELINE_ROADMAP_2026_10_12.md) : 80 fenêtres/97 JSON,
93 611 rAF relus, 40 Safe sous seuils ; Équilibré sans SLA.
[Coût R2d](./COUT_JET_ANCRE_ECLAIRAGE_R2D_2026_10_12.md) : 4 840 frames/40 fenêtres,
champs tenus exacts et marqueurs relus ; dispersion Safe/masqué Équilibré
NO-GO, prototype off. Pas de modification runtime dans cette qualification.
Native/full simulation cost, cache exports et tous profils ouverts ; R0c
et R0–R7 ouverts. Prochaine intention : exports/intégration sur build figé.

## 12 octobre — qualification courante des sources R5

[Exports et intégration R5 du 12 octobre](./EXPORTS_INTEGRATION_R5_2026_10_12.md) :
db3b/a188 inchangé, quatre sources × cinq profils GPU, 20 checkpoints + quatre
longues et 20+2 intégrations PASS. Jet/Fumée Safe : 18 téléchargements, 48 PNG,
lecteurs HTML/Blender et deux consommateurs compilés PASS. Portée native
limitée à ces deux recettes Safe ; caches opt-in, autres profils natifs,
qualité visuelle finale et Windows restent ouverts.

Runtime inchangé. Lecteurs indépendants, champs/pixels exacts et continuation
douze pas, checksum/configuration froide, annulations et hôte partagé vérifiés.
Aucun transfert de preuve historique par inférence. Les warnings sont conservés ;
jet granuleux/fumée sombre observés, sans qualification esthétique finale.
Jobs tmp_ab734d39/tmp_ee50acf1/tmp_610c732a/tmp_991098e4/tmp_36679285 exit 0.
R0b défaut conserve sa portée ; R2d off, coût complet, Windows et R0–R7 ouverts.

## 12 octobre — exports natifs R5 sur cinq profils

[Exports natifs des cinq profils R5](./EXPORTS_NATIFS_5_PROFILS_R5_2026_10_12.md) :
db3b/a188 inchangé, quatre sources × cinq profils par défaut, 20 parcours,
180 téléchargements et 480 PNG reçus/relus PASS. R1 a échoué en capture UI,
trois probes PASS et R2 complet PASS ; timeout non expliqué, aucune correction
runtime prétendue. Scènes guidées, options/cache lumineux et Windows ouverts.

Couverture des paramètres/grilles par défaut, annulations, erreurs, pixels
restaurés, fichiers et lecteurs effectifs. Outils seuls modifiés ; R0b
conserve son build/contexte. Le manque de lumière finie dans l’exemple est
identifié pour le prochain lot ; aucun changement déjà livré à ce titre.
R0c et le mandat complet R0–R7 restent ouverts.

## 12 octobre — lumière de l’hôte dans l’exemple R5c

[Éclairage de l’exemple Three.js](./ECLAIRAGE_HOTE_INTEGRATION_R5C_2026_10_12.md) :
spot blanc et routage temporaire layer 10, fumée froide lisible ; 20 cas,
440 PNG/200 A/A et 60 paires de champs niveau 0 exactes. Deux consommateurs
compilés et exception/réimport PASS. Main db3b/a188 inchangé ; coût, autres
scènes/cache et Windows ouverts.

Spot réel utilisé comme référence après un écart inter-instance d’un code ;
AA/champs restent exacts. Réceptions compilées et masques restaurés vérifiés,
hostrenderer/device préservés. Échecs de comparaison/réseau conservés.
R2d off, autres lots et gate Windows ouverts ; aucune promotion globale.

### 12 octobre — R5 sorties des scènes guidées

[Exports natifs des scènes guidées R5](./EXPORTS_SCENES_GUIDEES_R5_2026_10_12.md) :
Nappe/Bois/Pièce × cinq profils par défaut, 15 parcours, 135 téléchargements
et 960 PNG sur 32 s reçus/relus PASS ; modèles et stills restaurés vérifiés.
R1 dirty après capture conservé, v2 observe l’état stable sans correctif runtime.
Alpha par luminosité : matte des décors, cache, intégration guidée et Windows ouverts.

Portly `tmp_218798c6`, exit 0, revue comprise ; runtime db3b/a188 inchangé.
Le premier passage `tmp_e31fa9fc` échoue après cinq couples sur le diagnostic
dirty post-still de Pièce/Safe. Deux probes de séquence et deux de still
passent ; cause exacte non reproduite, aucun correctif shader revendiqué.
Le protocole v2 observe 600 ms et trois samples ready, borne cinq secondes ;
pilote Pièce/Safe et quinze cas passent. Tous les essais restent conservés.

### 12 octobre — R5c scènes guidées natives dans un hôte

[Intégration des scènes guidées R5c](./INTEGRATION_SCENES_GUIDEES_R5C_2026_10_12.md) :
quinze paires natives sur cinq profils, replays de 3 s, 105 paires de hashes
GPU niveau 0, états VFX et 75 PNG relus PASS ; trois consommateurs compilés
Safe et annulations/retraits PASS. Runtime inchangé ; cache, matte, look, coût
et Windows ouverts.

Portly `tmp_b26f671f` et `tmp_c9dbe41e`, exit 0. Les deux erreurs
de préparation sont conservées ; aucune correction shader ou runtime.

### 12 octobre — cache R2d et exports du moteur

[Exports du moteur avec cache actif](./EXPORTS_CACHE_ECLAIRAGE_R2D_R5_2026_10_12.md) :
35 recettes/profils, 140 images, 210 buffers bruts et 4 410 hashes de
restauration relus PASS. Runtime db3b/a188 inchangé, défaut off/coût NO-GO ;
matte, look, cache natif/réimport GPU et Windows ouverts.

Campagne tmp_2eda1f36 et revue tmp_30e1533e, exit 0. Sept parcours par cas
conservent champs/cache ; continuation douze pas et configurations reçues
relues. Hypothèse erronée du lecteur MacCormack corrigée, échec conservé.
Aucune promotion ou modification runtime.

### 12 octobre — couverture alpha R2/R5

[Couverture alpha des exports](./COUVERTURE_ALPHA_EXPORTS_R2_R5_2026_10_12.md) : c9f0/4465, décors sombres et fumée non éclairée
préservés ; 24 PNG des trois formats, 35 cas cache de développement et trois
scènes guidées natives Safe PASS. Les preuves db3b/a188 restent historiques ;
R0b courant, autres profils natifs, détail/coût, cache natif et Windows ouverts.

La modification d’une fixture pendant la première campagne provoque un reload
Vite après 30 cas ; passage conservé, runner instrumenté puis fixtures figées.
La fuite d’une texture possédée lors de destruction tardive est reproduite et
corrigée avant le build. Pipeline tmp_f1fdc6a3 exit 1 après matrice/Nappe PASS (argument --out oublié) ;
reprise tmp_5426ccd3 et revue pixels tmp_fb75ff2a, exit 0. Preuves anciennes attachées à leurs builds ; le mandat R0–R7 demeure ouvert.

### 12 octobre — R0b du build alpha

[Baseline native du build alpha](./BASELINE_ALPHA_ROADMAP_2026_10_12.md) : c9f0/4465, 80 fenêtres, 97 JSON et 94260 intervalles rAF relus PASS ; 40 Safe conformes, Équilibré sans SLA. Défaut uniquement ; exports sur cinq profils en cours, options, coût complet et Windows ouverts.

Job tmp_bfa847dc, exit 0 ; protocoles et runtime figés. Le mandat complet et la gate Windows restent ouverts.

### 12 octobre — exports alpha natifs sur cinq profils

[Exports alpha natifs sur cinq profils](./EXPORTS_ALPHA_NATIFS_5_PROFILS_R5_2026_10_12.md) : c9f0/4465, sept recettes, 35 couples, 315 téléchargements et 1 440 PNG reçus/relus PASS ; trois reçus Safe du même build réutilisés et vérifiés. Défaut uniquement ; cache natif, intégration actuelle, look, coût et Windows ouverts.

Lanceur et lecteur échoués conservés ; 32 parcours nouveaux et trois reçus réutilisés. Relecture tmp_c62a2a08 exit 0 ; aucun changement moteur ou budget.


### 13 octobre — coût natif à viewport constant

[Mesure R0b/R1/R2](./COUT_PLEIN_VIEWPORT_R0B_R1_R2_2026_10_13.md) : runtime
**eb36/1597 inchangé**, 60 fenêtres/35 327 rAF relus, 30 Safe conformes et aucune
variation de dimensions observée. Durée de vie Équilibré : intervalles moyens
+8,5 à 11,0 % ; machine partagée, aucun coût causal isolé ni promotion du défaut.

Premier passage `tmp_7adadead`, exit 1 après trente fenêtres Safe valides :
attente de hauteur Équilibré erronée, arrêt avant sa première mesure. Protocole
original conservé ; reprise Équilibré seule `tmp_16fdb959`, exit 0. Lecteur
`tmp_b88cd17d`, exit 0, vérifie les deux versions et les reçus des quatre couples.
Aucune modification runtime, shader, format ou boucle par frame. Mouvement/look,
matrices courantes et gate Windows restent ouverts ; le mandat R0–R7 continue.


### 13 octobre — R1 / R0a, commandes stables et mouvement

[Tranche actuelle ace9/6334](./MOUVEMENT_OPTIONS_ET_BARRE_STABLE_R1_R0A_2026_10_13.md) :
la largeur Play/Pause déplaçait la barre et le canvas ; CSS borné, seul fichier
runtime changé. 32 états natifs/quatre largeurs/deux profils relus, puis douze
cycles/quatre vidéos/72 PNG/36 A/A et retours exacts. Index des vidéos originales
sans accélération, 1 970 échantillons/96 PNG dérivés relus. Look non approuvé ;
coût et matrices actuels/Windows ouverts, preuves eb36/1597 historiques.

Pilote bookmark, variation de layout et sélecteur d’injection erroné conservés.
Build tmp_d69a7595, campagne tmp_2d72e187, relectures tmp_710dda4d et
index/relecture tmp_5c5aa87d/tmp_ed4b18b0, exit 0. FFmpeg rawvideo absent,
fallback navigateur sans réencodage. R0–R7 restent ouverts ; prochaine
expérience, budget de marche du rayon sur champs figés.

## 13 octobre — budget de raymarch natif du jet

Budget du jet : ace9/6334 inchangé, 168 PNG/84 A/A et douze retours exacts ; 30 fenêtres/13 766 rAF relus. 128 pas atténue le grain Safe ; Équilibré +20,8 à 23,7 % d’intervalles moyens sous charge partagée. Défaut conservé, look/mouvement/options complètes, matrices générales et Windows ouverts.

La campagne sépare pas et échelle interne à temps sauvegardé fixe dans chaque
série ; les options sont séparées. Le pilote initial échoue sur des champs de
métriques absents de `getRuntimeHealth`, puis l’attente utilise les budgets
effectifs de `getState().metrics`. Protocoles/erreurs conservés, aucun changement
runtime. Lecteurs indépendants : images `tmp_b131f8f0`, coût `tmp_77ff9efe`,
exit 0 ; prévalidation `tmp_de2d815c`, exit 0. Les rapports de coût ne sont ni
une baseline générale ni une attribution isolée, et 128 pas ne clôt pas le look.
Le palier manuel existe déjà ; prochaine expérience : loi optique à budget fixé.
[Protocole, planches et résultats](./BUDGET_RAYMARCH_JET_R2_2026_10_13.md).

## 13 octobre — absorption et émission compensées natives

ace9/6334 inchangé ; 260 PNG/130 A/A et vingt retours exacts relus. Absorption isolée à émission compensée ; Fumée froide à chaleur positive distincte du témoin zéro. 30 fenêtres/12 679 rAF ; Équilibré compensé +10,6 à 11,3 % à 128 pas, machine partagée. Look NO-GO, défaut et matrices générales/Windows ouverts.

Le tour précédent constitue un progrès : il a séparé budget du rayon et
résolution, reçu/relus les images et changé la prochaine intention. Cette
tranche identifie ensuite le couplage opacité/émission du matériau et conserve
son coefficient 3,6 pour isoler l’absorption. Quatre parcours Torche/Jet et deux
sources de fumée sont reçus ; le témoin zéro est poursuivi seul après deux
refus de protocole, sans rejouer les cinq cas acquis. Lecteur combiné
`tmp_87c7a73f` et coût `tmp_d34ba39f`, exit 0 ; prévalidation `tmp_122f3d41`,
exit 0. Aucun changement runtime, API ou format. Look non retenu, coût partagé,
mouvement à 1× et matrices générales ouverts. Prochaine ablation : palette et
loi d’émission sur la même prise. La source F1 par chaleur positive est une
limite suivie séparément ; aucun seuil de combustion arbitraire ajouté.
[Preuves et limites](./ABSORPTION_COMPENSEE_NATIVE_R2_2026_10_13.md).

## 13 octobre — palettes et pilote de lampe à champs en pause

ace9/6334 inchangé ; palettes Torche/Jet Safe/Équilibré et témoin fumée : 378 PNG/189 A/A/27 retours exacts ; pilote lampe Jet Safe : 26 PNG/13 A/A/trois retours exacts. Dix planches relues, look NO-GO ; normalisation de luminance de la rampe à isoler ensuite. Aucun preset ni défaut changé ; coût/mouvement, matrices générales et Windows ouverts.

Les recettes existantes sont utilisées dans le parcours natif avec 128 pas effectifs. Les deux contextes partagent les champs F1 en pause, sans sorties additionnelles ; le contexte optique off ne recertifie pas le défaut F1 off. Les deux pilotes antérieurs et leurs protocoles restent conservés. La lampe principale ne corrige pas le look de la prise Jet Safe ; sa variation ne retire pas le terme émissif lié à sa position. Le prochain test isolera la normalisation de luminance RGB sans changer simulation, sources ni formats. [Protocole et résultats](./PALETTE_ET_REPONSE_NATIVE_R2_2026_10_13.md).

## 13 octobre — expérience de luminance de la rampe

normalisation de la rampe seule/puis refroidissement : deux pilotes Jet Safe à 3 s, 80 PNG/40 A/A/seize retours exacts, quatorze paires de hashes de sept champs et 28 sorties numériques GPU relus. Look NO-GO dans cette portée ; prototype retiré, runtime ace9/6334 restauré exactement. Émission température/durée de vie à isoler ensuite ; coût/mouvement, matrices générales et Windows ouverts.

Le précédent tour a produit une matrice native de palettes et un pilote de lampe, puis changé la prochaine expérience. Cette tranche exécute le nœud réel du matériau, sépare la normalisation de sa fenêtre de refroidissement et vérifie les sept champs avant/après, les images et les entrées numériques. Aucun résultat natif ou de coût n’est déduit de ces pilotes de développement. Le rollback garde les autres modifications du dépôt. [Preuves et limites](./NORMALISATION_LUMINANCE_RAMPE_R2_2026_10_13.md).

## 13 octobre — amplitude et durée de vie

Prototype de facteur de radiance : 24 PNG/12 A/A/quatre retours, sept paires de champs et 332 cas numériques GPU relus. Optique off et champ marqué indisponible donnent le rendu historique exact. Jet Safe à 3 s reste rouge/diffus : NO-GO de rétention, quatre fichiers runtime restaurés. La couleur est la prochaine variable séparée. [Preuves](./RADIANCE_REFERENCE_DUREE_VIE_R2_2026_10_13.md).

## 13 octobre — coordonnée de palette isolée

Torche/Jet Safe/Équilibré 3/6 s et témoin fumée : 240 PNG, 120 A/A, 40 retours exacts, 70 paires de hashes de sept textures et 432 cas numériques GPU relus, variable Tlook préservée. Six planches examinées : mélange plus doré, glow beige/gris, flou et stries persistants. Variante non retenue ; quatre fichiers restaurés exactement, aucun défaut ou format modifié. Coût/mouvement/natif du candidat non exécutés. [Preuves et limites](./COORDONNEE_PALETTE_FLAMME_R2_2026_10_13.md). Prochaine action : baseline native du défaut ace9/6334, puis exports et SDK courants ; diffusion du transport hypothétique seulement.

## 13 octobre — baseline native courante démarrée

Archivage des deux prototypes refusés : 1 498 fichiers vérifiés, runtime/dist et deux arbres candidats reconstitués ; INDEX `5beef007935393cb0c45cb123199f0a68c216ba9a8861cac45f1383051127b9b`. Validation/provenance/intégrité `tmp_9daeb628` et archive `tmp_b612b732` : exit 0. Campagne R0b `tmp_2198b1e6` lancée sur ace9/6334, 80 fenêtres demandées, état en cours sans qualification. Charge concurrente consignée ; matrice historique bf4c/fe60 conservée comme dernière qualification.

## 13 octobre — exports courants séquencés après R0b

Successeur Portly `tmp_83050234`, confirmé vivant : attente de `tmp_2198b1e6`, sans second job GPU pendant la baseline. Il exige exit 0 et relecture PASS de 80 fenêtres/97 JSON, puis vérifie build et hashes des neuf scripts avant les 35 couples d’exports ace9/6334. Protocoles et empreintes conservés ; aucune réception historique réutilisée. État en attente, aucune qualification déclarée.

## 13 octobre — intégration courante séquencée après exports

Successeur Portly `tmp_6ea35950`, confirmé vivant : attend le succès terminal de `tmp_83050234`, puis exige les deux revues d’exports courants (20 sources/15 guidées, zéro reçu réutilisé). Les onze fichiers de protocole/exemple sont conservés. Build et données attendus sont fournis explicitement aux lecteurs ; aucune modification des identités historiques par défaut. Compilation et aperçu temporaire Portly précèdent 35 replays hôte partagé et 35 consommateurs compilés ; route HTML vérifiée en SHA-256 et aperçu nettoyé. État en attente, aucune qualification déclarée.

## 13 octobre — enregistrement et archives préparés

Scripts d’archives du défaut courant et générateur de bilan depuis les revues reçues : syntaxe Node vérifiée ; pas encore exécutés sur les réceptions complètes. Successeur Portly `tmp_d10161d5`, confirmé vivant : attend le succès terminal de `tmp_6ea35950`, puis vérifie trois reçus terminaux, identités/hashes/80 fenêtres/35 exports/35+35 consommateurs avant toute qualification. Validation, manifeste et archives suivent ; les états des matrices courantes restent en cours/en attente. Protocoles de publication conservés. Aucun changement runtime, aucune qualification anticipée, gate Windows inchangée.

## 13 octobre — diagnostic isolé des scalaires préparé

Prévalidation/provenance `tmp_f032a263` exit 0. Oracle CPU indépendant : arrondis binary16, identité, translation entière, moments binomiaux et limiteur borné/affine, `tmp_19546fad` exit 0. Premier test `tmp_c9fa0507` exit 1 : hypothèse de conservation serrée du barycentre retirée ; la dérive reste une métrique, sans promesse conservative. La durée de vie est R32F, le dye RGBA16F.

Sonde des passes existantes et lecteur préparés, 48 cas Safe/Équilibré × trois axes × quatre Courants × deux chemins dye. Vie de flamme toujours semi-lagrangienne ; quatre phases explicites et 384 payloads Float32 décodés prévus. Unités de grille, vitesse constante, sources/pression/collisions/refroidissement/vieillissement exclus ; sept champs canoniques et uniformes restaurés, scratch complet non qualifié. Successeur `tmp_4c1dd0df`, confirmé lancé, attend la publication/archivage courante avant tout GPU. Aucun runtime modifié, aucune preuve GPU ou cause du flou déclarée.

## 13 octobre — socle courant reçu et relu

[Baseline courante](./BASELINE_DEFAUT_COURANT_R0B_2026_10_13.md) : ace9/6334, 80 fenêtres/97 JSON/89871 rAF, 40 Safe conformes ; Équilibré sans SLA, machine partagée. [Exports](./EXPORTS_DEFAUT_COURANT_R5_2026_10_13.md) : 35 réceptions fraîches/315 fichiers/1 440 PNG. [Intégration](./INTEGRATION_DEFAUT_COURANT_R5C_2026_10_13.md) : 35 paires partagées/245 hashes/175 PNG et 35 consommateurs compilés/70 fichiers/140 PNG. Défaut uniquement ; look, options complètes, physique et Windows ouverts.

Trois jobs séquentiels exit 0 ; provenance constante ace9/6334. Archives et validation finale suivent les réceptions. Le diagnostic analytique du transport est la prochaine intention ; aucune cause du flou ni rétention des prototypes de matériau n’est prétendue.

## 13 octobre — scalaires reçus et précision isolée

[Transport des scalaires](./DIAGNOSTIC_TRANSPORT_SCALAIRES_R3A_2026_10_13.md) : 48 cas/384 payloads Float32/14 paires de champs restaurés, vie R32F/dye RGBA16F ; modèle observé dans les bornes, six refus de l’oracle initial conservés. Diffusion en fixture, cause du look non prouvée ; aucun runtime modifié. Prochaine expérience : chemins dye existants Torche/Jet F1 on/off, mouvement et coût.

Collecte 48 cas sans erreur moteur ; chaîne exit 1 au lecteur initial, refus de nom puis six écarts numériques conservés. Petite sonde r1 wrapper 2D échoue, r2 wrapper 3D établi exit 0 ; conversion half vers zéro observée, filtre approximatif non exact. Lecteur observé tmp_30965cf2 exit 0, bornes inchangées ; aucune qualification physique/look/coût. Finalisation documentaire, validation et archive suivent.

Finalisation scalaires : validation/provenance/intégrité tmp_334bee41 et archive tmp_d3732c48 exit 0 ; 483 fichiers vérifiés, référence runtime 1 498 fichiers. INDEX `b9eab29c985a6f1f46056f33fa690fb5665418da1910c5303dca66445ca22fd8`. six refus initiaux conservés, modèle observé et portée scientifique limitée publiés ; source runtime inchangée.

## 14 octobre 2026 — bilan et pilote de transport du jet

Reprise des recherches Fire Pro/Houdini et bilan produit dans `docs/BILAN_RECHERCHE_ET_ROADMAP_2026_10_14.md`. Pilote Chrome/Apple Metal Jet Safe à 3 s : cinq configurations, 18 PNG/neuf A/A, deux retours optiques, 35 paires de champs conservés et un replay froid exact. Collecteur `tmp_4cdb9891` sortie 0 ; lecteur R1 `tmp_4a7e7fa1` sortie 1 sur le discriminant de caméra, lecteur R2 `tmp_1e5ddce7` sortie 0 après comparaison explicite de la pose. Les reçus et le refus restent conservés. MacCormack : somme de densité ×3,233 et chaleur ×2,553 ; changement de dynamique, sans qualification physique ni promotion. Torche/Équilibré, mouvement/coût et Windows non exécutés dans cette portée. Runtime ace9/6334 inchangé ; mandat R0–R7 ouvert. Prévalidation `tmp_94f078f9` sortie 0 ; validation finale consignée après réception.

## 14 octobre 2026 — matrice dye et pilote natif de mouvement et coût

La matrice Torche/Jet Safe/Équilibré à 3/6 s est relue : 20 configurations, 144 PNG/72 A/A, 16 retours optiques, 280 paires de hashes de sept champs et huit replays froids exacts. `tmp_e17c0c30` sortie 0, avec prévalidation. Le pilote natif Jet Safe fournit quatre cycles, une vidéo, 657 observations de métadonnées, 24 PNG/12 A/A et quatre retours exacts ; coût, 21 fenêtres/12 584 rAF, seuils Safe conformes, p95 18,1–18,7 ms. `tmp_bc3c129b` sortie 0, syntaxe/validation projet/collecteurs/lecteurs. L’index vidéo contrôle 631 échantillons de marqueur, quatre segments et 32 PNG illustratifs sans retiming ni réencodage ; `tmp_485f51c9` sortie 0. Les cibles de seek des illustrations ne sont pas présentées comme leurs PTS décodés exacts.

La hausse de densité/chaleur et le panache plus étendu accompagnent le gain de structures ; grain/bandes persistent. NO-GO de promotion, aucun runtime/preset/shader/format modifié. L’expérience ne mesure pas un coût causal GPU : fenêtres proches de 60 Hz, machine partagée. Torche/Équilibré en natif, autres profils/options, exports actifs, physique et Windows ouverts. Voir `docs/TRANSPORT_DYE_SCENES_ET_PILOTE_NATIF_2026_10_14.md`. Mandat R0–R7 actif.

## 14 octobre 2026 — couverture native dye et lissage MC

La campagne restante `tmp_93861e79` termine sortie 0. Synthèse indépendante : quatre cellules Torche/Jet Safe/Équilibré, 16 cycles/96 PNG/48 A/A, 16 retours, 3 075 observations, 84 fenêtres/47 935 rAF et 42 Safe conformes. Les trois vidéos restantes sont indexées et illustrées ; source vidéo inchangée. Deux jobs d’attente ont échoué sur l’observation Portly avant les mesures terminales (`tmp_2d38ad07`, `tmp_6c6680e6`) ; aucune mesure relancée. Les follow-ups absents ont été repris dans `tmp_11939054` ; synthèse et index réussis, puis diagnostic GPU en échec car même objet de contrôles repassé au moteur. Protocole échoué figé avant correction.

Reprise `tmp_7185b6f0` sortie 0 : nouvelle référence de contrôles et vérification des valeurs appliquées ; lissage classique MC à 3/6 s, Safe/Équilibré, budgets 128 et 40/56, 112 PNG/56 A/A, 28 paires de champs conservés, 24 retours, huit fallbacks optiques et huit références exacts. Deux planches relues ; lissage classique perd du détail, optique vie inchangée par fallback prévu. Runtime/presets/shaders/formats inchangés. NO-GO de promotion ; coût/mouvement de MC + lissage non exécutés. Suite R2b : prototype temporaire de reconstruction d’émission optique, sans nouvel opérateur de transport. Gates physiques et Windows/NVIDIA ouvertes ; mandat R0–R7 actif.

## 14 octobre 2026 — pilote de grille d’émission optique

Prévalidation `tmp_d53a48bd` sortie 0. Prototype QA de gaz seul, film direct et absorption inchangée ; premier pilote `tmp_94e3abfc` sortie 1 (quinze erreurs TSL vec3). Repro réduit et film seul rouge, correction des callbacks If sans retour implicite, fixture minimale `tmp_8ac48180` sortie 0. Scénario original `tmp_910c6105` puis lecteur `tmp_fc86f325`, sorties 0 : 224 centres actifs/192 fallbacks inactifs, gaz/film/HDR dans l’enveloppe, 12 PNG/six A/A, deux retours/deux références et sept paires de champs exacts. Planche relue : langues fines perdues à 128 pas, grain persistant à 40 ; NO-GO de promotion. Tous les échecs et protocoles avant correction sont conservés. Runtime ace9/6334/presets/formats inchangés ; prototype uniquement dans les harness debug/QA. Équilibré/Torche/6 s/mouvement/coût/native/exports/Windows non exécutés dans cette portée. Suite : diagnostic d’accord spatial des champs échantillonnés en rendu, sans nouvel opérateur de transport. Mandat R0–R7 et gates normatives ouverts.


Finalisation du pilote optique : validation/provenance/manifeste `tmp_99e8d24d` sortie 0, 1 238 fichiers vérifiés. Archive `tmp_bb678089` sortie 0, 102 fichiers relus ; index `c7ee32971da597f58836be77ccfe69d0b0dbb735d09dcef6fee974dedba282d5`.

## 14 octobre 2026 — diagnostic spatial des échantillons

Prévalidation précédente conservée ; collecteur et lecteur `tmp_aceac6a0` sortie 0. Jet MC Safe 3 s, seul seuil de détail relevé pour bypass du déplacement par vitesse, sans bruit procédural dans ce profil. 32 températures lues changent (delta maximal 10,5859375 en unités du modèle), 32 réponses optiques de vie identiques et 32 retours de samplers exacts. 12 PNG/six A/A/deux retours/deux références et sept paires de champs relus ; nœuds, contrôles, seuil, horloge et caméra conservés/restaurés. Planche relue : corps adouci, langues fines perdues, grain persistant à 40 pas. NO-GO de promotion du bypass, runtime ace9/6334 inchangé. Torche/Équilibré/6 s/mouvement/coût/native/exports/physique/Windows non exécutés dans cette portée. Suite R2 : aligner le sampler de vie sur le déplacement existant dans un prototype QA distinct. Validation finale et archive sont consignées dans les opérations du pilote ; le mandat R0–R7 reste actif. Voir `docs/DIAGNOSTIC_ECHANTILLONNAGE_SPATIAL_R2_2026_10_14.md`.


## 14 octobre 2026 — alignement optique sur le déplacement

Prévalidation `tmp_4c8513ec` sortie 0. Pilote Jet Safe `tmp_519fa69e` sortie 0, 12 PNG/six A/A, 96 réponses d’interpolation. Matrice Torche/Jet Safe/Équilibré à 3/6 s : 96 PNG/48 A/A/16 retours/huit références, 56 paires de champs et 768 interpolations reçues puis relues ; 256 volumes identiques entre variantes, 256 retours de samplers exacts, erreur maximale 0,000001405514 sous borne fixe 0,00001. Job `tmp_e1577ef0` sortie 1 après collecte sans erreur : faute de variable du lecteur. Snapshot fautif conservé, seul nom corrigé ; lecteur `tmp_3f8e6dab` sortie 0, aucune collecte GPU rejouée. Quatre planches relues : certaines langues du Jet plus lisibles, Torche sensiblement changée et grain Safe persistant. Look mitigé, aucune promotion. Runtime ace9/6334, défaut/presets/formats conservés ; prototype QA seulement. Mouvement normal et coût complet à examiner dans un hôte QA utilisant la boucle moteur avant intégration native. Aucun résultat UI native/exports/SDK/physique/Windows dans cette portée ; gates et mandat R0–R7 restent ouverts. Validation finale et archive dans les opérations. Voir `docs/ALIGNEMENT_ECHANTILLONNAGE_VIE_R2_2026_10_14.md`.


## 14 octobre 2026 — alignement dans la boucle moteur QA

Prévalidation `tmp_4991d664` sortie 0. Pilotes `tmp_3c20f438` et `tmp_f7ad6dcf` sorties 0 : Jet Safe, deux cycles/12 PNG, six fenêtres/3 591 rAF et vidéos indexées. Matrice `tmp_cc049969` : mouvement/vidéos reçus et relus, huit cycles/48 PNG/24 A/A/huit retours, 56 paires de champs, 7 759 observations, huit vidéos/1 028 marqueurs/64 illustrations ; cibles/samplers réellement observés. Job sortie 1 après quatre mapAsync annulés à la fermeture du coût. Repro original puis réduit rouge sans alignement, attente avant fermeture et ordre natif verts (`tmp_2333236b`) ; moteur inchangé, caller QA corrigé. Reprise de 24 fenêtres seulement `tmp_24112d71` sortie 0, 12 864 rAF/12 912 observations/168 paires de champs initiaux, deux références encadrant chaque option. Synthèse `tmp_5bc3507c` sortie 0. Équilibré +0,71–1,95 % Torche/+0,21–1,71 % Jet de moyennes encadrées ; Safe proche vsync, aucune déduction de coût GPU nul/causal, machine partagée. Montage relu : grain et silhouettes mitigées, NO-GO de promotion. Source/runtime ace9/6334 conservés ; QA avec boucle moteur, aucune qualification UI native/exports/SDK/physique/Windows. Validation finale et archive dans les opérations. Suite R2 : échantillonnage le long du rayon à champs/lois figés, API pinée à inspecter. Mandat R0–R7 actif.


## 14 octobre 2026 — deux sites par intervalle de rayon

Prévalidation précédente tmp_113aad53 sortie 0. API Loop à index et lighting model r185 vérifiés dans les sources pinées ; dérivé QA généré avec SHA-256 et notice MIT, aucun import produit. Pilote/lecteur tmp_702abfcd sortie 0 : 18 cas du véritable shader sur 36 pixels RGBA32F, référence CPU indépendante, erreur discrète max 1,6102e−7 ; amélioration quadratique synthétique mais approximation avec extinction. Jet MC Safe 3 s, 12 PNG/six A/A, un retour/une référence et sept paires de champs exacts. Planche tmp_a7363763 et différences tmp_bb7a22be sorties 0 : deux médiants à un code RGB du contrôle 80 apparié, gain Gauss non décisif. NO-GO de promotion dans cette portée. Source/runtime ace9/6334, défaut/presets/formats conservés. Torche/Équilibré/6 s/mouvement/coût/native/exports/SDK/physique/Windows non exécutés. Validation finale et archive dans les opérations. Suite R2 : raffinement borné des portions actives, référence uniforme 80 et coût complet. Mandat R0–R7 actif. Voir docs/PILOTE_ECHANTILLONNAGE_DOUBLE_RAYON_R2_2026_10_14.md.
