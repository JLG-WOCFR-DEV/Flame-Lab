# Diagnostic de convergence de pression — `0.6.6-alpha.3`

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

## Objet

Le solveur Volume3D utilise une projection de pression Jacobi à coefficients variables. Le nombre d’itérations est un compromis direct entre :

- réduction de la divergence résiduelle ;
- stabilité des petites cellules ;
- coût compute GPU ;
- réactivité du navigateur.

Le diagnostic de ce jalon mesure la convergence **sur un même état du solveur**, au lieu de comparer des frames différentes. Sa méthode est identifiée par :

```text
same-rhs-same-warm-start-jacobi-iteration-sweep-v1
```

La recommandation utilise :

```text
lowest-iteration-within-residual-floor-tolerance-v1
```

## Protocole

Le diagnostic est déclenché explicitement par l’utilisateur. Il ne s’exécute jamais dans la boucle par frame.

```text
velocityB du dernier sous-pas terminé
→ freeze + seed advection non projetée
→ fixture manufactured pure-write (impulse velocityB)
→ sauvegarde GPU → GPU de pressureA
→ calcul unique de divergence-raw (RHS operator-consistent depuis velocityB)
→ calcul unique de divergence-finalize
→ readback ponctuel du RHS brut et de la divergence
→ pour chaque nombre d’itérations demandé
   ├── restauration du même pressureA initial
   ├── exécution de N itérations Jacobi
   └── readback ponctuel de pressureA
→ calcul CPU des résidus
→ restauration finale de pressureA
→ restauration du mode courant de stabilisation
```

La fixture pure-write évite le piège TSL `texture3D` + `textureStore` sur la même
`Storage3DTexture` (WGSL invalide sans sampler). L’impulse seule produit un RHS
compatible avec l’opérateur de pression ; un boost post-raw (overwrite `pressureB`)
stagne le résidu et n’est plus sur le chemin diagnostic par défaut.

Les valeurs par défaut sont :

```text
2 / 4 / 6 / 8 / 12 / 16 itérations
```

Les valeurs entrantes sont :

- bornées entre 2 et 64 ;
- arrondies à un nombre pair ;
- dédupliquées ;
- triées dans l’ordre croissant.

## Invariants de comparaison

Chaque point du sweep utilise :

- le même champ `velocityB` pré-projection ;
- le même RHS de pression ;
- la même divergence finalisée ;
- le même warm start `pressureA` ;
- la même géométrie d’apertures ;
- le même mode de stabilisation des petites cellules ;
- la même fraction fluide minimale.

Le diagnostic ne laisse pas la pression correspondant au dernier point testé dans le solveur. L’état initial est restauré dans un bloc `finally`, y compris lorsqu’un readback ou un calcul de rapport échoue.

## Readbacks

Le rapport lit :

```text
2 textures fixes
├── RHS brut
└── divergence finalisée

N textures variables
└── une pression par nombre d’itérations
```

Pour le sweep par défaut :

```text
8 textures RGBA16F
```

Le format est `rgba16float`. La quantification half-float fait partie du résultat observé. Le rapport enregistre :

- le nombre de textures ;
- le volume total d’octets ;
- le temps CPU de préparation ;
- le temps CPU cumulé des chemins de pression ;
- le temps CPU total.

Ces durées CPU incluent l’orchestration et les attentes de readback. Elles ne remplacent pas des timestamp queries GPU par passe.

## Reconstruction CPU de la géométrie

Le champ collision `RGBA8` peut être plus grossier que la grille fluide. Le diagnostic utilise le même miroir CPU que le diagnostic du RHS :

```text
threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1
```

Il reconstruit à la grille fluide :

- la fraction fluide des cellules ;
- les ouvertures partagées X ;
- les ouvertures partagées Y ;
- les ouvertures partagées Z.

Les faces extérieures du domaine sont considérées ouvertes, comme dans le runtime.

## Résidu de pression

Pour chaque pression lue, le diagnostic évalue l’opérateur à coefficients variables utilisé par l’oracle CPU :

\[
r = A p - b
\]

Il rapporte séparément :

```text
toutes les cellules fluides
├── L1
├── L2
├── L∞
└── nombre d’échantillons

petites cellules fluides
├── L1
├── L2
├── L∞
└── nombre d’échantillons
```

Le seuil des petites cellules est `collisionMinimumFluidFraction`.

## Jauge de pression et variation entre points

La pression n’est définie qu’à une constante additive près : cette **jauge additive** doit être retirée avant comparaison. Avant de comparer deux snapshots, le diagnostic retire donc une moyenne pondérée par la fraction fluide :

\[
\bar p =
\frac{\sum_i \alpha_i p_i}{\sum_i \alpha_i}
\]

Les métriques de variation entre deux points du sweep utilisent cette pression normalisée :

- erreur absolue moyenne ;
- RMSE ;
- erreur maximale ;
- biais signé ;
- erreur relative L1 ;
- nombre de cellules modifiées.

## Recommandation

Le diagnostic cherche d’abord le meilleur échantillon mesuré selon le résidu `L2`, puis `L∞` en cas d’égalité.

Le nombre recommandé est le premier point qui reste :

```text
à moins de 15 % du plancher L2
et
à moins de 25 % du plancher L∞
```

Lorsque le dernier point testé est recommandé, le rapport émet un avertissement : le sweep devrait être étendu avant de conclure.

Le rapport signale aussi :

- les hausses de résidu L2 supérieures à 2 % ;
- le premier point où l’amélioration L2 devient inférieure à 5 % ;
- un RHS presque nul ;
- l’absence de petite cellule ;
- les valeurs non finies.

Cette recommandation est une heuristique propre :

- à l’état fluide capturé ;
- au profil de grille ;
- au mode d’aperture ;
- au mode de stabilisation ;
- au navigateur et au GPU une fois exécutée réellement.

## Interface

Dans **Solides et collisions** :

```text
Balayer Jacobi
Exporter convergence
```

La carte affiche :

- le nombre d’itérations recommandé ;
- le plancher L2/L∞ ;
- le point où ce plancher est atteint ;
- les retours décroissants ;
- les hausses de résidu ;
- le nombre de petites cellules ;
- le nombre et la taille des readbacks ;
- un tableau par nombre d’itérations ;
- les avertissements et l’état d’obsolescence.

Le rapport devient obsolète si changent :

- la révision collision ;
- le mode demandé ou actif d’aperture ;
- la méthode d’aperture ;
- la stabilisation des petites cellules ;
- la fraction fluide minimale ;
- le temps simulé courant.

## API navigateur

L’API passe à `apiVersion: 10` :

```js
await window.__FLAME_LAB_TEST_API__.waitUntilReady();

const report = await window.__FLAME_LAB_TEST_API__
  .runPressureConvergenceDiagnostic([2, 4, 6, 8, 12, 16]);

console.log(report.recommendedIterations);
console.log(report.residualFloor);
console.table(report.samples.map((sample) => ({
  iterations: sample.iterations,
  residualL2: sample.residual.allFluidCells.l2,
  residualLInf: sample.residual.allFluidCells.lInf,
})));
```

Le résultat est aussi publié dans :

```text
window.__FLAME_LAB_PRESSURE_CONVERGENCE_RESULT__
flame-lab:pressure-convergence-complete
```

Le téléchargement est disponible via :

```js
window.__FLAME_LAB_TEST_API__
  .downloadLatestPressureConvergenceDiagnostic();
```

## Schémas

```text
rapport autonome de convergence   schemaVersion: 1
rapport runtime général           schemaVersion: 25
API navigateur                    apiVersion: 10
```

Le rapport runtime inclut le dernier diagnostic, le contexte courant et un marqueur `staleAgainstCurrentRuntime`.

## Tests

```bash
npm run pressure-convergence:check
npm run pressure-convergence:behavior
```

Le test comportemental couvre :

- normalisation des nombres d’itérations ;
- même RHS sur tous les points ;
- réduction du résidu sur un cas manufacturé ;
- calcul du plancher ;
- recommandation déterministe ;
- variation de pression sans ambiguïté de jauge ;
- cas sans petite cellule ;
- avertissements.

## Limites

Ce diagnostic ne prouve pas :

- la parité exacte entre l’opérateur CPU et le WGSL généré par TSL ;
- une convergence multigrille ;
- une tolérance CFD absolue ;
- la précision scientifique de la simulation ;
- la conservation locale cut-cell ;
- la convergence pour tous les états de flamme ;
- le coût GPU sans timestamp query réellement disponible.

Il fournit un protocole reproductible pour choisir un budget Jacobi à partir d’un état réel du solveur et préparer la baseline navigateur.
