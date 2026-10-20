# START HERE — Flame Lab 0.7.0-alpha.1

Ce dépôt est la source de développement active. Les anciens handoffs placés dans `archive/` sont historiques et non normatifs.

La priorité produit est la refonte **Flame Core v2**. Commencer par le
[README courant](README.md) pour lancer le banc ou le studio avec Portly,
puis par l'[index documentaire unique](docs/README.md).

Au 20 octobre, le **studio `/` est l’entrée par défaut** ; `core.html` est le
banc de mesure, `next.html` redirige les anciens liens de partage vers le studio
(query/hash conservés) et `legacy.html` le labo gelé. Les liens profonds
`flame-lab://app/index.html#flame-core-v1=…` ouvrent un document partagé dans
l’app Electron ; [C24](docs/refonte/journal/C24.md) les vérifie en natif en
développement. LaunchServices macOS et l’app empaquetée signée restent non qualifiés.

Lire ensuite les [qualifications du bilan §7](docs/refonte/BILAN_ET_REFONTE_2026_10_17.md#7-qualification-du-19-octobre-vague-6-et-c25)
et l’[index C1–C28 / R1–R8](docs/README.md#journaux-des-lots). Les critères de
sortie sont qualifiés sur le Mac M4 partagé sous Chrome (C21–C27) ; Bois n’a
pas été rejugé par l’utilisateur après C27. [C28](docs/refonte/journal/C28.md)
qualifie démarrage, rendu et fluidité sur Edge et WebKit Playwright, avec
des réserves sur le délai de Bois. Firefox, Safari réel, autres matériels et
mobile réel restent à qualifier.
Version active **0.7.0-alpha.1** depuis le 19 octobre 2026, après accord
utilisateur ([C26](docs/refonte/journal/C26.md)).
La [PR #1](https://github.com/JLG-WOCFR-DEV/Flame-Lab/pull/1) est **fusionnée**
depuis le 18 octobre ([C19](docs/refonte/journal/C19.md)).
La [PR #2](https://github.com/JLG-WOCFR-DEV/Flame-Lab/pull/2) est **ouverte**,
état vérifié le 20 octobre avec `gh pr view 2` ([C29](docs/refonte/journal/C29.md)).

La suite conserve le guide du jalon **legacy** : ses procédures, schémas et
gates ne qualifient pas le nouveau cœur.

## Références du jalon legacy

1. [`README.md`](README.md)
2. [`project-status.json`](project-status.json)
3. [`docs/MILESTONE_0_6_ALPHA.md`](docs/MILESTONE_0_6_ALPHA.md)
4. [`docs/RIGID_MOTION_VALIDATION_CAMPAIGN.md`](docs/RIGID_MOTION_VALIDATION_CAMPAIGN.md)
5. [`docs/RIGID_MOVING_SOLIDS.md`](docs/RIGID_MOVING_SOLIDS.md)
6. [`docs/RIGID_MOVING_WALL_DIAGNOSTICS.md`](docs/RIGID_MOVING_WALL_DIAGNOSTICS.md)
7. [`docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md`](docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md)
8. [`docs/SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md`](docs/SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md)
9. [`docs/SMALL_CELL_GPU_RHS_REDISTRIBUTION.md`](docs/SMALL_CELL_GPU_RHS_REDISTRIBUTION.md)
10. [`docs/SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md`](docs/SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md)
11. [`docs/GEOMETRIC_CELL_VOLUME_FRACTIONS.md`](docs/GEOMETRIC_CELL_VOLUME_FRACTIONS.md)
12. [`docs/POLYGON_BOOLEAN_COPLANAR_UNION.md`](docs/POLYGON_BOOLEAN_COPLANAR_UNION.md)
13. [`docs/PACKED_CUTCELL_CONSISTENCY.md`](docs/PACKED_CUTCELL_CONSISTENCY.md)
14. [`docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md`](docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md)
15. [`docs/FACE_APERTURE_PRESSURE_PROJECTION.md`](docs/FACE_APERTURE_PRESSURE_PROJECTION.md)
16. [`docs/SOLID_VOXELIZATION_AND_COLLISIONS.md`](docs/SOLID_VOXELIZATION_AND_COLLISIONS.md)
17. [`docs/VALIDATION_0_6_ALPHA.md`](docs/VALIDATION_0_6_ALPHA.md)
18. [`docs/ROADMAP_ACTIVE.md`](docs/ROADMAP_ACTIVE.md)

## Installation et contrôles du legacy

```bash
npm install
npm run validate:project
npm run typecheck
npm run build
```

Pour le serveur de développement, suivre le lancement Portly du [README](README.md).

Sans dépendances npm installées :

```bash
npm run validate:static
npm run package:check
npm run docs:check
npm run notices:check
npm run upstream:check
```

## Invariants du jalon

- un seul `GPUDevice` par backend actif ;
- aucun champ volumique dans le state React ;
- aucune lecture volumique GPU par frame ;
- les readbacks de diagnostic sont explicitement déclenchés ;
- les trois champs collision `RGBA8` sont publiés ou invalidés ensemble ;
- le mode rigide sélectionné utilise un champ voxelisé de référence, une SDF warpée et une vitesse de paroi `v + omega × r` ;
- le mode mobile accepte un seul émetteur sélectionné, translation/rotation et échelle uniforme constante ;
- le diagnostic mobile compare explicitement `u · n` et `(u - u_wall) · n` depuis une SDF de référence warpée ;
- la campagne scriptée utilise `smooth-out-and-back-rigid-trajectory-v1` et `scripted-relative-wall-trajectory-campaign-v1` en temps simulé ;
- les mesures de campagne restent des readbacks ponctuels et la scène/champs sont restaurés après l’opération ;
- le diagnostic de paroi mobile effectue trois readbacks `RGBA16F` ponctuels, jamais par frame ;
- méthode de diagnostic : `warped-reference-sdf-relative-moving-wall-flux-v1` ;
- les apertures mobiles proviennent de `warped-sdf-face-fraction-v1`, pas d’une rotation des canaux +X/+Y/+Z packés ;
- une face interne possède une seule valeur quantifiée partagée ;
- le mode demandé et le mode actif d’aperture restent distincts ;
- `geometric-contour` et `geometric-cutcell` utilisent un fallback automatique vers `sdf` lorsqu’une géométrie n’est pas fiable ;
- le packing `RGBA8` est contrôlé par le même packer que le runtime ;
- le clamp de fraction fluide minimale reste la stabilisation par défaut ;
- la redistribution GPU du RHS est opt-in et ne redistribue ni scalaires ni quantité de mouvement ;
- le diagnostic RHS GPU compare clamp et redistribution sur la même vitesse pré-projection ;
- le diagnostic de convergence utilise le même RHS et le même warm start pour tous les nombres d’itérations ;
- `pressureA` est restaurée après les deux diagnostics ;
- la référence Weighted State Redistribution reste un oracle CPU distinct du gather GPU à un anneau ;
- Planar2D reste disponible et sa chaîne Slang/WGSL reste indépendante ;
- l’arrêt d’émission n’est pas une extinction physique.

## Validation manuelle Volume3D

Avant les campagnes longues :

1. sélectionner un émetteur fermé ;
2. activer `selected-emitter` et le mouvement rigide ;
3. lancer la campagne scriptée `combined` ;
4. vérifier le rapport `scripted-relative-wall-trajectory-campaign-v1` et la restauration ;
5. archiver JSON et PNG.


1. démarrer en profil Balanced ;
2. charger le cube fermé ;
3. activer les collisions ;
4. comparer `sdf`, `geometric-supersampled`, `geometric-contour` et `geometric-cutcell` ;
5. charger le plan ouvert et vérifier le fallback automatique vers `sdf` ;
6. inspecter Occupation, Surface, Intérieur, Distance, Normale, Ouverture des faces et Fraction fluide de cellule ;
7. lancer **Comparer actif / référence géométrique** et archiver son rapport `schemaVersion: 2` ;
8. lancer **Étudier les petites cellules** ;
9. lancer **Valider le RHS GPU** et archiver son rapport `schemaVersion: 1` ;
10. lancer **Balayer Jacobi** ;
11. vérifier que les points utilisent 2, 4, 6, 8, 12 et 16 itérations sur le même état ;
12. archiver le rapport de convergence `schemaVersion: 1` ;
13. activer « Rigide sélectionné », déplacer le solide et lancer **Mesurer flux relatif** ;
14. archiver le rapport de paroi mobile `schemaVersion: 1` ;
13. comparer la recommandation au réglage `Itérations pression` ;
14. exporter le rapport runtime `schemaVersion: 25` ;
15. lancer validation ×10 puis stress ×50 ;
16. répéter en profils Safe, Balanced et Reference ;
17. terminer par un soak de dix minutes ;
18. activer **Rigide sélectionné · warp expérimental** avec la source collision limitée à l’émetteur sélectionné ;
19. déplacer puis faire tourner le cube ou la théière ;
20. vérifier les vitesses de paroi, le free-slip/no-slip relatif et l’absence de rebuild continu ;
21. modifier l’échelle et vérifier la désactivation immédiate suivie d’une nouvelle voxelisation.

## API navigateur

```js
await window.__FLAME_LAB_TEST_API__.waitUntilReady();

console.log(window.__FLAME_LAB_TEST_API__.apiVersion); // 7

const convergence = await window.__FLAME_LAB_TEST_API__
  .runPressureConvergenceDiagnostic([2, 4, 6, 8, 12, 16]);
console.log(convergence.recommendedIterations);
console.log(convergence.residualFloor);

const rhs = await window.__FLAME_LAB_TEST_API__
  .runSmallCellGpuRhsDiagnostic();
console.log(rhs.redistributed.gpuRelativeConservationError);

const reference = await window.__FLAME_LAB_TEST_API__
  .runGeometricApertureReference();
console.log(reference.activeSolverComparison);
```

## Commandes spécialisées

```bash
npm run rigid-motion:check
npm run rigid-motion:behavior
npm run pressure-convergence:check
npm run pressure-convergence:behavior
npm run small-cell-gpu-diagnostic:check
npm run small-cell-gpu-diagnostic:behavior
npm run runtime-aperture:behavior
npm run small-cell-gpu:check
npm run small-cell-gpu:behavior
npm run small-cell:check
npm run small-cell:behavior
npm run polygon-boolean:behavior
npm run cutcell-packed:behavior
npm run cutcell:check
npm run cutcell:behavior
npm run geometric-faces:check
npm run geometric-faces:behavior
npm run aperture-calibration:behavior
npm run aperture-oracle:behavior
npm run solid:behavior
npm run collision-validation:behavior
npm run browser-baseline:behavior
npm run integrity:check
```

## Schémas actifs

```text
rapport runtime général                schemaVersion: 25
rapport géométrique autonome           schemaVersion: 2
rapport diagnostic RHS GPU             schemaVersion: 1
rapport convergence de pression        schemaVersion: 1
API navigateur                         apiVersion: 10
```

## Non validé dans ce paquet

- installation npm et lockfile ;
- typecheck avec les véritables dépendances ;
- build Vite ;
- compilation TSL dans le navigateur ;
- exécution réelle du warp rigide et de la vitesse de paroi ;
- pénétration relative, free-slip/no-slip et coût GPU du mode mobile ;
- exécution réelle du sweep Jacobi ;
- coûts GPU des différents nombres d’itérations ;
- stabilité Windows 11/Chrome/Edge/NVIDIA ;
- compilation réelle de Slang pour Planar2D.

Prochaine gate : `0.6.6-browser-scripted-rigid-motion-campaign-validation`.

## Campagne rigide active

```bash
npm run rigid-motion-trajectory:behavior
npm run rigid-motion-campaign:check
npm run rigid-motion-campaign:behavior
```

Méthodes : `smooth-out-and-back-rigid-trajectory-v1` et `scripted-relative-wall-trajectory-campaign-v1`.

Gate : `0.6.6-browser-scripted-rigid-motion-campaign-validation`.
