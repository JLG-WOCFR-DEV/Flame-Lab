# État d’implémentation

| Fonction | État `0.6.6-alpha.3` |
|---|---|
| Champ d’apertures partagé SDF / occupation 2× / contours 8× / cut-cell cohérent | implémenté statiquement, runtime GPU à valider |
| Fractions volumiques géométriques de cellule | clipping triangle/AABB + théorème de la divergence + consensus X/Y/Z, tests purs passés |
| Fallback cut-cell → SDF | implémenté pour géométrie ouverte/non-manifold, orientation indéterminée ou incohérence volumique |
| Fallback contour → SDF | implémenté pour chaînes ouvertes, non-manifold, scanlines impaires et triangles non finis |
| Référence polygonale indépendante | implémentée, compare SDF et champ actif quantifié |
| React + interface Volume3D/Planar2D | implémenté |
| GPUDevice partagé par backend | implémenté, contrôle statique passé |
| Huit volumes RGBA16F Volume3D | implémenté |
| Domaine monde configurable et projection anisotrope | implémenté, GPU réel à valider |
| Import local GLB/GLTF + Meshopt | implémenté, navigateur à valider |
| Sampling surfacique pondéré par aire | implémenté, fixture statistique passée |
| Accumulation atomique uint32 | implémentée, borne analytique passée |
| Huit émetteurs et timeline fixe | implémentés |
| Document de scène schema 1 | implémenté et assaini |
| Bundle binaire `.flame-scene` v2 | implémenté avec SHA-256 par chunk |
| Lecture des bundles v1 | implémentée et testée |
| Assets mémoire + IndexedDB | implémentés, navigateur à valider |
| Autosave localStorage | implémenté |
| Analyse/purge d’assets en deux phases | implémentée et testée |
| Historique logique undo/redo | implémenté, borné/coalescé et testé |
| Migration `reset` | implémentée |
| Migration `stretch` | nearest-neighbour bit-exact, non conservative |
| Migration `conservative` | masse globale de fumée uniquement |
| Rapport runtime JSON schema 24 | implémenté |
| Coupes Volume3D et capture PNG | implémentées, navigateur à valider |
| Timestamp queries | implémentées, device réel à valider |
| Voxelisation CPU Worker | implémentée, tests purs passés |
| Source collision `all` / `combustible` / `selected-emitter` | implémentée |
| Extraction coopérative et annulable | implémentée, navigateur à valider |
| Fermeture morphologique 0–2 passes | implémentée et testée |
| Filtre de petites composantes | implémenté et testé |
| Métriques de composantes et risque de fuite | implémentées, heuristiques |
| Cache collision SHA-256 LRU | implémenté et testé en Node |
| Triangle/AABB SAT et flood-fill | implémentés |
| Transformée euclidienne anisotrope | implémentée et testée |
| Trois champs collision RGBA8 | occupation/SDF/fraction + normales/validité + apertures/fraction fluide |
| Push-out SDF | implémenté dans l’advection vitesse/scalaires |
| Projection consciente des normales | implémentée approximativement |
| Diagnostics occupation/surface/intérieur/distance/normale | implémentés |
| Apertures partagées SDF / occupation 2× / contours 8× / cut-cell cohérent | implémentées, formulation conservative de production non revendiquée, GPU à valider |
| Jacobi à coefficients variables | implémenté statiquement |
| Stabilisation petites cellules | clamp configurable 0,02–0,50 par défaut + redistribution RHS TSL à un anneau opt-in |
| Diagnostic runtime du RHS GPU | même vitesse pré-projection, cinq readbacks RGBA16F, conservation globale, miroir CPU et résidus de pression ; navigateur à valider |
| Diagnostic de convergence de pression | même RHS et même warm start, sweep 2/4/6/8/12/16, jauge retirée, plancher et recommandation ; navigateur à valider |
| Rapport convergence pression schema 1 | implémenté statiquement |
| Oracle Weighted State Redistribution | Worker CPU, voisinages recouvrants, conservation/état constant/bornes testés ; distinct du gather GPU simplifié |
| Presets Précis / Équilibré / Robuste | implémentés, provisoires |
| Sweep apertures 2/5/10/20/35 % | implémenté, runtime navigateur à valider |
| Recommandation de clamp | heuristique déterministe, test pur passé |
| Rapport calibration schema 1 | implémenté |
| API navigateur de test v8 | implémentée statiquement |
| Oracle CPU pression variable | implémenté et testé sur grilles manufacturées |
| Référence triangle/face polygonale | Worker CPU testée, comparaison active déclenchée par l’utilisateur |
| Cut-cells géométriques cohérents expérimentaux | implémentés pour meshes fermés orientés ; union générale et conservation locale non implémentées |
| Diagnostic relatif à la paroi mobile | trois readbacks RGBA16F ponctuels, Worker CPU, flux absolu/relatif, fumée solide et divergence ; navigateur à valider |
| Solide rigide sélectionné et vitesse de paroi | implémenté expérimentalement : un émetteur, translation/rotation, échelle uniforme constante ; GPU réel à valider |
| Combustion fuel/O₂ | non implémentée |
| Eau, vapeur et pyrolyse | non implémentées |
| Compute Slang Volume3D | non implémenté |
| Planar2D Slang/WGSL | conservé, revalidation runtime requise |

## Validation disponible sans navigateur

```bash
npm run validate:static
npm run contour-aperture:behavior
npm run cutcell:check
npm run cutcell:behavior
npm run small-cell:check
npm run small-cell:behavior
npm run small-cell:benchmark
npm run small-cell-gpu:check
npm run small-cell-gpu:behavior
npm run runtime-aperture:behavior
npm run small-cell-gpu-diagnostic:check
npm run small-cell-gpu-diagnostic:behavior
npm run pressure-convergence:check
npm run pressure-convergence:behavior
npm run rigid-motion:check
npm run rigid-motion:behavior
npm run rigid-motion-diagnostic:check
npm run rigid-motion-diagnostic:behavior
npm run geometric-faces:check
npm run geometric-faces:behavior
npm run aperture-calibration:check
npm run aperture-calibration:behavior
npm run aperture-oracle:behavior
npm run face-clipping:behavior
npm run solid:check
npm run solid:behavior
npm run solid:cache
npm run checksum:behavior
npm run scene:behavior
npm run scene-document:behavior
npm run scene-history:behavior
npm run asset-gc:behavior
npm run field-migration:behavior
npm run multi-emitter:behavior
npm run domain:behavior
npm run integrity:check
```

## Validation encore requise

```text
npm install / npm ci
package-lock.json
typecheck réel
build Vite
compilation TSL
readback réel des cinq champs RHS/pression
readbacks et restauration du sweep Jacobi
readbacks velocity/dye/divergence du diagnostic de paroi mobile
WebGPU Chrome/Edge/NVIDIA
triple upload Data3DTexture
comportement push-out et normales
IndexedDB et purge persistante
profiling GPU
stabilité multi-émetteurs et reconstructions collision
cache hit/miss et annulation extraction dans Chrome/Edge
migration conservatrice Reference/High
compilation Slang Planar2D
```

| Baseline navigateur Quick/Standard/Stress/Soak | implémentée statiquement ; runtime WebGPU à valider |
| Fixtures cube/plan/fissure/fragments/théière | implémentées |
| Query autorun et API de test navigateur | implémentées |
| Validation frontière collision | Implémentée : readback utilisateur, Worker, flux normal, pénétration, fumée solide et divergence ; runtime WebGPU non vérifié |
| Stress reconstruction/cache | Implémenté : 1/10/50 itérations, minimum/p50/p95/max et hits/misses |

## Solide rigide sélectionné — état 0.6.6-alpha.3

```text
Implémenté statiquement
├── reference-field-rigid-warp-moving-wall-v1
├── warped-sdf-face-fraction-v1
├── vitesse de paroi linéaire + angulaire
├── divergence et projection relatives
├── contrôles React et sérialisation
├── métriques et rapport schema 24
├── diagnostic warped-reference-sdf-relative-moving-wall-flux-v1
├── flux absolu/relatif et Worker CPU
└── tests CPU/contrats

Non validé
├── compilation TSL/WGSL réelle
├── pénétration relative sur GPU
├── coût compute
├── Chrome/Edge/NVIDIA
└── soak dix minutes
```

## Campagne rigide — état `0.6.6-alpha.3`

| Fonction | État |
|---|---|
| Trajectoire `smooth-out-and-back-rigid-trajectory-v1` | implémentée et testée hors navigateur |
| Campagne `scripted-relative-wall-trajectory-campaign-v1` | moteur, React, UI et API implémentés |
| Cinq préréglages | implémentés |
| Mesures répétées en temps simulé | implémentées, WebGPU réel à valider |
| Capture PNG et SHA-256 | implémentés, navigateur à valider |
| Restauration scène/champs | implémentée, round-trip navigateur à valider |
| API navigateur v9 | implémentée statiquement |
