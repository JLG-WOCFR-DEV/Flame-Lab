# Fractions volumiques géométriques cohérentes

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

Version active : **`0.6.6-alpha.3`**.

## Méthode active

```text
shared-face-boolean-union-divergence-volume-v2
```

Le mode `geometric-cutcell` associe :

```text
faces partagées géométriques
+ volumes de cellules issus des mêmes triangles orientés
→ champ packedApertures RGBA8 cohérent
```

Les surfaces coplanaires sont traitées par union booléenne 2D avant le calcul des ouvertures de faces. Les cavités utilisent la règle pair/impair sur les contours fermés.

## Volumes par théorème de la divergence

Chaque triangle candidat est clippé contre l’AABB d’une cellule. Le polygone obtenu est triangulé en éventail, puis son moment de surface orienté est accumulé.

Trois estimations indépendantes sont calculées :

\[
V_x = \int_{\partial\Omega} x n_x\,dA,
\quad
V_y = \int_{\partial\Omega} y n_y\,dA,
\quad
V_z = \int_{\partial\Omega} z n_z\,dA
\]

Le consensus utilise :

```text
median(Vx, Vy, Vz)
```

L’écart entre axes sert de diagnostic de fermeture et d’orientation.

## Orientation

Le volume orienté global du triangle soup détermine le signe attendu :

```text
orientation correcte
→ intégration directe

orientation globale inversée
→ correction automatique

volume orienté quasi nul
→ champ non fiable
```

Une cavité fermée reste possible lorsque son winding est opposé à celui de l’enveloppe extérieure.

## Publication ou fallback

Le champ est déclaré fiable si :

- la référence de faces est fermée et manifold ;
- l’orientation est déterminée ;
- aucune valeur non finie n’est produite ;
- les estimations axiales restent cohérentes ;
- les clamps restent acceptables ;
- l’erreur de volume global reste bornée lorsque le mesh est contenu dans le domaine.

Sinon :

```text
requestedMode = geometric-cutcell
activeMode    = sdf
fallbackApplied = true
```

La raison est exposée dans l’interface et dans le rapport runtime `schemaVersion: 25`.

## Packing runtime

Le champ compact contient :

```text
RGB  ouvertures partagées +X / +Y / +Z
A    fraction fluide de la cellule
```

Le diagnostic `rgba8-shared-face-cell-volume-operator-consistency-v1` vérifie la borne de quantification et, sur les petites grilles, la perturbation d’un opérateur de pression manufacturé.

Voir [`PACKED_CUTCELL_CONSISTENCY.md`](PACKED_CUTCELL_CONSISTENCY.md).

## Limites

Cette construction ne fournit pas encore :

- une union booléenne 3D générale de plusieurs meshes ;
- une fusion conservative de petites cellules ;
- une redistribution locale de masse ou quantité de mouvement ;
- une conservation locale stricte ;
- des parois mobiles ;
- une validation GPU de l’opérateur TSL.

## Tests

```bash
npm run cutcell:check
npm run cutcell:behavior
npm run cutcell-packed:behavior
npm run polygon-boolean-cutcell:check
```

Les cas incluent cube aligné, cube décalé, winding inversé, cavité imbriquée, plan ouvert, packing RGBA8 et budgets triangle/plan, triangle/cellule et segment/segment.
