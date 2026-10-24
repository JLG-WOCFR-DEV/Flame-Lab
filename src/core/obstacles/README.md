# Obstacles statiques depuis des meshes — C5

```ts
import { buildObstacleMask } from './index.ts';
const mask = await buildObstacleMask(grid, [0, 0, 0], meshes, controller.signal);
solver.setSolidMask(mask);
```

`meshes` est une liste explicite de `THREE.Mesh` statiques, par exemple extraite
par `gltf.scene.traverse`. Positions locales, indices, `drawRange` et matrices
mondiales sont copiés ; les buffers du modèle restent utilisables. Les parents,
rotations, échelles statiques non uniformes et miroirs sont pris en compte.
Les instances, skins, morphs actifs, triangles incomplets et données non finies
sont refusés. La visibilité et les matériaux ne filtrent pas la collision.
La géométrie doit rester stable pendant sa copie coopérative.

Le masque R8 contient 0 ou 255, avec `x + nx * (y + ny * z)` ; le centre de cellule
est `floorCenter + [-worldSize.x/2, 0, -worldSize.z/2] + (cell + 0.5) * cellSize`.
Aucun renderer, device ou readback n'est créé. Aucun raccord à la boucle de frame.

La copie bornée des positions cède régulièrement le thread principal. Le Worker
effectue les transformations, le contrôle des arêtes et la voxelisation :

- surface fermée à arêtes appariées et orientées : remplissage par scanlines aux
  centres des cellules, winding non nul ; les obstacles coupés par le domaine
  sont remplis et les meshes séparés sont réunis par OR ;
- surface ouverte, non manifold ou mal orientée : coque conservative par SAT,
  adaptée du [voxeliseur historique](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/src/volume/solidVoxelizer.ts), sans son SDF ni
  ses apertures. Cette coque peut épaissir les détails fins ;
- arêtes soudées à 1e-6 cellule pour les coutures de géométrie ; triangles
  dégénérés ignorés. Le contrôle des arêtes ne prouve pas l'absence
  d'auto-intersections. Les composantes fermées superposées d'un même mesh
  doivent partager une orientation extérieure cohérente ; séparer les meshes
  en cas de conventions de winding différentes.

Limites cumulées par construction : 1 024 meshes, 250 000 triangles, 8 388 608
voxels (512 par axe), 80 millions de tests candidats, 2 millions d'intersections
de scanlines et 80 millions d'écritures de voxels. Dépassement = rejet explicite,
jamais masque tronqué. Les limites sont exportées via `OBSTACLE_LIMITS`.

L'annulation termine le Worker, y compris en plein calcul. Succès, erreur et
échec de transfert le terminent également. Sans Worker, l'API rejette. Le résultat
est un tableau neuf ; l'API ne modifie jamais le solveur. Le propriétaire doit
annuler la construction précédente, désactiver son ancien masque et vérifier
l'identité de grille/scène avant d'appliquer une réponse. Reconstruire seulement
après changement structurel ou de pose statique. Aucune paroi mobile.

## Intégration et historique

Le studio construit les obstacles via `src/app/scenes/session.ts`.
L’exemple console C5 et ses ressources retirées du produit sont consultables
au [tag legacy-final](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/src/core/obstacles/README.md).
Le [relevé des lots sans journal](../../../docs/refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md)
situe les preuves historiques de C5. Les tests CPU comparent un cube et une sphère
aux volumes analytiques en M (erreur < 15 %), ainsi qu’aux centres de cellules
attendus. Ils ne qualifient ni la pénétration GPU, ni une conservation, ni les
performances de simulation.
