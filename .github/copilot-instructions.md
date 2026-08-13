# Flame Lab — instructions de développement actives

## Contexte

Le dépôt est en développement actif à `0.6.6-alpha.3`. Le jalon courant ajoute le diagnostic utilisateur `dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1`, qui rejoue `clamp` et la redistribution TSL expérimentale `open-face-weighted-pressure-rhs-gather-v1` sur la même vitesse pré-projection, lit cinq textures ponctuellement et restaure `pressureA`. La redistribution reste implémentée via `volume/divergence-raw` et `volume/divergence-finalize`. Le clamp de fraction fluide minimale reste le mode par défaut. L'oracle CPU de Weighted State Redistribution à voisinages recouvrants reste distinct et ne doit pas être présenté comme le même algorithme. Le champ géométrique alimente le solveur uniquement lorsqu'une géométrie fermée, orientée et manifold passe les contrôles de cohérence ; sinon il repasse explicitement à SDF. Les modes SDF, occupation 2× et `geometric-contour` restent disponibles. `Volume3D` et le backend `Planar2D`/Slang doivent être préservés. Les anciens plans de handoff sous `archive/handoff-v2/` sont historiques.

Avant de modifier le code, lire `README.md`, `project-status.json`, `docs/MILESTONE_0_6_ALPHA.md`, `docs/SHARED_FACE_APERTURE_FIELDS.md`, `docs/GEOMETRIC_CELL_VOLUME_FRACTIONS.md`, `docs/GEOMETRIC_CONTOUR_SOLVER_APERTURES.md`, `docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md`, `docs/SMALL_CELL_GPU_RHS_REDISTRIBUTION.md`, `docs/SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md`, `docs/SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md`, `docs/APERTURE_CALIBRATION_AND_CPU_ORACLE.md`, `docs/FACE_APERTURE_PRESSURE_PROJECTION.md`, `docs/FACE_TRIANGLE_CLIPPING_REFERENCE.md`, `docs/SOLID_VOXELIZATION_AND_COLLISIONS.md`, `docs/VOLUME3D_RUNTIME.md`, `docs/SCENE_SERIALIZATION_AND_PROFILE_MIGRATION.md`, `docs/SCENE_BUNDLE_FORMAT.md`, `docs/CONSERVATIVE_FIELD_MIGRATION.md` et `docs/ROADMAP_ACTIVE.md`.

## Architecture

- React gère l’interface, les documents sérialisés, les commandes et le lifecycle, jamais les textures ou champs GPU.
- `GpuRuntime` crée l’adapter et le device.
- Three.js et le solveur actif partagent exactement le même `GPUDevice`.
- `DisposableScope` protège les acquisitions tardives pendant React StrictMode.
- Planar2D utilise WebGPU natif et Slang/WGSL.
- Volume3D utilise Three.js TSL compute et `VolumeNodeMaterial` jusqu’à validation de parité.
- Les émetteurs partagent les buffers surfaciques, l’accumulateur voxel et la passe de résolution.
- Les opérations de scène utilisent un ID monotone ; un résultat asynchrone ancien ne doit jamais écraser une scène récente.
- Le document de scène reste schema 1. Le bundle `.flame-scene` courant est v2, avec lecture v1 conservée.
- Tout chunk v2 possède un SHA-256 vérifié avant mutation de `SceneAssetStore`.
- Ne pas introduire React Three Fiber ou un framework de docking sans décision d’architecture séparée.

## Solides et collisions

- `solidVoxelizer.ts` reste un module pur et testable hors navigateur ; le Worker n’est qu’un transport asynchrone.
- La grille collision dépend du profil et reste distincte de la grille fluide.
- Trois champs `RGBA8` sont publiés atomiquement : occupation/frontière/distance/fraction, normales/validité et apertures +X/+Y/+Z/fraction fluide.
- Le test triangle/voxel est conservatif et fondé sur SAT ; toute alternative doit conserver des cas de régression équivalents.
- Le mode `closed` repose sur un flood-fill extérieur ; le mode `shell` ne prétend pas fermer un mesh ouvert.
- La distance est euclidienne et anisotrope sur la frontière voxelisée. Ne pas la présenter comme distance analytique exacte aux triangles.
- La fraction alpha est une reconstruction heuristique sous-voxel, pas une cut-cell.
- Les backtraces peuvent être repoussées par la SDF ; toute évolution doit préserver un fallback quand la normale est invalide.
- `dirty`, `building` et `error` désactivent immédiatement l’usage du champ solide dans les kernels.
- Toute reconstruction est annulable et limitée par le nombre de voxels, de triangles et de tests candidats.
- L’extraction du triangle soup reste déterministe, coopérative et annulable ; ne pas supprimer le `AbortSignal` ni les yields sans benchmark.
- La fermeture morphologique et le filtre de composantes sont optionnels, bornés et doivent exposer leurs modifications.
- Le cache collision utilise SHA-256, un LRU de session et des copies immuables ; toute option affectant les champs doit participer à la clé.
- Le risque de fuite est heuristique et ne doit pas être présenté comme une validation de manifold.
- La source collision est explicite : `all`, `combustible` ou `selected-emitter`. Les invalidations doivent suivre le mode actif.
- Les modes `sdf`, `geometric-supersampled`, `geometric-contour` et `geometric-cutcell` utilisent le même Jacobi à coefficients variables.
- `geometric-cutcell` utilise `shared-face-boolean-union-divergence-volume-v2`, exige une géométrie fermée/orientée/manifold et doit retomber à SDF en cas d'incohérence axiale, clamp excessif ou erreur de volume global.
- `geometric-contour` utilise `plane-contour-even-odd-scanline-8x-v1` et doit retomber à SDF en présence de chaînes ouvertes, nœuds non-manifold, scanlines impaires ou triangles non finis.
- La référence `plane-contour-even-odd-boolean-union-shared-face-v2` est indépendante, déclenchée par l’utilisateur et compare le champ actif après quantification.
- Il existe des fractions volumiques géométriques cohérentes expérimentales, mais toujours pas de cut-cells conservatives de production, d'union booléenne générale, de vitesse de paroi mobile ou de couplage thermique solide/fluides.
- Les presets Précis/Équilibré/Robuste ne changent que `collisionMinimumFluidFraction`.
- Le clamp reste la stabilisation par défaut. Le mode `redistribute-rhs` est expérimental, opt-in et doit conserver son rollback immédiat vers `clamp`.
- `smallCellGpuRhsRedistribution.ts` est le miroir CPU du gather TSL à un anneau ; conserver la parité scatter/gather et la conservation normalisée par la norme L1.
- `smallCellGpuRhsDiagnostics.ts` compare les deux chemins runtime à partir de cinq readbacks ponctuels ; préserver la sauvegarde/restauration de pression, la protection générationnelle et l'absence de readback par frame.
- `runtimeApertureSampling.ts` doit rester conforme à l'échantillonnage linéaire/clamp-to-edge de Three.js/WebGPU.
- `smallCellStateRedistribution.ts` est un oracle CPU pur à voisinages recouvrants ; ne pas le confondre avec le gather GPU simplifié ni brancher sa sortie sans expérience séparée.
- Toute extension GPU doit préserver la somme globale du RHS pré-normalisé, documenter le coût en dispatches et rester explicitement distincte d'une Weighted State Redistribution complète.
- La référence à voisinages recouvrants doit rester conservative au sens de la somme pondérée, préserver un état constant et rester bornée par les extrema d’entrée.
- Le sweep des apertures est déclenché par l’utilisateur et ne doit jamais introduire un readback par frame.
- La recommandation du sweep est heuristique et doit rester identifiable comme telle.
- Ne pas remplacer la référence polygonale par le constructeur huit scanlines ni présenter leur accord comme une preuve de conservation locale.
- Toute évolution des conditions aux limites doit retester advection, divergence, Jacobi, projection, émission et diagnostics.

## GPU et migrations

- Interdiction de `mapAsync`, `readPixels`, `getImageData` ou `copyTextureToBuffer` applicatif par frame.
- Les snapshots velocity/dye sont autorisés uniquement sur action utilisateur documentée.
- Les timestamp queries Three.js restent basse fréquence et optionnelles.
- Ne pas créer de pipeline, texture ou gros objet temporaire par frame.
- Le reset Volume3D utilise les passes de clear, pas un nouveau device.
- Un changement de profil peut reconstruire le backend et restaurer la scène en `reset`, `stretch` ou `conservative`.
- `stretch` est un nearest-neighbour non conservatif ; ne pas le renommer ni lui attribuer une conservation de masse.
- `conservative` utilise une intégration finite-volume de la densité, une interpolation trilineaire bornée des autres canaux et une correction résiduelle de masse globale.
- Le mode conservatif ne garantit ni conservation locale, ni momentum, ni énergie, ni turbulence.
- Toute modification de `fieldMigration.ts` doit conserver les métriques avant/après et les tests de masse.
- Pause sur onglet masqué, sans rattrapage temporel.
- Toute ressource GPU a un propriétaire et un chemin `dispose()`.

## Scène, historique et assets

- L’historique est borné et coalescé ; il porte sur `VolumeSceneDocumentV1`, pas sur les gros champs GPU.
- Undo/redo restaure le document logique avec reset des champs.
- Une duplication conserve l’`assetId` et crée un ID/slot d’émetteur distinct.
- Un renommage trim le texte et conserve un fallback non vide.
- La garbage collection est en deux phases : analyse, puis confirmation.
- La confirmation réanalyse les références et ne supprime que `currentOrphans ∩ expectedOrphanIds`.
- Protéger au minimum la scène courante, l’autosave, les branches undo/redo et les références explicites.
- Ne jamais muter le store avant validation structurelle, décodage des champs et vérification de tous les checksums du bundle.

## Physique et terminologie

- Volume3D est un solveur VFX incompressible, pas une simulation thermochimique validée.
- Planar2D est incompressible à densité constante, pas low-Mach.
- Température/densité d’émetteur à zéro = arrêt d’émission.
- Réserver « extinction physique » à un modèle fuel/O₂/enthalpie/eau ou refroidissement explicite.
- Réserver « collision exacte » à une représentation et une validation plus fortes que l’interface voxelisée actuelle.
- Aucun claim de sécurité incendie ou réglementaire.

## Prochaine tranche

La priorité fonctionnelle est `0.6.6-browser-scripted-rigid-motion-campaign-validation` : lockfile, build reproductible, Windows 11 + Chrome/Edge + NVIDIA, translation/rotation du solide sélectionné, vitesse de paroi, free-slip/no-slip relatif, clamps, captures, stabilité et mesures CPU/GPU. Conserver les diagnostics de pression comme régression, sans intégrer simultanément plusieurs solides mobiles, déformations, chimie ou port Slang 3D.

## Validation

Toujours rapporter les commandes effectivement exécutées. Utiliser :

```bash
npm run validate:project
npm run typecheck
npm run build
npm run integrity:check
```

Le typecheck et le build ne sont valides que si les dépendances exactes ont été installées. Mettre à jour la documentation, la provenance et `THIRD_PARTY_NOTICES.md` pour tout code tiers adapté.

## Solide rigide sélectionné — 0.6.6-alpha.3

Le seul mouvement collision supporté est un émetteur sélectionné utilisant `reference-field-rigid-warp-moving-wall-v1`. Les apertures courantes proviennent de `warped-sdf-face-fraction-v1`; ne pas tourner directement les canaux directionnels du packing statique. La paroi suit `u_wall = v + omega × (x-c)` et la projection travaille en vitesse relative.

Ne pas ajouter de revoxelisation ou de readback par frame. Une échelle modifiée doit invalider la référence. Toute extension à plusieurs solides, skinning ou couplage dynamique doit rester dans une tranche séparée.

## Campagne rigide active `0.6.6-alpha.3`

La priorité actuelle est `0.6.6-browser-scripted-rigid-motion-campaign-validation`. Conserver `smooth-out-and-back-rigid-trajectory-v1`, `scripted-relative-wall-trajectory-campaign-v1`, le temps simulé, les readbacks ponctuels, la restauration transactionnelle et l'API navigateur v9. Ne pas ajouter de second solide mobile ni de chimie dans la même tranche.
