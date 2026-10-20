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
distingue journaux originaux et synthèses rétrospectives. C19 à C28 sont
également intégrés au 20 octobre : sources et états dans cet index et dans
[C29](journal/C29.md). Tous les effets sont **visuels**.

La [PR #1](https://github.com/JLG-WOCFR-DEV/Flame-Lab/pull/1), indiquée ouverte
dans le brief C19, est en réalité **fusionnée** depuis le 18 octobre à
19:56:14 UTC : état GitHub vérifié le 19 octobre, également attesté par le commit
`21bf905`. La version **0.7.0-alpha.1 est active depuis le 19 octobre**,
après accord utilisateur ([C26](journal/C26.md)). La
[PR #2](https://github.com/JLG-WOCFR-DEV/Flame-Lab/pull/2) est **ouverte**,
état vérifié le 20 octobre avec `gh pr view 2` ([C29](journal/C29.md)).
C19 ne changeait ni version ni runtime.

### Critères de sortie du §5 : preuves et portée

| Critère | Statut consolidé au 20 octobre | Valeur et source |
| --- | --- | --- |
| Première flamme < 2 s après le premier frame, shaders derrière un aperçu | **Atteint sous Chrome selon la règle image C22, confirmé après C27 pour Bois.** Réserves Edge/WebKit dans le §7. | [C22](journal/C22.md) : six recettes, 72/72 sous 2 s avant C25. [C25](journal/C25.md) : Torche reste sous 2 s, Bois dépasse la règle. [C27](journal/C27.md) : Bois repasse, 12/12 sous 2 s. La règle 20 % du masque chaud sur trois images peut être postérieure au tout premier pixel lumineux ; l’aperçu illustratif C15 est masqué pendant la mesure. |
| M de référence 64×128×64, 1280×900 : médiane ≥ 55 fps et p95 ≤ 20 ms | **Atteint pour les six recettes dans le studio adaptatif sous Chrome.** Les anciennes campagnes restent distinctes. | [C21](journal/C21.md) : 48/48 fenêtres, 59,88 fps, p95 17,4–18,7 ms. Après retouches, [C25](journal/C25.md) : Bois/Torche, 8/8 fenêtres, p95 17,4–17,7 ms ; [C27](journal/C27.md) : Bois, 4/4 fenêtres, p95 18,3–18,7 ms. Lance-flammes conserve son aspect et sa grille propres. |
| Bougie, Bois, Torche : base bleue, pointes nettes, fumée visible, planche avant/après jugée par l’utilisateur | **Atteint le 19 octobre, par jugement de l’utilisateur** sur la planche C23 puis sur la retouche C25. Bois n’a pas été rejugé après [C27](journal/C27.md). Aucun indicateur chiffré ne remplace ce jugement. | [C23](journal/C23.md) : planche Bougie M/L, Bois, Torche. L’utilisateur demande alors de recadrer Bois et de donner à Torche une base bleue et des langues plus nettes. [C25](journal/C25.md) : Bois sous le plafond de son domaine, Torche à liseré bleu et pointe dessinée, planche refaite ; accord : « le rendu de Bois et Torche me convient ». Bougie garde une flamme sans panache visible (remarque C2), acceptée telle quelle. |
| Cœur sans `any` hors alias TSL ; `validate:project` vert ; tests dans `core:check` | **Contrôlé sur les sources et par les commandes CPU, encore PASS dans [C28](journal/C28.md) ; aucune certification GPU déduite.** | [C14](journal/C14.md), [C15](journal/C15.md), [C16](journal/C16.md), [C17](journal/C17.md) et [C18](journal/C18.md) déclarent `core:check`, `typecheck` et la validation finale **PASS**. [C19](journal/C19.md) consigne les contrôles de l’arbre consolidé et le relevé des seuls alias TSL `Node = any`, sans `@ts-nocheck`. |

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
les limites historiques des rapports. [C24](journal/C24.md) vérifie depuis
les liens et menus dans Electron natif en développement (19/19 cas) ;
LaunchServices macOS et l’app empaquetée signée restent non qualifiés.

Au 20 octobre, les critères sont qualifiés sur ce Mac sous Chrome dans la
portée C21–C27. [C28](journal/C28.md) ajoute Edge et WebKit Playwright pour
démarrage, rendu et fluidité sur trois recettes M, avec des réserves de délai.
Firefox, Safari réel, autres matériels et mobile réel restent à qualifier ;
Bois n’a pas été rejugé après C27. Voir le §7 et ses sources.
C19 ne produit aucune nouvelle mesure navigateur ou GPU. Les gates
Windows/NVIDIA et le couplage causal historique R6/R7 restent propres au legacy,
sans bloquer Flame Core v2 ni désigner les correctifs R6/R7 de la refonte.

## 7. Qualification du 19 octobre (vague 6 et C25)

Statuts mis à jour le 20 octobre après [C27](journal/C27.md) et
[C28](journal/C28.md). Mesures sur le Mac M4 partagé, aux conditions décrites
dans chaque journal ; elles ne valent pas pour d’autres matériels.
La version active est 0.7.0-alpha.1 ([C26](journal/C26.md)).

| Critère du §5 | Statut | Preuve |
| --- | --- | --- |
| Première flamme < 2 s | **Atteint sous Chrome pour les six recettes** selon la règle C22, Bois de nouveau après C27 ; réserves C28 ci-dessous. | [C22](journal/C22.md) : 72/72 sous 2 s avant C25, 278–1 067 ms après le premier rAF. [C25](journal/C25.md) : Torche 325–655 ms ; Bois sorti de la règle (2 304–3 450 ms). [C27](journal/C27.md) : feu de Bois établi plus vite, sans croissance tardive ; 12/12 sous 2 s, 1 535–1 792 ms, marge plus faible qu’avant C25. |
| M, 1280×900 : médiane ≥ 55 fps, p95 ≤ 20 ms (studio, gouverneur normal) | **Atteint sous Chrome pour les six recettes.** | [C21](journal/C21.md) : 48/48 fenêtres, 59,88 fps, p95 17,4–18,7 ms. [C25](journal/C25.md) : Bois et Torche retouchés, 8/8, p95 17,4–17,7 ms. [C27](journal/C27.md) : Bois, 4/4, 59,88 fps, p95 18,3–18,7 ms. |
| Bougie, Bois, Torche jugés par l’utilisateur | **Accord C23/C25 du 19 octobre conservé** ; Bois n’a pas été rejugé après C27. | [C23](journal/C23.md), [C25](journal/C25.md), limite explicite de [C27](journal/C27.md). |
| Cœur typé, `validate:project` vert, tests dans `core:check` | **Atteint** sur les sources et les tests CPU. | [C27](journal/C27.md), [C28](journal/C28.md) : commandes PASS ; aucune qualification physique ou GPU déduite des tests CPU. |
| Liens profonds Electron (R4, R5, R8) | **Vérifié en natif en développement**, 19/19 cas ; LaunchServices et app empaquetée signée non qualifiés. | [C24](journal/C24.md). |


### Navigateurs macOS : qualification C28

[C28](journal/C28.md), sur ce même Mac, build de production, fenêtres visibles
1280×900, DPR 1, gouverneur normal :

| Navigateur et version | Statut et portée | Source |
| --- | --- | --- |
| Microsoft Edge 153.0.4234.32 | **Démarrage, rendu et fluidité qualifiés** sur Bois/Torche/Bougie M : 59,88 fps, p95 17,6–17,7 ms. Bois franchit C22 à 1 894,6 ms après le premier rAF à processus neuf, mais à 2 023,7 ms dans un autre passage : délai <2 s non garanti. | [C28](journal/C28.md) |
| WebKit Playwright 26.5, révision 2336 | **Démarrage, rendu et fluidité qualifiés** sur les mêmes recettes : 58,82 fps, p95 18–19 ms. Bois franchit C22 à 2 316,5 ms après le premier rAF, par captures espacées : cible dépassée. Ne qualifie pas Safari réel. | [C28](journal/C28.md) |
| Firefox Playwright 153.0 (rév. 1538) et installé 156.0.1 | **Non qualifiés** : connexion du pilote absente ; API GPU, adaptateur et produit non mesurés. Aucun verdict d’incompatibilité déduit de cet échec d’automatisation. | [C28](journal/C28.md) |
| Safari réel 27.0.1 | **Non qualifié** : session refusée avant navigation, automatisation à distance non autorisée. Reprise après activation par l’utilisateur. | [C28](journal/C28.md) |
| Absence de WebGPU sous Edge | **Message d’erreur qualifié**, API absente sur une origine non sécurisée, sans exception de page. Le cas API présente/adaptateur nul n’est pas qualifié. | [C28](journal/C28.md) |

### Qualifications restantes

- Firefox et Safari réel sur ce Mac, puis autres versions de navigateurs et
  autres matériels ([C28](journal/C28.md)).
- Délai de Bois sous 2 s selon C22 hors Chrome : non garanti sous Edge,
  dépassé sous WebKit Playwright ([C28](journal/C28.md)).
- Mobile réel, performances, thermique et mémoire : [C20](journal/C20.md)
  couvre seulement l’émulation tactile sur le GPU du Mac.
- Nouveau jugement utilisateur de Bois après la retouche C27, distinct de
  l’accord C23/C25 conservé ([C27](journal/C27.md)).
- LaunchServices macOS et application Electron empaquetée signée : hors de
  l’essai natif en développement ([C24](journal/C24.md)).

« Froid » conserve les caches OS/pilote ; le seuil image C22 (20 % du masque
chaud, trois images successives) peut être postérieur au tout premier pixel
lumineux. Ces limites de mesure restent celles de [C22](journal/C22.md) et
[C28](journal/C28.md). Les gates Windows/NVIDIA et R6/R7 du legacy restent
séparées, sans bloquer Flame Core v2.
