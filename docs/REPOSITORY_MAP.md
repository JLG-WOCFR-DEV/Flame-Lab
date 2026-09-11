# Carte du dépôt

Version active : `0.6.6-alpha.3`.

```text
src/
├── App.tsx                              orchestration React, commandes et opérations exclusives
├── types.ts                            contrats partagés, scène, snapshots et rapports
├── version.ts                          version active
├── components/
│   ├── VolumeFireViewport.tsx          lifecycle Volume3D et handle impératif
│   ├── VolumeControlPanel.tsx          shell du panneau Volume3D (aplatit les props)
│   ├── volume-panel/volumePanelProps.ts  état + actions scène/diagnostics/solides
│   ├── VolumeDialBridge.tsx            contrôleur DialKit Volume (mince)
│   ├── volumeDialConfig.ts             config / sync DialKit Volume (pur)
│   ├── ViewportToolbar.tsx             chrome viewport 2D/3D (mince)
│   ├── ViewportToolbarTools.tsx        boutons overlay (home / follow / capture)
│   ├── viewportToolbarModel.ts         raccourcis / seed / bookmarks (pur)
│   ├── useViewportCaptureExport.ts     still HQ + bake flipbook, action utilisateur
│   ├── ViewportCaptureWizard.tsx       wizard capture HQ : still ou flipbook atlas
│   ├── CommandPalette.tsx              ⌘K · dialog modal natif
│   ├── WorkbenchAppBar.tsx             barre app, transport, qualité, réalisme
│   ├── WorkbenchAppBarOverflow.tsx     menu débordement transport ≤900 px
│   └── FlameViewport.tsx               backend Planar2D
├── styles.css                          chrome app / viewport / workbench
├── styles/dialkit-host.css             overrides DialKit (hôte, pas vendor)
├── diagnostics/
│   ├── apertureCalibration.ts          sweep, échantillons et recommandation
│   ├── collisionBoundaryDiagnostics.ts métriques ponctuelles de frontière
│   ├── CollisionDiagnosticsClient.ts   Worker, fallback et annulation
│   ├── collisionDiagnostics.worker.ts  analyse hors thread principal
│   ├── RigidMotionDiagnosticsClient.ts Worker/fallback du diagnostic de paroi mobile
│   ├── rigidMotionDiagnostics.worker.ts analyse relative fluide/paroi hors thread principal
│   ├── lookSnapshot.ts                 empreintes look JSON (CPU)
│   ├── lookImageComparison.ts          protocole A/B image `frozen-look-image-pair-v1` (CPU)
│   ├── lookImagePixelCompare.ts        L1 RGBA8 des PNG A/B décodés, hors boucle
│   └── exportVolumeReport.ts           rapport runtime JSON `schemaVersion: 25`
├── gpu/
│   ├── createGpuRuntime.ts             adapter/device et feature gates
│   └── DisposableScope.ts              nettoyage asynchrone
├── scene/
│   ├── checksum.ts                     SHA-256 incrémental et Blob streaming
│   ├── sceneDocument.ts                document schema 1 et sanitization
│   ├── sceneHistory.ts                 undo/redo logique borné et coalescé
│   ├── scenePersistence.ts             bundle v2/v1, autosave et orchestration GC
│   └── SceneAssetStore.ts              mémoire, IndexedDB, analyse et purge contrôlée
└── volume/
    ├── VolumeFireEngine.ts             façade runtime (compute, rendu, boucle)
    ├── lookComparisonCapture.ts        transaction unique A/B frozen-look-image-pair-v1
    ├── stillImageExport.ts             compose still HQ (taille, cadrage, plaque noire)
    ├── engine/                         ops prototype : émetteurs, collisions, diagnostics, rendu, sous-pas
    ├── volumeEngineHelpers.ts          helpers purs (métriques, dispose, small-cell modes)
    ├── emptySpaceSkip.ts               seuils empty-space pilotés par hybrid budget
docs/
    ├── DIALKIT_HOST.md                 couches vendor / app / hôte DialKit
    ├── VOLUME_RENDER_LOOK_SOTA.md      état de l’art look flou/banding + presets
    ├── fieldMigration.ts               packing RGBA16F, nearest et remap conservatif
    ├── multiEmitter.ts                 budget et machine d’états pure
    ├── domain.ts                       presets, sanitization et fit
    ├── quality.ts                      profils, mémoire et capacités
    ├── solidVoxelizer.ts               SAT, morphologie, composantes, fill et SDF CPU
    ├── solidVoxelizer.worker.ts        Worker de voxelisation
    ├── SolidVoxelizerClient.ts         annulation, cache, transfert et fallback
    ├── SolidVoxelizationCache.ts       clé SHA-256 et cache LRU immuable
    ├── cutCellAperture.ts              reconstruction SDF de fraction/aperture
    ├── sharedFaceApertures.ts          packing/reprojection du champ partagé
    ├── runtimeApertureSampling.ts      miroir CPU du filtrage RGBA8 Three.js/WebGPU
    ├── apertureStabilization.ts        presets et seuils de sweep
    ├── aperturePressureOracle.ts       oracle CPU à coefficients variables
    ├── geometricContourFaceFractions.ts constructeur scanline 8× actif
    ├── geometricCutCellFractions.ts    faces booléennes et volumes par divergence
    ├── geometricFaceFractions.ts       référence polygonale indépendante
    ├── geometricFaceClipping.ts        clipping contours/rectangles de face
    ├── geometricFaceFractions.worker.ts référence géométrique hors thread UI
    ├── GeometricFaceFractionClient.ts  Worker, fallback et annulation
    ├── faceTriangleClipping.ts         primitives géométriques de base
    ├── polygonBooleanArea.ts           union 2D exacte par face
    ├── cutCellPackedConsistency.ts     packing RGBA8 et oracle borné de pression
    ├── smallCellStateRedistribution.ts oracle CPU à voisinages recouvrants
    ├── smallCellGpuRhsRedistribution.ts miroir CPU du gather RHS GPU à un anneau
    ├── smallCellGpuRhsDiagnostics.ts   conservation, parité CPU et résidus de pression
    ├── pressureConvergenceDiagnostics.ts sweep Jacobi, jauge, résidus et recommandation
    ├── rigidCollisionMotion.ts          warp rigide, vitesse de paroi et projection relative
    ├── rigidMotionBoundaryDiagnostics.ts flux absolu/relatif et mesures dans le solide warpé
    ├── SmallCellStudyClient.ts         Worker/fallback de l’oracle petites cellules
    ├── smallCellStudy.worker.ts        calcul de référence hors thread UI
    ├── LocalGltfAssetLoader.ts         import local sécurisé
    ├── SurfaceEmitterSampler.ts        inspection et sampling pondéré par aire
    └── BuiltinCollisionFixtures.ts     fixtures de baseline navigateur

public/fixtures/
└── surface-emitter-regression.gltf     fixture 2 / 126 triangles
public/effect-library/
└── *.webp + sidecar.json               stills scriptés Volume3D (fallback CSS)

scripts/
├── check-*.mjs                         contrats structurels, docs, licences et intégrité
├── test-*.mjs                          tests comportementaux purs et fixtures
├── benchmark-*.mjs                     benchmarks CPU/Node diagnostiques
├── test-runtime-aperture-sampling.mjs  miroir du filtrage RGBA8 coarse → fine
├── check-small-cell-gpu-rhs-diagnostics.mjs
│                                        contrat moteur/UI/report du diagnostic runtime
├── test-small-cell-gpu-rhs-diagnostics.mjs
│                                        conservation, parité CPU et résidus manufacturés
├── test-look-image-comparison.mjs      admission A/B image et sidecar frozen-look-image-pair-v1
├── test-look-comparison-capture.mjs    transaction unique A/B, hôte factice et restauration
├── test-look-image-comparison-ui.mjs   bouton, précondition, dialogue et révocation d’URL
├── test-transport-overflow.mjs         contrat menu compact transport ≤900 px
├── test-still-image-export.mjs         compose still HQ taille/cadrage/plaque noire
├── capture-effect-library-previews.mjs stills WebGPU bibliothèque d’effets (Electron)
├── compile-shaders.mjs                 compilation Slang → WGSL Planar2D
├── generate-emitter-fixture.mjs        génération déterministe de la fixture
└── generate-manifest.mjs               manifestes SHA-256 source et livrable

shaders/                                sources Slang Planar2D
src/shaders/generated/                  artefacts WGSL Planar2D
references/upstream/                    verrouillage Three.js r185
archive/                                handoffs et jalons historiques
```

## Documents normatifs du jalon

- [`MILESTONE_0_6_ALPHA.md`](MILESTONE_0_6_ALPHA.md)
- [`SHARED_FACE_APERTURE_FIELDS.md`](SHARED_FACE_APERTURE_FIELDS.md)
- [`GEOMETRIC_CONTOUR_SOLVER_APERTURES.md`](GEOMETRIC_CONTOUR_SOLVER_APERTURES.md)
- [`GEOMETRIC_CELL_VOLUME_FRACTIONS.md`](GEOMETRIC_CELL_VOLUME_FRACTIONS.md)
- [`POLYGON_BOOLEAN_COPLANAR_UNION.md`](POLYGON_BOOLEAN_COPLANAR_UNION.md)
- [`PACKED_CUTCELL_CONSISTENCY.md`](PACKED_CUTCELL_CONSISTENCY.md)
- [`SMALL_CELL_GPU_RHS_REDISTRIBUTION.md`](SMALL_CELL_GPU_RHS_REDISTRIBUTION.md)
- [`SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md`](SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md)
- [`PRESSURE_CONVERGENCE_DIAGNOSTICS.md`](PRESSURE_CONVERGENCE_DIAGNOSTICS.md)
- [`RIGID_MOVING_SOLIDS.md`](RIGID_MOVING_SOLIDS.md)
- [`RIGID_MOVING_WALL_DIAGNOSTICS.md`](RIGID_MOVING_WALL_DIAGNOSTICS.md)
- [`SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md`](SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md)
- [`GEOMETRIC_FACE_FRACTIONS_REFERENCE.md`](GEOMETRIC_FACE_FRACTIONS_REFERENCE.md)
- [`APERTURE_CALIBRATION_AND_CPU_ORACLE.md`](APERTURE_CALIBRATION_AND_CPU_ORACLE.md)
- [`FACE_APERTURE_PRESSURE_PROJECTION.md`](FACE_APERTURE_PRESSURE_PROJECTION.md)
- [`SOLID_VOXELIZATION_AND_COLLISIONS.md`](SOLID_VOXELIZATION_AND_COLLISIONS.md)
- [`COLLISION_RUNTIME_VALIDATION.md`](COLLISION_RUNTIME_VALIDATION.md)
- [`BROWSER_BASELINE_AUTOMATION.md`](BROWSER_BASELINE_AUTOMATION.md)
- [`VOLUME3D_RUNTIME.md`](VOLUME3D_RUNTIME.md)
- [`OBSERVABILITY.md`](OBSERVABILITY.md)
- [`ROADMAP_ACTIVE.md`](ROADMAP_ACTIVE.md)
- [`VALIDATION_0_6_ALPHA.md`](VALIDATION_0_6_ALPHA.md)

## Diagnostic runtime du RHS GPU

```text
src/volume/runtimeApertureSampling.ts
└── reproduit le filtrage linéaire/clamp-to-edge du champ collision RGBA8

src/volume/smallCellGpuRhsDiagnostics.ts
├── décode cinq snapshots 3D RGBA16F
├── reconstruit le RHS extensif
├── compare clamp et redistribution
├── compare le GPU au miroir CPU
└── calcule les résidus de pression

scripts/test-runtime-aperture-sampling.mjs
scripts/check-small-cell-gpu-rhs-diagnostics.mjs
scripts/test-small-cell-gpu-rhs-diagnostics.mjs
docs/SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md
```

## Diagnostic de convergence de pression

```text
src/volume/pressureConvergenceDiagnostics.ts
├── normalise les budgets Jacobi
├── retire la jauge additive de pression
├── calcule les résidus globaux et petites cellules
├── détecte les retours décroissants
└── produit la recommandation heuristique

scripts/check-pressure-convergence-diagnostics.mjs
scripts/test-pressure-convergence-diagnostics.mjs
docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md
```

## Mouvement rigide des collisions

```text
src/volume/rigidCollisionMotion.ts
├── poses rigides
├── vitesse angulaire
├── warp current→reference
├── normale reference→current
├── vitesse de paroi
└── projection relative

scripts/check-rigid-collision-motion.mjs
scripts/test-rigid-collision-motion.mjs
docs/RIGID_MOVING_SOLIDS.md
```

## Diagnostic relatif à la paroi mobile

```text
src/volume/rigidMotionBoundaryDiagnostics.ts
├── sampling de la SDF de référence warpée
├── flux absolu et relatif
├── fumée/température/vitesse dans le solide
└── normes de divergence

src/diagnostics/RigidMotionDiagnosticsClient.ts
src/diagnostics/rigidMotionDiagnostics.worker.ts
scripts/check-rigid-motion-diagnostics.mjs
scripts/test-rigid-motion-diagnostics.mjs
docs/RIGID_MOVING_WALL_DIAGNOSTICS.md
```

## Ajouts `0.6.6-alpha.3`

```text
src/volume/rigidMotionTrajectory.ts             trajectoires aller-retour déterministes
src/volume/rigidMotionValidationCampaign.ts    rapport et classification de campagne
scripts/test-rigid-motion-trajectory.mjs       tests des préréglages et vitesses
scripts/check-rigid-motion-campaign.mjs        contrats moteur/UI/API/readback
scripts/test-rigid-motion-campaign.mjs         tests de rapport et classification
docs/RIGID_MOTION_VALIDATION_CAMPAIGN.md       protocole normatif
```
