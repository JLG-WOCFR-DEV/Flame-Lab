# Provenance et bake des sources — 11 octobre 2026

Le sidecar d’export décrit désormais la scène logique réellement utilisée au
départ du bake : chaque émetteur, ses réglages, sa pose, sa sélection et les
forces nommées. Deux jets ayant les mêmes réglages globaux mais des directions
ou balayages différents ont maintenant des descriptions différentes.

## Contrat versionné

Le champ existant `controlsFingerprint` reste un JSON. Il contient les
réglages globaux antérieurs et un nouveau `bakeSource` :

```json
{
  "schemaVersion": 1,
  "method": "cold-logical-scene-bake-source-v1",
  "document": {
    "kind": "flame-lab-volume-scene",
    "schemaVersion": 8,
    "simulationTime": 0,
    "fieldMigrationMode": "reset"
  }
}
```

L’extrait omet les autres champs du document. Le document complet comporte
les paramètres et les émetteurs. Il est capturé **après** le reset froid et
l’application des contrôles de bake, **avant** le premier sous-pas. Sa pause
est false et sa vitesse simulée vaut 1. `savedAt` est omis pour conserver une
provenance identique entre deux recettes identiques, malgré l’heure murale.
Le marqueur d’interaction continue existant reste conservé.

Writer de provenance 1, lecteur 1 avec absence explicite pour les anciens
fingerprints JSON globaux. Le lecteur n’invente pas les sources historiques ;
méthode/version inconnue, scène non froide, source invalide ou JSON dépassant
2 Mio sont refusés. Origines, axes et balayages sont copiés. Les formats
atlas/sequence **1**, document de scène **8**, configuration **1** et bundle
**2** restent les mêmes : l’extension versionnée est dans ce champ JSON opaque.

La capture est CPU, une fois par export explicite. Aucun readback de simulation,
texture, buffer ou dispatch n’est ajouté. La provenance ne contient ni champs
GPU ni fichiers d’assets et ne rend pas le checkpoint portable. Les options
transitoires de flamme/optique restent dans la configuration réutilisable
associée ; ce seul sidecar ne remplace pas le bundle et cette configuration.

## Matrice exécutée

La campagne est figée sur les sources
`b1412b51933da423c106443ca9d733da4b2b5dff0638b076b6bcd2baf8bbf6af`.

- **20 cas** : quatre recettes × Économe, Safe, Équilibré, Référence et High.
  Advection semi-lagrangienne conservée. Flamme transportée et bornes actives
  sont opt-in dans cette campagne pour rendre leur restauration observable.
- Chaque cas sauvegarde tous les champs GPU initialisés et les buffers
  disponibles. Le scratch MacCormack inutilisé n’est pas inventé. Toutes les
  mips de pression et de flamme sont reçues et décodées, avec valeurs finies ;
  la fumée froide conserve une flamme nulle et les sources chaudes une vie non nulle.
- Un export réussi puis six refus : concurrent, allocation partielle,
  pré-annulation, annulation pendant simulation, erreur du deuxième PNG et
  annulation pendant la restauration finale. Champs et état CPU restaurés
  exactement ; copies détruites une fois, locks et boucle libérés.
- Les **douze sous-pas** suivants sont identiques au rejeu indépendant sans
  bake. Pour Impulsion, ils traversent réellement l’événement à 2 s depuis
  1,95 s. Les PNG de l’état restauré sont identiques pixel à pixel.
- **20 ZIP** à deux images reçus, CRC vérifiés, 40 PNG de séquence et 40 stills
  décodés. Dix corruptions de verdict/provenance/clock/lifecycle sont refusées.
- **Quatre séquences longues Safe** : 24 images à 2 fps, départ 0,5 s,
  dernière capture à 12 s, durée de lecture 12 s. Horloge réelle vérifiée
  contre le manifeste, puis les mêmes restaurations et continuations.
  96 PNG de séquence, huit stills et huit fichiers scalaires reçus.

[Rapport cinq profils](../output/playwright/directional-bake-2026-10-11-full-r1/report.json),
[revue des fichiers reçus](../output/playwright/directional-bake-2026-10-11-full-r1/received-review.json),
[rapport long](../output/playwright/directional-bake-2026-10-11-long-r1/report.json)
et [revue longue](../output/playwright/directional-bake-2026-10-11-long-r1/received-review.json).
Portly `tmp_0afb4a10`, exit 0. Le pilot Safe a d’abord confirmé les mécanismes ;
le vérificateur de clock a été corrigé pour la tolérance déclarée de 10⁻⁹ s
et la concordance du sous-pas entier, sans rejeu ni modification des données GPU.

## Réception native et consommateurs

Build `de3f1f4cc9ae3a691aa546e0633bf3ee495d852ff49cf82ae1c7924575ec1ef1`,
352 fichiers runtime, 58 sorties, empreinte des sorties
`be268ddb7bc5f26f862ebd4745de3eedfd20d268a50cd23aff6426729eee39e1`.
Build/typecheck/validation via Portly `tmp_33a31411`, exit 0.

[Jet natif](../artifacts/directional-bake-2026-10-11/native-jet-r1/report.json)
et [fumée native](../artifacts/directional-bake-2026-10-11/native-smoke-r1/report.json)
PASS sur Safe : 24 PNG / 12 s chacun, dimensions réellement reçues 1199×882,
alpha, numérotation et CRC vérifiés ; annulations bouton/Échap/erreur sans
fichier partiel, temps et pixels restaurés. Neuf téléchargements par parcours,
dont configuration et bundle avec checksum associé. Provenance froide de
scène 8 reçue dans le manifeste. Les variantes opt-in de la campagne GPU
ne sont pas activées dans ces parcours natifs.

Deux lecteurs HTML indépendants chargent les fichiers extraits, suivent la
cadence JSON de 500 ms (tolérance de test 100 ms), mettent en pause et reprennent.
Les captures composées sur fonds clair/sombre incluent la dernière image :
[jet](../artifacts/directional-bake-2026-10-11/native-jet-r1/consumer-report.json)
et [fumée](../artifacts/directional-bake-2026-10-11/native-smoke-r1/consumer-report.json).
Portly `tmp_c4bc04d8`, exit 0 ; les premiers reçus du lecteur sont conservés.
Cela ne mesure pas les FPS de simulation.

Blender **5.2.1 LTS** importe chacun en véritable image SEQUENCE, alpha STRAIGHT,
24 images à 2 fps, rend les images 2/12/24 en Cycles CPU et réouvre le `.blend`
avec chemins relatifs vérifiés : [jet](../artifacts/directional-bake-2026-10-11/native-jet-r1/blender-sequence/report.json)
et [fumée](../artifacts/directional-bake-2026-10-11/native-smoke-r1/blender-sequence/report.json).
Portly `tmp_a9e44153`, exit 0. Ce sont trois rendus par séquence, pas un rendu
complet de l’animation, une certification physique ou une preuve Windows GPU.

## Limites et suite

La fumée devient plus étendue sur la séquence longue, mais reste peu contrastée
sur le studio sombre. L’alpha de livraison reste la méthode artistique
`black-plate-max-channel-unpremultiply-v1`, pas une mesure de transmittance.
La lecture d’un PNG brut transparent peut rendre sa couleur blanche trompeuse :
les captures composées servent à juger le résultat. La comparaison visuelle
indépendante avec Fire Pro reste ouverte ; la présence de fichiers valides
n’est pas une qualification esthétique.

Ces cinq profils certifient le checkpoint des quatre recettes dans le scénario
décrit, pas la matrice de performance native 8×2, toutes les collisions, tous
les opérateurs ou tous les usages de l’app. Le checkpoint portable, la
qualification native des cinq profils, Windows/NVIDIA et les gates R6/R7
restent ouverts. Les preuves antérieures conservent leurs sources/builds.

## Vérification finale et archive

`validate:project`, typecheck et `build-provenance:check` passent via Portly
`tmp_579ab5ed`, exit 0. L’identité du build et ses 58 fichiers restent identiques
aux réceptions natives. L’[archive des sources et campagnes](../artifacts/directional-bake-2026-10-11/source-fixtures-qualified/archive-manifest.json)
conserve 728 fichiers, dont les 352 fichiers runtime, avec l’empreinte runtime
`b1412b51933da423c106443ca9d733da4b2b5dff0638b076b6bcd2baf8bbf6af` vérifiée.
Le manifeste d’archive a pour SHA-256
`ae407dcb7845291c5d810211326b34740c14ad0fe115242575d3f7b88ff998c0`.
Les archives précédentes sont conservées. Cette copie n’inclut ni dépendances
ni toute la documentation du dépôt ; elle n’est pas un paquet autonome.
