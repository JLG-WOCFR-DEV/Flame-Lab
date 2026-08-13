# Contrats des shaders

## Convention commune

Tous les kernels utilisent :

```text
@group(0) @binding(0) : SimulationParams, 160 octets
workgroup                 : 8 × 8 × 1
entry point               : computeMain
```

Trois kernels d’advection ou de correction utilisent en plus un
`AdvectionPassParams` de `16` octets pour la direction temporelle et l’axe.

## Inventaire des vingt kernels

| Kernel | Entrées principales | Sortie |
|---|---|---|
| `initialize_mac` | — | paires `u`, `v`, scalaires |
| `initialize_aux` | — | divergence, curl, sortie HDR |
| `obstacle_sdf` | paramètres obstacle | SDF `R32F` |
| `clear_r32_pair` | — | deux textures `R32F` nulles |
| `inject_mac` | `u`, `v`, scalaires, SDF | autre état `u`, `v`, scalaires |
| `cfl_reduce_mac` | `u`, `v`, SDF | premier niveau maximum |
| `cfl_reduce` | niveau maximum fin | niveau maximum grossier |
| `advect_face` | champ de face, `u`, `v`, SDF, CFL | scratch aller/retour `R32F` |
| `correct_face` | original, retour, `u`, `v`, SDF, CFL | autre état de face `R32F` |
| `advect_scalars_bfecc` | scalaires, `u`, `v`, SDF, CFL | scratch scalaire |
| `correct_scalars_bfecc` | original, retour, `u`, `v`, SDF, CFL | autre état scalaire |
| `curl_mac` | `u`, `v`, SDF | rotationnel `R32F` |
| `apply_forces_mac` | `u`, `v`, scalaires, curl, SDF, CFL | autre état `u`, `v` |
| `divergence_mac` | `u`, `v`, SDF | divergence `R32F` |
| `pressure_smooth` | pression, RHS, SDF | autre pression `R32F` |
| `pressure_restrict` | pression fine, RHS fin, SDF fin/grossier | RHS grossier |
| `pressure_prolong` | pression fine/grossière, SDF | pression fine corrigée |
| `project_mac` | `u`, `v`, pression, SDF | autre état `u`, `v` |
| `react_obstacle` | scalaires, SDF, CFL | autre état scalaire |
| `compose_mac` | scalaires, `u`, `v`, pression, divergence, SDF, CFL | HDR `RGBA16F` |

## Règles d’aliasing

Une même sous-ressource n’est jamais liée simultanément en lecture et en
écriture dans une passe :

- les champs persistants sont ping-pong ;
- les trajets aller/retour BFECC disposent de textures dédiées ;
- chaque niveau de pression possède deux textures ;
- restriction et prolongation écrivent dans des ressources distinctes ;
- la sortie HDR n’est échantillonnée par Three.js qu’après soumission compute.

## Types de texture

```text
r32float    : sampleType = unfilterable-float, storage write-only
rgba16float : sampleType = float,              storage write-only
```

Aucun sampler n’est lié. Les interpolations bilinéaires sont explicites.

## Validation au démarrage

`createCheckedComputePipeline()` :

1. crée le `GPUShaderModule` ;
2. lit `getCompilationInfo()` ;
3. refuse toute erreur de compilation ;
4. signale les warnings ;
5. crée layout et pipeline dans un error scope `validation` ;
6. refuse toute erreur WebGPU remontée par le scope.

Le script `npm run shader:check` vérifie statiquement les vingt couples
Slang/WGSL, leurs marqueurs, points d’entrée, tailles de workgroup, bindings et
opérations structurantes. Il ne remplace pas un compilateur WGSL réel.
