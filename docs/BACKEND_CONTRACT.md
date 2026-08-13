# Contrat de backend — Planar2D / Volume3D

Ce document décrit l’interface cible. Il ne demande pas de réécrire le code v0.3 avant la baseline.

## 1. Principes

- Le backend est impératif.
- React ne contient que l’état produit sérialisable et de petits paramètres.
- Le `GpuRuntime` est créé une fois par viewport et injecté.
- Un backend possède toutes ses ressources, sauf les services explicitement partagés.
- `dispose()` est idempotent.
- `resize()` ne laisse jamais le backend dans un état partiellement recréé.
- Le rendu et la simulation peuvent être découplés, mais l’ordre est explicite.

## 2. Types proposés

```ts
export type BackendKind = "planar-2d" | "volume-3d" | "procedural-lod";

export interface ViewportSize {
  width: number;
  height: number;
  devicePixelRatio: number;
}

export interface FrameContext {
  realDeltaSeconds: number;
  fixedDeltaSeconds: number;
  frameIndex: number;
  visible: boolean;
}

export interface BackendCapabilities {
  kind: BackendKind;
  supportsWebGpu: boolean;
  supportsTimestampQueries: boolean;
  supportsExternalTextureInterop: boolean;
  maxGrid: readonly [number, number, number?];
  diagnostics: readonly string[];
  limitations: readonly string[];
}

export interface BackendDiagnostic {
  id: string;
  label: string;
  kind: "texture-2d" | "texture-3d" | "scalar" | "vector" | "text";
  description: string;
}

export interface BackendMetricsSnapshot {
  frameIndex: number;
  cpuFrameMs?: number;
  gpuFrameMs?: number;
  simulationGpuMs?: number;
  renderGpuMs?: number;
  estimatedGpuMemoryBytes: number;
  dispatchCount: number;
  substepCount: number;
  warnings: readonly string[];
}

export interface SimulationBackend<Parameters, SerializedState> {
  readonly kind: BackendKind;
  readonly capabilities: BackendCapabilities;

  initialize(): Promise<void>;
  resize(size: ViewportSize): Promise<void> | void;
  setParameters(next: Readonly<Parameters>): void;
  step(context: Readonly<FrameContext>): void;
  render(context: Readonly<FrameContext>): void;
  reset(seed?: number): Promise<void> | void;
  serialize(): SerializedState;
  restore(state: SerializedState): Promise<void> | void;
  listDiagnostics(): readonly BackendDiagnostic[];
  selectDiagnostic(id: string): void;
  getMetrics(): BackendMetricsSnapshot;
  dispose(): Promise<void> | void;
}
```

L’interface finale peut être légèrement différente ; les invariants et responsabilités ne doivent pas changer silencieusement.

## 3. `GpuRuntime`

```ts
export interface GpuRuntime {
  readonly adapter: GPUAdapter;
  readonly device: GPUDevice;
  readonly queue: GPUQueue;
  readonly canvasContext: GPUCanvasContext;
  readonly featureProfile: GpuFeatureProfile;
  readonly lost: Promise<GPUDeviceLostInfo>;
}
```

### Ownership

```text
FlameViewport
└── GpuRuntime
    ├── Three WebGPURenderer
    └── ActiveBackend
        ├── textures
        ├── buffers
        ├── pipelines
        ├── bind groups
        └── diagnostics
```

Le viewport détruit le backend avant le renderer, puis libère ses références au runtime. `GPUDevice.destroy()` n’est appelé que lorsque le viewport entier est définitivement démonté et qu’aucun autre consommateur n’existe.

## 4. Lifecycle attendu

```text
construct
→ initialize
→ resize initial
→ frame(step/render)*
→ optional reset
→ optional resize
→ optional serialize/restore
→ dispose
```

États recommandés :

```ts
type BackendLifecycleState =
  | "new"
  | "initializing"
  | "ready"
  | "resizing"
  | "resetting"
  | "lost"
  | "disposing"
  | "disposed"
  | "failed";
```

Chaque méthode vérifie l’état. Une opération asynchrone de resize/reset doit être sérialisée ou annulée proprement.

## 5. Adaptateur Planar2D

Le code v0.3 ne doit pas être réécrit d’un bloc. Introduire un adaptateur :

```text
Planar2DBackend
└── encapsule FlameMacSolver existant
```

Responsabilités :

- traduire les paramètres produit vers `FlameMacSolver` ;
- relayer la texture de sortie ;
- maintenir fixed timestep/substeps ;
- exposer diagnostics et métriques ;
- posséder le quad/material de présentation si nécessaire ;
- appeler `dispose()` dans le bon ordre.

## 6. Adaptateur Volume3D

Phase de parité :

```text
Volume3DBackend
└── UpstreamVolumeFireCompatibility
```

Phase modulaire :

```text
Volume3DBackend
├── VolumeGrid
├── VolumeResources
├── VolumeFluidSolver
├── VolumePressureSolver
├── SurfaceEmitter
├── VolumeRenderer
├── VolumeLighting
├── VolumePostProcessing
└── VolumeDiagnostics
```

Le backend ne doit pas exposer directement les objets TSL à React. Les paramètres sont des nombres, booléens, enums, couleurs sérialisables et références d’assets gérées.

## 7. Gestion des paramètres

Séparer :

```text
CommonParameters
├── paused
├── timeScale
├── qualityProfile
├── seed
└── diagnostic

Planar2DParameters
├── source
├── flow
├── reaction
├── obstacle
└── render

Volume3DParameters
├── grid
├── emitter
├── fluid
├── volumeRender
├── lighting
└── postProcessing
```

Un changement est classé :

- **uniform-only** : mise à jour sans recréation ;
- **pipeline** : rebuild rare ;
- **resource** : recréation atomique ;
- **scene** : modification d’objet/asset ;
- **restart-required** : signalé explicitement.

## 8. Switching de backend

Procédure :

1. mettre en pause la boucle ;
2. sauvegarder l’état du backend actif ;
3. attendre les opérations lifecycle en cours ;
4. disposer le backend actif ;
5. créer le nouveau backend avec le même `GpuRuntime` ;
6. initialiser et resize ;
7. restaurer le dernier preset compatible ou appliquer le défaut ;
8. reprendre la boucle ;
9. consigner métriques et erreurs.

Ne pas garder deux volumes lourds simultanément sauf fonctionnalité explicitement conçue et budgétée.

## 9. Erreurs

Classes recommandées :

```text
GpuCapabilityError
ShaderCompilationError
PipelineCreationError
ResourceAllocationError
BackendLifecycleError
PresetValidationError
AssetImportError
DeviceLostError
```

Chaque erreur contient : backend, phase, ressource/pipeline, paramètres de qualité, navigateur/device si disponible, cause originale.

## 10. Tests de contrat

Chaque backend doit passer la même suite :

- initialize → ready ;
- initialize deux fois refusé proprement ;
- resize 1×1, normal, grand, retour normal ;
- pause/reprise ;
- reset répété ;
- serialize/restore round-trip ;
- diagnostic invalide ;
- dispose deux fois ;
- appel après dispose ;
- device lost simulé ou branche testée ;
- switch backend répété.

Les tests ne prétendent pas prouver la qualité numérique ; ils prouvent le contrat produit et le lifecycle.
