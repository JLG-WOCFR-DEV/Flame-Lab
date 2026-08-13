# État de l’art — feu / fumée temps réel & rendu volumétrique

Document de positionnement pour Flame Lab **0.6.6-alpha.3**.  
Ce n’est **pas** une promesse de feature : c’est une carte du domaine pour
prioriser debug, look et performances.

## 1. Où se place Flame Lab aujourd’hui

| Couche | Flame Lab | SOTA / pro (réf.) |
|---|---|---|
| Fluide 3D | Euler semi-Lagrangien TSL, grille dense, pression Jacobi | GPU Gems / Crane–Llamas–Tariq ; MG / Red-Black GS ; PIC/FLIP hybride |
| Domaine | AABB fixe, multi-émetteurs ≤ 8 | Sparse NanoVDB / OpenVDB, multi-résolution |
| Collision | SDF / contour / cut-cell exp., rigid warp selected | Couplage solide–fluide bidirectionnel, cut-cell exact production |
| Émission | Surface atomics + seed slot | Area flux, temperature→blackbody, secondary soot |
| Rendu | `VolumeNodeMaterial` raymarch fixe + dither + soft denoise | Empty-space skip hiérarchique, adaptive steps, temporal denoise, six-way lightmaps |
| Look pro | Palette / bloom / powder / multi-scatter simple | Houdini Pyro Bake (scatter volume, ramp, shadow density) |
| Plateforme | WebGPU navigateur, un `GPUDevice` | Native (Unreal Niagara, Unity HDRP VFX, Houdini Karma) |

**Force produit** : lab interactif navigateur, diagnostics déclenchés utilisateur,
invariants GPU stricts, dual backend Planar2D + Volume3D.

**Limite honnête** : pas un renderer VFX film, pas un solveur incompressible
haute résolution production, pas de claim 60 Hz multi-GPU.

## 2. Simulation fluide (temps réel)

### 2.1 Baseline historique

- **Stam / Fedkiw** : advection semi-Lagrangienne + projection de pression.
- **GPU Gems ch. 38** (Harris) : fluide 2D/3D sur GPU via ping-pong textures.
- **GPU Gems 3 ch. 30** (Crane, Llamas, Tariq) : fumée/feu/eau temps réel NVIDIA
  (« Smoke in a Box ») — toujours la référence pédagogique 3D.

### 2.2 Accélérations solveur pression

| Méthode | Gain typique | Complexité WebGPU |
|---|---|---|
| Jacobi (actuel Volume3D) | simple, lent en basse fréquence | déjà en place |
| Red-Black Gauss–Seidel | ~2× vs Jacobi pur | moyenne |
| Multigrille (Planar2D) | excellent pour 2D haute rés | déjà 2D ; 3D plus lourd |
| Conjugate gradient | meilleur conditionnement | difficile en pure texture |

**Piste Flame Lab** : MG 3D seulement après baseline Windows/NVIDIA et si
Jacobi reste le goulot compute (voir `performanceAdvisor`).

### 2.3 Hybrides particules / grille

- **PIC/FLIP**, **APIC**, **CO-FLIP** (SIGGRAPH Asia 2024, UCSD) : conservation
  énergie/circulation, détail multi-échelle — coûteux, hors scope navigateur
  court terme.
- **SPH** WebGPU : voisinage = goulot ; FLIP évite le voisinage mais change
  le modèle (pas Euler pur).

### 2.4 Combustion

SOTA film : chimie réduite, suie, radiation. Temps réel jeu : often
**temperature + fuel + blackbody ramp** (ce que fait Flame Lab côté look),
sans extinction physique complète (invariant projet : « arrêt d’émission ≠
extinction physique »).

## 3. Rendu volumétrique

### 3.1 Ray marching classique (notre chemin)

1. Marche à pas constants dans l’AABB volume.
2. Sample densité / température.
3. Absorption (Beer–Lambert) + émissivité (feu).
4. In-scatter approximatif (1–2 taps ombre).

**Artefacts** : banding (pas trop grands), grain (dither + bruit), aliasing
temporel. Mitigations SOTA :

| Technique | Effet | Coût | Statut Flame Lab |
|---|---|---|---|
| Jitter départ de rayon (blue-noise + IGN) | anti-banding | faible | tile 64² + scroll Cranley–Patterson |
| Plus de steps / scale rendu | qualité | élevé | profils + hybrid budget |
| Denoise soft (Gaussian / temporal) | anti-grain | moyen | Gaussian ~0,85× res (pas 0,5×) |
| Blue-noise texture spatio-temporelle (STBN) | grain agréable | faible | blue-noise dominant (0,9) + IGN |
| Empty-space skipping (octree / majorants) | saute l’air | moyen–élevé | early-out densité + seuils hybrides |
| Adaptive step (// optical depth / first hit) | moins de hachures | moyen | piste (VolumeNodeMaterial fixe) |
| Temporal reprojection / TAA volume | stabilité | moyen | piste navigateur |
| Détail shading (snoise, ramps) vs voxels | netteté perçue | faible–moyen | snoise densité même en cheap léger |
| Six-way lightmaps + réseau (2025–26) | scattering riche | train + infer | hors scope |

### 3.4 Diagnostic look : flou vs haché

Deux défauts distincts (jeux / Unreal Niagara / Unity volumes) :

1. **Flou / bouillie** — sous-résolution d’image (`renderScale` bas), denoise
   full-screen ou half-res, bloom large, soft edge trop large, TAA agressif.
2. **Haché / banding** — pas de raymarch trop grands (peu de steps), pas de
   jitter cohérent entre pixels, silhouette voxel sans détail shading.

Pratiques pro (Horizon clouds, Unity volumes, Houdini viewport) :

- **Jitter blue-noise** du premier pas (pas white noise) + denoise **léger**.
- **Plus de steps** aux bords (adaptive) ou scale image plus élevé avant de
  monter la grille fluide.
- **Détail en shading** (noise densité/émissif) plutôt que doubler les voxels.
- Denoise **près de la résolution du volume pass** (évite le mush half-res).
- Séparer **look interactif** (Safe : denoise off, scale ~0,58, 24 steps) et
  **look validation** (Balanced : denoise soft, 32 steps, scale 0,78).

### 3.2 Houdini / look development

- **Pyro Solver** : turbulence, disturbance, confinement.
- **Pyro Bake Volume** : ramps densité/température, **scatter volume** pour
  approximation multi-diffusion, shadow density, matching viewport/render.
- Principe clé : **détail en shading** (ramps, noise, scatter) souvent plus
  rentable que doubler la résolution voxel pour le look.

### 3.3 Jeux / moteurs

- Unreal Niagara + volumetric fog / heterogeneous volumes.
- Unity HDRP / VFX Graph + fluid packs (souvent 2D ou low-res 3D).
- Rendu « faux » (billboards noise, flipbooks) reste dominant hors tech demos.

## 4. Performance — leviers ordonnés

Pour une frame 60 Hz (~16,7 ms) en navigateur WebGPU :

```text
1. Grille (voxels)           — coût compute ~linéaire
2. Itérations pression       — dispatches Jacobi
3. Ray steps × renderScale   — coût fragment volume
4. Ombres volume / spot      — 2e raymarch
5. Denoise full-screen       — blur
6. Surface samples émission  — atomics + resolve
7. DPR / canvas              — fill-rate post
```

**Règle produit** : baisser **raySteps** avant de toucher la physique si le
bottleneck est `gpu-render` ; baisser **pressureIterations** / qualité grille
si `gpu-compute` ou `cpu-simulation`.

Le module `performanceAdvisor` (`flame-lab-performance-advice-v1`) classifie
ces cas depuis les métriques déjà publiées (sans readback).

## 5. Sparse & compression

- **OpenVDB / NanoVDB** : volumes creux, traversal GPU rapide (NVIDIA film/VFX).
- Compression hiérarchique + majorants pour path tracing volume (2025).
- Flame Lab reste **dense RGBA16F** (simple, prévisible) — sparse = refonte
  majeure (allocation, advection, pression).

## 6. Neural / IA (horizon)

- Denoising temporel appris (OptiX / research).
- **Neural six-way lightmaps** pour fumée dynamique (préprint 2026) : raymarch
  guide + U-Net → lightmaps en quelques ms.
- Diffusion multi-vues pour formes — pas un solveur temps réel interactif.

Utile comme inspiration look/scattering, pas comme dépendance navigateur
immédiat.

## 7. Roadmap d’optimisation suggérée (Flame Lab)

### Court terme (safe, local)

1. ~~Conseiller bottleneck HUD / health v3~~.
2. ~~Early-out scatter/emissive densité faible~~.
3. ~~Compteurs émission (`emittedSampleWork`, `resolveDispatched`)~~.
4. ~~Blue-noise 64² pour `offsetNode`~~ (tile best-candidate + rank, scroll temporel).
5. ~~Cap raySteps adaptatif soft sous overload~~ (auto, sans muter le slider UI).
5b. ~~**Hybrid CPU/GPU budget**~~ — CPU pilote ray + pression + scale + sous-pas
    depuis timestamps GPU (`hybridBudget.ts`) ; overlap lumières/compute.
5c. ~~**Empty-space sample path**~~ — warp/snoise seulement si densité présente ;
    cache scène métriques ; hybrid v2 + émission.
5d. ~~**Plage raymarch avancée 8–256**~~ — plafond auteur partagé, profils
    22/32/36/42 inchangés, 256 uniquement manuel ; gate runtime et mesure p95
    requises avant toute revendication de performance.
5e. ~~**Look anti-flou / anti-banding (Safe/Balanced)**~~ — Safe 24 steps ·
    scale 0,58 ; denoise Gaussian 0,85× (plus 0,5×) ; edge soft 0,04 ;
    blue-noise 0,9 ; détail snoise léger même en cheap path.
5f. ~~**Presets look + temporel + RCAS**~~ — Doux / Netteté / Cinéma ;
    `afterImage` GPU opt-in ; `sharpen` RCAS ; doc dédiée
    [`VOLUME_RENDER_LOOK_SOTA.md`](./VOLUME_RENDER_LOOK_SOTA.md).
5g. ~~**Denoise bilatéral + soft-edge adaptatif**~~ — `denoiseMode`
    bilateral|gaussian ; `uVolumeEdgeSoftness` lié au `renderScale`.
5h. ~~**Coarse density occupancy + look A/B**~~ — max-pool GPU 4³ pour
    empty-space reject ; empreintes look JSON exportables.

### Moyen terme

6. Red-Black ou moins d’itérations avec warm-start Jacobi documenté.
7. Empty-space coarse grid (occupancy 8³) pour skip AABB ray (au-delà du
   early-out densité par step).
8. Temporal blend denoise (history 1 frame) sans readback CPU — style TAA
   volume (reproject dye/emissive) pour baisser le grain sans flouter.
8b. Adaptive ray step (first-hit refine) si/quand le caster n’est plus un
    `VolumeNodeMaterial` opaque à la boucle.

### Long terme / gates

9. Sparse storage ou multi-résolution.
10. Port Slang 3D après parité (invariant projet).
11. Baseline Windows/NVIDIA avant claims multi-GPU.

## 8. Outils de debug alignés SOTA lab

| Outil | Usage |
|---|---|
| HUD FPS + advice | triage interactif |
| `getRuntimeHealth()` v3 | soak / automation |
| `getPerformanceSnapshot()` v2 | dump agent + `advice` |
| `dumpDebugSnapshot()` | collision / campagnes |
| Diagnostics user-triggered | pression, small-cell, rigid — **jamais** par frame |

Invariant : **aucun readback volumique par frame**.

## 9. Références (non exhaustives)

- Harris, *Fast Fluid Dynamics Simulation on the GPU*, GPU Gems.
- Crane, Llamas, Tariq, *Real-Time Simulation and Rendering of 3D Fluids*, GPU Gems 3.
- SideFX, *Pyro Bake Volume* / Pyro Shader docs.
- Andrew Chan, *Simulating Fluids, Fire, and Smoke in Real-Time* (notes 2023).
- SparseLeap (Hadwiger et al.) — empty space skipping.
- NanoVDB / OpenVDB literature — sparse GPU volumes.
- CO-FLIP, SIGGRAPH Asia 2024 — conservation PIC/FLIP.
- Neural six-way lightmaps for dynamic smoke (2025–2026 preprints).
- NVIDIA spatiotemporal blue noise (Heitz / Wolfe et al.) for low sample counts.

## 10. Transparence

Aucun chiffre de ce document n’est une mesure Flame Lab sauf renvoi explicite
vers `validation-artifacts/`. Les techniques listées « piste » ne sont pas
implémentées tant que le CHANGELOG ne les mentionne pas.
