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
  adaptée du voxeliseur interne `src/volume/solidVoxelizer.ts`, sans son SDF ni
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

`workerEffect.ts` est chargé à la demande après validation et copie des entrées.
Un scope Effect possède le Worker, détache ses trois handlers et appelle
`terminate()` à chaque sortie, y compris après une annulation pendant sa création.
Le calcul CPU, les limites et le protocole de `obstacle.worker.ts` restent
inchangés ; Effect n'est pas embarqué dans le Worker. Les erreurs de création,
transport, protocole et calcul portent le tag `ObstacleWorkerError` et une cause
lorsqu'elle est disponible. L'API publique conserve sa promesse et propage la
raison du signal lors d'une annulation.

## Démonstration console du banc

Ouvrir `http://localhost:5205/core.html?preset=bois&tier=M` et attendre
`window.__FLAME_CORE__`. Le catalogue existant contient des `.gltf`, pas de `.glb` :
ce bloc charge Bois, l'exporte en **GLB binaire en mémoire**, puis recharge ce GLB
avec `GLTFLoader`. Aucun fichier public n'est ajouté.

Le getter `solverForTools` expose au runtime le solveur, avec un type public
volontairement réduit. Cet accès console à `setSolidMask` sert uniquement au banc ;
aucune extension de façade hors périmètre n'est nécessaire pour C5.

```js
const { buildObstacleMask } = await import('/src/core/obstacles/index.ts');
const { GLTFLoader, GLTFExporter } = await import('/src/core/obstacles/demo.ts');
const core = window.__FLAME_CORE__;
const solver = core.solverForTools;
const loader = new GLTFLoader();
const source = await loader.loadAsync('/scene-library/bois-v1.gltf');
const binary = await new GLTFExporter().parseAsync(source.scene, { binary: true });
const glb = await loader.parseAsync(binary, '');
source.scene.traverse(o => {
  o.geometry?.dispose();
  for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) m.dispose();
});
glb.scene.scale.setScalar(0.29);
glb.scene.updateMatrixWorld(true);
const meshes = [];
glb.scene.traverse(o => { if (o.isMesh && o.name.startsWith('Buche_')) meshes.push(o); });
// Retirer le socle du décor aussi, même sous un groupe GLTF imbriqué.
const decor = [];
glb.scene.traverse(o => { if (o.isMesh && !meshes.includes(o)) decor.push(o); });
for (const o of decor) {
  o.removeFromParent(); o.geometry?.dispose();
  for (const m of Array.isArray(o.material) ? o.material : [o.material]) m?.dispose();
}
const controller = new AbortController();
const previousMask = new Uint8Array(solver.solidMask.image.data);
const props = core.scene.children.find(o => o.isGroup);
const propsVisible = props?.visible;
core.stop();
solver.setSolidMask(new Uint8Array(solver.grid.cellCount));
try {
  const started = performance.now();
  const mask = await buildObstacleMask(solver.grid, [0, 0, 0], meshes, controller.signal);
  if (core.solverForTools !== solver) throw new Error('Grille remplacée : réponse obsolète.');
  solver.setSolidMask(mask);
  if (props) props.visible = false;
  core.scene.add(glb.scene);
  console.table({ format: 'GLB', meshes: meshes.length, bytes: binary.byteLength,
    cells: mask.length, solidCells: mask.reduce((n, v) => n + (v > 127), 0),
    buildMs: performance.now() - started });
} catch (error) {
  if (core.solverForTools === solver) solver.setSolidMask(previousMask);
  throw error;
} finally { core.start(); }
// Rollback explicite, à appeler avant de changer de recette/tier :
window.undoC5ObstacleDemo = () => {
  controller.abort();
  core.scene.remove(glb.scene);
  if (props) props.visible = propsVisible;
  if (core.solverForTools === solver) solver.setSolidMask(previousMask);
  glb.scene.traverse(o => {
    o.geometry?.dispose();
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) m.dispose();
  });
};
```

Cette démonstration vérifie l'import et l'application du masque visuel. Les tests
CPU comparent un cube et une sphère aux volumes analytiques en M (erreur < 15 %),
ainsi qu'aux centres de cellules attendus. Ils ne qualifient ni la pénétration
GPU, ni une conservation, ni les performances de simulation.
