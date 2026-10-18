# Annulation et restauration des exports — R5b

**10 octobre 2026 — livré et testé localement.** Le bouton « Annuler l’export »
et Échap interrompent le bake, puis la scène revient à son état de départ.
Aucun téléchargement partiel n’est créé. Les réglages et les fichiers continuent
d’utiliser leurs formats existants ; `AbortSignal` est une option en mémoire,
exclue des options sanitizées et du sidecar JSON.

## Changement

Les ticks de simulation/capture et l’encodage PNG répondent au signal d’annulation.
Le listener et le timeout sont retirés dans tous les cas ; un callback d’encodage
arrivé trop tard ne peut terminer un export annulé. Le wizard conserve son action
d’annulation pendant le calcul et bloque un nouveau départ concurrent. Sa
fermeture à Échap pendant le bake demande l’arrêt, puis laisse les réglages ouverts.
Le contrôleur appartient au hook d’export et est annulé au démontage.

Une correction associée conserve la réserve des sources : le bake préparait le
stock de nappe dans `reset`, puis forçait de nouveau les contrôles, ce qui effaçait
le film. Le même force après restauration pouvait détruire le stock restauré.
Ces deux applications des contrôles suivent maintenant la voie normale ; un
changement réel de domaine reste traité par le moteur. Aucun shader ou format
portable n’est modifié dans cette tranche. Rollback de l’annulation : omettre le
signal pour le chemin historique ; les checkpoints et le `finally` restent actifs.

## Preuves exécutées

- Tests CPU : signal absent du JSON, arrêt avant/en attendant un tick, arrêt
  pendant l’encodage, callback tardif ignoré, erreur et reprise. Ils ne certifient
  pas une compilation shader.
- [Campagne WebGPU de nappe](../output/playwright/flame-bake-cancellation/roadmap-2026-10-10-r1/report.json) :
  état initial à 3 s, stock 0,4182925671 ; annulation avant le départ, interruption
  effective à 0,1083333333 s pendant le bake, erreur PNG injectée, puis succès.
  Scène, caméra, contrôles, temps, dye/velocity et film fuel/heat/water identiques
  avant/après chaque cas. Atlas de reprise reçu et décodé : 2560×640, deux images,
  alpha partiel non nul. Portly `tmp_4216c5a5`, exit 0.
- [Campagne native](../artifacts/export-qualification-2026-10-01/7fe94561bf02bf6b/report.json) :
  annulation par le vrai bouton et par Échap, wizard ouvert après restauration,
  zéro DownloadItem ajouté. Cinq téléchargements complétés sur les chemins de
  succès, fichiers reçus/décodés, PNG 1280×720, atlas quatre images / 24 FPS et
  sidecar lus. Après succès, erreur et annulations, le PNG gelé retrouve exactement
  ses pixels (moyenne et maximum de différence **0**). Portly `tmp_cd514680`, exit 0.
- [Lecteur indépendant](../artifacts/export-qualification-2026-10-01/7fe94561bf02bf6b/consumer-report.json) :
  quatre images/temps lus, animation, pause/reprise et fonds clair/sombre. Portly
  `tmp_14b1a82f`, exit 0. Aucun pageerror dans ces campagnes.

Build attesté avant/après la campagne native :
`7fe94561bf02bf6b1b53df7616a8c5c25fbc0edccd1deaaedbc3cc1c2ac376e2`.
Runtime `c8177f894bc94b98d1d562f22f3ae8ecafef7308b3e73e12ae1e1c9cda05ec42` ;
54 outputs, SHA-256 `fb46ad5aeb7ab77015791658d59cd2eb2c2a9e3a44cda623c9c2019623866907`.
Rapport natif SHA-256 `5c0f09293c69c95555be1f2a6fee409f169c5161c519d11a8400117ea3356c8b`.
Rapport WebGPU SHA-256 `a872f855c1ea2ac64e3912b0bbb456373d045caea1526c92513dc60de08c6375` ;
sources + fixtures `492a1edd8e3c9b17dde30c3aaeb0fef612ac914e3a362df0679ece6edcb71e64`.

`validate:project` et typecheck : PASS ; `deterministic-bake:behavior` et
`desktop:build` : PASS (`tmp_2a514cf6`, `tmp_5c824771`). React Doctor : 84 avant
et après, deux avertissements existants de taille/complexité des composants.
L’avertissement de taille des chunks du build est conservé.

## Limites et suite

Les readbacks appartiennent aux exports explicitement déclenchés ; aucun n’est
ajouté à la boucle normale. L’alpha reste estimé sur plaque noire. La caméra,
les champs disponibles et les stocks sont restaurés, mais le snapshot portable
ne contient pas le champ lifetime : il est effacé, sans prétendre assurer une
continuité complète. L’optique lifetime, la reconstruction quadratique et la
profondeur expérimentale ne sont pas qualifiées par ces exports.

L’annulation d’un bake programmé long est testée ; un bake long mené jusqu’au
bout, les séquences d’images, les recettes animées et l’intégration Three.js
partagée restent à traiter. La matrice 80 fenêtres du build `206829…` demeure
historique. Le nouveau build n’a pas sa matrice finale, et la gate rigide
Windows 11 / Chrome / Edge / NVIDIA reste ouverte. R5 et l’objectif R0–R7
ne sont pas déclarés terminés.
