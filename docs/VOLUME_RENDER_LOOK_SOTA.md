# État de l’art — look du feu / fumée volumétrique temps réel

Document compagnon de [`STATE_OF_THE_ART_VOLUME_FIRE.md`](./STATE_OF_THE_ART_VOLUME_FIRE.md).  
Relevé produit et sources revérifiées le 2026-09-08 :
[`AUDIT_PRODUCT_2026_09_08.md`](./AUDIT_PRODUCT_2026_09_08.md).
Focus : **netteté perçue**, anti-banding, anti-flou — ce que font jeux et outils
pro, et ce que Flame Lab peut encore gagner sans gate multi-GPU.

Statut runtime (0.6.6-alpha.3+) : presets look **Doux / Netteté / Cinéma**,
denoise spatial **bilatéral** (défaut) ou Gaussian 0,85×, denoise **temporel**
after-image GPU, RCAS (`sharpen`), soft-edge adaptatif au `renderScale`,
blue-noise offset sur les profils de fidélité, détail snoise, Safe 40 steps · scale 0,42
(cibles auteur ; le mode adaptatif peut réduire les valeurs effectives).

## 1. Ce que l’œil lit comme « réaliste »

Sur un panache de feu, le cerveau tolère bien le **grain film**, mal le
**flou savon** et les **bandes en escalier**. Les pipelines pro séparent donc :

| Qualité perçue | Mécanisme | Coût typique |
|---|---|---|
| Silhouette nette | scale image, peu de soft-edge, RCAS / unsharp léger | faible–moyen |
| Corps volume | steps raymarch + détail shading (noise) | moyen |
| Stabilité temporelle | jitter blue-noise + accumulation 1–N frames | faible–moyen |
| Scattering riche | multi-scatter approx, powder, lightmaps 6-way | élevé |

**Règle Houdini / Unreal** : le détail en **shading** (ramps, noise, powder)
rapporte souvent plus que doubler la résolution voxel pour le look viewport.

## 2. Cartographie des techniques (2020–2026)

### 2.1 Anti-banding raymarch

Sources : Scratchapixel, Vertex Fragment (clouds), Unity volume threads, STBN.

1. **Offset du premier pas** (blue-noise / Bayer / IGN) — indispensable.  
2. **Plus de steps** — efficace mais linéaire en GPU.  
3. **Adaptive step** (Horizon Zero Dawn clouds) : grands pas dans le vide, refine
   au premier hit — pas natif dans `VolumeNodeMaterial` r185.  
4. **STBN** (spatiotemporal blue noise, Heitz / Wolfe) : grain plus agréable
   que white noise à bas sample count.

Flame Lab : blue-noise 64² + IGN, poids 0,9 / 0,1 sur le chemin de fidélité ;
le chemin interactif `cheapVolumeSampling` utilise un milieu de pas fixe (0,5)
pour éviter le fourmillement à basse résolution. Steps profil + hybrid.

### 2.2 Anti-flou / netteté

1. **Ne pas denoiser en half-res** si le volume est déjà sous-échantillonné.  
2. **Bilateral blur** (Three `bilateralBlur`) : lisse en préservant les bords —
   meilleur que Gaussian pur pour les silhouettes.  
3. **RCAS** (FidelityFX, Three `sharpen`) : micro-contraste post-composite.  
4. **TAA / TRAA / temporal reproject** (Three `TAAUNode`, `TRAANode`,
   `TemporalReprojectNode`) : excellent pour surfaces ; pour volumes **sans**
   motion vectors volumétriques, le reproject est fragile (ghosting).  
5. **After-image / EMA** (Three `afterImage`) : historique simple, pas de
   reproject — bon compromis grain/ghost pour lab interactif.

Flame Lab : bilatéral (défaut) ou Gaussian 0,85×, after-image opt-in, RCAS opt-in.

### 2.3 Jeux & moteurs

| Plateforme | Approche look | Leçon |
|---|---|---|
| Unreal Niagara Fluids | SVS cache, résolution d’attribut, fog/volume | Séparer simu et rendu ; ne pas TAA-blurrer le volume |
| Unity HDRP / VFX | Volume fog, local volumes, dither | Offset + denser sampling aux bords |
| Horizon ZD clouds | Adaptive step + temporal reuse | Refine first-hit |
| EmberGen → game | Bake flipbook / sparse | Interactivité ≠ qualité film |

### 2.4 Recherche avancée (hors scope court)

- **Volumetric ReSTIR** (Utah 2021+) : multi-scatter temps réel, reproject
  stochastique — trop lourd pour un lab WebGPU dense.  
- **Neural six-way lightmaps** (2025–26) : train + infer.  
- **SparseLeap / NanoVDB** : empty-space hiérarchique, refonte storage.

## 3. Diagnostic Flame Lab (causes locales)

| Observation | Cause probable dans le code | Action |
|---|---|---|
| Bouillie grise | `renderScale` bas + denoise spatial | Preset **Netteté**, scale ≥ 0,7 |
| Silhouette molle | soft-edge 0,06 (maintenant 0,04), Gaussian fort | RCAS, baisser denoiseStrength |
| Bandes sur le panache | peu de steps, jitter faible | steps ≥ 28–32, blue-noise |
| Traînées après Netteté | damp temporel trop haut | baisser *Persistance temporelle* (0,75–0,84) |
| Corps plat | cheap sampling sans détail | snoise densité (déjà léger) |
| Studio gris plat | MeshStandard sans IBL | RoomEnvironment PMREM (128/256), rollback lumières |

## 4. Presets look (produit)

| Preset | Intent | Leviers |
|---|---|---|
| **Doux** | confort grain | denoise **bilatéral** on, pas de RCAS |
| **Netteté** | lecture panache | denoise off, temporel on, RCAS, 56 steps, scale 0,72, policy fixed |
| **Cinéma** | capture | 72 steps, scale 0,85, temporel + RCAS discret, corps noir |

Ils ne touchent **pas** grille collision ni domaine.

## 5. Axes d’amélioration restants (priorisés)

### P1 — impact look / effort raisonnable

1. ~~**Bilateral blur** optionnel~~ (implémenté : `denoiseMode` gaussian|bilateral).  
2. **Preset Netteté auto-désactive hybrid Auto** (déjà `qualityPolicy: 'fixed'`) —
   documenter si l’utilisateur repasse en Auto.  
3. ~~**Adaptive soft-edge**~~ (`uVolumeEdgeSoftness` vs `renderScale`).  
4. ~~**Mesure look A/B**~~ — empreintes JSON A/B + export (`lookSnapshot.ts`).
   PNG reste une capture manuelle / HQ existante.

### P2 — structure rendu

5. **Adaptive ray step** hors `VolumeNodeMaterial` (caster custom TSL).  
6. ~~**Coarse occupancy max-density**~~ — majorant 4³ GPU + early reject
   raymarch (`coarseDensityOccupancy` + downsample compute).  
7. **TRAA léger** si motion vectors caméra seuls (pas volume) — tester ghost.

### P3 — recherche / long terme

8. Sparse storage / multi-rés.  
9. ReSTIR volume / neural lightmaps.  
10. Gate Windows/NVIDIA pour budgets look multi-GPU (en tout fin).

## 6. Invariants à ne pas casser

- aucun readback volumique par frame ;  
- temporal = GPU only (`afterImage` / RT internes Three) ;  
- sharpen / temporal ne migrent pas dans la boucle compute fluide ;  
- claims 60 Hz uniquement avec contexte machine (voir PERFORMANCE_BUDGETS).

## 7. Références

- Scratchapixel — volume ray marching / stochastic sampling.  
- Vertex Fragment — volumetric cloud banding.  
- Guerrilla Games — *Real-Time Volumetric Cloudscapes* (Horizon).  
- AMD FidelityFX RCAS / FSR.  
- Heitz & Wolfe — spatiotemporal blue noise.  
- Three.js r185 TSL display : `AfterimageNode`, `SharpenNode`, `BilateralBlurNode`,
  `TAAUNode`, `TRAANode`, `RecurrentDenoiseNode`.  
- Volumetric ReSTIR (Lin et al., SIGGRAPH Asia / JCGT lineage).

## 8. Transparence

Aucune mesure de ce document n’est une baseline FPS Flame Lab. Les presets look
modifient des contrôles auteur ; le coût GPU dépend de la machine et du profil
de qualité (Safe / Balanced / Reference / High).
