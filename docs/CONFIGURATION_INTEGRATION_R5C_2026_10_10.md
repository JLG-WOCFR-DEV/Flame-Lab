# R5c — configuration réutilisable et intégration Three.js

Date : 10 octobre 2026. Version applicative : `0.6.6-alpha.3`.

## Résultat livré

L’action **Exporter → Configuration réutilisable** prépare deux fichiers :
`flame-lab.config.json` et `scene.flame-scene`. L’exemple
`examples/threejs-integration/index.html` les charge dans un décor Three.js,
avec le renderer et le device créés par l’hôte. Il propose lecture/pause,
rechargement, retrait, export et chargement des deux fichiers. Une paire
invalide conserve l’effet actuel et sa caméra.

Le redémarrage reprend la recette à zéro, en pause. Il régénère les stocks
visuels depuis leur prescription et vide vitesse, densité/température,
pression et champs de flamme. Les triggers de timeline repartent à zéro ;
une source interactive maintenue est réindexée à zéro. La recette garde
contrôles, domaine, profils, émetteurs, assets, caméra et réglages expérimentaux
de look. Les champs GPU, film de sol transitoire et stocks de bois consommés
ne sont pas exportés dans cette configuration. Le checkpoint intramoteur de
R5b garde sa fonction distincte de restauration exacte après bake.

## Format et compatibilité

Le nouveau JSON a le kind `flame-lab-configuration`, le schema **1**, le
runtime contract `volume3d-tsl-shared-renderer-v1` et la source policy
`paused-recipe-restart-empty-fields-v1`. Il référence le bundle par nom,
taille et SHA-256. La preuve historique du 10 octobre utilise le bundle **v2**, avec SHA-256 par chunk et document
**v6** ; les lecteurs historiques de scène et bundle ne changent pas.
Aucune migration implicite d’un JSON futur : les versions/contrats inconnus
sont rejetés. Une future évolution devra ajouter son lecteur/migration.

Le JSON est borné à 64 Kio. Les champs inconnus, types, bornes numériques,
références de source interactive et état de redémarrage sont contrôlés.
Taille/checksum globaux, offsets/chunks et références d’assets sont validés
par le lecteur de bundle avant la création de l’effet. Aucun store persistant
n’est ajouté. Les fichiers GLTF/GLB et associés proviennent du bundle.

Le timestamp `createdAt` du bundle reste celui de son encodage : deux exports
de la même recette peuvent avoir des octets/checksums différents. La
normalisation du document et le redémarrage restent déterministes.

## Partage du contexte et lifecycle

Le module `src/integration/SharedFlameEffect.ts` exige un renderer WebGPU
initialisé, son device exact, une scène de transformation monde identité et
une caméra PerspectiveCamera. Le layer **10** est réservé au volume. Une
réservation synchrone empêche deux effets ou initialisations simultanés sur
le même renderer. La scène reçoit un root appartenant à Flame Lab ; les passes
compositent le décor hôte et le volume.

L’hôte garde sa caméra, ses réglages renderer, la taille, les interactions et
la boucle d’animation. Il appelle `update(deltaSeconds)` puis `render()`.
Le module avance à 1/120 s, borne le rattrapage et publie temps simulé et temps
abandonné séparément. Les passes auxiliaires de pression/curl et les sources
utilisent les opérations existantes du moteur. Aucun readback n’est ajouté
à update/render. Les readbacks de campagne restent explicites.

L’initialisation garde le root masqué jusqu’à la restauration. Après chaque
attente, un AbortSignal est vérifié. Une annulation attend les travaux engagés,
nettoie textures, buffers, compute nodes et root, puis libère la réservation.
`dispose()` est idempotent et attend la queue GPU avant teardown. Le renderer
et son device sont détruits uniquement par l’hôte. Une observation faible du
state de device évite de retenir tous les anciens moteurs jusqu’à device loss.

L’exemple et son README décrivent l’API et les contraintes. La compilation
produit `artifacts/integration-example-dist/`, servi en HTTP avec tous ses
assets. Cet exemple reste dans le dépôt commun et utilise les notices Three.js
existantes. Aucun code tiers supplémentaire n’est adapté dans ce lot.

## Validation et limites

Qualification locale : **PASS** sur le runtime `58628ad8a3b40b5d5f7ef16104a7d81b11cb31ce24e627fb23c38628ac1f4ccf` et le build natif
`7af579eecb0766e0fe0bda22008f192aa78ae1c493ae663b4f668c5b5ba14f2e`. Les 57 fichiers de sortie ont pour empreinte `fa30959538b89ee864fc26805056483bfd04d81bf1fd110b350db206e3c55284`.

- Rapport GPU [r6](../output/playwright/shared-flame-integration/qualification-r6/report.json), SHA `a12e18ae52415403e56d7b72f7a021705bc122e8f9414d9f8c426415f992a6e5` :
  25 cas, cinq scènes × cinq profils ; vitesse/dye et cinq champs pression/flamme
  à zéro à l’entrée, puis mêmes hashes après 240 sous-pas et réimport.
  Le renderer/device, la caméra et les réglages hôte restent identiques.
- Huit rejets/lifecycle : version, checksum et signal pré-abort sans allocation,
  annulation après validation/initialisation/restauration, réservation synchrone
  et boucle hôte conservée. Le root est retiré **avant** la fence de destruction.
  Trois corpus de cinq scènes après préchauffage : sept buffers natifs vivants
  de cache renderer, zéro texture et zéro double destruction ; comptes stables.
- [Lecteur indépendant](../output/playwright/shared-flame-integration/qualification-r6/review.json), SHA `339fd4190807413475d98c171a32a2d8f0e63489bd8a395f856f8bd93b2ea29d` :
  50 PNG décodés, 25 bundles/checksums et recettes/assets décodés ;
  17 corruptions de rapport rejetées. JSON reçu gelé dans
  `scripts/fixtures/shared-flame-report.json.gz`, protégé par SHA et contrôles CPU.
  1 887 warnings Three de préparation sont conservés, zéro erreur page/GPU.
- [Exemple compilé](../output/playwright/integration-example/compiled-qualification-r4/report.json), SHA `9f088bf228d6c470835c1c9d08dd22c9301dbe9b238f18b58027bfab2015d461` :
  téléchargement effectif des deux fichiers, réimport par contrôle de fichiers,
  version future conservant l’effet/caméra, annulation pendant une compute promise
  réelle non résolue, rechargement, retrait avec fence retardée et décor vivant.
  Layout 560 px sans débordement horizontal et focus natif du fichier contrôlés.
  L’empreinte des outputs de l’exemple est `c456204b36ca5b49d2fd205475b98ebcd38518796067fae7ff0599d5b6c0db59`.
- [Formulaire natif r3](../artifacts/png-sequence-qualification-2026-10-10/7af579eecb0766e0-r3/report.json), SHA `20029b632dc1bfced66ef226eefd750cec06f9eac3ba3506e867ee9629ee225a` :
  Safe/Torche à 8,033333 s, neuf téléchargements complétés dont les deux fichiers
  de configuration. 24 PNG/12 s, annulations bouton/Échap, erreur PNG, atlas,
  métadonnées API, temps restauré et pixels exacts PASS. Activation clavier du
  menu de configuration et SHA apparié vérifiés. r2 passe aussi à 3,266667 s.
  Ces natifs utilisent le rendu par défaut, avec F1 désactivé.

Exécution supervisée : `tmp_ec0b6cdb` passe GPU, lecteur, validation projet,
compilations, Doctor et exemple compilé, puis termine **exit 1** sur le premier
contrôle natif. `tmp_e613f4af` (r2) et `tmp_9553cd28` (r3) terminent **exit 0**.
La réception native r2 est aussi décodée indépendamment par le lecteur de
configuration. Le contrôle des fichiers/identité de build passe.
React Doctor reste à **84/100**, avec les trois diagnostics préexistants.

## Échecs conservés et réserve de qualification

Les essais r4/r5 sont incomplets (15 puis 23 cas). Leur contexte navigateur
est détruit pendant un rechargement Vite. Le journal serveur rapporte le reload
`examples/threejs-integration/main.js` à 12:52:24, juste avant l’arrêt r5.
Les sources runtime n’ont pas changé ; les modifications de l’exemple ont
cependant rechargé les clients. Aucun résultat de ces essais n’est substitué
à r6, figé : une seule navigation et aucun message full-reload.
L’observation de fixture ne retient plus tous les anciens graphes de moteurs.

Le premier natif sur ce build, [rapport refusé](../artifacts/png-sequence-qualification-2026-10-10/7af579eecb0766e0/report.json),
a observé un temps HUD de 6,966667 s avant bake et 0,016667 s après.
La cause reste **non établie** ; ce run est FAIL. Les deux replays enregistrent
aussi l’état des émetteurs, vérifient les pixels puis attendent au plus cinq
secondes les métriques restaurées, avec la même tolérance 0,05 s.
Dans r2 et r3, le temps immédiat est déjà correct : ces replays ne prouvent
pas l’origine du premier écart. Cette anomalie reste au suivi natif R0b ;
aucune qualification globale du runtime n’est déduite de deux passes.

Sources runtime/fixtures et scripts de réception sont archivés dans
`artifacts/configuration-integration-2026-10-10/source-fixture-r6/`, avec
`source-files-r6.json`. Les tests réellement exécutés sont distincts des
conditions encore ouvertes ci-dessous.

Ces preuves restent locales Chrome/Apple Metal. Elles ne certifient pas le
coût, une matrice native finale, une conservation physique ou Windows/NVIDIA.
La mémoire physique du driver n’est pas mesurée. Le look de l’exemple est
fonctionnel : langue fine, grain et calibration visuelle restent liés à R1/R2.
Le prototype de lampes du décor conserve son statut opt-in/NO-GO de coût ;
sa qualification complète demeure distincte. Le checkpoint portable complet,
les forces et comparaisons animées R5a, R4 et R6/R7 gardent leurs lots/gates.

## Rollback

Retirer la nouvelle action/menu, le lecteur de configuration et l’adaptateur
ramène au parcours existant de scène et exports. Le moteur possède son
renderer par défaut ; sans `sharedContext`, l’initialisation, les interactions,
la caméra et le teardown gardent le parcours autonome. Le format bundle et
les checkpoints précédents restent lisibles.

## Extension qualifiée du 11 octobre — document 8 et sources

L’[intégration des sources directionnelles](./INTEGRATION_SOURCES_R5C_2026_10_11.md)
qualifie le document 8 avec configuration 1/bundle 2 inchangés, quatre recettes
sur cinq profils et deux paires natives reçues dans l’exemple compilé. Runtime
b141, build principal d’entrée de3f ; le hash de compilation de l’exemple est
distinct. Les 25 cas historiques ci-dessus ne sont pas présentés comme rejoués.
