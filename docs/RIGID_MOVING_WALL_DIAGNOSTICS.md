# Diagnostic de flux relatif à une paroi rigide mobile

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

Version active : **`0.6.6-alpha.3`**.

Le mode `selected-rigid` possède maintenant un diagnostic propre aux frontières mobiles. Les anciens diagnostics de collision restent formulés dans la pose statique de référence et sont donc toujours bloqués pendant un warp rigide. Le nouveau chemin mesure explicitement la vitesse du fluide **relative à la paroi** :

```text
warped-reference-sdf-relative-moving-wall-flux-v1
```

## Objectif

Pour une normale sortante `n`, une vitesse fluide `u` et une vitesse de paroi `u_wall`, le diagnostic distingue :

```text
vitesse normale absolue = u · n
vitesse normale relative = (u - u_wall) · n
```

Une pénétration pertinente pour une paroi mobile correspond à :

```text
max(0, -(u - u_wall) · n)
```

Le rapport conserve aussi la mesure absolue. Une paroi avançant dans un fluide immobile peut ainsi avoir un flux absolu nul, mais un flux relatif entrant non nul.

## Données lues

L'opération est explicitement déclenchée par l'utilisateur. Elle attend les soumissions GPU en cours puis effectue un **readback ponctuel** de trois textures `RGBA16F` :

```text
velocityA
smoke + temperature + age courant
divergence
```

Les deux champs collision `RGBA8` restent déjà disponibles côté CPU :

```text
solid field
├── occupation
├── frontière
├── distance signée
└── fraction solide

solid geometry
├── normale de référence
└── validité
```

Aucun readback n'est ajouté à la boucle par frame ou par sous-pas.

## Reconstruction de l'interface mobile

Chaque centre de cellule courant est ramené vers la pose de référence avec la même transformation rigide inverse que le runtime TSL :

```text
x_reference = M_reference × inverse(M_current) × x_current
```

Le champ `RGBA8` est échantillonné par interpolation trilinéaire, `clamp-to-edge`. La normale de référence est ensuite tournée vers la pose courante.

Cette interface est la **SDF de référence warpée**. Elle n'est pas une reconstruction géométrique cut-cell mobile exacte.

## Vitesse de paroi

La vitesse rigide est :

```text
u_wall(x) = v + omega × (x - c)
```

Le diagnostic applique ensuite le couplage configuré :

```text
u_wall_coupled = collisionWallCoupling × u_wall
```

Les valeurs suivantes sont archivées :

- vitesse linéaire et angulaire ;
- vitesse RMS et maximale de la paroi ;
- activation éventuelle des clamps linéaire et angulaire ;
- couplage de paroi ;
- glissement tangentiel ;
- pose de référence et pose courante.

## Flux et pénétration

L'aire locale est estimée depuis la normale et les dimensions physiques du bloc échantillonné :

```text
A ≈ |nx| ΔyΔz + |ny| ΔxΔz + |nz| ΔxΔy
```

Elle est pondérée par la frontière et la fraction d'interface reconstruite. Le rapport fournit, pour le fluide absolu et le fluide − paroi :

- flux entrant ;
- flux sortant ;
- flux net ;
- vitesse normale entrante moyenne ;
- vitesse normale RMS ;
- vitesse entrante maximale ;
- nombre et ratio d'échantillons pénétrants.

Le flux reste une estimation surfacique échantillonnée, pas une intégrale conservative sur une interface mobile exacte.

## Mesures dans le solide warpé

Le rapport inclut également :

- fumée intégrée totale ;
- fumée pondérée par la fraction solide ;
- ratio de fumée dans le solide ;
- température intégrée dans le solide ;
- vitesse fluide RMS dans le solide ;
- vitesse relative RMS dans le solide ;
- vitesse de paroi RMS dans le solide.

Ces mesures détectent notamment une régression du push-out SDF, de la projection relative ou du nettoyage des scalaires.

## Divergence

Les normes suivantes sont calculées depuis la texture de divergence produite par le solveur :

```text
fluide
├── L1
├── L2
└── L∞

interface mobile
├── L1
├── L2
└── L∞
```

Le diagnostic ne reconstruit pas la divergence à partir de la vitesse sur CPU.

## Sous-échantillonnage

Le coût CPU est borné par défaut à environ `750 000` centres de cellule. Lorsque la grille dépasse ce budget, un pas 3D déterministe est choisi et archivé dans :

```text
sampleStride
sampledCellCount
```

Le rapport ajoute un avertissement lorsqu'un sous-échantillonnage est utilisé.

## Worker et lifecycle

La chaîne est :

```text
RigidMotionDiagnosticsClient
├── rigidMotionDiagnostics.worker.ts
└── fallback asynchrone
    └── rigidMotionBoundaryDiagnostics.ts
```

Elle couvre :

- annulation lors d'une nouvelle pose de référence ;
- reconstruction du champ collision ;
- reset ;
- changement de profil ou de backend ;
- teardown React ;
- résultat tardif d'une ancienne génération.

## Interface et API navigateur

Dans **Solides et collisions → Mouvement du solide** :

```text
Mesurer flux relatif
Exporter paroi
```

API navigateur `apiVersion: 10` :

```js
await window.__FLAME_LAB_TEST_API__.waitUntilReady();

const report = await window.__FLAME_LAB_TEST_API__
  .runRigidMotionBoundaryDiagnostic();

console.log(report.relativeToWall.penetrationSampleRatio);
console.log(report.relativeToWall.inwardFluxEstimate);
```

Le résultat est aussi publié dans :

```text
window.__FLAME_LAB_RIGID_MOTION_RESULT__
flame-lab:rigid-motion-diagnostic-complete
```

Le rapport autonome utilise `schemaVersion: 1`. Le rapport runtime général passe à `schemaVersion: 25`.

## Commandes de validation

```bash
npm run rigid-motion-diagnostic:check
npm run rigid-motion-diagnostic:behavior
```

Les tests comportementaux couvrent :

- fluide immobile avec paroi mobile ;
- fluide suivant exactement la paroi ;
- couplage de paroi à 50 % ;
- flux absolu contre flux relatif ;
- vitesse relative dans le solide ;
- fallback sans Worker.

## Limites

Ce diagnostic ne fournit pas :

- une intégration cut-cell mobile exacte ;
- une conservation locale démontrée ;
- une vitesse propre de plusieurs obstacles ;
- un couplage dynamique à deux voies avec un moteur de corps rigides ;
- une validation scientifique de combustion ;
- une mesure GPU sans installation et exécution navigateur réelles.

La gate suivante reste une exécution Windows 11, Chrome/Edge et NVIDIA avec translation, rotation, plusieurs couplages de paroi, free-slip/no-slip, cinquante mouvements et un soak de dix minutes.

## Gate suivante

```text
0.6.6-browser-scripted-rigid-motion-campaign-validation
```

Elle doit exécuter le diagnostic sous Windows 11, Chrome/Edge et NVIDIA avec translation, rotation, couplages 0/0,5/1, free-slip/no-slip relatif, cinquante mouvements et un soak de dix minutes.

## Répétition le long d'une trajectoire

Le diagnostic unitaire `warped-reference-sdf-relative-moving-wall-flux-v1` est maintenant orchestré par `scripted-relative-wall-trajectory-campaign-v1` sur une trajectoire `smooth-out-and-back-rigid-trajectory-v1`. Chaque phase utilise des readbacks ponctuels, jamais par frame, puis le rapport agrège les extrema et percentiles. Voir [`RIGID_MOTION_VALIDATION_CAMPAIGN.md`](RIGID_MOTION_VALIDATION_CAMPAIGN.md).

Gate active : `0.6.6-browser-scripted-rigid-motion-campaign-validation`.
