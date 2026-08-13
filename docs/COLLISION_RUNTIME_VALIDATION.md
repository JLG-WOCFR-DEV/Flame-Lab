# Validation runtime des collisions

**Version active :** `0.6.6-alpha.3`  
**Statut :** instrumentation implémentée et testée hors navigateur ; exécution WebGPU réelle encore requise.

## Objectif

Le voxelizer et les contrats statiques ne suffisent pas à vérifier qu’un champ collision produit réellement une frontière correcte après compilation TSL et exécution WebGPU. Cette tranche ajoute une validation explicitement déclenchée par l’utilisateur afin de mesurer :

- la vitesse normale entrant dans le solide ;
- un flux normal surfacique estimé ;
- la proportion d’échantillons qui dépassent un seuil de pénétration ;
- la quantité de fumée échantillonnée dans la fraction solide ;
- la vitesse résiduelle dans le solide ;
- les normes de divergence dans le fluide et près de l’interface ;
- la stabilité des reconstructions répétées et le comportement du cache LRU.

Aucune lecture GPU n’est exécutée dans la boucle par frame.

## Procédure utilisateur

Le panneau **Solides et collisions** expose trois actions :

```text
Mesurer + 1 rebuild
Valider ×10
Stress ×50
```

Chaque suite :

1. exige un champ collision actif et prêt ;
2. suspend l’avancement de la simulation ;
3. vide éventuellement le cache CPU pour créer une première reconstruction froide ;
4. force le nombre demandé de reconstructions ;
5. collecte les durées extraction, hash, cache, voxelisation et publication CPU ;
6. attend la fin des commandes GPU déjà soumises ;
7. copie ponctuellement velocity, dye et divergence vers trois buffers de lecture ;
8. analyse les données dans un Worker dédié ;
9. reprend la simulation sans rattrapage temporel.

Le rapport peut être exporté séparément, ou inclus dans le rapport runtime global `schemaVersion: 25`.

## Échantillonnage de l’interface

Les champs fluides proviennent des textures `RGBA16F` du solveur. Les champs d’occupation, de géométrie et d’apertures proviennent des trois textures collision `RGBA8`. La normale de diagnostic reste issue de la SDF, même lorsque le solveur utilise le mode contour :

```text
solid field
R  occupation binaire
G  frontière
B  distance signée remappée
A  fraction solide heuristique

solid geometry
RGB  normale sortante encodée
A    validité de la normale
```

Le diagnostic interpole les champs d’occupation et de géométrie en coordonnées normalisées. Un poids d’interface combine :

- le marqueur de frontière ;
- la proximité de la fraction solide avec `0,5` ;
- la validité de la normale.

Pour limiter le coût CPU, la grille fluidique peut être sous-échantillonnée. Le pas exact est écrit dans `sampleStride`.

## Flux normal estimé

Avec une normale sortante normalisée \(\mathbf n\) et une vitesse \(\mathbf u\) :

\[
u_n = \mathbf u \cdot \mathbf n
\]

La composante pénétrante vaut :

\[
u_{in} = \max(0, -u_n)
\]

La composante sortante vaut :

\[
u_{out} = \max(0, u_n)
\]

L’aire de l’échantillon est approximée par l’aire projetée du bloc cartésien :

\[
A \approx |n_x|\,\Delta y\Delta z
+ |n_y|\,\Delta x\Delta z
+ |n_z|\,\Delta x\Delta y
\]

Le rapport fournit alors :

```text
inwardNormalFluxEstimate
outwardNormalFluxEstimate
netNormalFluxEstimate
meanInwardNormalVelocity
rmsNormalVelocity
maximumInwardNormalVelocity
```

Ces valeurs sont des diagnostics de régression. Elles ne sont pas des intégrales cut-cell exactes.

## Pénétration

Un échantillon est considéré pénétrant lorsque :

\[
u_{in} > \varepsilon_v
\]

Le seuil par défaut est `1e-3` unité monde par seconde. Le rapport fournit le nombre et le ratio d’échantillons concernés.

## Fumée dans le solide

La masse de fumée diagnostique est calculée à partir de la densité échantillonnée et du volume physique associé à chaque bloc :

\[
M = \sum \rho\,V
\]

La contribution interne utilise la fraction solide heuristique \(f_s\) :

\[
M_{solid} = \sum \rho\,f_s\,V
\]

Le ratio `smokeInsideSolidRatio` est utile pour détecter une régression de nettoyage ou de backtrace. Il ne remplace pas un bilan de masse conservatif.

## Divergence

Le rapport calcule `L1`, `L2` et `L∞` :

- dans la fraction fluide ;
- autour de l’interface pondérée.

La divergence provient du champ réellement produit par le solveur. Elle n’est pas recalculée sur CPU.

## Stress des reconstructions

Chaque reconstruction conserve :

```text
cacheHit
totalMilliseconds
extractionMilliseconds
hashMilliseconds
cacheRestoreMilliseconds
voxelizationMilliseconds
uploadMilliseconds
collisionRevision
solidVoxelCount
triangleCount
leakRisk
```

La synthèse fournit minimum, p50, p95 et maximum. Lorsqu’un cache froid est demandé, le comportement attendu pour une géométrie stable est généralement :

```text
première reconstruction  miss
reconstructions suivantes hit
```

Un nombre supérieur de misses déclenche un avertissement, sans rendre automatiquement la suite invalide : une modification de signature ou une éviction légitime peut l’expliquer.

## Worker et annulation

L’analyse CPU utilise `collisionDiagnostics.worker.ts`. Lorsque les Workers ne sont pas disponibles, un fallback asynchrone exécute le même module pur sur le thread principal.

Le client protège :

- les requêtes concurrentes ;
- l’annulation par génération ;
- le teardown React ;
- les résultats tardifs ;
- la terminaison du Worker.

## Limites

Cette validation ne prouve pas :

- la conservation locale des flux ;
- la conformité d’une formulation cut-cell ;
- une condition de non-pénétration exacte sur la surface triangulaire ;
- la validité scientifique d’un incendie réel ;
- la conservation de quantité de mouvement ou d’énergie ;
- la performance GPU de la voxelisation CPU.

Le résultat dépend de la reconstruction SDF voxelisée, du profil, du domaine, du champ instantané et du sous-échantillonnage.

## Critères proposés pour la baseline navigateur

Les seuils ci-dessous sont des objectifs de régression, à confirmer sur les fixtures cube, plan ouvert, théière et GLB :

```text
valeurs non finies                     0
cache froid ×10                        1 miss attendu, puis hits
reconstructions ×50                    aucune erreur ni dérive de voxels
smokeInsideSolidRatio                  aussi proche de 0 que possible
penetrationSampleRatio                 stable et décroissant avec les corrections
maximumInwardNormalVelocity            borné et documenté
Divergence interface L∞                stable pour un profil donné
session de dix minutes                 pas de device loss ni croissance non bornée
```

Ces seuils ne seront promus en critères chiffrés qu’après une baseline Windows 11 + Chrome/Edge + NVIDIA reproductible.

Une campagne de stress complète correspond à cinquante reconstructions successives sur une géométrie et une signature stables.
