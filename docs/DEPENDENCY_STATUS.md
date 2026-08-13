# Statut des dépendances

## Versions exactes

```text
react                 19.2.8
react-dom             19.2.8
three                 0.185.1
dialkit               1.4.3
motion                13.1.0
@types/react          19.2.18
@types/react-dom      19.2.4
@types/three          0.185.4
@vitejs/plugin-react  6.0.5
@webgpu/types         0.1.71
typescript            7.0.2
vite                  8.2.1
```

`GLTFLoader`, `MeshoptDecoder`, `DragControls`, `StorageBufferAttribute`, `Storage3DTexture`, TSL et le renderer WebGPU proviennent de Three.js épinglé.

Le jalon `0.6.6-alpha.3` n’ajoute aucune nouvelle famille de dépendance runtime.
La maintenance du 2026-08-11 a uniquement mis à jour la dépendance déjà
présente `motion` de `13.0.0` vers `13.1.0`, en conservant Three.js
exactement à `0.185.1`. Le jalon ajoute par ailleurs :

- un miroir CPU TypeScript pur de la redistribution du RHS ;
- un rééchantillonneur CPU pur du champ collision `RGBA8` vers la grille fluide ;
- un diagnostic pur de conservation globale, comparaison CPU et résidus de pression ;
- un diagnostic pur de convergence Jacobi, retrait de jauge et recommandation ;
- deux passes compute TSL supplémentaires, `volume/divergence-raw` et `volume/divergence-finalize` ;
- les TypedArrays et APIs standard déjà utilisées par le projet ;
- `localStorage` ;
- IndexedDB ;
- Blob/File et streams ;
- une implémentation SHA-256 interne testée ;
- primitives WebGPU du navigateur ;
- `Worker`, trois `Data3DTexture` et tableaux typés pour la voxelisation statique ;
- une transformée de distance euclidienne séparable interne, sans dépendance numérique externe ;
- une fermeture morphologique, une analyse de composantes et un cache LRU interne ;
- `scheduler.yield()` lorsqu’il existe, avec fallback `setTimeout(0)` ;
- la même implémentation SHA-256 interne pour les bundles, les clés de collision et les captures de baseline ;
- reconstruction des apertures SDF, occupation 2× et contours 8×, presets, sweep, oracle CPU de pression et référence polygonale indépendante, sans dépendance numérique supplémentaire ;
- `URLSearchParams`, `CustomEvent` et une API `window` étroite version 10 pour la baseline et les diagnostics déclenchés par l’utilisateur.

## Lockfile

`package-lock.json` est présent et a été actualisé sur macOS Apple Silicon
avec Node 26.5.1 et npm 12.0.2 le **2026-08-11** pour `motion@13.1.0`.  
Le 2026-08-11, `npm outdated --json` a retourné `{}` et `npm audit --json` a
retourné zéro vulnérabilité connue.  
`npm run package:check` confirme la présence du lockfile.

Commandes de reprise sur une machine propre :

```bash
npm ci
npm run validate:project
npm run typecheck
npm run build
npm run dev
```

La validation finale du **2026-08-11**, après mise à jour Motion et extractions
React, a passé `npm run validate:project`, `npm run typecheck` et `npm run build`
avec Vite 8.2.1. Le build de production couvre 576 modules ; l'avertissement de
chunk supérieur à 500 kio reste informatif et n'a pas fait échouer le build.

Le smoke fonctionnel 2D/3D a été exécuté dans l'aperçu navigateur collaboratif
sur l'adaptateur Apple Metal. Cet aperçu n'étant pas visible pour le moteur, ses
callbacks `requestAnimationFrame` étaient suspendus ; un shim `setTimeout`
temporaire, injecté uniquement dans la page de test et absent des sources, a été
nécessaire pour faire avancer les frames. Le smoke valide donc le câblage WebGPU,
les timestamps, l'absence d'erreur applicative observée et l'absence de perte de
device, mais **pas** une baseline FPS native. La campagne rigide reste à valider
par runbook (`docs/RUNBOOK_MACOS_RIGID_MOTION_CAMPAIGN.md` sur macOS Metal ;
Windows 11 / NVIDIA pour la gate multi-plateforme historique).

## React Doctor — dernier scan stable consigné

Le scan complet final du **2026-08-11**, exécuté après l'extraction de la coque
de `App`, donne **83/100 et 9 diagnostics, dont aucun actionnable**. Le warning
de taille de `App` a disparu. Les neuf diagnostics restants ont été relus dans
leur contexte et sont conservés intentionnellement :

1. matrice de campagnes rigides dans `useFlameLabTestApi` : campagnes
   strictement séquentielles sur le même moteur et la même restauration de scène ;
2. sweep d’apertures dans `VolumeFireViewport` : chaque mesure dépend du clamp,
   du warmup et de l’état restauré précédents ;
3. extraction coopérative dans `SurfaceEmitterSampler` : l’`await` cède le
   thread sans dupliquer les buffers mutables en cours de remplissage ;
4. trajectoire rigide dans `VolumeFireEngine` : les échantillons suivent le
   temps simulé et ne peuvent pas être parallélisés ;
5. restauration des émetteurs dans `VolumeFireEngine` : les slots et assets
   sont reconstruits dans l’ordre du document ;
6. sweep Jacobi dans `VolumeFireEngine` : chaque budget repart du même
   `pressureA`, avec sauvegarde/restauration GPU ordonnée ;
7. bake déterministe dans `VolumeFireEngine` : les frames sont intégrées et
   capturées chronologiquement ;
8. `downloadBlob` : l’URL Blob est révoquée à la tâche suivante ;
9. `LocalGltfAssetLoader` : toutes les URLs Blob temporaires sont révoquées
   dans le `finally`.

Il s’agit de sept alertes `await`-dans-boucle dont la séquentialité est un
invariant, et de deux faux positifs `createObjectURL` dont le nettoyage est
explicite. Aucun contournement de règle n’est ajouté pour augmenter le score.
Le score numérique, calculé par heuristique, est inférieur au relevé intermédiaire
85/100 malgré la suppression du seul diagnostic actionnable ; le critère retenu
est donc zéro diagnostic réel restant, pas l'optimisation artificielle du score.

## Couplages Three.js critiques

Toute mise à jour doit retester :

```text
WebGPURenderer avec GPUDevice fourni
VolumeNodeMaterial
RenderPipeline
Storage3DTexture
StorageBufferAttribute
atomiques TSL
GLTFLoader + Meshopt
trackTimestamp / resolveTimestampsAsync
COPY_SRC / COPY_DST sur textures de stockage
copyTextureToBuffer / queue.writeTexture
```

## Politiques de migration à retester

```text
reset
stretch
conservative
```

Le mode `conservative` est implémenté côté CPU sur snapshots RGBA16F. Il ne dépend pas d’une nouvelle bibliothèque numérique.

## SHA-256

Le hash n’utilise pas de paquet externe. `src/scene/checksum.ts` fournit une implémentation incrémentale afin de rester disponible dans les tests Node et le navigateur sans dépendre de `SubtleCrypto.digest()` sur un buffer complet.

## Règles

- pas de mise à jour globale avant la baseline ;
- versions exactes uniquement ;
- npm/Node uniquement ;
- R3F et framework de docking hors scope ;
- toute modification de bundle exige compatibilité ou migration ;
- toute modification de persistence reteste IndexedDB et purge ;
- toute modification de migration reteste masse et quantification ;
- toute adaptation tierce met à jour provenance et notices.


## APIs navigateur utilisées par 0.6.6-alpha.3

```text
Blob.stream()                 checksum SHA-256 incrémental
localStorage                  document autosave
IndexedDB                     lots d’assets
GPUCommandEncoder             readback utilisateur
GPUQueue.writeTexture         restauration des champs
File / webkitRelativePath     import multi-fichiers
Worker                         voxelisation solide et référence géométrique hors thread UI
geometricFaceFractions.worker.ts comparaison polygonale indépendante
Data3DTexture                  upload des trois champs collision RGBA8
scheduler.yield() / setTimeout extraction géométrique coopérative
AbortController / AbortSignal   annulation des extractions obsolètes
```

Le code ne requiert aucune bibliothèque de hash, d’historique, de stockage, de morphologie, de composantes ou de voxelisation additionnelle. Le cache collision est en mémoire de session et n’ajoute aucune dépendance. Le chemin transactionnel élémentaire de la base IndexedDB de baselines et les chemins WebGPU principaux ont été vérifiés sous T3/Apple Metal ; les autres usages IndexedDB, Blob streaming, les campagnes natives et la matrice de navigateurs cibles restent à valider.


## APIs ajoutées par 0.6.6-alpha.3

Le diagnostic de convergence réutilise :

```text
GPUCommandEncoder.copyTextureToTexture  sauvegarde/restauration du warm start pressureA
GPUCommandEncoder.copyTextureToBuffer   divergence, RHS et snapshots de pression
GPUBuffer.mapAsync                       lecture ponctuelle des snapshots
GPUQueue.onSubmittedWorkDone             sérialisation du sweep
CustomEvent                              publication du résultat
Blob / URL.createObjectURL               export JSON local
```

Le diagnostic runtime RHS réutilise des APIs déjà présentes pour les exports et migrations, mais dans une nouvelle opération explicitement déclenchée :

```text
GPUCommandEncoder.copyTextureToTexture  sauvegarde/restauration de pressureA
GPUCommandEncoder.copyTextureToBuffer   cinq snapshots RGBA16F
GPUBuffer.mapAsync                       lecture ponctuelle des snapshots
GPUQueue.onSubmittedWorkDone             sérialisation de l'opération
CustomEvent                              publication du résultat
Blob / URL.createObjectURL               export JSON local
```

Aucune lecture GPU n'est effectuée par sous-pas ou par frame. Le mode de redistribution lui-même réutilise les textures 3D, les uniforms et les dispatches compute TSL existants.

La baseline navigateur et le sweep des apertures déjà présents utilisent :

```text
URLSearchParams
CustomEvent
window.__FLAME_LAB_TEST_API__ (apiVersion 10)
window.__FLAME_LAB_APERTURE_CALIBRATION_RESULT__
window.__FLAME_LAB_GEOMETRIC_APERTURE_RESULT__
window.__FLAME_LAB_SMALL_CELL_GPU_RHS_RESULT__
CustomEvent flame-lab:geometric-aperture-reference-complete
CustomEvent flame-lab:small-cell-gpu-rhs-complete
requestAnimationFrame
canvas.toBlob()
Blob.stream() / SHA-256
```

La validation collision conserve son usage ponctuel de `Worker`, `GPUCommandEncoder.copyTextureToBuffer`, `GPUBuffer.mapAsync`, `Blob` et `URL.createObjectURL`. Aucun readback volumique n’est exécuté par frame.

## APIs utilisées par le solide rigide sélectionné

La tranche 0.6.6-alpha.3 réutilise les ressources Three.js/WebGPU existantes. Elle ajoute des uniforms `Matrix4` et `Vector3`, sans nouvelle dépendance npm. Les opérations critiques sont : décomposition de `matrixWorld`, inversion de matrice, sampling de `Data3DTexture` et opérations TSL `cross`, `mix` et multiplication matricielle.

Les graphes TSL ont été compilés lors du smoke Chrome/Metal avec Three.js r185. Les avertissements connus sur les retours de `Fn()` inline restent présents ; aucune erreur console n'a été observée.

## APIs du diagnostic relatif à la paroi mobile

L'opération utilisateur réutilise exclusivement des primitives déjà présentes :

```text
GPUCommandEncoder.copyTextureToBuffer   trois snapshots RGBA16F
GPUBuffer.mapAsync                       lecture ponctuelle des snapshots
GPUQueue.onSubmittedWorkDone             synchronisation avant analyse
Worker                                   flux absolu/relatif hors thread UI
CustomEvent                              publication du résultat
Blob / URL.createObjectURL               export JSON local
```

Aucune de ces opérations n'est appelée par frame. Le mode mobile normal continue de fonctionner sans readback volumique et sans revoxelisation continue.

## APIs ajoutées par la campagne `0.6.6-alpha.3`

Aucune dépendance npm n'est ajoutée. La campagne réutilise `performance`, `Blob`, `CustomEvent`, les snapshots de scène et les readbacks explicitement déclenchés. L'API étroite utilise `apiVersion 10` avec `runRigidMotionCampaign()` et `downloadLatestRigidMotionCampaign()`. Le rapport runtime reste à `schemaVersion: 25`.
