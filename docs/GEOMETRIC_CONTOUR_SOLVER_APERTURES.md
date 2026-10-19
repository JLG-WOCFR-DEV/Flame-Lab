# Apertures géométriques par contours dans le solveur — 0.6.6-alpha.3

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

## Objet

Le backend Volume3D possède désormais un troisième mode de construction des ouvertures de faces :

```text
sdf
geometric-supersampled
geometric-contour
```

Le mode `geometric-contour` alimente réellement le champ `packedApertures` consommé par la divergence, le Jacobi à coefficients variables et la projection. Il ne remplace ni le champ d’occupation, ni la SDF, ni les normales utilisées pour le push-out des backtraces.

Méthode active :

```text
plane-contour-even-odd-scanline-8x-v1
```

## Construction

Le Worker de voxelisation reçoit le triangle soup monde courant et, pour chaque axe cartésien :

1. sélectionne les triangles susceptibles de croiser chaque plan de faces ;
2. calcule les segments triangle/plan ;
3. fusionne les extrémités dans une tolérance liée à la cellule ;
4. sépare les composantes fermées, ouvertes et non-manifold ;
5. conserve uniquement les composantes fermées de degré deux ;
6. calcule la couverture de chaque face par règle pair/impair ;
7. intègre cette couverture avec huit lignes d’échantillonnage par face ;
8. encode les faces positives partagées dans la texture `RGBA8` existante.

Le stockage reste :

```text
R  ouverture +X
G  ouverture +Y
B  ouverture +Z
A  fraction fluide de cellule dérivée de la SDF
```

Les faces négatives sont lues depuis le voisin précédent. Une interface possède donc une seule valeur quantifiée.

## Nature numérique de la méthode

Le calcul de l’intervalle horizontal sur chaque scanline est exact pour les segments acceptés. L’intégration dans la seconde direction utilise huit lignes ; il s’agit donc d’une quadrature déterministe, et non d’un clipping polygonal exact de chaque face.

Cette méthode est plus directement liée aux contours triangle/plan que :

- la reconstruction SDF au centre de face ;
- l’agrégation d’occupation 2×.

Elle ne constitue toutefois pas encore :

- une union booléenne générale de polygones coplanaires ;
- une fraction volumique géométrique de cellule ;
- une formulation cut-cell conservative ;
- une stratégie de fusion ou redistribution des petites cellules.

## Fallback automatique

Le mode ne doit pas injecter silencieusement un contour non fiable dans l’opérateur de pression.

Le runtime repasse automatiquement à `sdf` lorsqu’au moins l’un des cas suivants est détecté :

```text
chaîne ouverte
nœud non-manifold
scanline avec nombre impair d’intersections
triangle non fini ignoré
```

Le rapport conserve alors :

```text
faceApertureRequestedMode = geometric-contour
faceApertureMode = sdf
faceApertureFallbackApplied = true
faceApertureFallbackReason = …
```

Le panneau distingue donc le mode demandé du mode réellement publié.

## Référence géométrique indépendante

Le bouton **Comparer actif / géométrie exacte** ne réutilise pas la quadrature huit lignes comme oracle. Il lance la référence CPU séparée :

```text
plane-contour-even-odd-boolean-union-shared-face-v2
```

Cette référence assemble les boucles, les clippe contre chaque rectangle de face et produit trois tableaux partagés `openX/openY/openZ`. Elle compare ensuite :

1. la référence exacte bornée à la reconstruction SDF ;
2. la même référence au champ `packedApertures` réellement utilisé par le solveur ;
3. le statut demandé/actif et un éventuel fallback.

Le rapport autonome utilise `schemaVersion: 2`. Le rapport runtime général utilise `schemaVersion: 25`.

## API navigateur

L’API de test est en version 5 :

```js
await window.__FLAME_LAB_TEST_API__.waitUntilReady();

const report = await window.__FLAME_LAB_TEST_API__
  .runGeometricApertureReference();

window.__FLAME_LAB_TEST_API__
  .downloadLatestGeometricApertureReference();
```

Le résultat est également publié dans :

```text
window.__FLAME_LAB_GEOMETRIC_APERTURE_RESULT__
flame-lab:geometric-aperture-reference-complete
```

L’opération est déclenchée par l’utilisateur, exécutée hors de la boucle par frame et annulée si la collision change.

## Validation

```bash
npm run contour-aperture:behavior
npm run geometric-faces:check
npm run geometric-faces:behavior
npm run geometric-faces:benchmark
```

Les tests couvrent :

- cube aligné ;
- cube décalé avec faces partielles ;
- cavité imbriquée par parité pair/impair ;
- géométrie ouverte et fallback SDF ;
- déterminisme ;
- borne de tests triangle/plan ;
- stockage partagé ;
- comparaison du champ actif décodé avec la référence CPU ;
- annulation du Worker et résultats tardifs.

## Limites de validation

Le code n’a pas encore été exécuté dans Chrome ou Edge sur le GPU cible. La compilation TSL, la convergence réelle de la pression, le coût Worker, le coût d’upload et l’effet sur la pénétration restent à mesurer sur Windows 11 avec NVIDIA.
