# Référence de clipping triangle/face

**Version active :** `0.6.6-alpha.3`  
**Statut :** primitives CPU testées. Une quadrature par contours alimente désormais le solveur ; cette page reste la référence des primitives de clipping, pas la spécification du mode actif.

## 1. But

Documenter les primitives géométriques qui ont préparé la transition entre :

```text
aperture explicite construite par SDF partagée ou occupation supersamplée 2×
```

et les estimations géométriques désormais présentes :

```text
triangles world-space
→ intersection avec une face cartésienne
→ polygone clipé dans le rectangle de face
→ aire couverte
→ fraction ouverte
```

Le code se trouve dans :

```text
src/volume/faceTriangleClipping.ts
```

## 2. Primitives disponibles

### Intersection triangle / plan axial

```ts
intersectTriangleWithAxisPlane(triangle, axis, coordinate)
```

Résultats possibles :

```text
none
point
segment
coplanar
```

Le traitement inclut les sommets situés sur le plan et déduplique les points dans une tolérance numérique.

### Clipping triangle / boîte axis-aligned

```ts
clipTriangleToAxisAlignedBox(triangle, minimum, maximum)
```

Le triangle est clipé successivement contre les six demi-espaces de la boîte. Le résultat est un polygone convexe pouvant servir à une future estimation de volume ou de surface locale.

### Clipping coplanaire / rectangle de face

```ts
clipCoplanarPolygonToFaceRectangle(...)
```

La géométrie coplanaire est projetée dans les deux axes de la face, puis clipée contre son rectangle.

### Couverture coplanaire

```ts
coplanarTriangleFaceCoverage(...)
```

La couverture est calculée comme :


airea du polygone clipé / aire du rectangle de face

et bornée entre zéro et un.

## 3. Ce qui n’est toujours pas implémenté exactement

- agrégation robuste de plusieurs triangles se recouvrant sur une même face ;
- union polygonale exacte ;
- orientation et classification intérieur/extérieur ;
- clipping non coplanaire produisant une aire bloquée sur la face ;
- fractions volumiques exactes des cellules ;
- union polygonale générale donnant des apertures exactes pour toute géométrie ;
- conservation locale et fusion des petites cellules ;
- version GPU du clipping ;
- fractions volumiques géométriques cohérentes avec les ouvertures ;
- formulation cut-cell conservative avec stratégie de petites cellules.

## 4. Politique d’intégration future

L’intégration actuelle ne remplace pas silencieusement la méthode SDF. Elle expose déjà des modes explicites :

```text
sdf
geometric-supersampled
geometric-contour
```

Le mode contour repasse à SDF lorsqu’un graphe n’est pas fiable. La référence polygonale indépendante reste déclenchée à la demande.

Une face géométrique devra être calculée une seule fois et partagée par les deux cellules adjacentes afin d’éviter deux ouvertures différentes pour la même interface.

La première gate doit rester sur de petites grilles manufacturées, comparées à l’oracle CPU de [`APERTURE_CALIBRATION_AND_CPU_ORACLE.md`](APERTURE_CALIBRATION_AND_CPU_ORACLE.md). Le passage au runtime ne devra intervenir qu’après :

- tests de symétrie des faces ;
- tests d’aires connues ;
- tests d’agrégation multi-triangles ;
- absence de trous et recouvrements ;
- comparaison de divergence et résidu de pression ;
- budget CPU/Worker documenté.

## 5. Test actuel

```bash
npm run face-clipping:behavior
```

Le test couvre les intersections de plan, le clipping AABB, la couverture coplanaire partielle et les cas sans intersection. Il ne prouve pas l’aptitude à produire des cut-cells conservatives sur un mesh arbitraire.
