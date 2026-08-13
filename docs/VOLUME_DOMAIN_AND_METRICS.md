# Domaine Volume3D et métrique numérique

## Séparation grille / espace monde

Le profil qualité définit uniquement la résolution GPU :

```text
Safe       64 × 64 × 128
Balanced   80 × 80 × 160
Reference 100 × 100 × 200
High      128 × 128 × 256
```

Le domaine définit la boîte physique dans laquelle ces voxels sont interprétés. Cette séparation permet d’utiliser la même allocation pour un petit foyer, un panache haut ou une scène large.

## Transformations

Pour un point monde `P`, les coordonnées normalisées du volume sont :

```text
uvw = (P - centre) / dimensions + 0,5
```

Inversement :

```text
P = (uvw - 0,5) × dimensions + centre
```

Ces transformations sont partagées par :

- advection des vitesses ;
- advection fumée/température ;
- émission surfacique ;
- force liée au déplacement de l’émetteur ;
- ray marching ;
- ombres volumétriques ;
- diagnostics.

## Métrique de cellule

Le moteur maintient les uniforms suivants :

```text
uVolumeWorldSize
uVolumeCenter
uVolumeDiagonal
uInverseCellSize
uInverseCellSizeSquared
uPressureDenominator
```

Les trois derniers empêchent la projection de supposer implicitement `Δx = Δy = Δz`.

## Redimensionnement en cours de simulation

Les textures ne sont pas réallouées. Les valeurs restent à la même adresse voxel et prennent une nouvelle position dans l’espace monde. Il s’agit d’un remapping géométrique immédiat, pas d’un resampling conservatif.

Conséquences :

- la masse apparente peut varier ;
- une vitesse stockée conserve sa valeur en unités monde par seconde ;
- les structures peuvent paraître compressées ou étirées ;
- la pression précédente devient incohérente et doit être vidée ;
- le curl-noise dépendant de l’aspect doit être recalculé.

Pour une comparaison reproductible, modifier le domaine puis utiliser **Vider volume**. Le reset vide la pression immédiatement et annule le clear différé prévu pour un changement métrique, afin de ne pas exécuter deux nettoyages successifs.

## Fit à l’émetteur

Le fit automatique ajoute des marges :

```text
largeur    = max(8, tailleX + 4)
hauteur    = max(10, tailleY + 10)
profondeur = max(10, tailleZ + 6)
```

Le centre `X/Z` suit le centre de la boîte monde, dans les limites de l’UI. Le bas du domaine suit l’altitude basse de l’émetteur avec une marge de 0,5 unité, sans passer sous le sol de référence.

## Précision

Le ratio affiché est :

```text
max(Δx, Δy, Δz) / min(Δx, Δy, Δz)
```

Interprétation proposée :

- `≤ 1,5` : équilibré pour ce prototype ;
- `1,5 – 2,5` : utilisable avec perte directionnelle visible ;
- `> 2,5` : préférer un profil ou un domaine mieux proportionné.

Ces seuils sont des règles d’ingénierie pour le prototype, pas des seuils scientifiques validés.

## Suite

Le futur gestionnaire de domaine devra ajouter :

- résolution indépendante par axe ;
- estimation mémoire avant allocation ;
- resampling conservatif optionnel ;
- conditions de bord ouvertes/fermées ;
- domaines attachés à plusieurs émetteurs ;
- grille sparse ou briques actives pour les grandes scènes.
