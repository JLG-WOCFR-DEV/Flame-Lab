# Validation — `0.6.6-alpha.3`

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

## Portée du jalon

### Diagnostic de paroi mobile

Cette version ajoute :

```text
warped-reference-sdf-relative-moving-wall-flux-v1
```

Le diagnostic est déclenché par l'utilisateur, lit ponctuellement `velocity`, `dye` et `divergence`, transforme la SDF et les normales depuis la pose de référence, puis mesure les flux absolus et `fluide − paroi`. Les tests purs couvrent la paroi mobile dans un fluide immobile, le fluide suivant la paroi, le couplage à 50 % et le fallback sans Worker.

```bash
npm run rigid-motion-diagnostic:check
npm run rigid-motion-diagnostic:behavior
```

Le rapport autonome utilise `schemaVersion: 1`, le rapport runtime `schemaVersion: 25` et l'API navigateur `apiVersion: 10`.


Cette version ajoute en premier lieu un obstacle rigide mobile sélectionné :

```text
reference-field-rigid-warp-moving-wall-v1
warped-sdf-face-fraction-v1
```

Le champ collision est construit à une pose de référence. Le solveur warp les requêtes SDF vers ce repère, reconstruit les ouvertures aux centres de faces et impose une vitesse de paroi `v + omega × (x-c)`. Le mode est limité à un émetteur sélectionné, translation/rotation et échelle uniforme constante.

La validation exécutée ici couvre l'algèbre CPU et les contrats TSL. Le comportement WebGPU réel, la pénétration relative, le coût compute et la stabilité longue restent la gate navigateur.


Cette version ajoute un diagnostic utilisateur de convergence de la projection de pression, en complément du diagnostic runtime déjà disponible pour la redistribution expérimentale du RHS des petites cellules.

Le nouveau sweep est identifié par :

```text
same-rhs-same-warm-start-jacobi-iteration-sweep-v1
```

Il compare plusieurs nombres d’itérations Jacobi en conservant strictement :

- la même vitesse `velocityB` pré-projection ;
- le même RHS et le même champ de divergence ;
- le même `pressureA` initial ;
- la même géométrie d’aperture et la même fraction fluide ;
- le même mode de stabilisation des petites cellules.

Le rapport retire la jauge additive de pression avant toute comparaison entre snapshots, calcule les résidus de l’opérateur à coefficients variables, estime un plancher de résidu et produit une recommandation heuristique. `pressureA` est restaurée dans un bloc `finally` après le diagnostic.

La validation réellement exécutée dans ce paquet reste statique ou CPU. La compilation TSL et l’exécution WebGPU du sweep restent la gate suivante.

## Chaîne statique complète

```bash
npm run validate:static
```

Elle inclut notamment :

```text
shader:check
bindings:check
architecture:check
numerics:check
volume:check
aperture / shared-aperture / contour-aperture
polygon-boolean / cutcell-packed / cutcell
small-cell:check / small-cell:behavior
small-cell-gpu:check / small-cell-gpu:behavior
runtime-aperture:behavior
small-cell-gpu-diagnostic:check / small-cell-gpu-diagnostic:behavior
pressure-convergence:check / pressure-convergence:behavior
rigid-motion:check / rigid-motion:behavior
rigid-motion-diagnostic:check / rigid-motion-diagnostic:behavior
geometric-faces
aperture calibration et oracle
solid / cache / collision validation
browser baseline
emitter / domain / multi-emitter / scene
```

## Solide rigide mobile sélectionné

```bash
npm run rigid-motion:check
npm run rigid-motion:behavior
```

Les contrôles vérifient :

1. la compatibilité d'une échelle uniforme constante et le rejet d'une échelle non uniforme ;
2. le warp inverse de translation et de rotation ;
3. la transformation des normales ;
4. l'équivalence de signe des quaternions ;
5. le calcul et le plafonnement des vitesses linéaire et angulaire ;
6. la vitesse de paroi `v + omega × r` ;
7. la projection relative free-slip et no-slip ;
8. la présence des uniforms et helpers TSL ;
9. l'usage de la vitesse de paroi dans divergence et projection ;
10. l'absence de `mapAsync`, `copyTextureToBuffer` et `getMappedRange` dans la boucle par frame ;
11. la sérialisation des contrôles React et le rapport runtime `schemaVersion: 25`.

Le mode reste expérimental et désactivé par défaut.

### Garde des diagnostics statiques

Les opérations suivantes refusent maintenant `collisionMotionMode = selected-rigid` :

```text
mesure de frontière
validation collision
étude des petites cellules
diagnostic RHS GPU
convergence de pression
référence géométrique des apertures
```

Le contrôle `rigid-motion:check` vérifie les six gardes. Il vérifie aussi que la baseline navigateur et la calibration des apertures imposent temporairement `collisionMotionMode = static`, puis laissent le mécanisme de restauration de scène rétablir les réglages de l'utilisateur.

## Diagnostic de convergence de pression

```bash
npm run pressure-convergence:check
npm run pressure-convergence:behavior
```

Les contrats et tests vérifient :

1. la normalisation, le tri et la déduplication des budgets d’itérations ;
2. le sweep par défaut `2 / 4 / 6 / 8 / 12 / 16` ;
3. l’utilisation d’un seul RHS et d’un seul champ de divergence ;
4. la restauration du même warm start `pressureA` avant chaque point ;
5. la restauration finale de l’état de pression ;
6. le décodage des snapshots `RGBA16F` avec padding de lignes ;
7. le calcul des résidus `L1`, `L2` et `L∞` sur toutes les cellules fluides ;
8. les mêmes résidus restreints aux petites cellules ;
9. le retrait d’une jauge de pression pondérée par la fraction fluide ;
10. la variation de pression entre deux budgets successifs ;
11. le plancher de résidu mesuré ;
12. les hausses non monotones ;
13. le premier retour décroissant ;
14. la recommandation `lowest-iteration-within-residual-floor-tolerance-v1` ;
15. l’intégration moteur, React, panneau, API navigateur et rapport runtime ;
16. l’absence de readback GPU par frame.

Le rapport autonome utilise :

```text
schemaVersion: 1
```

La recommandation choisit le plus petit budget restant à proximité du meilleur résidu mesuré. Elle est spécifique à l’état capturé et ne constitue ni une preuve de convergence asymptotique, ni une calibration universelle du solveur.

Voir [`PRESSURE_CONVERGENCE_DIAGNOSTICS.md`](PRESSURE_CONVERGENCE_DIAGNOSTICS.md).

## Redistribution GPU du RHS

```bash
npm run small-cell-gpu:check
npm run small-cell-gpu:behavior
```

Les contrats statiques vérifient :

- les uniforms d’activation, de force et d’ouverture minimale ;
- les passes `volume/divergence-raw` et `volume/divergence-finalize` ;
- l’utilisation temporaire de `pressureB` ;
- le dispatch supplémentaire ;
- les contrôles React ;
- la sérialisation de scène ;
- les métriques et le rapport runtime.

Le miroir CPU vérifie la conservation de la somme discrète du RHS pré-normalisé, la parité scatter/gather, les champs à somme signée proche de zéro, les petites cellules isolées et l’absence de valeurs non finies.

Le clamp reste le mode par défaut. `redistribute-rhs` reste expérimental et opt-in.

## Diagnostic runtime clamp / redistribution

```bash
npm run runtime-aperture:behavior
npm run small-cell-gpu-diagnostic:check
npm run small-cell-gpu-diagnostic:behavior
```

Le diagnostic `dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1` vérifie statiquement et sur fixtures CPU :

- cinq readbacks explicitement déclenchés ;
- le même état `velocityB` pré-projection pour les deux chemins ;
- la sauvegarde GPU → GPU et la restauration de `pressureA` ;
- la destruction du scratch dans un `finally` ;
- la conservation globale du RHS extensif ;
- l’écart avec le miroir CPU `threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1` ;
- les résidus de pression globaux et petites cellules ;
- l’absence de `mapAsync()` dans la boucle par frame.

Son rapport autonome conserve `schemaVersion: 1`.

## Oracle CPU à voisinages recouvrants

```bash
npm run small-cell:check
npm run small-cell:behavior
npm run small-cell:benchmark
```

Il vérifie :

- `open-face-priority-overlapping-neighborhood-v1` ;
- `equal-ownership-weighted-state-redistribution-v1` ;
- conservation pondérée ;
- état constant ;
- bornes convexes ;
- cellules non résolues ;
- Worker, fallback et annulation.

**Le solveur GPU expérimental reste distinct de cet oracle.**

## Géométrie et cut-cells

Les contrôles hérités restent exécutés :

```bash
npm run polygon-boolean:behavior
npm run cutcell-packed:behavior
npm run polygon-boolean-cutcell:check
npm run cutcell:check
npm run cutcell:behavior
npm run geometric-faces:check
npm run geometric-faces:behavior
```

Ils couvrent notamment :

- union booléenne coplanaire 2D ;
- faces partagées X/Y/Z ;
- fractions de cellule par théorème de la divergence ;
- correction de winding ;
- cavités orientées ;
- packing `RGBA8` runtime ;
- fallback cut-cell → SDF ;
- comparaison à la référence polygonale indépendante.

## Contrats de rapports

Les formats actifs sont :

```text
rapport runtime général                schemaVersion: 25
rapport géométrique autonome           schemaVersion: 2
rapport diagnostic RHS GPU             schemaVersion: 1
rapport convergence de pression        schemaVersion: 1
API navigateur                         apiVersion: 10
```

Le rapport runtime expose notamment :

```text
pressureConvergenceDiagnostic
smallCellGpuRhsDiagnostic
collision.faceApertures.smallCellStabilization
collision.solverIntegration.experimentalPressureRhsRedistribution
smallCellGpuPressureRhsRedistributionAvailable = true
smallCellGpuPressureRhsRedistributionIsExperimental = true
perFrameGpuReadback = false
```

## Contrôles TypeScript et scripts

Les modules purs sont exécutés par Node 22 avec type stripping. Les sources TypeScript/TSX sont soumises à la transpilation syntaxique interne.

Les typechecks ciblés couvrent notamment :

```text
pressureConvergenceDiagnostics.ts
smallCellGpuRhsRedistribution.ts
runtimeApertureSampling.ts
smallCellGpuRhsDiagnostics.ts
smallCellStateRedistribution.ts
apertureCalibration.ts
solidVoxelizer.ts
geometricFaceFractions.ts
geometricCutCellFractions.ts
```

Le typecheck officiel reste à exécuter avec les dépendances installées. Dans l’environnement de génération, il s’arrête avant l’analyse applicative complète :

```text
TS2688 Cannot find type definition file for '@webgpu/types'
TS2688 Cannot find type definition file for 'vite/client'
```

## Contrôles structurels exécutés

```text
63 scripts .mjs actifs
→ node --check réussi

65 sources TypeScript/TSX non déclaratives, `vite.config.ts` inclus
→ transpilation syntaxique réussie avec TypeScript 5.8.3

diagnostic de paroi mobile, client et Worker
→ typecheck strict ciblé réussi avec moduleResolution Bundler

graphe interne complet avec stubs externes temporaires
→ contrôle sémantique réussi

41 documents actifs et 84 liens locaux
→ contrats documentaires réussis
```

## Documentation et intégrité

```bash
npm run package:check
npm run docs:check
npm run notices:check
npm run upstream:check
npm run integrity:write
npm run integrity:check
```

Les contrôles imposent la cohérence entre :

- la version `0.6.6-alpha.3` ;
- le rapport runtime `schemaVersion: 25` ;
- l’API navigateur `apiVersion: 10` ;
- le rapport géométrique `schemaVersion: 2` ;
- les deux rapports de pression `schemaVersion: 1` ;
- la gate `0.6.6-browser-scripted-rigid-motion-campaign-validation` ;
- la provenance Three.js ;
- les liens locaux ;
- le manifeste SHA-256.

## Validation navigateur non réalisée

Ne sont pas présentés comme validés :

- `npm install`, `package-lock.json` ou `npm ci` ;
- typecheck complet avec les paquets réels ;
- build Vite ;
- compilation TSL par Three.js ;
- génération WGSL des passes de divergence et de pression ;
- readbacks réels du sweep Jacobi ;
- trois readbacks velocity/dye/divergence du diagnostic relatif à la paroi mobile ;
- restauration de `pressureA` sur GPU réel ;
- convergence effective du Jacobi ;
- diagnostic clamp/redistribution réel ;
- coût compute GPU ;
- captures Chrome/Edge ;
- stabilité sur dix minutes ;
- compilation Slang du backend Planar2D.

## Procédure de gate navigateur

```bash
npm install
npm run validate:project
npm run typecheck
npm run build
npm run dev
```

Pour chaque profil et fixture :

1. choisir un mode d’aperture ;
2. vider les champs et laisser la scène atteindre un état reproductible ;
3. lancer **Balayer Jacobi** et exporter le rapport de convergence `schemaVersion: 1` ;
4. contrôler les points `2 / 4 / 6 / 8 / 12 / 16`, le plancher de résidu et la recommandation ;
5. vérifier que la pression du runtime est restaurée après le sweep ;
6. exécuter la même scène avec `clamp`, puis avec `redistribute-rhs` ;
7. lancer **Valider le RHS GPU** et exporter son rapport `schemaVersion: 1` ;
8. mesurer conservation, miroir CPU, résidus globaux et petites cellules ;
9. mesurer pénétration, flux, fumée interne et divergence ;
10. exporter le rapport runtime `schemaVersion: 25` ;
11. exécuter dix puis cinquante reconstructions ;
12. terminer par un soak de dix minutes ;
13. activer la source collision `selected-emitter` et le mouvement `selected-rigid` ;
14. déplacer et faire tourner le solide à vitesse lente puis rapide ;
15. comparer free-slip/no-slip et couplage 0 / 0,5 / 1 ;
16. lancer **Mesurer flux relatif** et exporter le rapport de paroi mobile `schemaVersion: 1` ;
17. comparer flux absolu, flux relatif, pénétration relative, fumée interne et divergence d’interface ;
18. vérifier que la vitesse relative normale reste bornée et que le champ ne rebuild pas à chaque frame ;
19. modifier l’échelle et vérifier la reconstruction obligatoire ;
20. répéter sur cube, théière et GLB fermé, puis effectuer un soak de dix minutes.

La gate active est :

```text
0.6.6-browser-scripted-rigid-motion-campaign-validation
```

Voir [`PRESSURE_CONVERGENCE_DIAGNOSTICS.md`](PRESSURE_CONVERGENCE_DIAGNOSTICS.md), [`SMALL_CELL_GPU_RHS_REDISTRIBUTION.md`](SMALL_CELL_GPU_RHS_REDISTRIBUTION.md), [`SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md`](SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md), [`SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md`](SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md) et [`ROADMAP_ACTIVE.md`](ROADMAP_ACTIVE.md).

## Contrôles TypeScript complémentaires de `0.6.6-alpha.3`

- transpilation syntaxique de toutes les sources TS/TSX actives ;
- typecheck strict ciblé de `rigidMotionBoundaryDiagnostics.ts`, `RigidMotionDiagnosticsClient.ts` et du Worker ;
- contrôle sémantique interne complet avec déclarations externes temporaires ;
- correction de `metrics.simulationTime` vers `metrics.simulatedSeconds`, de l’annotation du sweep Jacobi et du contexte littéral `clamp`.

## Contrôles TypeScript complémentaires de `0.6.6-alpha.3`

Après les contrôles de projet :

- les 67 sources TypeScript/TSX non déclaratives, `vite.config.ts` compris, ont été parsées et transpiliées syntaxiquement avec TypeScript 5.8.3 ;
- les modules purs de trajectoire, de diagnostic et de campagne ont passé un typecheck strict ciblé avec `noUnusedLocals` et `noUnusedParameters` ;
- un contrôle sémantique interne complet avec déclarations externes temporaires a réussi, y compris React, l'interface et le rapport ;
- trois dettes `noUnused` ont été corrigées : deux paramètres de filtre dans la campagne, un helper cut-cell et un import voxelizer inutilisés.

Le typecheck officiel reste bloqué avant l'analyse applicative par l'absence de `@webgpu/types` et `vite/client`.
