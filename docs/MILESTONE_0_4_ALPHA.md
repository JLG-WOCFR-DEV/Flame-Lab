# Jalon 0.4.0-alpha.4 — import GLTF/GLB et émission surfacique

## Objet

Le jalon `0.4.0-alpha.4` généralise l’émetteur du backend Volume3D. La théière reste une fixture de régression, mais l’utilisateur peut désormais importer un modèle local, sélectionner ses groupes/matériaux combustibles et injecter fumée/température selon l’aire réelle de surface.

Le backend reste un moteur VFX alpha. Il n’introduit pas encore de collisions, de pyrolyse ou de chimie.

## Base conservée

- dual backend Volume3D / Planar2D ;
- même `GPUDevice` pour le compute et le rendu ;
- huit volumes `rgba16float` ;
- pas fixe `1 / 120 s` ;
- ray marching, ombres, denoise et bloom ;
- coupes `XY/XZ/YZ` ;
- timestamp queries GPU optionnelles ;
- capture PNG et rapport JSON ;
- reset sans reconstruction du renderer, du device ou des volumes.

La base upstream reste Three.js r185 `webgpu_volume_fire.html`, verrouillée par le Git blob `a5000018b4959053493463d3da197a41a141271e`.

## Import local

`LocalGltfAssetLoader.ts` fournit :

- `.glb` et `.gltf` ;
- résolution locale des `.bin` et images sélectionnés ;
- sélecteur de dossier et base de ressources dérivée du chemin relatif de la racine ;
- Meshopt ;
- allowlist stricte : URI `data:` et fichiers sélectionnés, tous les schémas externes bloqués ;
- détection préalable de Draco et KTX2 requis ;
- messages d’erreur pour ressources manquantes ou ambiguës ;
- plafonds de `256` fichiers et `256 MiB` ;
- révocation systématique des object URLs.

## Surfaces combustibles

`SurfaceEmitterSampler.ts` :

- inspecte meshes, groupes, matériaux et `drawRange` ;
- rejette skins, instances et triangles dégénérés ;
- plafonne le prétraitement à `10 000` objets, `2 048` primitives et `500 000` triangles candidats ;
- calcule les aires après transformation relative à la racine normalisée ;
- fournit une liste de primitives sélectionnables dans React.

## Échantillonnage

Le sampling est déterministe et pondéré par aire : CDF, recherche binaire, barycentriques uniformes et interpolation des normales. Le nombre d’échantillons dépend du profil : de 2 048 à 16 384 par défaut, avec une capacité maximale de 4 096 à 32 768.

La fixture `surface-emitter-regression.gltf` compare une surface à 2 triangles et la même surface à 126 triangles. Le contrôle statistique vérifie que les distributions restent comparables. Le bouton **Charger la fixture 2 / 126 triangles** exerce le pipeline d’import local réel sans demander à l’utilisateur de retrouver le fichier dans le dépôt.

## Douze passes TSL

```text
clear-primary
clear-pressure
clear-emission-accumulator
compute-curl-noise
advect-velocity
divergence
jacobi-ab
jacobi-ba
project
advect-dye
emit-surface-area-weighted
resolve-surface-emission
```

L’émission utilise deux atomiques `uint32` par voxel, encodés en point fixe avec un multiplicateur `1 000 000`. Une passe de résolution reconvertit les valeurs, les remet à zéro et écrit le champ courant.

Le boost de mouvement est plafonné à `16` et l’aire de simulation à `256` après normalisation afin de limiter le risque d’overflow des atomiques. Les valeurs géométriques complètes restent visibles dans le rapport.

## Rapport runtime schema 3

Le rapport contient maintenant :

- fichiers importés ;
- modèle et source active ;
- primitives compatibles et sélectionnées ;
- triangles et aires ;
- capacité et nombre d’échantillons ;
- support Meshopt/Draco/KTX2 ;
- seed de sampling ;
- format et facteur du point fixe ;
- mémoire de l’accumulateur.

## Portée physique

Arrêter l’émission laisse refroidir et dissiper les champs. Ce n’est pas une extinction thermochimique : aucun fuel, O₂, produit, solide combustible, eau ou vapeur n’est encore résolu.

## Critères de sortie

- contrats statiques Planar2D inchangés ;
- douze familles de passes TSL présentes ;
- import local et blocage réseau présents ;
- sélection par primitive/matériau présente ;
- test 2 contre 126 triangles réussi ;
- fixture glTF embarquée, buffer/accessors/indices décodés et aires vérifiées, chargeable en un clic ;
- rapport schema 3 ;
- manifeste et archive intègres ;
- limites de runtime non exécuté explicitement documentées.
