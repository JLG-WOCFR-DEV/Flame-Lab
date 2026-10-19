# Mode d’apertures géométriques par contours

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

Version : `0.6.6-alpha.3`.

## But

Le mode `geometric-contour` fournit un champ d’apertures de face directement issu des intersections du triangle soup avec les plans de la grille collision. Il permet de comparer une construction géométrique à la reconstruction SDF sans modifier l’opérateur de pression aval.

## Pipeline actif

```text
triangle soup world-space
→ plans X/Y/Z traversés
→ segments triangle/plan
→ projection 2D
→ fusion tolérante des extrémités
→ graphe de composantes
→ boucles fermées
→ règle pair/impair
→ quadrature en scanlines
→ openX/openY/openZ
→ packedApertures RGBA8
→ solveur TSL
```

La valeur exacte sur une scanline est calculée par intervalles pair/impair. L’aire de face est ensuite estimée par un nombre fini de scanlines. Le mode n’est donc pas une intégration polygonale analytique générale.

## Fiabilité et fallback

Le champ contour n’est publié comme champ actif que lorsque :

```text
openChainComponentCount = 0
nonManifoldNodeCount     = 0
oddScanlineCount         = 0
skippedTriangleCount     = 0
```

Dans le cas contraire :

```text
requestedMode = geometric-contour
activeMode = sdf
fallbackApplied = true
fallbackReason = diagnostic détaillé
```

Ce choix évite qu’un modèle ouvert ou incohérent fournisse des faces arbitrairement ouvertes au solveur.

Le fallback n’efface pas les warnings du contour. Le rapport conserve les deux informations : tentative géométrique et mode effectivement utilisé.

## Différence avec la référence indépendante

Deux implémentations coexistent volontairement.

### Constructeur actif `geometric-contour`

- intégré à `voxelizeTriangleSoup()` ;
- optimisé pour produire le champ RGBA8 du solveur ;
- quadrature en scanlines ;
- fallback automatique vers SDF ;
- destiné aux essais runtime.

### Référence `geometricFaceFractions.ts`

- déclenchée par l’utilisateur ;
- Worker distinct ;
- tableaux explicites partagés X/Y/Z ;
- clipping de contours et traitement coplanaire de référence ;
- compare SDF et champ actif quantifié ;
- ne remplace pas automatiquement le solveur.

La séparation permet de détecter une erreur commune au pipeline actif, au packing ou au décodage.

## Quantification

Les valeurs de face sont stockées sur huit bits :

```text
q = round(clamp(openFraction, 0, 1) × 255)
```

La référence active est comparée après décodage :

```text
openFractionDecoded = q / 255
```

Le rapport mesure donc également l’erreur de quantification et non uniquement l’erreur du constructeur flottant.

## Tests

```bash
npm run contour-aperture:behavior
npm run geometric-faces:check
npm run geometric-faces:behavior
```

Cas couverts :

- cube aligné ;
- cube décalé et faces partielles ;
- cavité imbriquée ;
- déterminisme ;
- budget triangle/plan ;
- géométrie ouverte avec fallback SDF ;
- décodage du champ actif ;
- comparaison à la référence.

## Limites

Le mode ne couvre pas encore :

- union booléenne robuste de surfaces coplanaires superposées ;
- auto-intersections générales ;
- clipping exact des triangles contre chaque face puis union surfacique ;
- fractions volumiques cohérentes avec les fractions de face ;
- conservation locale cut-cell ;
- solides mobiles continus.

Il reste donc marqué **expérimental** jusqu’à la baseline navigateur et à la comparaison sur plusieurs assets réels.
