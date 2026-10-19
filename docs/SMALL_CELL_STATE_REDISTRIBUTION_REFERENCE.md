# Référence de redistribution d’état pour petites cellules — `0.6.6-alpha.3`

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

## Statut

Implémenté comme **oracle CPU déclenché par l’utilisateur** pour la redistribution d’état scalaire. **Le solveur GPU expérimental reste distinct de cet oracle** d’état : le mode `redistribute-rhs` emploie un gather TSL à un anneau sur le RHS de pression, et le mode `redistribute-rhs-ownership` reprend les voisinages recouvrants CSR pour le **RHS de pression uniquement** (pas la fumée / température / quantité de mouvement). Le clamp reste le mode de runtime par défaut.

Comparaison navigateur macOS (user-triggered) :

```bash
npm run small-cell-tri-compare:browser
# oracle primaire : runSmallCellConservationStudy({ grid: 'fluid-resampled' })
```

Méthode de rapport : `clamp-vs-one-ring-gather-vs-wsr-oracle-v2`.

- **Oracle fluide** (`grid: 'fluid-resampled'`) : même resample linéaire collision→fluide
  que le diagnostic GPU RHS ; exerce les partial cells issues de l’upsample.
- **Oracle collision** (défaut historique) : souvent vacuous (0 small cell) sur
  champs SDF quantifiés RGBA8.
- One-ring gather ≠ WSR à voisinages recouvrants ; pas de claim de parité cell-wise
  GPU↔oracle.

## Problème traité

Une cellule cut-cell dont la fraction fluide est très faible peut amplifier les termes divisés par le volume fluide et imposer une contrainte de pas de temps sévère. Le clamp existant :

```text
V_effectif = max(V_fluide, V_min)
```

stabilise le calcul, mais modifie localement le bilan pondéré par le volume. Le jalon ajoute une référence de type **Weighted State Redistribution** afin de mesurer ce compromis avant toute intégration au chemin GPU.

## Méthodes identifiées

```text
voisinages
open-face-priority-overlapping-neighborhood-v1

redistribution
equal-ownership-weighted-state-redistribution-v1
```

La méthode construit des voisinages recouvrants autour des cellules sous le seuil. Elle privilégie les cellules :

1. reliées par une face suffisamment ouverte ;
2. possédant une fraction fluide plus élevée ;
3. proches de la petite cellule ;
4. choisies dans un ordre déterministe en cas d’égalité.

La construction s’arrête lorsque :

- le volume fluide cumulé atteint la cible ;
- le nombre maximal de cellules est atteint ;
- le rayon maximal est atteint ;
- aucun voisin admissible ne subsiste.

## Pondération des voisinages recouvrants

Une cellule peut appartenir à plusieurs voisinages. Son poids dans chaque voisinage est divisé par son nombre d’appartenances :

\[
w_{i,N}=\frac{V_i}{m_i}
\]

où :

- \(V_i\) est la fraction fluide de la cellule ;
- \(m_i\) est son nombre d’appartenances aux voisinages, en incluant son propre état régulier.

Chaque voisinage produit une moyenne pondérée. Les contributions sont ensuite recombinées avec la même règle d’appartenance. Cette construction conserve la somme pondérée par le volume à l’erreur d’arrondi près, préserve un état constant et reste une combinaison convexe des valeurs d’entrée.

## Cas manufacturé

Le rapport utilise :

```text
zero-sum-cut-cell-pressure-rhs-v1
```

Il génère un champ déterministe à somme brute nulle, puis compare :

```text
champ brut
→ division par la fraction fluide réelle

clamp actuel de référence
→ division par max(fraction fluide, seuil)

redistribution pondérée
→ champ brut puis redistribution conservative
```

Les métriques comprennent :

- erreur relative de masse pondérée du clamp ;
- erreur relative de masse après redistribution ;
- ratio du pic `L∞` ;
- ratio de variation totale à travers les faces ouvertes ;
- erreur maximale sur un état constant ;
- respect des bornes min/max du champ d’entrée ;
- cellules petites résolues ou non résolues ;
- taille et recouvrement des voisinages ;
- durée CPU.

## Intégration applicative

```text
packedApertures RGBA8 courant
→ copie CPU déjà conservée par le runtime collision
→ SmallCellStudyClient
→ smallCellStudy.worker.ts
→ runSmallCellConservationStudy()
→ rapport JSON schema 1
```

Aucun readback GPU supplémentaire n’est requis : l’étude utilise le champ `packedApertures` CPU qui a servi à publier la texture collision.

L’interface fournit :

```text
Étudier les petites cellules
Exporter l’étude
Effacer
```

L’API navigateur `apiVersion: 10` expose :

```js
await window.__FLAME_LAB_TEST_API__.waitUntilReady();
const report = await window.__FLAME_LAB_TEST_API__
  .runSmallCellConservationStudy();
```

Le résultat est aussi publié dans :

```text
window.__FLAME_LAB_SMALL_CELL_STUDY_RESULT__
flame-lab:small-cell-study-complete
```

## Staleness

Un rapport devient obsolète lorsque changent :

- la révision du champ collision ;
- le mode d’aperture demandé ;
- le mode actif après fallback ;
- la méthode de construction des apertures.

## Limites

### Faisabilité GPU préconstruite (CPU)

Chaque rapport d’étude inclut désormais `gpuPrebuildFeasibility`
(`csr-overlapping-neighborhood-gpu-prebuild-feasibility-v1`) :

- layout CSR proposé : offsets + membres + ownership `1/m_i` ;
- **rebuild uniquement** quand `collisionRevision` change (jamais par frame) ;
- comparaison taille voisinage recouvrant vs one-ring cartésien ;
- budget mémoire (octets i32/f32) et clamp recommandé de taille max (16) ;
- étapes suivantes GPU (opt-in, fallback clamp) — **pas encore implémentées**.

Cette section **n’active pas** de WSR GPU. Le runtime reste clamp par défaut +
gather one-ring expérimental.

Cette tranche ne fournit pas :

- une Weighted State Redistribution complète dans les kernels TSL ;
- des voisinages recouvrants et une ownership pass sur GPU (seulement étude CSR) ;
- une redistribution des flux advectifs ;
- une conservation locale d’ordre élevé ;
- une méthode multi-étapes avec reconstruction de gradients ;
- une preuve de stabilité du solveur complet ;
- une validation GPU ou navigateur ;
- une fusion de cellules ;
- une conservation de quantité de mouvement ou d’énergie ;
- une thermochimie de combustion.

La référence applique une moyenne d’état scalaire sur un cas manufacturé. Elle sert maintenant d’oracle séparé pour évaluer la première expérimentation GPU `open-face-weighted-pressure-rhs-gather-v1`. Elle ne doit pas être confondue avec ce gather simplifié.


## Relation avec la passe GPU expérimentale

| Propriété | Oracle CPU | Passe GPU opt-in |
|---|---|---|
| Méthode | `equal-ownership-weighted-state-redistribution-v1` | `open-face-weighted-pressure-rhs-gather-v1` |
| Voisinage | recouvrant, rayon configurable | six voisins cartésiens |
| Ownership | oui | non |
| Quantité | état scalaire manufacturé | RHS de pression pré-normalisé |
| Exécution | Worker CPU, utilisateur | TSL, chaque sous-pas lorsqu’activé |
| Défaut runtime | non | non, clamp par défaut |

Voir [`SMALL_CELL_GPU_RHS_REDISTRIBUTION.md`](SMALL_CELL_GPU_RHS_REDISTRIBUTION.md).

## Références documentaires

- Berger, M. J. et Giuliani, A., *A state redistribution algorithm for finite volume schemes on cut cell meshes*, 2020.
- Giuliani, A., *A weighted state redistribution algorithm for embedded boundary grids*, Journal of Computational Physics, 2022.
- Giuliani, A., *A new provably stable weighted state redistribution algorithm*, 2023.
- Documentation AMReX Embedded Boundaries sur les petites cellules et la redistribution.

## Commandes

```bash
npm run small-cell:check
npm run small-cell:behavior
npm run small-cell:benchmark
```

## Snapshot de benchmark de génération

Le snapshot [`SMALL_CELL_BENCHMARK_GENERATION.json`](SMALL_CELL_BENCHMARK_GENERATION.json) a été produit dans l’environnement de génération avec une répétition par profil sur un champ synthétique déterministe. Il doit être utilisé uniquement pour comparer des révisions sur une même machine. Les temps observés allaient d’environ 75 ms en Safe à 206 ms en High ; ils ne représentent ni le Worker navigateur ni le coût GPU.
