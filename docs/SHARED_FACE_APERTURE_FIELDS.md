# Champs d’apertures partagés — 0.6.6-alpha.3

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

## Objectif

La projection de pression doit utiliser le même coefficient sur une face interne, quel que soit le côté depuis lequel cette face est lue.

Le moteur stocke donc uniquement les faces positives de chaque cellule collision :

```text
packedApertures RGBA8
R = ouverture +X
G = ouverture +Y
B = ouverture +Z
A = fraction fluide grossière
```

Les faces négatives sont relues depuis la cellule précédente. Après quantification, une interface interne n’existe qu’une fois.

## Reprojection vers la grille de simulation

La grille collision peut être différente de la grille fluide. Le solveur évalue l’ouverture à la coordonnée physique exacte de la face simulation, puis applique le décalage d’une demi-cellule correspondant au canal positif stocké.

Deux cellules adjacentes fournissent la même coordonnée physique à `sampleCollisionStencil()`. Elles obtiennent donc le même coefficient, même si les résolutions ne sont pas commensurables.

Cette reprojection linéaire préserve la symétrie d’échantillonnage. Elle n’est pas un transfert conservatif de fractions géométriques.

## Constructeurs

### `sdf`

Méthode : `sdf-shared-positive-faces-rgba8`.

L’ouverture est reconstruite depuis la distance signée aux extrémités de la face. C’est le mode le moins coûteux et le mode de fallback.

Limite : la fraction est une approximation lissée de la géométrie voxelisée.

### `geometric-supersampled`

Méthode : `geometric-supersampled-occupancy-2x`.

Le triangle soup est voxelisé sur une grille deux fois plus fine, puis les sous-faces et sous-volumes sont agrégés vers la grille collision.

Limites :

- coût CPU et mémoire supérieur ;
- dépendance à la résolution ;
- pas de clipping triangle/face exact.

### `geometric-contour`

Méthode active : contours triangle/plan avec remplissage pair/impair et quadrature en scanlines.

```text
triangle / plan
→ segments 2D
→ fusion tolérante des sommets
→ composantes et boucles
→ intervalles pair/impair
→ fraction de face
```

Le constructeur produit des valeurs partagées X/Y/Z, puis les encode dans le même `packedApertures` que les autres modes.

Le moteur distingue :

```text
faceApertureRequestedMode
faceApertureMode
faceApertureFallbackApplied
faceApertureFallbackReason
```

Le mode contour n’est conservé que si la construction ne contient ni chaîne ouverte, ni nœud non-manifold, ni scanline impaire, ni triangle non fini. Sinon, la construction SDF est utilisée automatiquement.

### `geometric-cutcell`

Méthode : `shared-face-boolean-union-divergence-volume-v2`.

Ce mode conserve les faces polygonales partagées mais remplace aussi le canal alpha par une fraction fluide géométrique. Chaque triangle candidat est clippé contre la cellule, les moments orientés sont intégrés, puis trois volumes indépendants sont obtenus par le théorème de la divergence. Leur médiane fournit le consensus de cellule.

Le mode exige un triangle soup fermé, orienté et manifold. Les écarts X/Y/Z, clamps, valeurs non finies et erreurs de volume global sont contrôlés. Un champ non fiable provoque un fallback explicite vers `sdf`.

Voir [`GEOMETRIC_CELL_VOLUME_FRACTIONS.md`](GEOMETRIC_CELL_VOLUME_FRACTIONS.md).

## Intégration solveur

Le stencil partagé intervient dans :

- la divergence par flux de face ;
- le Jacobi à coefficients variables ;
- le choix du gradient centré ou unilatéral ;
- la stabilisation des petites cellules ;
- la suppression de la vitesse entrant dans le solide.

La structure générale reste :


a_f = A_f / h_f²

p_i = (Σ a_f p_f - b_i) / Σ a_f


Une cellule isolée ou presque entièrement solide utilise les garde-fous existants afin d’éviter les divisions instables.

## Coût mémoire

Les trois champs collision utilisent douze octets par voxel collision :

```text
occupation / SDF / fraction  4 octets
normale / validité           4 octets
apertures / volume fluide    4 octets
```

Les modes contour, cut-cell et la référence géométrique allouent des tableaux CPU temporaires. Ils n’ajoutent pas de texture GPU permanente.

## Diagnostics

Le diagnostic `solid-aperture` affiche :

```text
R = ouverture +X
G = ouverture +Y
B = ouverture +Z
```

Les métriques exposent :

- mode demandé et actif ;
- méthode ;
- fallback ;
- faces ouvertes, partielles et fermées ;
- ouverture moyenne ;
- minimum non nul et maximum partiel ;
- compteur de désaccords de symétrie ;
- fluidité moyenne et petites cellules.

## Validation

```bash
npm run shared-aperture:behavior
npm run contour-aperture:behavior
npm run geometric-faces:behavior
```

Les tests couvrent :

- stockage partagé ;
- reprojection entre grilles ;
- agrégation 2× ;
- contours fermés et cavités imbriquées ;
- fallback automatique sur géométrie ouverte ;
- décodage du champ RGBA8 actif ;
- comparaison à la référence indépendante.

## Limites

Aucun des quatre modes n’est encore une formulation cut-cell conservative de production :

- pas de clipping exact triangle/cellule ;
- pas de fraction volumique exacte ;
- pas de fusion conservative de petites cellules ;
- les modes statiques n’intègrent pas de vitesse de paroi ; le mode `selected-rigid` la reconstruit séparément depuis la SDF warpée ;
- pas de preuve de conservation locale.
