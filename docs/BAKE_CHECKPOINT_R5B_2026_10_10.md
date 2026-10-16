# Restauration transitoire après bake — R5b

Date : 10 octobre 2026. Cette tranche complète la [sortie séquence PNG](./SEQUENCES_PNG_R5B_2026_10_10.md) et poursuit la [roadmap IA](./ROADMAP_IA_EFFORT_2026_10_10.md).

## Changement

Un bake préservait auparavant deux champs portables RGBA16F, puis effaçait la
pression et la durée de vie de la flamme. Le chemin animé utilise maintenant
un checkpoint temporaire sur le GPU du moteur actif. Il conserve les deux
vitesses, dye A/B et scratch MacCormack, divergence, pressions A/B, flamme A/B
et source, curl et majorant grossier : douze champs fins et un champ grossier.
Tous les niveaux natifs de mip sont copiés ; les textures vectorielles Three
ont effectivement plusieurs niveaux. Les ressources jamais initialisées ne
portent aucun état et sont omises ; le scratch est réécrit avant son premier usage.

Les buffers présents sont également conservés : accumulateur atomique partagé,
bornes brutes/actives, capsules d’interaction et buffers du cache de lampes.
Les champs de simulation ne sont ni mappés, ni convertis, ni remappés. Capture
et restauration sont chacune une soumission de copies sur la même queue ;
attente explicite de fin avant reset ou restitution. Aucun dispatch de solveur,
readback normal, device supplémentaire ou ressource dans React state ajouté.

Le document logique, assets, caméra, stock/heat/water du film et état VFX du bois
restent sauvegardés par la session CPU. Les compagnons transitoires rétablissent
les flags de réaction/optique/bruit/pression, budget hybride, queues et sustain,
modèle de particules sans remplacer les tableaux liés à la géométrie, capsules
CPU, vitesse précédente des émetteurs, lumières
et cadence/historique du cache. La pose présentée du film au sol est aussi
restaurée : sa reconstruction logique peut recalculer une hauteur différente
depuis les bounds des émetteurs. Les textures CPU dérivées sont republiées ; le checkpoint natif est appliqué après cette préparation.

La source continue d’un jet est rejouée au temps simulé zéro après le reset du
bake. Sans cela, le reset supprimait la source et le ZIP contenait des images
vides. Son entrée normalisée est ajoutée au marqueur opaque existant
`controlsFingerprint` ; le type et le format du sidecar demeurent inchangés.
Les gestes finis historiques ne constituent pas une nouvelle timeline d’entrées.

## Lifecycle, coût et compatibilité

La réservation du bake est synchrone avant les imports asynchrones : un second
export ne peut pas posséder ni relâcher la réservation du premier. Annulation
avant ou pendant la simulation, erreur PNG et annulation pendant la restauration
finissent la restitution avant touttéléchargement. Un échec de restitution
ne relance pas la boucle. Une destruction du moteur libère immédiatement ses
copies ; les continuations asynchrones vérifient la destruction et ne reprennent
pas le moteur.

Inventaire, formats, dimensions et budget sont validés avant allocation.
Allocation/capture et restitution utilisent les scopes d’erreur GPU ; les
copies détenues sont détruites dans `finally`, y compris après allocation
partielle. Les destinations sont toutes vérifiées avant la première copie de
retour. Limite : **512 Mio de payload logique de copie**, distinct de la mémoire
physique du pilote ou de la mémoire totale du processus. Les cinq profils
restent possibles dans cette borne ; aucun coût interactif par frame ajouté.

Méthode : `gpu-resident-bake-field-checkpoint-v1`. Checkpoint **intramoteur,
intramachine et non portable**, avec même device, domaine et formats. Les
snapshots de session transférables gardent velocity/dye ; leurs restaurations
sans durée de vie gardent leur fallback optique explicite. Scènes schéma 6,
bundle v2, sidecar atlas v1 et manifeste séquence v1 restent inchangés.
Le retour arrière technique est le chemin antérieur de snapshot de session
avec champs et restore `stretch`, qui ne restituait pas les états transitoires.

## Protocole de qualification

Torche, jet, Nappe, Bois, Pièce × Économe, Safe, Équilibré, Référence, High :
25 cas, depuis 30 sous-pas à 1/120 s. F1–F5 combinés, bornes F6, MacCormack,
confinement 0,25 et optique sont activés ; cache de lampes sur Torche.
Les guides peuvent encore être froids à 0,25 s : zéro pression ou durée de vie
est alors valide. Le lecteur exige des scalaires finis, une durée de vie dans
[0,1] et des états de pression/flamme non nuls dans le corpus de chaque profil. Ces options restent expérimentales et ne sont
pas promues. Readbacks de contrôle uniquement aux phases explicites.

Pour chaque cas : séquence de deux instants, premier bake lors d’un deuxième
appel rejeté, erreur d’allocation partielle, signal déjà annulé, annulation
réelle pendant les pas, erreur du deuxième PNG, annulation tardive sans
téléchargement. Après chaque retour : hashes natifs de tous les niveaux et
buffers présents, état CPU et flags vérifiés. La présentation du film est
contrôlée par ses textures CPU et sa pose ; ses pixels sont comparés séparément. Les douze pas suivants sont
comparés à un rejeu indépendant sans bake, avec mêmes champs et état initial.

Le rejeu recrée le pool de particules : le reset normal conserve son numéro
d’écriture. Les dates `savedAt` ne sont pas des états simulés. Le marqueur
`performance.now()` du premier geste a une origine propre à chaque rejeu ;
la restitution immédiate vérifie sa valeur absolue, la comparaison future
vérifie son delta depuis sa propre origine. Tous les nombres simulés restent
comparés exactement, sans tolérance introduite pour masquer un écart.

Deux autres contextes détruisent le moteur avant les imports ou pendant
l’encodage PNG. Des wrappers natifs comptent les copies créées et leurs appels
à `destroy`, avec zéro copie vivante ou double destruction. Le lecteur reçu
recalcule les SHA gzip/octets natifs, relit les scalaires R32F, décode les PNG,
compare les pixels de rollback et relit les ZIP/CRC avec `zipfile` indépendant.
Il exige aussi deux images de séquence différentes ; les horaires réels
observés à l’encodage sont comparés au manifeste.

## Preuves et exécution

Validation projet préalable : `tmp_9675758a`, exit 0, le 10 octobre.
Campagne finale r9 : `tmp_8bc8de76`, exit 0, 08:44:43–08:48:31 UTC.
Rapport : `output/playwright/flame-bake-checkpoint/roadmap-2026-10-10-r9/report.json`.
SHA-256 `7e7401a3142caff28af1d5db85a16ecbccb055fb6f5eb107556e7c0b71dbe3f4`.
Runtime `d17970ecf0a97a05…`, sources + fixtures `a93a7edcbcd8e878…`,
identiques avant/après ; 337 fichiers source. Chrome visible 154, Apple Metal
non fallback ; aucune erreur page/GPU. 930 avertissements conservés : 880
inline TSL et 50 dispatches nuls des chemins de préparation du solveur.

25 cas passent leurs sept retours, 25 bakes propriétaires concurrents terminent
et 150 appels sont rejetés comme attendu. Destruction précoce/tardive PASS ;
zéro copie vivante ou double destruction. Payload natif de copie :
11 574 280–379 351 208 octets, distinct de la mémoire du pilote.

Le lecteur reçu du même job contrôle 50 fichiers scalaires natifs, 100 images
PNG décodées et 25 ZIP par CRC indépendant. **Tous les pixels de restitution
sont identiques.** Les deux frames de chaque séquence diffèrent et les horaires
observés valent 1 et 1,25 s. Review SHA-256
`39c6632640398ee52791c200cbd71b0d03998da62a79f7bd4c0bcb49e05bc222`.
Sources/fixtures exactes et lecteur archivés dans
`artifacts/bake-checkpoint-2026-10-10/source-fixture-r9/` ; rapport gzip reçu
figé pour les gardes CPU, distinct d’une nouvelle exécution GPU.

`tmp_5c79d8f0`, exit 0, 08:49:13–08:51:23 UTC : 16 cas mock GPU et 29
gardes de corruption du rapport reçu, `validate:project`, `desktop:build`
avec TypeScript strict, puis formulaire/export natif Electron. Build
`a9d57b495fde3b9717aed840cfdb09b1a4766f28c6199aac398321a0f8224a0c` ; mêmes sources `d17970ecf0a97a05…` que r9.
54 outputs SHA-256 `71edbc554e4104511dcc4c3a1e7a66ecdca30e9b3385aa37b101fc7b83b21333`,
identité du renderer attestée avant/après. Avis de taille de chunks et import
dynamique conservés ; aucun changement React, aucun nouveau Doctor déclaré.

Qualification native **Safe/Torche avec options de flamme expérimentales
désactivées** : bake de 24 images / 12 s terminé en 24 790 ms, sept téléchargements
reçus, PNG alpha décodés et ZIP/CRC vérifié. Bouton/Échap et erreur du troisième
PNG restituent la scène sans téléchargement partiel ; pixels de still identiques,
atlas v1 et métadonnées API reçus ensuite. Rapport `artifacts/png-sequence-qualification-2026-10-10/a9d57b495fde3b97/report.json`,
SHA-256 `b67c10ed4885124f158616ab0369864918ab68238b2a1088920d82fcaa537611`. Ce formulaire natif ne qualifie pas F1–F5
actifs ni les cinq profils ; leur preuve provient de la campagne r9.
L’import Blender reste attaché au build historique `495c661719ed7655…`.
Captures du formulaire et une frame reçue inspectées ; grain et palette demeurent
ceux du rendu existant. Cette tranche n’est pas une calibration visuelle.

Les tentatives rejetées restent archivées :

- Les premières captures ont révélé les mips natifs non unitaires, puis les
  origines murales et numéros d’écriture distincts des références indépendantes.
  Le protocole les traite explicitement, sans tolérance des valeurs simulées.
- Le lecteur de ZIP a détecté des images de jet vides après le reset ; le replay
  de la source continue corrige ce comportement, avec horaires d’encodage réels.
- Le rapport r7 (`ee8f96c0ef5e851b…`) passe les hashes de champs et la continuation,
  mais le lecteur reçu refuse ses pixels Économe/Nappe : 18 423 canaux différents,
  delta maximal 110. Ce rapport ne qualifie donc pas la restauration visuelle.
- Le pilote enrichi `tmp_2324a22d`, exit 1, situe la différence dans la position Y
  du film : 1,112 → 1,192. Le pilote corrigé `tmp_3718b73e`, exit 0, restaure
  sa pose et ses textures ; la comparaison décodée vérifie zéro pixel différent.
- Le contrôle r8 (`tmp_a5eb9948`, exit 1) valide les poses de film mais détecte
  52 canaux différents sur Safe/Jet. `Object.assign` remplaçait le tableau CPU
  des couleurs sans remplacer celui référencé par `instanceColor`. La restitution
  copie désormais dans les tableaux existants. Les hashes des couleurs simulées
  et présentées rejoignent le protocole. Le pilote `tmp_1db391bb`, exit 0, et
  sa comparaison PNG décodée vérifient la correction. Une erreur de typage
  d’indexation a été corrigée avant ce pilote ; elle n’a lancé aucun shader.
- Un lecteur initial affichait un diff de buffers disproportionné ; le job
  `tmp_03a84621` a été arrêté, exit 143. Le diagnostic compact conserve le même
  critère d’égalité. Les exigences erronées de pression/flamme non nulles dans
  chaque guide froid ont été remplacées par les bornes et le contrôle du corpus.

Ces corrections ne promeuvent aucune option expérimentale de simulation.

## Limites et suite

Cette campagne qualifie ces états et une continuation de douze sous-pas ; elle
ne prouve pas une conservation physique ni une trajectoire longue universelle.
La consommation reste VFX, sans inventaire causal R6 ou extinction physique.
Les compteurs de performance et l’horloge murale du renderer ne sont pas
rembobinés. La mémoire driver n’est pas déduite du payload logique.

Les bakes en mouvement rigide scripté, assets déformables et combinaisons hors
fixtures ne sont pas qualifiés ici. La gate Windows/NVIDIA et la matrice native
8×2 du build final restent ouvertes. Cette sauvegarde ne remplace pas le format
de checkpoint portable complet étudié avec R5c. Forces/comparaisons R5a,
configuration/intégration R5c, R2d complet, R4 et les dépendances R6/R7 gardent
leurs travaux. L’objectif R0–R7 reste actif.

Clôture documentaire : `tmp_48c2f57d`, exit 0, validation projet après
réconciliation, identité/fichiers de build vérifiés et manifeste de 919 fichiers
régénéré puis contrôlé. Le manifeste est réécrit après consignation de ces preuves.

## Extension aux sources directionnelles — 11 octobre

[Qualification R5b actuelle](./PROVENANCE_SOURCES_BAKE_R5B_2026_10_11.md) : quatre
recettes × cinq profils, restaurations GPU/CPU et pixels exacts, douze sous-pas
de continuation (dont l’événement impulsion à 2 s), quatre séquences longues
Safe, réception native jet/fumée et consommateurs. La provenance décrit la
scène froide réelle par émetteur. Les 25 cas historiques ci-dessus restent
datés ; cette extension ne rend pas le checkpoint portable.
