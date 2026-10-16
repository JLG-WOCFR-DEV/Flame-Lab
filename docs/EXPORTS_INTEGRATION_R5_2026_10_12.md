# Exports des sources et intégration — R5, 12 octobre 2026

Qualification sur le build figé **db3b/a188** : les quatre sources passent les
checkpoints GPU et le rejeu d’intégration sur les cinq profils. Deux parcours
natifs Safe, Jet et Fumée, passent les téléchargements, lecteurs externes et
l’exemple Three.js compilé. Ce lot modifie uniquement les outils de
qualification et la documentation ; aucun changement runtime ou format.

## Identités et portée

- Build natif : `db3b82f32f6de02cd888fb44c77cc564de61e5e5e3517c278446cc256daba4e6`.
- Sources runtime : `a188e48c703b41c66e74839be6a2e070e71c5b4211f67ae87fe039f2641381c4` ; **357 fichiers**.
- Sorties de l’application : `398eac52089f5ce631972c4c0475192b23c048a584c64201f63d6c274f01126d` ; **60 fichiers**.
- Exemple compilé distinct : `6ca7c98e1f42f4c3a68d41e66a634dc37f391e91243eb8bf4370c17b9b82a4e7` ; **47 fichiers**.

Node 22.16.0, Three.js 0.185.1 ; Chrome **154.0.8037.98**, macOS ARM64,
Apple Metal 3 non fallback. Les parcours natifs utilisent Electron 44 et
Chromium 152, attestés avant et après. Toutes les campagnes GPU sont
séquentielles ; les imports Blender utilisent Cycles **CPU**. Les dates UTC
des reçus sont le 11 octobre au soir, soit le 12 octobre en Europe/Paris.
Le build principal n’a pas été recompilé. L’exemple est servi depuis ses
fichiers compilés par un serveur Portly temporaire, arrêté après les tests.

## Checkpoints GPU — quatre sources × cinq profils

Jet animé, Vortex, Impulsion et Fumée soufflée ; low, safe, balanced,
reference et high. **20 cas PASS**, puis **quatre séquences longues Safe
PASS**. Les fixtures activent les champs expérimentaux flamme/optique pour
observer leur restauration ; le transport est semi-lagrangien. Cela ne
qualifie pas leur activation par défaut ni leur performance.

Les champs initialisés et le document CPU sont exacts après le bake et
après six échecs : concurrence, allocation partielle, annulation préalable,
annulation pendant simulation, deuxième PNG en erreur et annulation pendant
restauration. Scratch MacCormack non initialisé exclu explicitement. Une
continuation de **douze sous-pas** est identique au chemin sans bake, y compris
l’événement Impulsion à 2 s. Scratch libéré, locks retirés et teardown vérifiés.

Le lecteur relit pression/flamme flottantes et leurs mips, contrôle valeurs
finies, bornes de flamme et fumée froide nulle, puis CRC ZIP et pixels PNG.
Les stills avant/après sont identiques. Il reçoit **40 PNG** dans 20 ZIP courts
et **96 PNG** dans quatre ZIP longs ; longs à 2 fps, de **0,5 à 12 s** simulées.
Dix corruptions du verdict sont refusées dans chaque lecture.

- [Matrice et lecture](../output/playwright/directional-bake-2026-10-12/full-r1/received-review.json) ; rapport SHA-256 `ffbe0ce0277e63cc65a5e1ba3fea826ba50d96e9686b10285d5452621887bb90`.
- [Longues et lecture](../output/playwright/directional-bake-2026-10-12/long-r1/received-review.json) ; rapport SHA-256 `d02d6bf0f9ad38591f835f08298ab9a0f7d04a4eae90aaeee2f4ed7641bd69f9`.

Le checkpoint reste intramoteur/device ; il n’est pas un état portable complet.
Les readbacks ont lieu aux phases de la campagne, jamais par frame de l’app.

## Exports natifs Safe réellement reçus

Jet animé et Fumée soufflée : **18 téléchargements**, dont **48 PNG** en deux
séquences longues. Numérotation, CRC, dimensions 1199 × 882, alpha, images
changeantes et calendrier **0 à 11,5 s**, durée de lecture 12 s à 2 fps,
vérifiés indépendamment. L’image initiale froide est transparente ; les 23
suivantes ont un signal et de l’alpha partiel. Les trois stills reçus par
parcours — avant, après bake, après erreur — ont les mêmes pixels.

Annulation bouton/Escape et échec du troisième encodage : aucun fichier
partiel téléchargé, horloge restaurée. Atlas historique et petit ZIP API
reçus ensuite. Menu configuration activé au clavier : JSON v1 et bundle v2
avec checksum apparié, recette redémarrée en pause à champs froids, réglages
source conservés. Lecteurs historiques conservés.

Les contrôles demandés du bake natif sont **64 pas / échelle 0,7** sur la
grille Safe 64 × 64 × 128 ; les stills ont leur capture haute qualité propre.
Ce parcours ne mesure pas le budget Safe par défaut de la matrice R0b.

Le lecteur HTML vérifie cadence 500 ms ±100 ms, pause/reprise et fonds clair
et sombre, y compris dernière image. Blender **5.2.1 LTS** importe une vraie
séquence `SEQUENCE`, alpha `STRAIGHT`, 24 images à 2 fps ; rendus CPU des
images 2/12/24 différents, fichier `.blend` réouvert avec chemins relatifs.
Pas de rendu Blender des 24 images ni de test GPU Windows.

- [Jet : reçus indépendants](../artifacts/directional-bake-2026-10-12/native-jet-r1/received-review.json).
- [Fumée : reçus indépendants](../artifacts/directional-bake-2026-10-12/native-smoke-r1/received-review.json).

## Intégration et exemple compilé

**20 cas GPU + deux paires natives reçues**, configuration/réexport/réimport
PASS : renderer et device de l’hôte partagés, champs froids au chargement,
**300 pas / 2,5 s** rejoués avec mêmes hashes vitesse/dye et cinq transitoires
niveau 0. Le balayage suit le temps simulé sans déplacer la géométrie solide.
Cette comparaison porte sur le niveau 0, contrairement aux mips du bake.
Huit gardes — version, checksum, annulation et lease — passent ; trois tours
de lifecycle sont stables après warmup, sans mesure exhaustive de VRAM.
Le lecteur relit **44 PNG** et 22 bundles, et refuse **20 corruptions**.

Les deux configurations natives sont ensuite chargées dans l’exemple compilé
par le contrôle fichier. Lecture au-delà de 3 s, quatre téléchargements,
checksum et réimport à zéro, version refusée sans perdre effet/caméra,
annulation pendant un vrai compute non résolu, retrait pendant une fence
retardée et hôte toujours vivant passent. Deux largeurs, 1100 et 560 px,
huit captures, focus clavier et absence de débordement horizontal vérifiés.

- [Intégration : lecteur](../output/playwright/directional-integration-2026-10-12/full-r1/review.json), rapport SHA-256 `e9d74e36b4435a7716ea78a0b4f0f2143b7c3c7de3274ad5e4f46b1d7c6faa9b`.
- [Exemple compilé Jet](../output/playwright/directional-integration-2026-10-12/compiled-jet-r1/review.json).
- [Exemple compilé Fumée](../output/playwright/directional-integration-2026-10-12/compiled-smoke-r1/review.json).

Les outils acceptent maintenant une paire native et une identité attendue
explicites. Les valeurs historiques restent les défauts pour relire les
anciennes preuves ; un mauvais build est refusé. Les archives/fixtures
historiques ne sont pas remplacées.

## Observations et limites

Aucune erreur collectée, y compris après fence GPU des campagnes
d’intégration. Les warnings sont conservés : **890** pour la
matrice bake, **182** pour les longues, **2043** pour
l’intégration, **54 par exemple compilé** ; principalement retours TSL inline
et prewarm à zéro workgroups. Le collecteur d’erreurs GPU de l’exemple démarre
après son bootstrap Torche ; aucune absence d’erreur avant ce point n’est
revendiquée. Les parcours natifs ne collectent pas les warnings.

Deux captures `playing.png` inspectées : le jet est visible mais granuleux,
la fumée demeure sombre sur le fond de l’hôte. Une réception correcte et un
rejeu exact ne constituent pas une qualification esthétique finale, ni une
supériorité sur Fire Pro. Caches lumineux/export opt-in, toutes recettes et
cinq profils en natif, filtres/options, performance de ces variantes,
checkpoint portable, qualification physique et Windows/NVIDIA restent ouverts.
R2d reste désactivé après NO-GO de coût. R0b courant reste une preuve du défaut.

## Exécution réellement attestée

| Portly | Travail | Résultat |
| --- | --- | --- |
| `tmp_ab734d39` | validate:project avant ; deux exports natifs + lecteurs | exit 0 |
| `tmp_ee50acf1` | lecture indépendante des reçus + Blender CPU | exit 0 |
| `tmp_610c732a` | gardes historiques/provenance, 20+2 intégrations, compilation exemple | exit 0 |
| `tmp_991098e4` | deux consommateurs compilés + lecteurs + build figé | exit 0 |
| `tmp_36679285` | 20 checkpoints, quatre longues, lecteurs, identités | exit 0 |

Les journaux et résultats terminaux sont dans
`artifacts/source-exports-integration-2026-10-12/operations/`.
La prochaine intention est la couverture native restante et les exports
expérimentaux, en lots séparés. La gate rigide Windows demeure normative ;
le mandat R0–R7 reste actif.

Validation après modifications : Portly `tmp_21b17f1c`, exit 0 ;
`npm run validate:project`, `npm run build-provenance:check` et identité figée PASS.

Archive immuable : `artifacts/source-exports-integration-2026-10-12/evidence-qualified-r1`, **825 fichiers** hors index,
SHA-256 de chaque fichier vérifié ; index `eda442152ee0f32b645953381ba494b6b04f289888b6406bd874db58b4e1425d`.
Sources runtime référencées dans `source-proof-r2`, 357 fichiers et 763
empreintes d’archive relues. L’archive conserve tout l’arbre `scripts`,
les reçus, journaux, commandes et les 47 sorties de l’exemple. Portly
`tmp_0a679d16`, exit 0. Snapshot documentaire antérieur à ce pointeur ;
ce n’est pas un paquet autonome.
