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
src/volume/, src/simulation/…  ← LEGACY gelé, accessible via legacy.html (C8), gelé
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

Un seul `GPUDevice`, aucune ressource GPU dans un state React, aucun readback par frame, lifecycle explicite (`dispose()` idempotent), effets VFX présentés comme visuels. Le legacy reste intact : on peut revenir en arrière à tout moment par `legacy.html`, et le défaut ne bascule qu’après validation utilisateur.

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

## 6. État au 19 octobre

Cette section complète le bilan du 17 octobre sans réécrire son diagnostic ni
ses objectifs. Le studio Flame Core v2 est l’entrée par défaut depuis C8,
après accord utilisateur et fusion C13. C1 à C18 et les correctifs R1 à R8 sont
intégrés dans la base de C19 (`ebe01f4`) ; l’[index des lots](../README.md#journaux-des-lots)
distingue journaux originaux et synthèses rétrospectives. Tous les effets sont
**visuels**.

La [PR #1](https://github.com/JLG-WOCFR-DEV/Flame-Lab/pull/1), indiquée ouverte
dans le brief C19, est en réalité **fusionnée** depuis le 18 octobre à
19:56:14 UTC : état GitHub vérifié le 19 octobre, également attesté par le commit
`21bf905`. La version active reste **0.6.6-alpha.3** ; **0.7.0-alpha.1 est
proposée et non appliquée**. C19 ne change ni version ni runtime.

### Critères de sortie du §5 : preuves et portée

| Critère | Statut mesuré au 19 octobre | Valeur et source |
| --- | --- | --- |
| Première flamme < 2 s après le premier frame, shaders derrière un aperçu | **Atteint pour l’aperçu visuel animé dans C15 ; non garanti pour la flamme simulée.** La mesure indépendante du premier pixel simulé reste non réalisée. | [C1](journal/C1.md) : premier rAF → retrait d’aperçu **10 921,60 ms** lors de la première compilation, **1 603,60 ms** dans une session ultérieure ; marqueur UI/soumission, pas détection de pixel. [C15](journal/C15.md) : aperçu décodé + deux rAF depuis la navigation, **139–793 ms à froid**, **141–353 ms à chaud**, six recettes × banc/studio × deux passages ; Bois en build produit **261 ms banc / 455 ms studio à froid**. Cet atlas historique illustratif ne représente pas le rendu simulé Core v2. |
| M de référence 64×128×64, 1280×900 : médiane ≥ 55 fps et p95 ≤ 20 ms | **Mesuré, partiellement atteint ; pas de validation globale du studio adaptatif après C18.** Les campagnes ne sont pas interchangeables. | [C12](journal/C12.md) : **3/12 fenêtres M sous 55 fps**, **9/12 au-dessus de 20 ms**. [C16](journal/C16.md) : **5/6 fenêtres après modification au-dessus de 20 ms**, sans gain causal démontré. [C17](journal/C17.md), défaut Bois à l’échelle 0,5 : **59,88 fps**, p95 **18,60 / 18,70 ms** froid/chaud ; l’avant était déjà sous 20 ms dans cette paire. [C18](journal/C18.md), qualité figée, skip actif : p95 **17,7 ms** dans les deux tours de Bois, Torche et Lance-flammes ; médiane ≥55 et matrice adaptative complète non requalifiées ensemble dans le journal C18. |
| Bougie, Bois, Torche : base bleue, pointes nettes, fumée visible, planche avant/après jugée par l’utilisateur | **Atteint le 19 octobre, par jugement de l’utilisateur** sur la planche C23 puis sur la retouche C25. Critère qualitatif : aucun indicateur chiffré ne le remplace. | [C23](journal/C23.md) : planche Bougie M/L, Bois, Torche. L’utilisateur demande alors de recadrer Bois et de donner à Torche une base bleue et des langues plus nettes. [C25](journal/C25.md) : Bois sous le plafond de son domaine, Torche à liseré bleu et pointe dessinée, planche refaite ; accord : « le rendu de Bois et Torche me convient ». Bougie garde une flamme sans panache visible (remarque C2), acceptée telle quelle. |
| Cœur sans `any` hors alias TSL ; `validate:project` vert ; tests dans `core:check` | **Contrôlé sur les sources et par les commandes CPU ; aucune certification GPU déduite.** | [C14](journal/C14.md), [C15](journal/C15.md), [C16](journal/C16.md), [C17](journal/C17.md) et [C18](journal/C18.md) déclarent `core:check`, `typecheck` et la validation finale **PASS**. [C19](journal/C19.md) consigne les contrôles de l’arbre consolidé et le relevé des seuls alias TSL `Node = any`, sans `@ts-nocheck`. |

### Conditions de mesure à conserver

Les journaux C12 et C16–C18 identifient le **Mac mini Apple M4 partagé**,
macOS 27.0.1, Chromium 151/ANGLE Metal, Three.js 0.185.1 et Vite 8.2.2
en développement. C15 confirme M4/macOS/Chromium/Three et distingue ses essais
en build produit. Les relevés cités utilisent une fenêtre visible
**1280×900, DPR 1** ; C1 et C14 ne donnent pas toute cette identité machine.
Les caches OS/pilote ne sont pas
purgés ; « froid » dans les campagnes C12 et suivantes signifie un profil et
un processus navigateur neufs. La charge des autres applications reste variable.
Les versions, horaires et réglages exacts sont dans chaque journal.

C12, C16 et les campagnes normales C17 gardent le gouverneur actif, après
**5 s de chauffe et au moins 10 s de mesure rAF**. C16 a chevauché des
validations. Les contrôles du lot ne chevauchent pas les relevés retenus C17/C18,
mais les autres travaux restent actifs. Le tier désigne désormais un budget
de cellules : Lance-flammes a un autre aspect et d’autres dimensions ; sa
grille C12 n’est pas la grille de référence 64×128×64. Il ne faut pas convertir
les comparaisons entre campagnes en gains causaux.

C14 mesure la passe temporelle seule, avec attente de queue GPU : médiane
ajoutée **0,0900–0,1050 ms en M**, durée murale CPU + GPU, pas temps GPU isolé.
C18 mesure l’union des plages de rendu : **9,39 → 8,41 ms pour Bois**,
**12,90 → 6,04 ms pour Torche**, **33,44 → 8,48 ms pour Lance-flammes**,
sur les paires skip 0/1 d’une même session ; l’occupation est mesurée séparément.
Le p95 C18 à qualité figée ne qualifie pas le gouverneur normal. La somme
des phases de démarrage C12 ne mesure pas une première flamme ; depuis C15,
les phases peuvent se chevaucher et leur somme n’est plus le temps écoulé.

### Produit disponible et validations ouvertes

Le [README](../../README.md) décrit les quatre entrées : studio `/`, banc
`core.html`, alias `next.html` conservant query/hash et legacy gelé
`legacy.html`. Le studio dispose des outils visuels, du son, des scènes
décorées, de l’autosave, du partage et de la photo ; les corrections R1–R8
couvrent notamment pause/reset, navigation et liens profonds `flame-lab://`.
Leur [synthèse rétrospective](journal/LOTS_SANS_JOURNAL_2026_10_19.md) conserve
les limites des rapports, dont l’absence d’essai natif Electron pour R8.

Restent ouverts au 19 octobre : autres matériels/navigateurs et qualification
mobile réelle. Le premier pixel simulé (C22), la matrice du studio adaptatif
(C21) et le jugement Bougie/Bois/Torche (C23, C25) sont qualifiés sur cette
machine ; voir la section suivante.
C19 ne produit aucune nouvelle mesure navigateur ou GPU. Les gates
Windows/NVIDIA et le couplage causal historique R6/R7 restent propres au legacy,
sans bloquer Flame Core v2 ni désigner les correctifs R6/R7 de la refonte.

## 7. Qualification du 19 octobre (vague 6 et C25)

Mesures sur le Mac M4 partagé, aux conditions décrites dans chaque journal ;
elles ne valent pas pour d’autres matériels.

| Critère du §5 | Statut | Preuve |
| --- | --- | --- |
| Première flamme < 2 s | **Atteint pour les six recettes** selon la règle C22, Bois de nouveau après C27. | [C22](journal/C22.md) : 72/72 sous 2 s avant C25, 278–1 067 ms après le premier rAF. [C25](journal/C25.md) : Torche 325–655 ms ; Bois sorti de la règle (2 304–3 450 ms). [C27](journal/C27.md) : feu de Bois établi plus vite, sans croissance tardive ; 12/12 sous 2 s, 1 535–1 792 ms, marge plus faible qu’avant C25. |
| M, 1280×900 : médiane ≥ 55 fps, p95 ≤ 20 ms (studio, gouverneur normal) | **Atteint pour les six recettes.** | [C21](journal/C21.md) : 48/48 fenêtres, 59,88 fps, p95 17,4–18,7 ms. [C25](journal/C25.md) : Bois et Torche retouchés, 8/8, p95 17,4–17,7 ms. |
| Bougie, Bois, Torche jugés par l’utilisateur | **Atteint** (accord du 19 octobre). | [C23](journal/C23.md), [C25](journal/C25.md). |
| Cœur typé, `validate:project` vert, tests dans `core:check` | **Atteint** sur les sources et les tests CPU. | Journaux C21 à C25. |
| Liens profonds Electron (R4, R5, R8) | **Vérifié en natif**, 19/19 cas. | [C24](journal/C24.md). |

