# Budgets de performance et de mémoire

**Statut :** cibles d’ingénierie proposées, non mesurées.  
Aucun chiffre de ce document ne doit être présenté comme une performance obtenue avant benchmark sur matériel réel.

## 1. Contexte obligatoire pour toute mesure

Chaque résultat contient :

```text
OS + version
GPU + VRAM/mémoire unifiée
navigateur + version
Three.js + commit/tag
résolution canvas + DPR
backend
résolution de simulation
format des champs
pas/sous-pas
itérations/cycles pression
raymarch steps
resolution scale
bloom/denoise/shadows
mode alimentation et visibilité onglet
```

## 2. Budget de frame

### Cible interactive

| Cible | Budget total | Usage |
|---|---:|---|
| 120 Hz | 8,33 ms | GPU haut de gamme, réglage démonstration |
| 60 Hz | 16,67 ms | cible principale desktop |
| 30 Hz | 33,33 ms | profil de repli, mobile/portable |

Proposition à 60 Hz :

```text
simulation compute       6–8 ms
rendu volumétrique       4–6 ms
post-processing          1–2 ms
scène/UI/overhead        1–2 ms
marge                    1–3 ms
```

Ce découpage est un budget, pas une preuve de faisabilité sur tous les GPU.

## 3. Profils volumétriques proposés

Le backend actif utilise huit textures de simulation `RGBA16F` : velocity A/B, dye A/B, divergence, pressure A/B et curl noise, soit `8 × 8 = 64 octets/voxel` pour ces champs seuls.

| Profil | Grille active | Voxels | 8 textures RGBA16F | Estimation de travail ×1,65 | Raymarch (défaut runtime) | Pression initiale |
|---|---:|---:|---:|---:|---:|---:|
| **Safe / Performance** | 64×64×128 | 524 288 | 32,0 MiB | ~52,8 MiB | 22 · scale 0,52 | 2 |
| **Balanced / Équilibré** | 80×80×160 | 1 024 000 | 62,5 MiB | ~103,1 MiB | 32 · scale 0,78 · denoise | 4 |
| **Reference** | 100×100×200 | 2 000 000 | 122,1 MiB | ~201,4 MiB | 36 · scale 0,72 · denoise | 2 |
| **High / Cinéma** | 128×128×256 | 4 194 304 | 256,0 MiB | ~422,4 MiB | 42 · scale 0,85 · denoise | 4 |

Les défauts ray/scale Safe sont des leviers d’interactivité (pas une preuve 60 Hz multi-GPU).
Un plancher bas (≈12 steps) reste acceptable pour campagnes `lite` / gate si le look le permet.

Le contrôle manuel accepte désormais **8 à 256 pas**. Les profils ci-dessus
restent volontairement à 22/32/36/42 : au-delà de 128, le réglage est un mode
avancé opt-in dont le coût fragment est approximativement linéaire. En politique
`Auto`, le budget hybride peut réduire les pas effectifs ; `Fixe` et la
capture déterministe respectent la valeur demandée. Le caster d’ombre conserve
son budget à 0,5×. La boucle dynamique r185 est couverte structurellement, mais
256 ne constitue pas une performance validée avant smoke navigateur et mesure
GPU render p95 sur la machine concernée.

Budget rendu Safe interactif (runtime) :

```text
denoise          off (réactivable UI)
bloom            soft on
ray / scale      24 · 0.58
surface samples  2 048 (max 4 096)
shadows          off (profil shadowsEnabled=false)
shadow map       n/a interactif · 512² si réactivé plus tard
devicePixelRatio  ≤ 1.5
max substeps     4 × 1/120 s
resolve emission when any active emitter (slot seed + optional surface)
floor            MeshBasic (pas de lit + receiveShadow)
volume sampling  full density path ; early-out scatter/emissive si densité ~0
camera           ground-flame framing (closer / lower target)
```

### Triage bottleneck (runtime)

Sans inventer de SLA, le conseiller `flame-lab-performance-advice-v1` classe :

```text
gpu-render     → raySteps, renderScale, denoise, ombres
gpu-compute    → pressureIterations, grille, samples émission
cpu-simulation → simulationSpeed, dispatches, diagnostics busy
sim-overload   → quality Performance, speed ≤ 1
```

Voir aussi [`STATE_OF_THE_ART_VOLUME_FIRE.md`](./STATE_OF_THE_ART_VOLUME_FIRE.md).

Observations locales (Chrome headless + Metal, 2026-08-05) — **pas** un SLA multi-GPU :

| Sample | FPS moy. | GPU compute p95 | GPU render p95 |
|---|---:|---:|---:|
| avant cut (`interactive-safe-sample.json`) | ~55 | ~15 ms | ~46 ms |
| ray12/scale0.55/bloom off (`…-post-cut.json`) | ~60 | ~10 ms | ~28 ms |
| + shadows off (`…-post-shadows-off.json`) | ~60 | ~9 ms | ~19 ms |
| + cheap sampling (`…-post-cheap-sampling.json`) | ~60 | ~11 ms | ~21 ms |
| + ray10/scale0.50 (`…-post-ray10.json`) | ~60 | ~11 ms | ~21 ms |

Plateau ~19–21 ms GPU render p95 sous charge machine (vsync 60 Hz) — les wins
les plus clairs restent shadows-off et le premier cut ray/scale. Artefacts :
`validation-artifacts/macos-m4-interactive-perf-20260805/`.

Le facteur `1,65` est une enveloppe d’ingénierie utilisée par l’interface. Il couvre partiellement render targets, profondeur, ombres, post-traitement, alignement/driver et objets de scène. Il ne remplace pas une mesure réelle et ne permet pas de déduire la mémoire libre du GPU.

## 4. Tiers de capacité GPU

Ne pas demander arbitrairement des `requiredLimits` élevés qui excluent des appareils avant profilage. Construire un profil à partir de `adapter.limits` et `adapter.features`.

```ts
interface GpuFeatureProfile {
  tier: "safe" | "standard" | "high" | "ultra";
  timestampQueries: boolean;
  shaderF16: boolean;
  maxTextureDimension3D: number;
  maxStorageTexturesPerShaderStage: number;
  maxSampledTexturesPerShaderStage: number;
  maxStorageBufferBindingSize: number;
  maxComputeWorkgroupsPerDimension: number;
}
```

### Sélection initiale

- `Safe` : toujours proposer si WebGPU et dimension 3D suffisante.
- `Standard` : profil par défaut après allocation test réussie.
- `High` : opt-in ou auto après benchmark court.
- `Ultra` : opt-in explicite, jamais défaut automatique.

## 5. Adaptation dynamique

Ordre de dégradation recommandé :

1. réduire la résolution du pass volumétrique ;
2. réduire le nombre de raymarch steps ;
3. réduire denoise/bloom/shadow samples ;
4. réduire fréquence de simulation ou sous-pas ;
5. réduire itérations de pression dans les limites de qualité ;
6. réduire la grille uniquement avec recréation explicite et transition UI.

Ne pas changer la grille en continu à chaque frame.

### Hystérésis

```text
si moyenne GPU > budget pendant 120 frames
→ dégrader d’un cran

si moyenne GPU < 65 % du budget pendant 600 frames
→ proposer ou appliquer une amélioration d’un cran
```

La remontée doit être plus lente que la dégradation afin d’éviter l’oscillation.

## 6. Budget du backend 2D

Pour `320×320` :

- consigner les 68 dispatches structurels déclarés ;
- mesurer séparément BFECC, multigrille, CFL et composition ;
- rapporter le nombre réel de sous-pas ;
- ne pas comparer un frame 2D à un frame 3D sans distinguer résolution et objectifs.

Cibles proposées :

| Profil | Grille | Budget simulation à 60 Hz |
|---|---:|---:|
| Safe | 160² | < 4 ms |
| Standard | 256² | < 6 ms |
| High | 320² | < 9 ms |
| Ultra | 512² | benchmark, pas garantie interactive |

## 7. Mesure GPU

Priorité : timestamp queries quand disponibles. Sinon :

- utiliser CPU submission time uniquement comme proxy ;
- marquer la métrique `cpu-submit-ms`, pas `gpu-ms` ;
- ne pas forcer un readback par frame ;
- échantillonner à fréquence réduite ;
- agréger p50, p95, p99 et maximum ;
- distinguer warmup et régime stable.

## 8. Benchmark minimal

Chaque preset de benchmark dure :

```text
5 s warmup
20 s mesure
5 répétitions minimum pour chaque version comparée
```

Scènes :

1. volume vide ;
2. émission stationnaire ;
3. émission forte + turbulence ;
4. arrêt d’émission + fumée ;
5. déplacement rapide émetteur ;
6. obstacle/collision quand disponible ;
7. backend switch et reset stress.

## 9. Budget mémoire produit

Règle proposée : le moteur ne doit pas allouer volontairement plus de :

- 256 MiB de ressources GPU estimées par défaut ;
- 512 MiB sans avertissement explicite ;
- 1 GiB sans mode expérimental et confirmation utilisateur.

Sur mémoire unifiée, ne pas déduire la capacité disponible de la RAM totale. Utiliser des profils conservateurs et gérer les échecs d’allocation.

## 10. Critères de régression

Une PR est une régression si, à qualité et matériel identiques :

- p95 GPU augmente de plus de 10 % sans bénéfice accepté ;
- mémoire estimée augmente de plus de 10 % sans justification ;
- divergence/résidu se dégrade au-delà de la tolérance ;
- un profil ne respecte plus son budget ;
- le temps de reset/resize double ;
- une allocation apparaît dans la boucle frame.

Les seuils pourront être ajustés après une baseline mesurée.
