# Voxelisation solide et collisions Volume3D

## 1. Objectif

Construire un champ solide exploitable par le solveur volumétrique à partir de meshes triangulés, sans bloquer durablement le thread React et sans prétendre à une précision de CAO. Le jalon `0.6.6-alpha.3` vise une frontière VFX statique, inspectable et plus tolérante aux géométries imparfaites.

## 2. Choix de la géométrie source

Trois stratégies sont disponibles :

| Mode | Géométrie extraite |
|---|---|
| `all` | toutes les primitives triangulées compatibles |
| `combustible` | uniquement les primitives sélectionnées pour l’émission |
| `selected-emitter` | toutes les primitives compatibles de l’émetteur actif |

Le mode `combustible` permet de limiter l’obstacle aux surfaces réellement concernées par le feu. Le mode `selected-emitter` sert à isoler un objet pour le diagnostic. Le mode `all` reste le choix le plus proche d’une collision globale de scène.

## 3. Extraction géométrique

Les primitives compatibles sont parcourues en coordonnées monde. Les positions indexées ou non indexées sont converties en triangle soup `Float32Array`. Les triangles dégénérés ou non finis sont ignorés.

L’extraction asynchrone `buildSelectedSurfaceTriangleSoupAsync()` :

- conserve un ordre déterministe ;
- traite les triangles par lots ;
- cède la main avec `scheduler.yield()` ou `setTimeout(0)` ;
- vérifie un `AbortSignal` entre les lots ;
- fournit une progression au runtime.

Elle reste exécutée sur le thread principal. Seule la voxelisation et l’analyse volumique sont exécutées dans le Worker.

Sont encore exclus : `SkinnedMesh`, `InstancedMesh`, morph targets animés et géométries dont la transformation varie en continu pendant la simulation.

## 4. Clé de cache et LRU

Avant de créer un job Worker, le client calcule :

```text
solid-v2-SHA256(métadonnées versionnées + octets Float32 exacts)
```

Les métadonnées incluent toutes les options qui modifient le résultat :

- dimensions ;
- bornes monde ;
- `fillMode` ;
- épaisseur de coque ;
- fermeture morphologique ;
- seuil des petites composantes ;
- bande de distance ;
- budget maximal de tests candidats.

Le cache `SolidVoxelizationCache` est un LRU de session. Il conserve une copie des trois champs RGBA8 et une copie des métriques. `get()` retourne à nouveau une copie. Ce contrat d’immuabilité évite qu’un consommateur altère l’entrée cachée.

Le cache ne persiste pas dans IndexedDB et ne contient pas de ressource GPU. Il accélère seulement la reconstruction CPU lorsque la requête exacte réapparaît.

## 5. Voxelisation de surface

Chaque triangle est limité à son intervalle de voxels candidat. Le test du candidat utilise un **Separating-axis theorem** triangle/AABB conservatif :

- normales des trois axes de la boîte ;
- normale du triangle ;
- neuf axes issus des produits vectoriels arête/axe.

Ce test évite de manquer une surface mince simplement parce qu’aucun centre de voxel ne tombe sur le triangle.

## 6. Coque, fermeture et intérieur

### Mode `shell`

La surface intersectée constitue le solide. Une dilatation 26-connexe optionnelle épaissit la coque de zéro à quatre voxels.

### Fermeture morphologique

Après l’épaississement, zéro à deux passes peuvent appliquer :

```text
dilatation 26-connexe
→ érosion 26-connexe
```

Cette fermeture vise les petits trous ou fissures de grille. Le nombre de voxels modifiés est mesuré.

Elle peut néanmoins :

- fusionner des surfaces très proches ;
- fermer un passage intentionnel ;
- modifier la topologie ;
- éroder un solide en contact avec le bord de la grille.

### Mode `closed`

Un **flood-fill** part des cellules de bord encore fluides. Les cellules non atteintes sont considérées comme intérieures et remplies. Cette stratégie suppose que la coque voxelisée est fermée à la résolution collision.

Un mesh ouvert, non manifold ou en contact avec la frontière du domaine peut produire une classification ambiguë. Le moteur émet des avertissements ; il ne réalise pas de preuve topologique de fermeture.

## 7. Composantes et filtrage

Après la construction de l’occupation, le moteur analyse les composantes solides avec une connectivité 6.

Le filtre optionnel supprime les composantes contenant moins de `minimumComponentVoxels` voxels. Les métriques conservent le nombre de composantes avant et après, la taille de la plus grande composante, ainsi que les composants et voxels retirés.

La surface est ensuite analysée en connectivité 26, et l’intérieur en connectivité 6. Le moteur compte aussi les voxels de surface isolés.

Le filtre est utile contre les fragments parasites. Il peut être destructif pour des objets volontairement petits ou déconnectés ; il est donc désactivé par défaut.

## 8. Risque de fuite heuristique

Le niveau `none`, `low`, `medium` ou `high` combine :

- absence d’intérieur en mode `closed` ;
- contact de la surface avec le bord du domaine ;
- fragmentation de la surface ;
- voxels isolés ;
- modification par fermeture morphologique.

Ce niveau ne constitue pas une analyse de manifold. Il ne remplace pas un outil de réparation de mesh ou un test géométrique exact.

## 9. Transformée de distance euclidienne

Les voxels où l’occupation change dans le voisinage 6-connexe deviennent les sites frontière. La distance au site le plus proche est calculée par une **transformée de distance euclidienne** séparable :

```text
passe X pondérée par Δx²
→ passe Y pondérée par Δy²
→ passe Z pondérée par Δz²
```

Chaque passe utilise l’algorithme de l’enveloppe inférieure en une dimension. Le résultat est donc euclidien et anisotrope relativement aux centres des sites frontière voxelisés.

Le signe est négatif dans l’occupation solide et positif dans le fluide. Une demi-taille minimale de cellule est ajoutée à la distance brute pour placer l’interface entre centres de cellules opposés. La valeur est bornée par la bande configurée.

Cette SDF reste une approximation de la géométrie triangulaire originale : elle est exacte pour les sites de la grille, pas pour la distance analytique aux triangles.

## 10. Normales et fraction solide

Les normales sortantes sont obtenues par différences finies sur la distance signée, avec l’espacement physique propre à chaque axe :

\[
\mathbf n = \frac{\nabla\phi}{\lVert\nabla\phi\rVert}
\]

Une validité séparée évite d’utiliser les gradients nuls ou les zones au-delà de la bande SDF.

La fraction solide est une reconstruction lissée :

\[
f_s = \operatorname{clamp}\left(0.5 - \frac{\phi}{2h_d}, 0, 1\right)
\]

où `h_d` est la demi-diagonale de cellule. Elle fournit une transition sous-voxel utile au filtrage et aux conditions discrètes, mais ce n’est pas un calcul géométrique cut-cell.

## 11. Packing et synchronisation CPU/GPU

Deux payloads sont transférés depuis le Worker ou restaurés du cache :

```text
solidField RGBA8
├── R occupation binaire
├── G surface/frontière
├── B distance signée bornée
└── A fraction solide

solidGeometry RGBA8
├── RGB normale encodée
└── A validité
```

Ils sont uploadés dans deux `THREE.Data3DTexture`. Les textures sont linéaires, sans mipmaps, et propres au profil de qualité.

Lors d’un rebuild, les trois payloads sont publiés ensemble. Un job annulé ou obsolète ne peut pas publier seulement l’un des champs.

## 12. Conditions aux limites discrètes

### Advection

- sampling de la fraction solide au centre et à la backtrace ;
- push-out le long de la normale lorsque `φ < 0` ;
- fallback vers la cellule courante si la correction reste dans un solide ;
- atténuation par la fraction fluide.

### Divergence

Les composantes de vitesse voisines sont pondérées par leur fraction fluide. Les flux vers un voisin plein tendent vers zéro.

### Jacobi

La pression d’un voisin est interpolée vers la pression centrale selon sa fraction solide. Cela approxime une condition de Neumann sans créer de géométrie de face explicite.

### Projection

- gradient de pression anisotrope ;
- suppression de la composante entrant dans la normale sortante ;
- garde cartésienne pour les faces presque pleines ;
- contrôle de glissement ;
- pondération par la fraction fluide.

### Scalaires et émissions

Densité, température, âge et accumulation d’émission sont pondérés par la fraction fluide et forcés à zéro dans les cellules presque entièrement solides.

Ces Conditions aux limites discrètes améliorent le rendu VFX, mais ne remplacent pas une formulation cut-cell ou embedded boundary.

## 13. Lifecycle de reconstruction

```text
modification géométrique
→ markCollisionDirty()
→ annulation extraction + Worker précédent
→ collisions désactivées
→ debounce
→ extraction coopérative
→ hash et lookup LRU
→ hit cache ou Worker nouvelle génération
→ double payload validé
→ mise à jour des deux Data3DTexture
→ état ready
```

Les reconstructions sont limitées par voxels, triangles et nombre estimé de tests triangle/voxel.

## 14. Diagnostics et métriques

Les coupes `XY`, `XZ` et `YZ` comprennent :

```text
Occupation solide
Surface voxelisée
Intérieur rempli
Distance signée solide
Normale du solide
```

Le panneau expose aussi :

- triangles, tests candidats et mémoire ;
- composantes et plus grande composante ;
- fragments retirés ;
- voxels isolés et contacts frontière ;
- risque de fuite ;
- timings extraction/hash/cache ou Worker/upload ;
- hits, misses, évictions, entrées et budget LRU.

## 15. Tests

`npm run solid:behavior` couvre notamment :

- SAT positif et négatif ;
- cube fermé, shell, dilatation et plan ouvert ;
- fermeture d’un trou d’un voxel ;
- flood-fill ;
- suppression d’une petite composante ;
- distance diagonale euclidienne ;
- espacement anisotrope ;
- normales sortantes ;
- fraction solide bornée ;
- déterminisme des champs ;
- limites de charge.

`npm run solid:cache` couvre :

- clé déterministe ;
- sensibilité aux triangles et options ;
- copies immuables ;
- LRU et évictions ;
- chemin client miss puis hit.

`npm run solid:check` contrôle Worker, cache, `THREE.Data3DTexture`, UI, diagnostics, rapport schema 21 et intégration TSL.

## 16. Suite numérique

La prochaine validation doit mesurer le flux normal résiduel et le taux de pénétration sur GPU réel. Les évolutions possibles après cette gate sont :

```text
extraction géométrique intégralement hors thread principal
→ validation navigateur des faces et volumes `geometric-cutcell`
→ fusion conservative des petites cellules ou embedded boundary
→ vitesse de paroi
→ solides rigides mobiles
→ couplage thermique solide/gaz
```


## Validation runtime associée

La mesure de flux normal, pénétration, fumée dans le solide, divergence et stress de reconstruction est décrite dans [`COLLISION_RUNTIME_VALIDATION.md`](COLLISION_RUNTIME_VALIDATION.md). Elle est ponctuelle et ne constitue pas une méthode cut-cell.

## 18. Solide rigide sélectionné

Le champ voxelisé peut désormais être réutilisé comme champ de référence pour un seul émetteur sélectionné. Le mapping `reference-field-rigid-warp-moving-wall-v1` ramène les points courants dans le repère de construction. Les normales sont tournées vers le repère courant et la vitesse de paroi est calculée par `v + omega × (x-c)`.

Les ouvertures mobiles utilisent `warped-sdf-face-fraction-v1`. Les canaux directionnels du champ `packedApertures` statique ne sont pas tournés. Cette solution reste une approximation SDF mobile, pas une cut-cell géométrique animée.

Limites : un seul solide mobile, translation/rotation, échelle uniforme constante, pas de déformation, pas de couplage dynamique du solide.
