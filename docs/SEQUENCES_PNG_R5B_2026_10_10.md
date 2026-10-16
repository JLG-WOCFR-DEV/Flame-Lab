# Séquences PNG et export long — R5b

10 octobre 2026. L’écran d’export propose **Animation**, puis **Atlas PNG + JSON**
ou **Séquence PNG (ZIP)**. L’atlas reste le choix initial. La séquence contient
`frames/flame_0001.png` et les images suivantes, `sequence.json` et un guide
d’import. Elle est limitée à 256 images et 256 Mio. Le ZIP conserve les PNG
sans recompression, avec un CRC32 par fichier.

## Contrats

- Horloge fixe de simulation et seed du bake existant ; aucun changement de
  recette, shader ou format de scène. La seed ne fige pas toute une scène.
- Le ZIP est créé après la capture de toutes les images ; aucun fichier partiel
  n’est téléchargé après annulation ou erreur. La scène et ses champs disponibles
  sont restaurés dans le `finally`, avant téléchargement.
- Le format de livraison est transitoire, comme `AbortSignal` : absent des
  options sanitizées de l’atlas, des scènes et des bundles. L’atlas garde son
  sidecar v1 ; le nouveau manifeste de séquence est v1, méthode
  `deterministic-png-alpha-sequence-zip-v1`. Les scènes restent schéma 6,
  le bundle `.flame-scene` reste v2.
- Les métadonnées retournées par l’API correspondent au JSON réellement reçu.
  `sidecar` est un sidecar d’atlas ou un manifeste de séquence selon le choix ;
  dans le ZIP, `sidecarFileName` vaut `sequence.json`.
- Un seul canvas d’image et un atlas 1×1 servent au chemin séquence. Les PNG
  compressés sont gardés jusqu’à la fermeture de l’archive ; 256 Mio borne la
  taille de l’archive, pas la mémoire totale du processus. Pas de texture,
  device ou readback ajouté à la boucle interactive.
- L’alpha réutilise la plaque noire heuristique. Ce sont des images artistiques,
  pas un alpha physique, un VDB ou un checkpoint complet. Les snapshots ne
  contiennent pas la durée de vie transitoire ; elle n’est pas annoncée restaurée.

Le writer ZIP est un code local original, vérifié par `zipfile` de Python.
Référence de format : [PKWARE APPNOTE 6.3.10](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT).
Aucune implémentation tierce n’est copiée et aucune nouvelle dépendance n’est ajoutée.

## Preuves du build livré

Build `495c661719ed7655c11bb2faef848d14e835ed7cc7117c61a95ca3a7b9130d15`.
Runtime `b7cdc13b0089e6228ee43398db67602f409e87a9424f1fda9da8a029a629e41b`.
54 outputs `0f37bf69ee020d6190f1572121090d9fbd42fd6ef40a5d4b06836b8a444675ae`.
Les preuves ne s’étendent pas automatiquement à un autre build.

`tmp_a1f89113`, exit 0, 04:37:05–04:38:17 UTC : campagnes séquentielles
GPU, native et lecteur. Chrome 154 et Electron/Chromium natif, Apple Metal 3
non fallback. Pas de performance globale ou de gate Windows déduite de ce test.

### Nappe WebGPU

Rapport `output/playwright/flame-png-sequence/roadmap-2026-10-10-r3/report.json`.
SHA-256 `8fdc2adf39d278f29cbbb1a13206163647f134ca4489d4cb3151675e19f98135`.
Sources + fixtures `c87126eeceae6701cdba4e68a24a7e821383733b28d06b18dd7c739b64c0a0ce`,
identiques avant/après ; runtime identique au build.

24 PNG à 2 i/s, captures de 0,5 à 12 s, durée de lecture 12 s. Les 24 temps
réellement lus au moment de l’encodage PNG correspondent au calendrier,
à 10⁻⁹ s près. Le bake complet atteint le dernier instant, puis restaure
les hashes de dye/vitesse et des canaux fuel/heat/water du film, temps,
contrôles, caméra, émetteurs et réserve initiale 0,4182925671.

Quatre rejets exécutés : signal déjà annulé ; annulation réelle à environ
0,1083333333 s ; troisième PNG qui échoue ; signal annulé pendant la
restauration finale. Ce dernier cas vérifie zéro tentative de téléchargement.
Dans tous les cas, le même état disponible revient. Le contexte de campagne
restaure ensuite la scène initiale et détruit moteur/device.

### Réception native et lecture

Rapport `artifacts/png-sequence-qualification-2026-10-10/495c661719ed7655/report.json`.
SHA-256 `3c9d0ec7c90816199181c283281183a0490314bc09ad608ac8968d90e62d76c9`.
L’export part du vrai formulaire, sur Torche Safe. Le ZIP 24 images/2 i/s
est reçu par Chromium : 5 068 369 octets,
SHA-256 `51ae39714d57136f87f96876bb8c974a9baedbf5758854a1b8d3835dd0521270`.

Python relit le ZIP et ses CRC ; les 24 PNG sont décodés, 1199×882, noms
0001–0024, alpha partiel/transparent et images changeantes. Captures 0–11,5 s,
durée de lecture 12 s. Le bake termine en 24,792 s murales dans cette prise ;
ce chiffre n’est ni FPS interactif ni un benchmark de rendu.

Bouton et Échap annulent des séquences longues sans téléchargement partiel ;
une erreur sur le troisième PNG est propagée. Les stills avant/après succès
et erreur ont exactement les mêmes pixels. L’atlas historique se télécharge
ensuite et conserve son sidecar v1. Un second ZIP d’une image confirme que les
métadonnées retournées sont exactement celles de son `sequence.json`.
**Sept téléchargements natifs terminés**, formats et dimensions relus.

Le lecteur ouvre les PNG extraits du ZIP reçu, affiche plusieurs instants,
pause/reprend et compose le même alpha sur fonds clair/sombre. La cadence
observée est mesurée séparément : 500,4 et 501,1 ms pour 500 ms demandés,
tolérance préalable 100 ms ; `tmp_8cb3fb68`, exit 0. Rapport lecteur
SHA-256 `72fbbe3080b20cbb3129f5f9ab552627bfee9ee68ade19672e89d39afd5d4e50`.

### Import Blender

`tmp_88a973cb`, exit 0, 04:39:15–04:40:06 UTC : Blender 5.2.1 LTS, contexte
isolé `--factory-startup`, rendu Cycles CPU. Les fichiers reçus sont chargés
comme une véritable image `SEQUENCE`, alpha `STRAIGHT`, durée 24 images,
cadence 2 i/s et départ image 1. Trois rendus exécutés : images 2/12/24,
temps source 0,5/5,5/11,5 s. Leurs PNG diffèrent et ont été inspectés.
Le `.blend` est sauvegardé puis rouvert ; le chemin relatif retrouve la séquence.

Rapport : `artifacts/png-sequence-qualification-2026-10-10/495c661719ed7655/blender-sequence/report.json`,
SHA-256 `2ae3741d71ced5274bdb6c309dc84be6c3964fb93c3cdf803240e3f17f1d9241`.
C’est une qualification d’import et de trois instants, pas un rendu complet
24 images ni une validation physique. Le cadrage hérité coupe le haut de la
flamme tardive ; grain et rouge saturé restent des limites du rendu source.
Le [manuel Blender](https://docs.blender.org/manual/en/5.2/video_editing/edit/montage/strips/image.html)
décrit l’utilisation des séquences numérotées.

## Contrôles et historique

`tmp_2d3bd5af`, exit 0 : validation projet et React Doctor avant changement,
84/100, trois avertissements préexistants. `tmp_d20e5518`, exit 0 : types,
ZIP indépendant, corruption CRC, noms/doublons/limites/annulation ; premier
scan à 83, puis chargement des helpers corrigé. Les étapes GPU restent
séquentielles puisqu’elles partagent l’état de simulation.

`tmp_808fd75f` puis `tmp_65d69928`, exit 0 : validation projet, types/build
et React Doctor 84/100, mêmes trois avertissements. Aucun commit ni déploiement.
Le garde de l’interface vérifie les noms de choix ; le contrat de méthode
est testé dans le modèle, sans imposer son identifiant technique à l’utilisateur.

Tentatives intermédiaires conservées : imports placés avant l’en-tête du
moteur, contrat statique d’ancienne copie UI, puis type de retour API incomplet.
Elles ne comptent pas comme des passes. Les preuves réussies des builds
`1449778404e929aa…` et `7c6479ede5d76b92…` restent historiques. L’essai Blender
préliminaire échouait sur une lecture de dimensions avant activation de son
ImageUser ; son exit 0 ne prouvait pas un succès. La campagne finale impose
`--python-exit-code 1`, exige un rapport et rouvre le fichier réellement écrit.

## Suite de la roadmap

La sortie séquence et le bake long sont livrés sur ces cas. Les profils et
recettes supplémentaires, les variantes optiques expérimentales, un checkpoint
transitoire complet, les forces/comparaisons R5a et l’intégration R5c restent
ouverts. La matrice 8×2 du nouveau build et Windows/NVIDIA ne sont pas exécutées
ici. Les autres lots R0–R7 et leurs gates ne sont pas considérés terminés.

## Sources directionnelles — 11 octobre

La [provenance froide par émetteur et les séquences longues](./PROVENANCE_SOURCES_BAKE_R5B_2026_10_11.md)
sont désormais reçues : quatre recettes × cinq profils pour le checkpoint,
quatre séquences longues Safe, jet/fumée natifs puis lecteurs indépendants et
Blender. L’alpha conserve sa méthode artistique existante ; le résultat de
lecture ne clôt pas la revue esthétique ou la matrice de performance finale.
Les preuves historiques ci-dessus restent liées à leurs builds.
