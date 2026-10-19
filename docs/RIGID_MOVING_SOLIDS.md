# Solide rigide mobile sélectionné — Flame Lab 0.6.6-alpha.3

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

## Statut

Cette tranche introduit un premier obstacle mobile dans le backend Volume3D. Elle est expérimentale, désactivée par défaut et limitée à **un seul émetteur sélectionné**.

Les méthodes actives sont :

```text
reference-field-rigid-warp-moving-wall-v1
warped-sdf-face-fraction-v1
```

Le champ collision n'est pas revoxelisé à chaque image. La géométrie est voxelisée une fois à une pose de référence, puis le solveur échantillonne ce champ par un warp rigide inverse.

## Conditions d'activation

Le mode exige simultanément :

```text
collisions activées
source collision = Émetteur sélectionné seulement
mouvement du solide = Rigide sélectionné · warp expérimental
champ collision ready
émetteur sélectionné identique à celui de la référence
```

Une échelle non uniforme, nulle, négative ou modifiée après la capture de référence invalide le warp et déclenche une nouvelle voxelisation. Les transformations prises en charge sont :

```text
translation
rotation
échelle uniforme constante
```

Les `SkinnedMesh`, déformations de sommets, morph targets animés et plusieurs solides mobiles simultanés ne sont pas pris en charge.

## Warp du champ de référence

Soit une pose courante `M_current` et la pose de référence `M_reference`. Pour échantillonner la SDF au point monde courant `x`, le runtime applique :

```text
x_reference = M_reference × inverse(M_current) × x_current
```

Le shader utilise l'uniform :

```text
uCollisionCurrentToReference
```

Les normales de la SDF sont ramenées vers la pose courante par la rotation rigide inverse du mapping précédent. L'uniform complémentaire :

```text
uCollisionReferenceToCurrent
```

est conservé pour les diagnostics et transformations de vecteurs.

## Vitesse de paroi mobile

La paroi est considérée comme un corps rigide cinématique. Sa vitesse au point monde `x` est :

\[
\mathbf u_{wall}(\mathbf x)
=
\mathbf v
+
\boldsymbol\omega\times(\mathbf x-\mathbf c)
\]

avec :

```text
v      vitesse linéaire du centre
omega  vitesse angulaire
c      centre monde courant du solide
```

Les vitesses sont calculées à pas fixe, puis plafonnées par les contrôles :

```text
Vitesse linéaire maximale
Vitesse angulaire maximale
```

Le paramètre **Couplage vitesse paroi** multiplie la vitesse imposée au fluide. Les limites évitent qu'un drag brutal ou un saut de quaternion produise une impulsion extrême.

## Conditions aux limites

### Cellules solides

Une cellule entièrement solide reçoit la vitesse de paroi locale au lieu d'une vitesse nulle.

### Divergence

Pour une face partiellement ou totalement fermée :

```text
flux = ouverture × vitesse fluide
     + (1 - ouverture) × vitesse de paroi
```

La projection vise donc l'absence de pénétration **relative** entre le fluide et la paroi mobile, et non une vitesse monde nulle.

### Projection

Après soustraction du gradient de pression, le solveur travaille sur :

```text
u_relative = u_fluid - u_wall
```

La composante relative entrant dans le solide est retirée selon la normale SDF. Le paramètre de glissement conserve ou atténue la composante tangentielle relative :

```text
collisionSlip = 1  free-slip relatif
collisionSlip = 0  no-slip relatif approximatif
```

Le résultat final ajoute de nouveau `u_wall`.

## Apertures pendant le mouvement

Le champ directionnel `packedApertures RGBA8` a été construit dans le repère de référence. Ses canaux +X/+Y/+Z ne peuvent pas être simplement tournés sans reconstruire une représentation tensorielle ou des faces orientées.

Le mode mobile ne tourne donc pas les faces directionnelles packées. Il reconstruit les ouvertures à partir de la fraction solide de la SDF warpée, aux centres des faces courantes :

```text
warped-sdf-face-fraction-v1
```

Cette méthode est continue et peu coûteuse, mais elle est moins précise que les modes statiques `geometric-contour` ou `geometric-cutcell`. Elle est explicitement décrite comme une approximation SDF mobile, pas comme une cut-cell géométrique animée.

## Interaction utilisateur

En mode statique :

```text
drag ou rotation
→ champ collision dirty
→ nouvelle voxelisation
```

En mode rigide sélectionné :

```text
drag ou rotation
→ mise à jour des matrices de warp
→ vitesse de paroi calculée au sous-pas suivant
→ pas de revoxelisation continue
```

Lorsque la simulation est en pause, la pose courante est validée comme nouvelle pose précédente afin d'éviter une impulsion au redémarrage.

## Lifecycle

```text
build collision
→ capture de la pose de référence
→ mouvement rigide actif
→ translation / rotation
→ échantillonnage warpé
→ modification d'échelle ou sélection incompatible
→ désactivation immédiate
→ collision dirty
→ rebuild
```

Le runtime expose :

```text
mode demandé
état actif
méthode de mouvement
méthode d'aperture
émetteur de référence
révision collision de référence
vitesse linéaire et angulaire
clamps déclenchés
couplage de paroi
raison de fallback
```

Le rapport général utilise `schemaVersion: 25`.

## Coût et mémoire

Le mode ne crée pas de nouveau volume 3D permanent. Il ajoute principalement :

```text
matrices et vecteurs uniforms
calcul de pose CPU à pas fixe
sampling SDF transformé dans les passes existantes
```

Il n'ajoute :

```text
aucun readback par frame
aucune revoxelisation par frame
aucun nouveau GPUDevice
aucun buffer de champ mobile dupliqué
```

Le coût GPU supplémentaire provient surtout des transformations matrice/point, de la reconstruction SDF des ouvertures et du calcul de vitesse de paroi.

## Limites

Cette tranche ne fournit pas :

```text
plusieurs obstacles mobiles simultanés
solide déformable ou animé par skinning
échelle variable
SDF continuellement reconstruite
cut-cells géométriques mobiles
fractions de face tournées exactes
vitesse de paroi conservative de production
couplage bidirectionnel fluide/solide
forces et couples appliqués au solide
contacts solide/solide
combustion physique ou extinction thermochimique
```

Le solide est cinématique : il influence le fluide, mais le fluide ne modifie pas son mouvement.

## Diagnostic relatif à la paroi mobile

Le mode rigide possède maintenant son propre diagnostic utilisateur :

```text
warped-reference-sdf-relative-moving-wall-flux-v1
```

Il compare le flux absolu `u · n` au flux relatif `(u - u_wall) · n`, mesure la pénétration relative, la fumée dans le solide warpé et la divergence à l'interface. Il utilise trois readbacks `RGBA16F` ponctuels et un Worker ; aucun readback n'est exécuté par frame.

Voir [`RIGID_MOVING_WALL_DIAGNOSTICS.md`](RIGID_MOVING_WALL_DIAGNOSTICS.md).

## Compatibilité des diagnostics existants

Les diagnostics historiques de frontière, d'apertures, de petites cellules, de RHS GPU et de convergence Jacobi utilisent encore les champs collision CPU/GPU **dans la pose de référence statique**. Ils ne doivent pas être interprétés comme des mesures de la paroi actuellement warpée.

Le runtime refuse donc explicitement ces opérations lorsque `collisionMotionMode = selected-rigid` :

```text
mesure de frontière collision
campagne collision 1 / 10 / 50
étude conservative des petites cellules
diagnostic runtime du RHS GPU
balayage de convergence de pression
référence géométrique des apertures
```

La baseline navigateur et le sweep de calibration imposent temporairement :

```text
collisionMotionMode = static
```

puis restaurent la scène utilisateur. Cette politique évite de comparer un champ warpé dans le shader à une géométrie CPU restée dans le repère de référence.

La gate navigateur `0.6.6-browser-scripted-rigid-motion-campaign-validation` devra exécuter et calibrer les métriques spécifiques à la paroi mobile désormais implémentées, exprimées relativement à `u_wall`, avant de lever cette restriction.

## Validation locale

```bash
npm run rigid-motion:check
npm run rigid-motion:behavior
npm run validate:project
```

Les tests purs couvrent :

- translation et rotation inverse du warp ;
- rotation des normales ;
- équivalence des signes de quaternion ;
- vitesse angulaire connue ;
- plafonnement des vitesses ;
- vitesse de paroi `v + omega × r` ;
- projection free-slip et no-slip relative.

## Gate navigateur

La gate active est :

```text
0.6.6-browser-scripted-rigid-motion-campaign-validation
```

Elle devra exécuter sur Windows 11, Chrome/Edge et NVIDIA :

```text
translation lente / rapide
rotation lente / rapide
free-slip / no-slip
couplage 0 / 0,5 / 1
cube fermé
théière
GLB fermé
pause / reprise
50 mouvements et rebuilds forcés
soak 10 minutes
```

Les mesures à archiver seront :

- pénétration relative à la paroi ;
- flux normal relatif ;
- divergence à l'interface ;
- fumée dans le solide ;
- stabilité des vitesses et absence de `NaN` ;
- coût compute GPU ;
- comparaison au champ statique après rebuild ;
- absence de device loss et de fuite de ressources.

## Campagne scriptée de régression

Le solide sélectionné peut être animé par `smooth-out-and-back-rigid-trajectory-v1`, puis mesuré avec `scripted-relative-wall-trajectory-campaign-v1`. La campagne utilise le temps simulé, conserve le même champ collision de référence, restaure la pose initiale et tente de restaurer la scène et les champs. Voir [`RIGID_MOTION_VALIDATION_CAMPAIGN.md`](RIGID_MOTION_VALIDATION_CAMPAIGN.md).

Gate active : `0.6.6-browser-scripted-rigid-motion-campaign-validation`.
