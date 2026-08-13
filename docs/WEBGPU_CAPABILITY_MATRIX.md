# Matrice de capacités WebGPU

## 1. Principe

Ne pas décider du profil à partir du nom du GPU seul. Interroger `adapter.features`, `adapter.limits`, puis effectuer une allocation/pipeline smoke test. Le fallback WebGL2 de Three.js ne remplace pas le compute WebGPU.

## 2. Capacités de base

### Planar2D v0.3

Vérifier au minimum :

```text
maxTextureDimension2D >= résolution cible + faces MAC
maxSampledTexturesPerShaderStage >= 8
maxStorageTexturesPerShaderStage >= 4
maxComputeWorkgroupsPerDimension compatible
formats r32float/rgba16float en usages demandés
```

### Volume3D

Vérifier :

```text
maxTextureDimension3D >= max(gridX, gridY, gridZ)
maxStorageTexturesPerShaderStage suffisant
maxSampledTexturesPerShaderStage suffisant
allocation des textures 3D du profil
compilation des nodes/pipelines TSL
```

Ne pas demander des `requiredLimits` supérieurs au besoin du profil sélectionné.

## 3. Features optionnelles

| Feature | Usage | Politique |
|---|---|---|
| `timestamp-query` | temps GPU par pass | optionnel, métriques CPU sinon |
| `shader-f16` | bande passante/arithmétique future | expérimental, jamais requis au MVP |
| subgroups | réductions/solveurs futurs | ne pas dépendre avant matrice réelle |
| float32 filterable | sampling float | interpolation manuelle si absent |

## 4. Profils

```ts
interface GpuCapabilityProfile {
  adapterName?: string;
  backend?: string;
  maxTextureDimension2D: number;
  maxTextureDimension3D: number;
  maxSampledTexturesPerShaderStage: number;
  maxStorageTexturesPerShaderStage: number;
  maxStorageBufferBindingSize: number;
  timestampQuery: boolean;
  shaderF16: boolean;
  recommended2D: "safe" | "standard" | "high";
  recommended3D: "unsupported" | "safe" | "low" | "medium" | "high";
  reasons: string[];
}
```

La recommandation reste conservative. Un benchmark court peut proposer un niveau supérieur, mais pas pendant une capture de référence.

## 5. Smoke allocation

Avant de publier un profil 3D :

1. calculer mémoire estimée ;
2. créer une génération temporaire ;
3. créer views/bind groups/pipeline ;
4. clear et une passe simple ;
5. vérifier error scopes ;
6. détruire ;
7. seulement ensuite sélectionner le profil.

Un échec entraîne le profil inférieur, avec maximum deux ou trois tentatives bornées.

## 6. Politique de fallback

```text
WebGPU absent
→ écran d’incompatibilité clair
→ éventuellement preview vidéo/procédurale future
→ pas de prétendu backend WebGL2 équivalent

WebGPU présent mais Volume3D impossible
→ Planar2D Safe si ses limites passent

Planar2D et Volume3D impossibles
→ aucun solveur, message actionnable
```

## 7. Rapport

Exporter les limits/features réellement observés et la raison du profil. Ne pas collecter ces données à distance sans consentement.
