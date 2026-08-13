# Projection de pression pondérée par apertures partagées

## Statut

Implémentée dans `0.6.6-alpha.3`, validation navigateur/GPU encore requise.

## Données utilisées

Le moteur possède trois champs collision `RGBA8` :

```text
solid field        occupation / surface / SDF / fraction solide
geometry field     normale sortante / validité
aperture field     ouverture +X / +Y / +Z / fraction fluide
```

Les ouvertures sont construites dans le Worker et quantifiées une seule fois sur la grille collision. La texture `RGBA8` est ensuite lue avec filtrage linéaire. Le helper TSL `sampleCollisionStencil()` évalue les coordonnées physiques exactes des six faces de chaque cellule de simulation. Pour un canal donné, il décale la coordonnée d’un demi-texel collision sur l’axe concerné afin d’aligner les valeurs stockées aux centres de texels avec leur position physique de face. Deux cellules voisines utilisent ainsi exactement la même coordonnée de face, y compris lorsque les grilles collision et simulation ont des dimensions différentes.

Deux modes de construction sont disponibles :

```text
sdf
geometric-supersampled
```

Voir [`SHARED_FACE_APERTURE_FIELDS.md`](SHARED_FACE_APERTURE_FIELDS.md).

## Flux

Pour une cellule de simulation `(i,j,k)`, le solveur construit les positions physiques :

```text
right = ((i+1)/Nx, (j+0.5)/Ny, (k+0.5)/Nz)
left  = ( i   /Nx, (j+0.5)/Ny, (k+0.5)/Nz)
up    = ((i+0.5)/Nx, (j+1)/Ny, (k+0.5)/Nz)
...
```

Chaque position échantillonne le canal de face correspondant du champ collision partagé. Les frontières externes restent ouvertes par définition. La vitesse de face est ensuite estimée par moyenne des cellules adjacentes :

```text
faceVelocity = 0.5 * (u_center + u_neighbor)
flux = aperture * faceVelocity
```

La divergence est divisée par la fraction fluide stabilisée de la cellule.

## Stabilisation des petites cellules

```text
minimumFluidFraction ∈ [0.02, 0.5]
default = 0.10
```

Cette technique est un clamp de robustesse. Elle ne remplace ni fusion de cellules, ni redistribution conservative, ni schéma cut-cell exact.

## Opérateur de Poisson

```text
aR = apertureR / dx²
...
denominator = aR + aL + aU + aD + aF + aB
p = (sum(aFace * pNeighbor) - divergence * stabilizedFluidFraction)
    / max(denominator, epsilon)
```

Une face fermée ne contribue pas. Une poche isolée ou presque solide reçoit une pression nulle afin d’éviter une amplification artificielle.

## Projection

Le gradient est centré lorsque les deux faces d’un axe sont ouvertes, unilatéral lorsqu’une seule l’est et nul lorsque les deux sont fermées. La correction conserve ensuite le push-out SDF, la suppression de vitesse entrant dans la normale et le réglage de glissement tangentiel.

## Calibration du clamp

```text
Précis      0.02
Équilibré   0.10
Robuste     0.20
Sweep       0.02 / 0.05 / 0.10 / 0.20 / 0.35
```

Le mode de construction d’apertures fait partie du contexte normalisé. Un rapport SDF devient obsolète lorsqu’on passe au mode géométrique 2×, et inversement.

## Oracle de référence

`aperturePressureOracle.ts` applique un opérateur CPU indépendant sur de petites grilles manufacturées. Il teste anisotropie, barrières, petites cellules et poches isolées. Il ne prouve pas l’identité du WGSL généré ni la convergence GPU.

## Limite géométrique

Le mode 2× agrège une occupation supersamplée ; il ne calcule pas l’intersection géométrique exacte de l’union des triangles avec chaque face. La reprojection collision → simulation est trilineaire et symétrique par coordonnée physique, mais elle ne constitue pas non plus une reconstruction conservative de face. Les primitives de [`FACE_TRIANGLE_CLIPPING_REFERENCE.md`](FACE_TRIANGLE_CLIPPING_REFERENCE.md) restent inactives dans le runtime.
