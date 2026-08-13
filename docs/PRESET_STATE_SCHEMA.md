# Schéma d’état et de presets

## 1. Objectif

Un preset doit reproduire une scène, pas seulement une collection de sliders. Il inclut backend, qualité, seed, unités, paramètres, caméra, assets et version du schéma.

## 2. Enveloppe

```ts
export interface FlameLabPresetV1 {
  schema: "flame-lab-preset";
  schemaVersion: 1;
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  appVersion: string;
  backend: "planar-2d" | "volume-3d" | "procedural-lod";
  seed: number;
  qualityProfile: "safe" | "low" | "medium" | "high" | "ultra";
  units: {
    length: "normalized" | "meter";
    time: "second";
    temperature: "reduced" | "kelvin";
  };
  viewport: ViewportPreset;
  common: CommonPreset;
  backendState: Planar2DPreset | Volume3DPreset | ProceduralPreset;
  assets: AssetReference[];
  annotations?: PresetAnnotation[];
  provenance?: PresetProvenance;
}
```

## 3. Common state

```ts
interface CommonPreset {
  paused: boolean;
  timeScale: number;
  fixedDeltaSeconds: number;
  maxSubsteps: number;
  diagnostic: string;
  exposure: number;
  toneMapping: string;
}
```

Ne pas sérialiser FPS courant, handles GPU, objets Three.js, pipelines, bind groups ou textures.

## 4. Volume preset

```ts
interface Volume3DPreset {
  kind: "volume-3d";
  grid: {
    size: [number, number, number];
    worldSize: [number, number, number];
  };
  solver: {
    pressureIterations: number;
    velocityDamping: number;
    buoyancy: number;
    smokeWeight: number;
    turbulence: number;
    turbulenceDecay: number;
    turbulenceFrequency: number;
  };
  emitter: {
    type: "vertex-compat" | "area-surface" | "voxel-mask";
    assetId?: string;
    nodePath?: string;
    materialNames?: string[];
    densityRate: number;
    temperatureRate: number;
    motionBoost: number;
    windStrength: number;
    enabled: boolean;
  };
  dye: {
    smokeLifespanSeconds: number;
    fireLifespanSeconds: number;
    maxDensity?: number;
    maxTemperature?: number;
  };
  render: {
    raymarchSteps: number;
    resolutionScale: number;
    shadowAbsorption: number;
    shadowAmbient: number;
    asymmetryG: number;
    powderStrength: number;
    multiScattering: number;
    fireIntensity: number;
    glowSpread: number;
    fireColors: [string, string, string];
    hueDegrees: number;
    saturation: number;
  };
  post: {
    denoise: boolean;
    denoiseStrength: number;
    bloom: boolean;
    bloomStrength: number;
    bloomRadius: number;
    bloomThreshold: number;
  };
  scene: {
    emitterTransform: TransformPreset;
    camera: CameraPreset;
    keyLight: LightPreset;
  };
}
```

## 5. Planar preset

Le preset v0.3 doit refléter les paramètres existants, regroupés par :

```text
source
flow
reaction
dissipation
pressure
CFL
obstacle
render
camera/view
```

Conserver les paramètres originaux et leurs unités réduites ; ne pas les renommer pendant la baseline sans migration.

## 6. Assets

```ts
interface AssetReference {
  id: string;
  kind: "gltf" | "texture" | "lut" | "environment";
  name: string;
  source: "builtin" | "local-file" | "url";
  uri?: string;
  sha256?: string;
  byteLength?: number;
  mimeType?: string;
}
```

Par défaut, un fichier local reste local. Un preset exporté peut référencer son hash et son nom sans incorporer les octets. Un bundle explicite pourra inclure les assets plus tard.

## 7. Déterminisme

Le seed contrôle :

- sampling de surface ;
- jitter d’émission ;
- bruit procédural qui accepte un seed ;
- génération de cas de benchmark.

Ne pas promettre un bitwise determinism entre GPU/navigateurs. Définir trois niveaux :

```text
D0 paramètres reproductibles
D1 comportement statistiquement comparable
D2 captures dans une tolérance visuelle
D3 bitwise identique — non garanti
```

La cible produit est D1/D2 selon le cas.

## 8. Migrations

```ts
type PresetMigration = (input: unknown) => FlameLabPresetV1 | NewerPreset;
```

Règles :

- jamais modifier silencieusement le fichier utilisateur ;
- validation avant migration ;
- conserver une copie de l’original ;
- warnings pour propriétés abandonnées ;
- migrations pures et testées ;
- export toujours dans la dernière version stable.

## 9. Exemple minimal volume r185

```json
{
  "schema": "flame-lab-preset",
  "schemaVersion": 1,
  "id": "three-r185-parity",
  "name": "Three.js r185 parity",
  "createdAt": "2026-07-28T00:00:00Z",
  "updatedAt": "2026-07-28T00:00:00Z",
  "appVersion": "0.4.0",
  "backend": "volume-3d",
  "seed": 12345,
  "qualityProfile": "high",
  "units": {
    "length": "normalized",
    "time": "second",
    "temperature": "reduced"
  },
  "viewport": {
    "camera": "upstream"
  },
  "common": {
    "paused": false,
    "timeScale": 1,
    "fixedDeltaSeconds": 0.008333333333333333,
    "maxSubsteps": 8,
    "diagnostic": "beauty",
    "exposure": 2,
    "toneMapping": "ACESFilmic"
  },
  "backendState": {
    "kind": "volume-3d",
    "grid": {
      "size": [100, 100, 200],
      "worldSize": [12, 12, 24]
    },
    "solver": {
      "pressureIterations": 2,
      "velocityDamping": 0.25,
      "buoyancy": 3,
      "smokeWeight": 0.15,
      "turbulence": 3.2,
      "turbulenceDecay": 0.1,
      "turbulenceFrequency": 10
    },
    "emitter": {
      "type": "vertex-compat",
      "densityRate": 7,
      "temperatureRate": 5.5,
      "motionBoost": 0.25,
      "windStrength": 6.5,
      "enabled": true
    },
    "dye": {
      "smokeLifespanSeconds": 2.5,
      "fireLifespanSeconds": 1
    },
    "render": {
      "raymarchSteps": 16,
      "resolutionScale": 0.5,
      "shadowAbsorption": 2,
      "shadowAmbient": 0.5,
      "asymmetryG": 0,
      "powderStrength": 0.59,
      "multiScattering": 1,
      "fireIntensity": 40,
      "glowSpread": 5,
      "fireColors": ["#ffe68c", "#ff7305", "#ff0000"],
      "hueDegrees": 0,
      "saturation": 1.1
    },
    "post": {
      "denoise": true,
      "denoiseStrength": 0.5,
      "bloom": true,
      "bloomStrength": 1,
      "bloomRadius": 0,
      "bloomThreshold": 0
    },
    "scene": {
      "emitterTransform": {
        "position": [0, 0, 0],
        "rotationEuler": [0, 0, 0],
        "scale": [1, 1, 1]
      },
      "camera": {
        "position": [14, 5.5, 4.4],
        "target": [0, 3.6, 0],
        "fov": 60
      },
      "keyLight": {
        "type": "spot",
        "intensity": 1000
      }
    }
  },
  "assets": []
}
```

L’exemple doit être ajusté contre la copie upstream réelle lors de l’intégration.

## 10. Validation

- nombres finis ;
- tailles positives et dans les limites device ;
- couleurs valides ;
- enum connu ;
- backendState cohérent avec backend ;
- asset hash si fourni ;
- aucune clé exécutable ;
- taille JSON bornée ;
- messages d’erreur avec chemin JSON.
