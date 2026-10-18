# Exports natifs des quatre sources — cinq profils, R5

Le build **db3b/a188** passe les **20 parcours natifs** : Jet animé, Vortex,
Impulsion et Fumée soufflée × Économe, Safe, Équilibré, Référence et Cinéma.
**180 téléchargements terminés, 480 PNG de séquence et 20 paires JSON/bundle**
relus indépendamment. La qualification porte sur ces exports, pas sur toutes
les fonctions natives ni sur leur performance.

## Identités et protocole

- Build : `db3b82f32f6de02cd888fb44c77cc564de61e5e5e3517c278446cc256daba4e6`.
- Runtime : `a188e48c703b41c66e74839be6a2e070e71c5b4211f67ae87fe039f2641381c4`, 357 fichiers.
- Sorties de l’application : `398eac52089f5ce631972c4c0475192b23c048a584c64201f63d6c274f01126d`, 60 fichiers.
- Rapport : `af0628d21181343d78d71944d6c97e45a2e7311498aac02f8997569bdb344cdd`.
- Lecture indépendante : `debe322d1351ebfa339376f9340804a9b083bfb8d363fa297850bd92c4e0c972`.
- Lecteur : `94bb5eba2d08f7355cda35b5b68998464fcb3d61496e5b08f49b0b787f1982e2`.

Electron 44 / Chromium 152 sur macOS ARM64, Apple Metal 3 non fallback.
Un processus/application isolé par cas ; campagnes séquentielles. Réglages
**par défaut du profil**, politique fixe, adaptation désactivée et vitesse 1.
Flamme expérimentale, optique expérimentale, fusion et cache lumineux off.
Aucun runtime, shader, format, migration ou preset produit modifié.

| Profil | Grille | Jacobi | Pas du bake | Échelle du bake | Recettes |
| --- | --- | --- | --- | --- | --- |
| low | 40 × 40 × 80 | 2 | 16 | 0.28 | 4 PASS |
| safe | 64 × 64 × 128 | 2 | 40 | 0.42 | 4 PASS |
| balanced | 80 × 80 × 160 | 4 | 56 | 0.7 | 4 PASS |
| reference | 100 × 100 × 200 | 2 | 64 | 0.72 | 4 PASS |
| high | 128 × 128 × 256 | 4 | 80 | 0.85 | 4 PASS |

Les dimensions de séquence reçues sont 1199 × 882.
Les stills ont leur capture HQ 1280 × 720, contain, 96 pas et denoise off ;
le bake utilise les budgets du tableau. Leur coût ne mesure pas la matrice R0b.
La scène démarre après au moins 3 secondes simulées, puis est mise en pause.

## Réceptions et restauration

Chaque parcours reçoit neuf fichiers : trois stills, ZIP de 24 images,
atlas PNG/JSON, petit ZIP API et configuration JSON/bundle. Le ZIP long
contient 24 PNG numérotés, à 2 fps : capture **0 à 11,5 s**, lecture **12 s**.
L’image froide initiale est transparente ; les suivantes ont signal, alpha
partiel et transparence. CRC ZIP, pixels, hashes, dimensions et calendrier
sont contrôlés dans le premier lecteur ; la lecture de matrice refait les
CRC, vérifie les fichiers et décode les 20 paires de configuration.

Les trois stills de chaque cas — avant, après bake, après erreur — sont
identiques en pixels. Annulations bouton/Escape et troisième encodage en
échec : pas de téléchargement partiel, temps et état restaurés, export
suivant fonctionnel. Cela ne prétend pas relire tous les champs GPU natifs ;
leur preuve exacte distincte est la [matrice GPU R5](./EXPORTS_INTEGRATION_R5_2026_10_12.md).

Menu configuration au clavier, JSON v1 + bundle v2 et checksums appariés :
réimport décodé à temps zéro/en pause/champs absents, source et forces
conservées. Vingt lecteurs HTML vérifient cadence 500 ms ±100 ms,
pause/reprise, fonds clair/sombre et dernière image. Ce lot ne rejoue pas
Blender ou les exemples compilés vingt fois ; leurs deux parcours Safe
précédents gardent cette portée.

Le lecteur de matrice vérifie la couverture complète et refuse dix
corruptions : verdict, erreur, runtime, protocole, cas manquant, qualité,
téléchargement/image manquants, grille erronée et confusion performance.
Les quatre scripts de campagne sont hashés avant/après ; le lecteur est
hashé pendant sa propre exécution. Build natif attesté avant/après chaque
parcours et revérifié à la fin de la matrice.

## Échec initial conservé

`campaign-r1` s’arrête après deux succès Économe. La capture UI du formulaire
Impulsion expire à 30 s **avant le bake**, après réception du premier still.
Aucune erreur de page ou perte de device n’est rapportée. Ce n’est pas un
succès ni une erreur shader prouvée. Deux jobs exit 1 : `tmp_a7259d44`
et son attente/lecteur `tmp_61a8d1cd`.

Le probe reproduit la même ouverture après le still, avec délai 5 s :
**trois PASS en 78/72/75 ms**, fenêtre visible et focalisée,
erreurs collectées zéro. La cause du timeout reste inconnue ; aucune
correction runtime ou garantie de fiabilité de capture n’en est déduite.
Le corpus entier est ensuite rejoué sous **le même protocole**, dans
`campaign-r2`, sans écraser R1 et sans retirer les captures. Les vingt cas
et leur lecteur passent. Le probe temporaire est archivé puis retiré de
`scripts/`.

## Limites et suite

Native export profiles : cinq, sur quatre sources seulement. Restent les
scènes guidées Nappe/Bois/Pièce, autres fonctions/options et appareils,
exports du cache lumineux opt-in, checkpoint portable, qualité visuelle
finale, coût des variantes et Windows/NVIDIA. R2d reste off après NO-GO.
R0b courant conserve sa portée Safe/Équilibré et son contexte propre.

**1066 warnings** natifs sont conservés, principalement retours TSL
inline et prewarm à zéro workgroups ; aucune absence de warning revendiquée.
Erreurs console/page collectées et pertes de device rapportées : zéro dans
R2. Cela ne constitue pas une instrumentation exhaustive de chaque erreur
GPU asynchrone ni une preuve de non-fuite de VRAM.

La fumée sombre de l’exemple a une cause distincte visible dans le code :
`FlameVolumetricLightingModel.direct` ignore les lumières dont `distance`
est absent, dont `DirectionalLight`; l’exemple possède une clé directionnelle
et l’intégration éteint la clé interne. Une lumière finie de l’hôte doit être
qualifiée dans un prochain lot, avec captures à champs/temps fixés et hôte
partagé préservé. Ce constat n’est pas une modification déjà livrée.

## Exécution

- `tmp_5b90f653` : validate:project et provenance avant, exit 0.
- `tmp_1cc0054d` : trois probes de capture, exit 0.
- `tmp_93f72ea5` : corpus natif R2 complet, exit 0.
- `tmp_9c9801c4` : lecteur indépendant R2, exit 0.

Commande de campagne :

```sh
node --experimental-strip-types scripts/run-native-source-export-matrix.mjs --out artifacts/native-source-export-matrix-2026-10-12/campaign-r2
```

Les harnesses qui importent les profils TypeScript nécessitent
`--experimental-strip-types` sur Node 22.16.0. Toutes les opérations sont
supervisées par Portly. Les réceptions, erreurs initiales, probes et
journaux restent disponibles dans `artifacts/native-source-export-matrix-2026-10-12/`.
Le mandat R0–R7 reste actif ; la gate rigide Windows demeure normative.

Validation après modifications : `tmp_7ab7789e`, exit 0, validate:project et
provenance PASS. Le runtime et les sorties db3b/a188 restent identiques.

Archive immuable : `artifacts/native-source-export-matrix-2026-10-12/evidence-qualified-r1`, 1458 fichiers hors index,
SHA-256 de tous les fichiers relus ; index `babc6f0c2646f84940ee412d97c06f92f2b00dd78acdd0f3c66eb685b52d1e39`.
Source runtime via `source-proof-r2`, 357 fichiers / 763 empreintes vérifiées.
Portly `tmp_c01cca48`, exit 0 ; snapshot documentaire antérieur au pointeur,
aucun paquet autonome.
