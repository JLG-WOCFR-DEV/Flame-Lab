# Validation du dépôt Flame Lab

Version : `0.6.6-alpha.3`.

## Validé dans l’environnement de génération

- `npm run validate:static` : réussi ;
- `npm run package:check` : réussi ;
- contrats Planar2D et Volume3D : réussis ;
- vingt artefacts WGSL et vingt contrats de bindings Planar2D : réussis ;
- voxelisation, SDF euclidienne, normales, fractions solides, apertures et cache LRU : tests purs réussis ;
- modes `sdf`, `geometric-supersampled`, `geometric-contour` et `geometric-cutcell` : contrats réussis ;
- fallback contour/cut-cell → SDF : tests réussis ;
- union booléenne coplanaire 2D et packing cut-cell `RGBA8` : tests réussis ;
- Jacobi à coefficients variables et oracle CPU : tests réussis ;
- oracle Weighted State Redistribution : conservation, état constant, bornes et cellules isolées testés ;
- redistribution GPU expérimentale du RHS : contrôles TSL et miroir CPU réussis ;
- diagnostic clamp/redistribution `dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1` : tests de rapport réussis ;
- diagnostic de convergence `same-rhs-same-warm-start-jacobi-iteration-sweep-v1` : tests de normalisation, résidus, plancher et recommandation réussis ;
- recommandation `lowest-iteration-within-residual-floor-tolerance-v1` : déterministe sur le cas manufacturé ;
- restauration de `pressureA`, absence de readback par frame et guards de génération : contrôlés statiquement ;
- diagnostic de paroi mobile `warped-reference-sdf-relative-moving-wall-flux-v1` : flux absolu/relatif, fumée solide, divergence, Worker et fallback testés ;
- import GLB/GLTF, émission surfacique, huit émetteurs, timeline, scène, bundles v2/v1, checksums et migrations : tests réussis ;
- rapport runtime `schemaVersion: 25` : contrôlé statiquement ;
- rapport géométrique `schemaVersion: 2` : contrôlé statiquement ;
- rapport diagnostic RHS GPU `schemaVersion: 1` : contrôlé statiquement ;
- rapport convergence pression `schemaVersion: 1` : contrôlé statiquement ;
- API navigateur `apiVersion: 10` : contrôlée statiquement ;
- contrôle sémantique interne complet avec stubs externes temporaires : réussi ;
- typecheck strict ciblé du diagnostic, de son client et de son Worker : réussi avec TypeScript 5.8.3 ;
- documentation, notices, provenance et liens locaux : à revalider après génération du manifeste final ;
- archive finale : à générer après les contrôles documentaires et le manifeste.

## Commandes nouvelles

```bash
npm run rigid-motion-diagnostic:check
npm run rigid-motion-diagnostic:behavior
```

Elles couvrent :

```text
fluide immobile avec paroi mobile
fluide suivant la paroi
couplage à 50 %
flux absolu contre flux relatif
vitesse relative dans le solide
Worker et fallback
absence de readback par frame
```

Les diagnostics de convergence restent disponibles avec :

```bash
npm run pressure-convergence:check
npm run pressure-convergence:behavior
```

Elles couvrent :

```text
même RHS
même divergence
même warm start
itérations paires triées et dédupliquées
résidus globaux et petites cellules
jauge de pression
plancher L2 / L∞
recommandation déterministe
avertissements
absence de readback par frame
```

## Validation encore requise

L’environnement de génération ne disposait pas d’un accès npm fonctionnel. Ne sont donc pas revendiqués comme validés :

- `package-lock.json` ;
- `npm ci` ;
- typecheck avec les véritables types React, Three.js, Vite et WebGPU ;
- build Vite ;
- compilation TSL vers WGSL ;
- bundling réel des Workers ;
- création et lecture des textures WebGPU dans Chrome/Edge ;
- exécution réelle du sweep 2/4/6/8/12/16 ;
- coût compute GPU par nombre d’itérations ;
- stabilité de dix minutes ;
- Windows 11 avec Chrome/Edge et NVIDIA ;
- compilation Slang réelle du backend Planar2D.

## Gate suivante

```text
0.6.6-browser-scripted-rigid-motion-campaign-validation
```

La gate doit archiver des rapports JSON et captures PNG pour Safe, Balanced et Reference, avec translation/rotation, free-slip/no-slip relatif, couplage 0/0,5/1, cube/théière/GLB et un soak de dix minutes. Les diagnostics d’aperture et de pression restent des régressions complémentaires.

## Solide rigide sélectionné

```bash
npm run rigid-motion:check
npm run rigid-motion:behavior
```

Les contrats et tests purs de `reference-field-rigid-warp-moving-wall-v1` et `warped-sdf-face-fraction-v1` sont validés. Le diagnostic `warped-reference-sdf-relative-moving-wall-flux-v1` est également validé au niveau pur/structurel, sans exécution GPU réelle. L'exécution WebGPU, la pénétration relative, le coût GPU et la stabilité restent non validés.

Les diagnostics historiques utilisant la pose collision statique refusent le mode mobile. Les campagnes de baseline et de calibration imposent temporairement `collisionMotionMode = static`, puis restaurent la scène.

## Campagne rigide `0.6.6-alpha.3`

Les contrats `rigid-motion-trajectory:behavior`, `rigid-motion-campaign:check` et `rigid-motion-campaign:behavior` couvrent les cinq préréglages, le temps simulé, les mesures répétées, la restauration, le rapport autonome schema 1, le rapport runtime schema 25 et l'API navigateur v9. La gate active est `0.6.6-browser-scripted-rigid-motion-campaign-validation`.
