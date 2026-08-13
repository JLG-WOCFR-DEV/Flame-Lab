# Delta local — `webgpu_volume_fire.html` vers `VolumeFireEngine.ts`

## Conservé conceptuellement

- dimensions de monde `12 × 12 × 24` ;
- volumes 3D half-float ;
- advection semi-lagrangienne ;
- flottabilité, poids de fumée et curl-noise ;
- divergence, Jacobi et projection ;
- densité, température et âge ;
- `VolumeNodeMaterial`, ombres, scattering, débruitage et bloom ;
- pas de simulation `1/120 s` et maximum huit sous-pas ;
- théière conservée comme fixture visuelle et scène de régression.

## Modifications locales

- extraction de la page monolithique vers une classe de runtime ;
- intégration React avec panneaux séparés ;
- réutilisation obligatoire d’un `GPUDevice` externe ;
- vérification du device partagé après `renderer.init()` ;
- profils de grilles configurables ;
- lifecycle explicite et sûr pendant une initialisation asynchrone ;
- suspension lors de `document.hidden` ;
- métriques CPU et timestamps GPU optionnels remontés à l’interface ;
- arrêt/rallumage de l’émission ;
- reset sans reconstruction des volumes, exécuté par passes compute ;
- diagnostics plein écran `density`, `temperature`, `age`, `velocity`, `pressure`, `divergence` et `curl` selon les plans XY/XZ/YZ ;
- capture PNG et rapport JSON local ;
- import local GLB/GLTF avec Meshopt, sélection multi-fichiers ou dossier et résolution des chemins relatifs imbriqués ;
- catalogue de primitives combustibles et sélection utilisateur ;
- rejet ou repli robuste pour géométries et normales non finies ;
- remplacement de l’émission dépendante des sommets upstream par un échantillonnage de surface déterministe pondéré par aire ;
- accumulation parallèle par deux atomiques `uint32` en point fixe, puis résolution vers le volume de densité/température ;
- plafonds explicites de surface et de boost pour limiter le risque de débordement des accumulateurs ;
- voxelisation CPU des meshes statiques, double champ RGBA8, distance euclidienne sur grille, normales, fraction sous-voxel et conditions de collision ;
- style de scène et paramètres par défaut ajustés ;
- Inspector Three.js remplacé par l’interface React.

## Divergences assumées

- l’interface native Inspector n’est pas intégrée ;
- la rampe et les lumières restent simplifiées par rapport aux nodes complets de la référence ;
- les diagnostics sont propres à Flame Lab et ne cherchent pas à reproduire exactement les vues Inspector upstream ;
- la théière upstream est une fixture, pas un cas spécial dans le kernel d’émission ;
- aucune prétention de parité pixel exacte avant validation navigateur ;
- l’import ne prend pas encore en charge Draco, KTX2, skins, morphs animés ou instances dynamiques ;
- les obstacles sont statiques et voxelisés ; ils ne disposent pas encore de cut-cells, vitesse de paroi ou animation continue.
