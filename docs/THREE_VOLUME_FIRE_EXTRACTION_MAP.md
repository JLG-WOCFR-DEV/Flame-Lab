# Three.js r185 `webgpu_volume_fire` — carte d’extraction

## Source pinée

```text
Repository: mrdoob/three.js
Tag: r185
Commit: 2431a09f46f34c560bc8e44b33be0e567723d5b9
File: examples/webgpu_volume_fire.html
Git blob SHA-1: a5000018b4959053493463d3da197a41a141271e
License: MIT
```

Le fichier upstream compte environ 1 200 lignes et mélange ressources, simulation, rendu, scène, GUI et boucle temporelle. La première intégration doit conserver une copie de parité avant extraction.

## 1. Cartographie du fichier upstream

| Zone upstream | Lignes indicatives | Responsabilité | Module cible après parité |
|---|---:|---|---|
| imports et feature check | 23–65 | Three WebGPU/TSL, addons, Inspector, contrôles, disponibilité WebGPU | `volume/upstreamImports.ts` puis imports normaux |
| constantes de grille et uniforms | 69–147 | `100×100×200`, monde `12×12×24`, 2 itérations Jacobi, paramètres simulation/rendu | `VolumeConfig`, `VolumeParameters` |
| allocation `Storage3DTexture` | 151–168 | textures RGBA16F 3D filtrées | `VolumeResources` |
| helpers coordonnée voxel/UVW | 170–184 | index 1D → coordonnée 3D, UVW centre cellule | `VolumeGrid` |
| compute passes | 187–421 | curl noise, advection velocity, divergence, Jacobi, projection, advection dye, émission théière | `VolumeFluidSolver`, `VolumePressureSolver`, `VertexEmitterCompatibility` |
| initialisation renderer/scène | 423–474 | WebGPURenderer, caméra, contrôles, textures, geometry, compute passes | `VolumeFireBackend.initialize()` |
| matériau volumétrique | 475–658 environ | raymarch, sampling, domaine warp, Beer–Lambert, phase HG, émission feu, shadow march | `VolumeRenderer`, `VolumetricLighting` |
| scène solide et lumière feu | 659–826 environ | sol, théière, matériau émissif, point light, spot light, drag controls | `VolumeScene`, `EmitterObject`, `VolumeLightingRig` |
| render pipeline | 827–908 | scene pass, volumetric pass, demi-résolution, denoise, composition | `VolumePostProcessing` |
| GUI et paramètres | 909–1054 | Inspector controls, qualité, bloom, simulation, éclairage | adaptateur UI temporaire, puis React inspector |
| resize | 1057–1064 | caméra + renderer | lifecycle backend |
| temporal uniforms | 1070–1094 | flicker/sway/noise CPU, rotation théière | `VolumeTemporalController` |
| animation/compute order | 1096–1196 | accumulator 1/120, compute passes, ping-pong, light range, render | `VolumeFireBackend.frame()` |

Les plages sont indicatives. Le script de fetch et la copie de parité restent la source de vérité.

## 2. Graphe des ressources upstream

```text
velTexA ──sample──► advectVelocity ──store──► velTexB
   ▲                                             │
   └──────────── project ◄ pressure ◄ divergence┘

dyeTexA/B ─► buoyancy + render + advectDye + emission
curlNoiseTex ─► advectVelocity/turbulence
pressTexA/B ─► Jacobi ping-pong
divTex ─► Jacobi RHS
```

Toutes les textures de simulation upstream sont créées par le helper `createStorage3D()` en `RGBA16F`, y compris divergence et pression. Ce choix simplifie l’exemple mais gaspille de la mémoire pour les champs scalaires. Ne pas l’optimiser dans la PR de parité.

## 3. Ordre des passes upstream

À chaque sous-pas de simulation :

```text
advectVelocityPass
→ divergencePass
→ PRESSURE_ITERATIONS × Jacobi AB/BA
→ projectPass
→ advectDyePass
→ emitTeapotPass
→ swap dye textures
```

Le curl noise est précalculé séparément. Le pas temporel cible est `1/120 s`, avec un accumulateur et un maximum de huit sous-pas accumulés.

## 4. Limites à conserver puis corriger

### 4.1 Deux itérations Jacobi

`PRESSURE_ITERATIONS = 2` dans la source r185, avec un commentaire indiquant six comme valeur par défaut envisagée. C’est un choix de démonstration. La parité conserve 2 ; les profils de qualité pourront ensuite exposer 2/4/6/8/12 avec mesure de divergence.

### 4.2 Émission par sommets

`emitTeapotPass` dispatch sur `vertexCount`. Le débit dépend donc de la tessellation, des doublons de sommets et de l’échelle. Conserver uniquement dans `VertexEmitterCompatibility`.

### 4.3 Pas d’obstacle volumétrique

La théière émet mais ne définit pas un champ solide dans le solveur. La fumée n’est pas contrainte par une voxelisation/SDF de l’objet. Ne pas présenter cette démo comme interaction fluide-solide complète.

### 4.4 Dye compact

Le champ `dye` encode :

```text
R = densité de fumée
G = température visuelle
B = âge
A = auxiliaire/constante
```

Il ne contient ni fuel, ni O₂, ni produits, ni vapeur. La disparition de la flamme vient du refroidissement et de l’arrêt de l’injection, pas d’une chimie réactive.

### 4.5 Rendu fortement couplé à la démo

Le volume, la capsule lumineuse, le point light, la théière « lave », le spot et le post-processing sont conçus ensemble. La première extraction doit préserver ce couplage visuel avant de séparer simulation et direction artistique.

### 4.6 Allocation temporaire CPU

La boucle upstream crée notamment un `THREE.Vector3` pour la vitesse de théière. Ce type de micro-allocation n’est pas à corriger pendant la parité ; il peut être supprimé au jalon lifecycle/performance.

### 4.7 Inspector comme UI de référence

L’Inspector est utile pour vérifier les passes, mais il ne constitue pas l’UI produit. Il doit rester disponible en mode développeur même après migration des contrôles vers React.

## 5. Plan d’extraction sans perte de parité

### Phase E0 — copie immuable

```text
references/upstream/threejs-r185/source/webgpu_volume_fire.html
```

Ne jamais modifier cette copie. Les adaptations vont dans `src/volume/upstream-parity/`.

### Phase E1 — adaptation Vite minimale

- remplacer import map par imports npm ;
- monter dans un conteneur fourni ;
- conserver variables globales dans un module unique ;
- fournir `mount()` et `dispose()` ;
- préserver paramètres/ordre de passes.

### Phase E2 — extraction lifecycle

```text
createRendererAndScene()
createSimulationResources()
createComputePasses()
createVolumeMaterial()
createLightingRig()
createRenderPipeline()
createControls()
frame()
dispose()
```

Toujours dans un module de compatibilité, sans nouveau contrat générique.

### Phase E3 — backend contract

Encapsuler dans `VolumeFireBackend` puis relier au sélecteur de mode. Le backend 2D reçoit un adaptateur équivalent, sans réécriture de ses équations.

### Phase E4 — modules stables

Après snapshots et tests lifecycle :

```text
VolumeGrid
VolumeResources
VolumeFluidSolver
VolumePressureSolver
EmitterCompatibility
VolumeRenderer
VolumeLighting
VolumePostProcessing
VolumeDiagnostics
```

### Phase E5 — remplacements fonctionnels

- `VertexEmitterCompatibility` → `AreaWeightedSurfaceEmitter` ;
- textures RGBA16F génériques → formats spécialisés si bénéfice mesuré ;
- Jacobi fixe → profil de pression ;
- absence d’obstacle → primitives/SDF/voxelisation ;
- dye visuel → champs réactifs, dans une track séparée.

## 6. Checklist de parité

- [ ] grille `100×100×200` ;
- [ ] monde `12×12×24` ;
- [ ] `PRESSURE_ITERATIONS = 2` ;
- [ ] `VolumeNodeMaterial.steps = 16` ;
- [ ] volumetric pass à `0.5` de résolution ;
- [ ] ACES et exposition upstream ;
- [ ] densité/température/âge identiques ;
- [ ] drag de la théière ;
- [ ] mouvement produisant le boost/wind ;
- [ ] arrêt de température laissant persister la fumée ;
- [ ] Inspector Scene/Volume/Output ;
- [ ] bloom et denoise ;
- [ ] captures de référence avec paramètres exportés ;
- [ ] aucune modification numérique non documentée.

## 7. Deltas autorisés dans la PR de parité

- chemins d’import ;
- intégration DOM/React ;
- nommage local ;
- encapsulation mount/dispose minimale ;
- correction d’un bug bloquant prouvé ;
- ajout de logs et mesures sans modifier le rendu ;
- ajout d’un bouton « stop emission » relié au paramètre upstream.

Tout autre delta doit être reporté ou justifié dans un tableau `upstream → local`.
