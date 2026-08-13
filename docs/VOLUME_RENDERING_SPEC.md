# Spécification du rendu volumétrique

## Principe de migration

La première implémentation Volume3D doit reproduire le rendu de la référence Three.js r185 avant toute réinterprétation physique. Le rendu TSL reste donc intact pendant la phase de parité, même si le compute doit ultérieurement migrer vers Slang.

## Phase V0 — Parité

Conserver :

- volume `100 × 100 × 200` ;
- Storage3DTexture RGBA16F ;
- ray marching et paramètres upstream ;
- absorption et ombres volumétriques ;
- approximation de multi-scattering ;
- denoise ;
- bloom ;
- lumières de la scène ;
- paramètres de couleur et de densité ;
- résolution de rendu volumétrique et nombre de pas de référence.

Les seules adaptations admises sont imports Vite, montage, lifecycle, assets et instrumentation.

## Phase V1 — Modularisation sans changement d’image

```text
VolumeRenderer
├── VolumeMaterial
├── RaymarchIntegrator
├── VolumeLighting
├── VolumeShadowing
├── TemporalDenoise
├── BloomPipeline
└── DebugSliceRenderer
```

Chaque extraction doit être validée contre une capture de référence selon `docs/VISUAL_PARITY_PROTOCOL.md`.

## Phase V2 — Rendu physiquement informé

Le rendu final doit séparer les contributions :

```text
émission incandescente de suie
+ émission de zone réactionnelle
+ extinction par suie/fumée
+ in-scattering de lumière
+ transmittance vers la scène
```

### Émission

- LUT blackbody/Planck préintégrée ;
- température physique ou variable calibrée ;
- intensité liée à la suie chaude ;
- terme bleu distinct pour la zone réactionnelle pauvre en suie ;
- aucune simple rampe arc-en-ciel comme mode final.

### Extinction

Utiliser Beer–Lambert :

```text
T = exp(-sigma_t * density * stepLength)
```

L’opacité finale doit dépendre de la longueur traversée, pas uniquement du nombre de pas.

### Éclairage

- ombre volumétrique de la lumière principale ;
- single scattering en premier ;
- approximation multi-scattering contrôlable ;
- contribution de la flamme aux objets de scène ;
- intensités en HDR avant tone mapping.

### Composition

- depth-aware avec les surfaces opaques ;
- jitter spatial ;
- reprojection temporelle ;
- rejection sur disocclusion et mouvement rapide ;
- historique invalidé après reset, resize, changement de grille ou switch backend.

## Profils qualité

| Profil | Ray steps | Render scale | Denoise | Ombre volume |
|---|---:|---:|---|---|
| Safe | 12 | 0.40 | oui | basse résolution |
| Low | 16 | 0.50 | oui | basse résolution |
| Medium | 24 | 0.60 | oui | moyenne |
| High | 40 | 0.75 | oui | haute |
| Ultra | 64 | 1.00 | option | haute |

Ce tableau est une proposition initiale historique ; les profils runtime actifs
sont documentés dans `PERFORMANCE_BUDGETS.md`. Le contrôle auteur couvre 8–256
pas, mais les valeurs supérieures à 128 restent manuelles, très coûteuses et
soumises à un smoke WebGPU local. Elles ne définissent pas un nouveau profil.

## Diagnostics obligatoires

- densité ;
- température ;
- âge ;
- vitesse ;
- divergence ;
- pression ;
- transmittance ;
- émission ;
- ombre volumétrique ;
- nombre de pas effectifs ;
- historique denoise ;
- profondeur de scène.

## Critères d’acceptation

- pas de variation d’énergie avec le nombre de pas à paramètres physiques constants au-delà de la tolérance ;
- pas de ghosting durable après extinction ou mouvement ;
- profondeur correcte devant/derrière les objets ;
- résultat HDR non écrêté avant tone mapping ;
- profil Safe fonctionnel sur le minimum cible ;
- capture de référence reproductible à seed fixe.
