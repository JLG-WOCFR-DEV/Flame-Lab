# Référence géométrique des fractions de face

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

Version : `0.6.6-alpha.3`  
Méthode : `plane-contour-even-odd-boolean-union-shared-face-v2`

## Objet

Construire sur CPU/Worker un champ de faces partagées indépendant de la SDF, puis comparer cette référence :

1. au champ reconstruit depuis la distance signée ;
2. au champ `packedApertures RGBA8` effectivement consommé par le solveur.

```text
openX : (Nx + 1) × Ny × Nz
openY : Nx × (Ny + 1) × Nz
openZ : Nx × Ny × (Nz + 1)
```

Une face interne n’est construite qu’une seule fois.

## Construction

Pour chaque axe et chaque plan cartésien :

```text
triangles candidats
→ intersection triangle / plan
→ segments 2D ou polygones coplanaires
→ fusion tolérante des extrémités
→ graphes de contours
→ boucles fermées et cavités pair/impair
→ union booléenne des polygones coplanaires
→ OR booléen contours / coplanaires
→ aire bloquée dans chaque rectangle de face
→ fraction ouverte
```

L’aire booléenne utilise `vertical-decomposition-even-odd-or-union-v1`.

Les métriques incluent :

- tests triangle/plan ;
- tests segment/segment ;
- intersections et bandes verticales ;
- boucles, chaînes ouvertes et nœuds non-manifold ;
- recouvrements coplanaires ;
- aire de double comptage supprimée ;
- différence avec l’ancien accumulateur signé/clampé.

## Comparaisons

Le rapport autonome utilise `schemaVersion: 2` et contient :

```text
comparison
└── référence vs SDF

activeSolverComparison
└── référence vs packedApertures décodé
```

Les indicateurs sont :

- MAE ;
- RMSE ;
- erreur maximale ;
- biais signé ;
- faces partielles ;
- désaccords ouvert/fermé ;
- ratios dans ±1 % et ±5 %.

L’action est déclenchée par l’utilisateur :

```js
await window.__FLAME_LAB_TEST_API__.waitUntilReady();
const report = await window.__FLAME_LAB_TEST_API__.runGeometricApertureReference();
```

Aucun calcul de référence ou readback n’est exécuté par frame.

## Fiabilité

Le statut fiable exige :

```text
aucun triangle non fini ignoré
aucune chaîne ouverte
aucun nœud non-manifold
```

Les surfaces coplanaires sont désormais traitées par union booléenne 2D. Cette amélioration ne constitue pas une union booléenne générale des meshes 3D et ne répare pas les auto-intersections.

## Intégration au solveur

La même référence de faces alimente le mode `geometric-cutcell` lorsqu’elle est fiable. Le champ est ensuite combiné aux volumes de cellules calculés par théorème de la divergence, quantifié et injecté dans le solveur.

```text
runtimeSolverIntegration: true
```

Le fallback automatique vers `sdf` reste obligatoire sur une géométrie ambiguë.

## Commandes

```bash
npm run polygon-boolean:behavior
npm run geometric-faces:check
npm run geometric-faces:behavior
npm run geometric-faces:benchmark
```
