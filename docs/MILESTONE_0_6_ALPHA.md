# Jalon 0.6 — géométrie, apertures et collisions

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

Version courante : **`0.6.6-alpha.3`**.

## Résultat actuel

Le backend Volume3D possède une chaîne collision statique inspectable et un premier mode rigide sélectionné :

```text
triangles monde
→ extraction coopérative et annulable
→ cache SHA-256/LRU ou Worker CPU
→ voxelisation SAT
→ coque / remplissage fermé
→ distance euclidienne anisotrope
→ normales sortantes
→ fractions de faces partagées
→ fraction fluide de cellule
→ divergence / pression / projection pondérées
```

Trois textures `RGBA8` restent synchronisées :

1. occupation, frontière, distance signée, fraction solide ;
2. normale sortante et validité ;
3. ouvertures +X/+Y/+Z et fraction fluide de cellule.

## Apports de `0.6.6-alpha.3`

### Campagne scriptée répétée

Le jalon actif ajoute `smooth-out-and-back-rigid-trajectory-v1` et `scripted-relative-wall-trajectory-campaign-v1`. La trajectoire aller-retour utilise le temps simulé, puis répète `warped-reference-sdf-relative-moving-wall-flux-v1` à plusieurs phases. Elle compare les vitesses analytiques et runtime, produit une capture près du pic de vitesse, classe le résultat avec `provisional-relative-wall-thresholds-v1` et restaure la scène ainsi que les champs `RGBA16F` disponibles.

Aucun readback de campagne n'est ajouté par frame. Le rapport autonome utilise `schemaVersion: 1`, le rapport runtime `schemaVersion 25` et l'API navigateur `apiVersion 9`.

Voir [`RIGID_MOTION_VALIDATION_CAMPAIGN.md`](RIGID_MOTION_VALIDATION_CAMPAIGN.md).

### Diagnostic de frontière relative à la paroi mobile, hérité de `0.6.6-alpha.2`



Le runtime peut maintenant mesurer directement le défaut de non-pénétration dans le repère de la paroi :

```text
warped-reference-sdf-relative-moving-wall-flux-v1
absolute normal velocity = u · n
relative normal velocity = (u - u_wall) · n
```

Trois champs `RGBA16F` sont lus ponctuellement après une action utilisateur : vitesse, fumée/température/âge et divergence. Les champs collision `RGBA8` de référence sont warpés sur CPU avec la même transformation rigide inverse que le shader. Le Worker produit les flux entrants/sortants absolus et relatifs, la fumée dans le solide, la vitesse relative intérieure, les normes de divergence et les avertissements de sampling.

Aucun readback n'est ajouté à la boucle par frame. Le rapport runtime passe à `schemaVersion 25`, l'API navigateur à `apiVersion 9`, et le diagnostic autonome utilise `schemaVersion 1`.

Voir [`RIGID_MOVING_WALL_DIAGNOSTICS.md`](RIGID_MOVING_WALL_DIAGNOSTICS.md).


### Solide rigide sélectionné avec warp du champ collision

Le runtime peut conserver un champ voxelisé à une pose de référence et l'échantillonner depuis une pose courante par :

```text
reference-field-rigid-warp-moving-wall-v1
x_reference = M_reference × inverse(M_current) × x_current
```

La condition de paroi emploie :

```text
u_wall(x) = v + omega × (x - c)
```

La divergence remplace progressivement le flux fluide par le flux de paroi lorsque l'ouverture se ferme. La projection travaille sur la vitesse relative à la paroi, puis réinjecte la vitesse rigide. Les ouvertures mobiles utilisent :

```text
warped-sdf-face-fraction-v1
```

Le champ directionnel `packedApertures RGBA8` n'est pas tourné. Le mode exige un seul émetteur sélectionné, une translation/rotation rigide et une échelle uniforme constante. Toute modification d'échelle force un rebuild.

Les diagnostics statiques existants refusent le mode rigide sélectionné. Les protocoles de baseline et de calibration forcent temporairement `collisionMotionMode = static`, car leurs oracles CPU restent exprimés dans la pose de référence. Une validation relative à la paroi mobile est réservée à la gate navigateur.

Aucun readback ni aucune revoxelisation n'est ajouté par frame. Le rapport runtime passe à `schemaVersion 25`.

Voir [`RIGID_MOVING_SOLIDS.md`](RIGID_MOVING_SOLIDS.md).

### Sweep de convergence de pression

Le moteur peut maintenant rejouer plusieurs budgets Jacobi sur un état unique :

```text
same-rhs-same-warm-start-jacobi-iteration-sweep-v1
```

La séquence est :

```text
velocityB pré-projection
→ sauvegarde GPU → GPU de pressureA
→ volume/divergence-raw une seule fois
→ volume/divergence-finalize une seule fois
→ readback ponctuel RHS + divergence
→ restauration du même warm start pour chaque budget
→ 2 / 4 / 6 / 8 / 12 / 16 itérations Jacobi
→ readback ponctuel de pressureA
→ résidus CPU à coefficients variables
→ restauration finale de pressureA
```

Le diagnostic mesure :

- les résidus `L1`, `L2` et `L∞` sur toutes les cellules fluides ;
- les mêmes résidus sur les petites cellules ;
- la variation de pression après retrait de la jauge additive ;
- les ratios de résidu par rapport au premier point ;
- les hausses non monotones ;
- le premier retour décroissant ;
- les volumes de readback et les durées CPU.

La recommandation :

```text
lowest-iteration-within-residual-floor-tolerance-v1
```

sélectionne le premier budget situé dans 15 % du plancher `L2` et 25 % du plancher `L∞` mesurés. Elle est propre à l’état capturé et ne constitue pas une tolérance CFD absolue.

Aucun readback n’est exécuté par frame. Le rapport autonome utilise `schemaVersion: 1`, le rapport runtime général `schemaVersion: 25`, et l’API navigateur passe à `apiVersion: 10`.

Voir [`PRESSURE_CONVERGENCE_DIAGNOSTICS.md`](PRESSURE_CONVERGENCE_DIAGNOSTICS.md).

Commandes :

```bash
npm run pressure-convergence:check
npm run pressure-convergence:behavior
```

### Diagnostic runtime clamp / redistribution

Le moteur conserve le diagnostic :

```text
dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1
```

Il sauvegarde `pressureA`, exécute successivement `clamp` puis `redistribute-rhs` sur la même vitesse pré-projection, lit cinq textures `RGBA16F`, puis restaure la pression et l’opérateur sélectionné.

Le champ collision est rééchantillonné selon :

```text
threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1
```

Ce diagnostic mesure conservation globale du RHS, écart GPU/mirror CPU et résidus de pression. Il reste distinct du sweep de convergence, qui compare plusieurs nombres d’itérations sur un seul opérateur actif.

Voir [`SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md`](SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md).

### Redistribution GPU expérimentale du RHS

Le solveur propose :

```text
clamp             mode par défaut
redistribute-rhs  mode opt-in expérimental
```

La méthode TSL :

```text
open-face-weighted-pressure-rhs-gather-v1
```

scinde la divergence en :

```text
volume/divergence-raw
volume/divergence-finalize
```

Le chemin ajoute un dispatch par sous-pas. Il ne redistribue ni fumée, ni température, ni vitesse, ni quantité de mouvement et ne constitue pas une Weighted State Redistribution complète.

### Oracle CPU Weighted State Redistribution

L’oracle à voisinages recouvrants reste :

```text
open-face-priority-overlapping-neighborhood-v1
equal-ownership-weighted-state-redistribution-v1
zero-sum-cut-cell-pressure-rhs-v1
```

Le solveur GPU expérimental reste distinct de cet oracle.

## Apports géométriques hérités

### Union booléenne 2D des surfaces coplanaires

```text
plane-contour-even-odd-boolean-union-shared-face-v2
vertical-decomposition-even-odd-or-union-v1
```

La région bloquée d'une face est calculée par règle pair/impair sur les contours, combinée par OR avec l'union des polygones coplanaires.

### Mode cut-cell cohérent v2

```text
shared-face-boolean-union-divergence-volume-v2
```

Le mode associe faces partagées polygonales et fractions de cellule obtenues par moments orientés et théorème de la divergence. En cas d'ambiguïté :

```text
requestedMode = geometric-cutcell
activeMode    = sdf
fallbackApplied = true
```

### Cohérence du packing runtime

```text
rgba8-shared-face-cell-volume-operator-consistency-v1
```

Le contrôle passe par le packer réellement employé par le runtime, vérifie la demi-marche de quantification et exécute un oracle de pression borné à 131 072 cellules.

## Rapport et calibration

Le rapport runtime passe à :

```text
schemaVersion 25
```

Il distingue :

- le mode de stabilisation actif ;
- le clamp par défaut ;
- le gather GPU expérimental ;
- l'oracle CPU à voisinages recouvrants ;
- les limites de conservation de chaque méthode.

Le sweep `2 / 5 / 10 / 20 / 35 %` force le mode `clamp`. Une calibration clamp est marquée non applicable lorsque le runtime actif utilise `redistribute-rhs`.

## Critères de sortie statiques

```text
union des polygones dupliqués et superposés
fractions partagées X/Y/Z
volumes par divergence
packing RGBA8 réel
fallback cut-cell → SDF
RHS brut + finalize TSL
conservation CPU du gather à un anneau
clamp par défaut et mode expérimental opt-in
absence de readback par frame
warp rigide de référence et vitesse de paroi relative
```

Commandes principales :

```bash
npm run polygon-boolean:behavior
npm run cutcell-packed:behavior
npm run cutcell:behavior
npm run small-cell:behavior
npm run small-cell-gpu:check
npm run small-cell-gpu:behavior
npm run rigid-motion:check
npm run rigid-motion:behavior
```

## Non-objectifs

`0.6.6-alpha.3` ne fournit pas :

- une Weighted State Redistribution GPU complète ;
- une ownership pass ou des voisinages recouvrants GPU ;
- une redistribution conservative des flux advectifs ;
- une redistribution des scalaires ou de la quantité de mouvement ;
- une fusion conservative des petites cellules ;
- une conservation locale de quantité de mouvement ou d'énergie ;
- plusieurs parois mobiles, des parois déformables ou un couplage bidirectionnel ;
- une preuve formelle de parité entre le TSL, le WGSL généré et le miroir CPU ;
- une validation du shader TSL sur GPU réel ;
- une combustion fuel/O₂ ou une extinction physique.

## Gate active

```text
0.6.6-browser-scripted-rigid-motion-campaign-validation
```

Elle doit exécuter sur Windows 11, Chrome/Edge et NVIDIA le solide rigide sélectionné en translation et rotation, mesurer la pénétration relative, le flux normal, la divergence, les clamps et le coût GPU, vérifier l’absence de rebuild/readback par frame, puis compléter par cinquante mouvements/rebuilds et un soak de dix minutes. Les diagnostics Jacobi et clamp/redistribution restent des régressions obligatoires.
