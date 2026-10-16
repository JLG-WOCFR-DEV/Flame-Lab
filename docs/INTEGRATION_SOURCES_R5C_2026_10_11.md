# Sources directionnelles dans un hôte Three.js — 11 octobre 2026

Les quatre recettes peuvent redémarrer dans un décor Three.js avec le renderer
et le device de l’hôte. Les fichiers effectivement téléchargés par l’app pour
Jet animé et Fumée soufflée passent aussi le chargement par contrôle de fichiers,
la lecture, l’export et le réimport de l’exemple compilé.

## Contrat et portée

Le produit ne change pas dans cette tranche : configuration JSON **1**, bundle
**2**, document de scène **8**, contrat `volume3d-tsl-shared-renderer-v1` et
politique `paused-recipe-restart-empty-fields-v1`. Les paramètres locaux de
source, le balayage et les forces nommées sont conservés. Le redémarrage se
fait à zéro en pause, sans reprise des champs GPU. L’hôte garde son renderer,
son device, sa caméra, ses réglages et sa boucle ; les observations GPU de
campagne sont explicites, sans ajout de readback à update/render.

Les sources runtime restent
`b1412b51933da423c106443ca9d733da4b2b5dff0638b076b6bcd2baf8bbf6af`
(352 fichiers), identiques à celles du build natif
`de3f1f4cc9ae3a691aa546e0633bf3ee495d852ff49cf82ae1c7924575ec1ef1`.
L’exemple est compilé séparément : ses **47 fichiers** ont pour empreinte
`6c0d240855a44c05ce444e8f8c2ab0a6f36c2de5114ae6da5dd4668a5d8bcbef`.
Ce hash d’exemple n’est pas une identité du build principal.

## Campagne exécutée

[Rapport GPU](../output/playwright/directional-integration-2026-10-11/full-r2/report.json),
SHA `7676a00a3d791e3f93eca45be3d8143160cb8868b8cd7b50ab9080b023d01a4f`,
et [revue indépendante](../output/playwright/directional-integration-2026-10-11/full-r2/review.json),
SHA `be1e8916baab48e1f73823b8d32f15f8685e7381923d857669d279022cc4e083`.

- **20 cas** : Jet animé, Vortex, Impulsion et Fumée soufflée × Économe,
  Safe, Équilibré, Référence et High. Flamme transportée et optique sont
  opt-in dans cette matrice, pour observer leur redémarrage.
- Vitesse/dye et cinq textures pression/flamme sont nuls à l’entrée.
  Après **300 sous-pas à 1/120 s**, les hashes de ces sept observations sont
  identiques au rejeu après export/réimport. Les textures scalaires observées
  sont au niveau 0 ; ce test ne prétend pas relire toutes leurs mips.
- À 2,5 s, la direction effective correspond à la rotation prescrite par le
  temps simulé ; la matrice du modèle reste identique. Impulsion traverse
  l’événement à 2 s. Sources et forces restent identiques dans les documents.
- **Deux paires natives reçues**, jet/fumée Safe, sont lues directement depuis
  la qualification R5b, avec vérification de leurs SHA. Elles passent le même
  redémarrage/rejeu à 300 pas, en gardant leurs options par défaut, F1 désactivé.
- Huit gardes existantes sont exécutées : version/checksum/pré-annulation
  avant allocation, annulations aux phases, réservation du renderer et
  boucle hôte active pendant une fence de destruction retardée.
- Trois corpus de cinq scènes historiques en Safe vérifient le lifecycle :
  zéro texture native restante, zéro double destruction et nombre de buffers
  stable après préchauffage. Cette observation n’est pas une mesure de mémoire
  du pilote ni une nouvelle matrice numérique 25 cas des scènes historiques.
- Le lecteur décode **44 PNG et 22 bundles**, vérifie les recettes et les
  fichiers natifs d’origine, puis refuse vingt corruptions de verdict.

Portly `tmp_f53ccb08`, exit 0. Zéro erreur page/console ni callback GPU dans le fixture, 2 043 warnings Three.js
conservés. Les campagnes sont séquentielles et les sources sont figées.

## Exemple compilé et fichiers réels

[Jet compilé](../output/playwright/directional-integration-2026-10-11/compiled-jet-r2/report.json),
SHA `309fb769682674340b06103bfd52401740337bb3104d41ddbf47fda43f6c25a5`,
[revue jet](../output/playwright/directional-integration-2026-10-11/compiled-jet-r2/review.json).
[Fumée compilée](../output/playwright/directional-integration-2026-10-11/compiled-smoke-r2/report.json),
SHA `112439bb44a492c1deeb72fadcddfa17b7d9dcf150870e6d80e486b1b01bec62`,
[revue fumée](../output/playwright/directional-integration-2026-10-11/compiled-smoke-r2/review.json).

Chaque parcours charge la paire réellement téléchargée par l’app via le
contrôle natif, redémarre en pause à zéro sur le même renderer/device, lit
au-delà de 3 s, puis reçoit deux nouveaux fichiers et les réimporte. Le
lecteur indépendant retrouve exactement les émetteurs, leurs paramètres et
les forces ; les réglages opt-in restent ceux de la paire originale.

Version future conservant l’effet/caméra, annulation pendant une compute
promise réellement soumise, retrait avant fence et décor restant actif PASS.
À 560 px, le contrôle de fichiers reçoit le focus clavier et le document ne
déborde pas horizontalement. Huit captures sont reçues et décodées ; leur
inspection montre le jet et une fumée sombre peu contrastée. Le passage
d’un test de chargement ne qualifie pas la qualité visuelle. Chaque parcours
conserve 54 warnings de préparation, zéro erreur page/console et zéro erreur
GPU reçue après installation du collecteur, avant import de la paire native.
Le bootstrap initial de la Torche par défaut précède ce collecteur. Les temps réellement
atteints sont dans les rapports ; ce ne sont pas des mesures de fluidité.

## Vérifications et limites

Avant qualification : validation projet, typecheck et compilation de l’exemple,
Portly `tmp_47989ffa`, exit 0. Le premier pilote a refusé une fixture sans
caméra ; correction du runner, sans changement du produit. Le pilote corrigé
`tmp_a18ae4a3` passe avec les deux fichiers natifs. Les reçus échoués restent
conservés. Les premières gardes CPU figées passent via `tmp_6bc54f11`, exit 0 ;
la version finale ajoute un rejet explicite de callback GPU au corpus des
vingt cas, deux paires natives et deux consommateurs compilés. Elles ne relancent pas le GPU et ne certifient pas un futur build.

La matrice native de performance 8×2, la comparaison visuelle avec Fire Pro,
le contraste de fumée, le checkpoint portable et Windows/NVIDIA restent
ouverts. Les 25 cas numériques historiques de R5c gardent leur ancien runtime ;
ils ne sont pas remplacés par ces vingt cas de sources. Aucune qualification
physique, plusieurs solides mobiles ou gate R6/R7 n’est déduite de ces résultats.

## Rejeu du collecteur et preuves conservées

Le reçu r1 collectait les erreurs page/console mais omettait le tableau des
callbacks du fixture. Le runner vérifie désormais ce tableau après la fence
GPU et le passage des événements ; toute erreur fait échouer le verdict.
Les vingt cas et les deux consommateurs sont réellement rejoués en r2,
`tmp_f53ccb08`, exit 0, avec tableaux d’erreurs vides. Le collecteur du
consommateur compilé est installé après son bootstrap, avant l’import des
sources natives ; sa portée est explicite ci-dessus. Aucune donnée r1 n’est
modifiée. L’archive initiale de 737 fichiers reste conservée ; le reçu r2
et ses gardes figées ont leur propre archive et validation finale.

## Vérification finale r2 et archive

Validation projet complète avec les gardes figées finales, typecheck et identité
du build principal PASS via Portly `tmp_ddd1046d`, exit 0. La garde CPU refuse
21 corruptions, dont un callback GPU ajouté à un verdict autrement valide.
L’[archive r2 des sources et campagnes](../artifacts/directional-integration-2026-10-11/source-fixtures-qualified-r2/archive-manifest.json)
conserve 737 fichiers et vérifie les 352 fichiers runtime contre b141. Son
manifeste a pour SHA-256
`ed26b180eb244de9fa7a79c57abcfaeb4be7ecbc3f2165ba608b117ec51af903`.
Dépendances et documentation complète ne sont pas incluses ; cette copie
n’est pas un paquet autonome. Les 58 sorties du build principal de3f/be268
restent celles des réceptions natives.
