# Blueprint d’implémentation — backend Volume3D

## 1. Objectif

Le backend alpha est maintenant intégré dans `src/volume/VolumeFireEngine.ts`. Ce blueprint décrit la modularisation progressive après validation runtime ; il ne faut pas créer toute la structure cible en une seule modification.

## 2. Structure cible progressive

```text
src/
├── app/
│   ├── AppShell.tsx
│   ├── backendSelection.ts
│   └── state/
├── gpu/
│   ├── GpuRuntime.ts
│   ├── CapabilityProfile.ts
│   ├── GpuResourceRegistry.ts
│   └── DeviceRecovery.ts
├── backends/
│   ├── contracts/
│   │   ├── SimulationBackend.ts
│   │   ├── BackendSnapshot.ts
│   │   └── BackendDiagnostics.ts
│   ├── planar2d/
│   │   └── Planar2DBackend.ts
│   └── volume3d/
│       ├── Volume3DBackend.ts
│       ├── upstream-parity/
│       │   ├── UpstreamVolumeFirePage.ts
│       │   ├── upstreamParameters.ts
│       │   └── UPSTREAM_DELTA.md
│       ├── core/
│       │   ├── VolumeGrid.ts
│       │   ├── VolumeResources.ts
│       │   ├── VolumeFluidSolver.ts
│       │   ├── VolumePressureSolver.ts
│       │   └── VolumeStepGraph.ts
│       ├── emitters/
│       │   ├── VertexEmitterCompatibility.ts
│       │   ├── AreaWeightedMeshEmitter.ts
│       │   └── EmitterPreprocessor.ts
│       ├── obstacles/
│       │   ├── VolumeOccupancy.ts
│       │   ├── VolumeSdf.ts
│       │   └── MeshVoxelizer.ts
│       ├── rendering/
│       │   ├── VolumeRenderer.ts
│       │   ├── VolumetricLighting.ts
│       │   └── VolumePostProcessing.ts
│       └── diagnostics/
│           ├── VolumeDiagnostics.ts
│           └── SliceViewer.ts
└── ui/
    ├── workbench/
    └── inspectors/
```

Ne pas créer tous ces fichiers immédiatement. La structure apparaît au fur et à mesure des jalons diagnostics, émetteurs, collisions et physique.

## 3. Runtime partagé

```ts
interface GpuRuntime {
  readonly adapter: GPUAdapter;
  readonly device: GPUDevice;
  readonly queue: GPUQueue;
  readonly capabilities: GpuCapabilityProfile;
  readonly generation: number;
  dispose(): Promise<void>;
}
```

Le renderer Three.js et les compute pipelines custom reçoivent ce runtime. Aucun backend ne demande son propre device.

## 4. Contrat backend minimal

Voir `docs/BACKEND_CONTRACT.md`. Le volume doit implémenter :

```ts
interface SimulationBackend<Config, Snapshot> {
  readonly id: "volume3d";
  initialize(context: BackendContext, config: Config): Promise<void>;
  updateConfig(patch: Partial<Config>): void;
  step(dt: number): void;
  render(): void;
  resize(viewport: ViewportSize): Promise<void>;
  reset(reason: ResetReason): Promise<void>;
  createSnapshot(): Snapshot;
  restoreSnapshot(snapshot: Snapshot): Promise<void>;
  dispose(): Promise<void>;
}
```

La boucle produit appelle `step` avec fixed timestep puis `render` une fois par frame.

## 5. Champs de parité upstream

L’exemple verrouillé utilise une grille `100×100×200` et des textures 3D ping-pong. La première intégration conserve les formats et rôles upstream. Une représentation locale indicative :

```ts
interface VolumeFieldPair {
  read: THREE.Storage3DTexture;
  write: THREE.Storage3DTexture;
  swap(): void;
}

interface VolumeResources {
  velocity: VolumeFieldPair;
  dye: VolumeFieldPair;       // densité, température, âge/auxiliaire
  pressure: VolumeFieldPair;
  divergence: THREE.Storage3DTexture;
  curlNoise: THREE.Storage3DTexture;
}
```

Ne pas remplacer ces abstractions par WebGPU natif avant la baseline TSL. Le gate Slang vient plus tard.

## 6. Graphe de passes de parité

Le graphe exact est extrait de la source upstream dans `docs/THREE_VOLUME_FIRE_EXTRACTION_MAP.md`. Le moteur local doit exposer un plan lisible :

```text
init/clear
→ advection velocity
→ forces/curl noise/buoyancy
→ divergence
→ pressure Jacobi N
→ projection
→ advection dye/temperature/age
→ mesh emission
→ volume raymarch
→ lighting/shadows
→ denoise/bloom/composite
```

Le nombre réel de dispatches et passes est mesuré, pas déduit seulement de cette liste.

## 7. Paramètres

Séparer :

```ts
interface VolumeSimulationConfig {
  grid: [number, number, number];
  fixedDt: number;
  pressureIterations: number;
  buoyancy: number;
  turbulence: number;
  turbulenceDecay: number;
  turbulenceFrequency: number;
  velocityDamping: number;
  smokeLifespan: number;
  fireLifespan: number;
  simulationSpeed: number;
  maxDensity: number;
}

interface VolumeEmitterConfig {
  enabled: boolean;
  smokeAmount: number;
  temperature: number;
  speed: number;
  motionBoost: number;
}

interface VolumeRenderConfig {
  raymarchSteps: number;
  smokeDensity: number;
  fireIntensity: number;
  shadowAbsorption: number;
  ambientShadow: number;
  multiScattering: number;
  resolutionScale: number;
  denoise: boolean;
  bloom: boolean;
  exposure: number;
}
```

Le preset de parité conserve les valeurs upstream. Les presets produit viennent après.

## 8. Time loop

```text
real frame dt
→ clamp pause/tab restore
→ accumulator
→ 0..maxSubsteps fixed steps
→ compute graph
→ render once
```

L’upstream fixed step `1/120` doit être conservé pour la parité. Le nombre de sous-pas, le temps abandonné et le mode simulation on/off sont observables.

## 9. Arrêt d’émission

L’action UI modifie uniquement l’injection future :

```ts
emitter.enabled = false
// ou temperature/smoke amount selon le mode de compatibilité upstream
```

Les champs déjà présents continuent leur advection/dissipation. L’état est nommé `emissionStopped`, pas `extinguished`.

## 10. Lifecycle

### Initialise

1. valider capacités ;
2. créer nouvelle génération ;
3. créer textures/pipelines/render targets ;
4. construire scène/camera/controls ;
5. clear ;
6. publier la génération atomiquement.

### Resize/quality change

1. construire hors chemin actif ;
2. tester allocation ;
3. swap ;
4. attendre fin d’usage si nécessaire ;
5. dispose ancienne génération.

### Dispose

Ordre détaillé dans `docs/GPU_RESOURCE_LIFECYCLE.md`. Interdire les callbacks/RAF après dispose.

## 11. Émetteur pondéré par aire

Préprocess :

```text
triangles monde/local
→ filtrer dégénérés
→ aire sous transformation
→ CDF ou alias table
→ buffer GPU de triangles + probabilités
```

Runtime : échantillonner triangle, coordonnées barycentriques, position/normale et paramètres de zone. La densité d’émission ne dépend pas du nombre de sommets.

## 12. Collisions

Progression :

```text
primitive analytique
→ occupancy binaire
→ SDF approximé
→ fractions de faces/cut-cells si besoin
```

Chaque étape possède un diagnostic slice et une mesure du flux à travers le solide.

## 13. Rendu

Conserver TSL/Three.js pour :

- `VolumeNodeMaterial` ;
- raymarch ;
- lumière et ombre volumétriques ;
- denoise ;
- bloom ;
- tone mapping ;
- diagnostics Inspector.

Un port Slang du rendu n’est pas un objectif initial.

## 14. Tests par phase

- PR-003 : parité visuelle et paramètres ;
- PR-004/005 : switch/lifecycle ;
- PR-006 : qualité/observabilité ;
- PR-007 : non-régression de modularisation ;
- PR-008/009 : tessellation et assets ;
- PR-010/011 : flux obstacle ;
- PR-012 : interop Slang 3D.

## 15. Anti-patterns

- copier l’exemple dans `App.tsx` puis le refactorer en même temps ;
- créer un second renderer/device ;
- reconstruire les textures à chaque slider ;
- appeler l’arrêt d’émetteur extinction ;
- échantillonner un sommet aléatoire comme solution finale ;
- migrer TSL→Slang avant parité ;
- masquer des erreurs GPU ;
- ajouter R3F pour résoudre un problème de lifecycle non compris.
