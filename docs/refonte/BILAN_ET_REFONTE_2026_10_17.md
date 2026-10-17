# Bilan de Flame Lab et refonte « Flame Core v2 »

17 octobre 2026. Ce document fait le bilan de l’app au commit `63047d5` (branche `wip/etat-2026-10-16`), propose une refonte complète et répartit le travail : le cœur flamme est écrit à la main (Claude), le reste est confié à Codex par lots ([briefs](./CODEX_BRIEFS.md)).

## 1. Bilan

### 1.1 Ce qui marche

- Une app WebGPU qui tourne réellement : simulation 3D TSL, rendu volumique, scènes guidées, outils (lance-flammes, eau, souffle, explosion), son, photo et clip.
- Une culture de la preuve rare : invariants explicites, oracles CPU, campagnes de mesure, rollbacks, refus documentés.
- `npm run validate:project` passe en 2 min 43 sur ce Mac.
- Des briques réutilisables de qualité : LUT corps noir Planck → Rec.709 (`src/volume/blackbody.ts`), voxeliseur en Worker, persistance versionnée avec SHA-256, son.

### 1.2 Ce qui ne marche pas

**Le produit visible est en retard sur l’effort fourni.**

- Visite fraîche observée aujourd’hui (navigateur intégré, serveur Portly 5199) : écran vide pendant plus de 8 s, puis flamme visible vers 18 s.
- Le feu de bois se présente en taches rouges diffuses, sans langues ni pointe. On ne voit ni base bleue ni fumée lisible. Les bûches portent un motif Voronoï très artificiel.
- Deux semaines d’études R2 (grain, déplacement, palette, moyenne temporelle) se sont terminées en « NO-GO de promotion ».

**Le cœur de simulation plafonne par construction.**

| Point | Constat | Effet visible |
| --- | --- | --- |
| Origine | Fork de l’exemple three.js `webgpu_volume_fire`. | Le modèle n’a pas été pensé pour un feu. |
| Pression | 20 à 40 itérations de Jacobi, sans multigrille en 3D. | Divergence résiduelle, panache mou et « boueux », peu de tourbillons nets. |
| Combustion | Aucune réaction : fuel dissipé, « visual fuel » et un champ `flame` séparé pour la durée de vie. | Pas de front de flamme, donc ni base bleue, ni suie aux pointes, ni fumée qui sort du feu. |
| Expansion | Passe optionnelle à part. | Pas de gonflement au front de flamme. |
| Advection | Semi-lagrangien ; MacCormack seulement sur le colorant et en expérimental. | Détail rapidement lissé. |
| Couleur | Rampe artistique, plus une suite de correctifs (fenêtre de refroidissement, `smokeGain`, gains de sol…). | Rouge uniforme. Chaque correctif masque un manque du modèle. |
| Ombres | Tap(s) d’ombre à chaque pas de rayon, par pixel. | Coût élevé, d’où des ombres coupées en Fluide. |

**L’architecture est devenue un frein.**

- 90 660 lignes TS dans `src/`. `VolumeFireEngine.ts` fait 6 383 lignes en `// @ts-nocheck`. Les « ops » sont greffées sur le prototype avec `this: any`, si bien que le cœur n’a aucun typage.
- Environ 30 % du code ne se voit pas à l’écran : ~18 000 lignes de collisions et apertures de recherche (cut-cells, petites cellules, CSR ownership, mouvement rigide) et ~9 200 lignes de diagnostics.
- Trois moteurs sont maintenus en parallèle : Volume3D, Planar2D et liquides 2D.
- 296 scripts npm, 361 scripts QA, 219 documents, 19 Go d’`artifacts/`. Le README s’ouvre sur une trentaine de paragraphes d’études (hashes `ace9/6334`…) avant de dire ce qu’est l’app.
- La gate suivante exige un matériel Windows/NVIDIA indisponible : elle bloque le jalon depuis des semaines.

### 1.3 Diagnostic

Le projet optimise la **preuve sur un modèle faible** au lieu d’**améliorer le modèle**. On ne fera pas une belle flamme en ajoutant un énième correctif de rendu : le rendu ne peut pas inventer un front de flamme, une suie ou un tourbillon que la simulation ne produit pas.

## 2. Vision de la refonte

> Ouvrir l’app, voir en moins de 2 s un feu qui ressemble à un feu, jouer avec en un geste.

Trois piliers, dans cet ordre :

1. **Qualité** : un cœur physique simple mais juste, où le look découle de la physique, avec un minimum de correctifs.
2. **Performance** : moins de passes plus utiles, une lumière précalculée par volume plutôt que par pas de rayon, et une qualité adaptative pilotée par le temps de frame.
3. **Ergonomie** : un seul viewport, six presets, quatre outils et un tiroir Expert généré depuis une table de paramètres.

## 3. Architecture cible

```text
src/core/                      ← NOUVEAU, typé strict, sans React, sans @ts-nocheck
  sim/
    FlameSolver.ts             solveur GPU TSL : advection, combustion, forces, multigrille
    combustion.ts              modèle de réaction (miroir CPU testable des kernels)
    multigrid.ts               plan de niveaux + V-cycle CPU de référence
    emitters.ts                émetteurs/brosses analytiques (8 slots, uniformes)
    gridSpec.ts                tiers de grille, cellules cubiques
  render/
    FlameVolumeRenderer.ts     volume de lumière + raymarch + composition
    flameShading.ts            miroir CPU de l’émission (corps noir, bleu, suie)
    noiseTextures.ts           bruit 3D tuilable (détail de rendu)
  FlameCore.ts                 façade : renderer, horloge fixe, solveur, rendu, lumière
  presets.ts                   recettes en données (bougie, bois, torche, brasier…)
  quality.ts                   tiers de qualité + gouverneur adaptatif
src/core-app/                  ← NOUVEAU banc d’essai minimal (core.html)
src/app/                       ← cible Codex : nouveau shell produit sur FlameCore
src/volume/, src/simulation/…  ← LEGACY gelé, accessible via ?legacy=1 jusqu’à retrait
```

### 3.1 Cœur de simulation (écrit à la main)

Grille co-localisée à cellules **cubiques** (taille de cellule `h` unique). Champs :

| Texture | Format | Contenu |
| --- | --- | --- |
| `velA/velB` | RGBA16F | vitesse xyz |
| `scalA/scalB/scalC` | RGBA16F | fuel, température, suie, taux de réaction |
| `curl` | RGBA16F | rotationnel xyz et norme |
| `pressure[l]`, `rhs[l]` | R32F | multigrille, 4 à 5 niveaux |
| `solid` | R8 (Data3D) | occupation des obstacles, optionnelle |

Une étape (5 à 6 passes pleine grille, plus un V-cycle) :

1. `curl(velA)` → rotationnel ;
2. `advectScalars(scalA, velA)` → `scalB`, puis la correction MacCormack bornée → `scalC` en option ;
3. `react(scal)` → `scalA` : sources, combustion, refroidissement radiatif et oxydation de la suie ;
4. `advectVelocity(velA, curl, scalA)` → `velB` : flottabilité, confinement de vorticité modulé par la flamme, turbulence, brosses, vent ;
5. `divergence(velB, scalA)` : la divergence, moins la source d’expansion liée au taux de réaction ;
6. multigrille (V-cycle, Jacobi pondéré, avec warm start), puis `project` → `velA`.

Modèle de combustion (miroir CPU testé) :

- réaction : `burn = F·(1 − e^(−k·g(T)·dt))`, où `g(T)` est une porte d’allumage douce ;
- la réaction consomme le fuel, chauffe le gaz, produit de la suie et une expansion ;
- refroidissement radiatif `dT/dt = −c·T⁴`, intégré exactement : `T/(1+3cT³dt)^(1/3)` ;
- la suie s’oxyde dans les zones chaudes et survit aux pointes refroidies ;
- c’est ce qui produit naturellement la base bleue (réaction sans suie), le corps jaune (suie chaude), les pointes rouges puis la fumée sombre.

Conditions aux limites :

- haut et côtés ouverts (pression de Dirichlet nulle) pour une sortie libre ;
- sol imperméable (Neumann) ;
- obstacles par occupation (Neumann et vitesse nulle).

### 3.2 Rendu (écrit à la main)

- **Volume de lumière** à demi-résolution : une passe compute par frame marche vers la lumière clé et stocke la transmittance. Le raymarch lit ensuite une seule texture au lieu de N taps par pas.
- **Émission** : chromaticité du corps noir (LUT Planck existante) × intensité ∝ `T^γ` × (base + suie), plus la chimiluminescence bleue ∝ réaction × (1 − suie).
- **Extinction** par la suie, diffusion simple éclairée par la lumière clé, plus une ambiance.
- **Détail de rendu** : déplacement par bruit 3D tuilable modulé par la température, ce qui donne des langues fines sans coût de simulation.
- Volume rendu dans sa **propre passe à échelle réduite**, puis composé par transmittance sur la scène. Le rayon est coupé par la profondeur de la scène. Bloom et tone mapping ACES (AgX tirait les orangés vers le saumon lors des essais).
- Lumière ponctuelle de scène pilotée côté CPU (puissance des émetteurs et scintillement), sans readback.

### 3.3 Invariants conservés

Un seul `GPUDevice`, aucune ressource GPU dans un state React, aucun readback par frame, lifecycle explicite (`dispose()` idempotent), effets VFX présentés comme visuels. Le legacy reste intact : on peut revenir en arrière à tout moment par `?legacy=1`, et le défaut ne bascule qu’après validation utilisateur.

### 3.4 Ce que la refonte retire du chemin produit

Les apertures de recherche, petites cellules, CSR, campagnes rigides, Planar2D et liquides restent dans le legacy. Les gates Windows/NVIDIA et R6/R7 concernent le legacy et ne bloquent plus le produit. Docs et scripts sont consolidés (lot Codex dédié).

## 4. Répartition

| Qui | Quoi |
| --- | --- |
| Claude (ce lot) | `src/core/` complet : solveur, combustion, multigrille, émetteurs, rendu, façade, presets, banc `core.html`, tests CPU. |
| Codex | Shell produit, outils interactifs sur le nouveau cœur, gouverneur de qualité, obstacles depuis les meshes, persistance, son, docs et scripts, bascule par défaut. Voir les [briefs](./CODEX_BRIEFS.md). |

## 5. Critères de sortie de la refonte

- Première flamme visible en moins de 2 s après le premier frame. Shaders compilés derrière un aperçu statique.
- Tier M (64×128×64) : FPS médian ≥ 55 et p95 ≤ 20 ms sur ce Mac en 1280×900.
- Sur Bougie, Bois et Torche : base bleue, pointes nettes et fumée visible, jugées à l’œil par l’utilisateur sur une planche avant/après.
- `src/core/` sans `any` hors des alias TSL, `npm run validate:project` vert, tests du cœur dans `npm run core:check`.
