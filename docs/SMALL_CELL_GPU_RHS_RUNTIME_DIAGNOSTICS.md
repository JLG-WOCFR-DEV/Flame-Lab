# Diagnostic runtime du RHS GPU des petites cellules — `0.6.6-alpha.3`

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

## Objet

Ce jalon ajoute un diagnostic **explicitement déclenché par l’utilisateur** pour comparer, à partir du même état de vitesse pré-projection, les deux opérateurs actuellement disponibles dans Volume3D :

```text
clamp
└── normalisation locale par max(fraction fluide, seuil)

redistribute-rhs
└── redistribution à un anneau du RHS extensif
   └── normalisation par la fraction fluide stabilisée
```

La méthode du rapport est :

```text
dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1
```

Le miroir CPU de redistribution conserve l’identifiant :

```text
open-face-weighted-pressure-rhs-gather-v1
```

Ce diagnostic complète les tests statiques et l’oracle CPU. Il ne les remplace pas et ne constitue pas encore une validation navigateur/GPU réussie : celle-ci doit être exécutée sur la machine cible.

## Source physique comparée

Les deux chemins sont rejoués sur la même texture de vitesse :

```text
velocityB
└── vitesse pré-projection du dernier sous-pas terminé
```

Le diagnostic ne fait pas avancer la simulation. Il suspend temporairement la boucle temporelle, sauvegarde `pressureA`, exécute les deux chemins, puis restaure la pression et l’opérateur sélectionné dans les contrôles.

La séquence est :

```text
attendre les soumissions GPU précédentes
→ freeze + seed advection non projetée + impulse pure-write velocityB
→ sauvegarder pressureA par copie GPU → GPU
→ divergence-raw en mode clamp
→ boost pure-write du RHS extensif dans pressureB
→ readback du RHS brut
→ divergence-finalize clamp
→ itérations Jacobi clamp
→ readback divergence + pression clamp
→ restaurer pressureA sauvegardé
→ divergence-raw en mode redistribute-rhs
→ divergence-finalize redistribué
→ mêmes itérations Jacobi
→ readback divergence + pression redistribuées
→ restaurer pressureA et le mode courant
→ reconstruire le champ de divergence courant
```

La texture de sauvegarde est détruite dans un `finally`, y compris lorsqu’une erreur survient après son allocation. Une copie incomplète n’est jamais utilisée comme état de restauration valide.

## Cinq readbacks ponctuels

Le diagnostic lit cinq textures 3D `RGBA16F` :

```text
1. RHS brut extensif stocké temporairement dans pressureB
2. divergence clamp
3. pression clamp
4. divergence redistribuée
5. pression redistribuée
```

Chaque texture est copiée avec un `bytesPerRow` aligné sur 256 octets, puis mappée après soumission. Seul le canal `R` est décodé pour les calculs scalaires.

Le rapport encode explicitement :

```json
{
  "readback": {
    "textureCount": 5,
    "format": "rgba16float",
    "explicitUserTriggeredReadback": true
  },
  "interpretation": {
    "perFrameReadback": false
  }
}
```

Aucun `mapAsync()` n’est ajouté à la boucle par frame.

## Reconstruction CPU de la géométrie runtime

Le champ collision est stocké à une résolution potentiellement différente de la grille fluide. Le diagnostic reconstruit donc, sur CPU, la géométrie exactement selon la convention d’échantillonnage utilisée par Three.js/WebGPU :

```text
coordonnée normalisée uvw
→ coordonnée texel = uvw × taille - 0,5
→ interpolation linéaire des huit texels
→ clamp-to-edge
→ décodage RGBA8
```

Le module :

```text
src/volume/runtimeApertureSampling.ts
```

reconstruit :

- la fraction fluide de chaque cellule de simulation ;
- les ouvertures partagées des faces X, Y et Z ;
- les faces extérieures du domaine, considérées ouvertes.

La méthode est identifiée par :

```text
threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1
```

## RHS extensif et conservation globale

La passe `volume/divergence-finalize` écrit un champ normalisé. Le diagnostic reconstruit le RHS extensif selon :

\[
B_i = D_i\,\max(\alpha_i,\alpha_{\min})
\]

avec :

- \(D_i\) : divergence finale lue sur GPU ;
- \(\alpha_i\) : fraction fluide reconstruite ;
- \(\alpha_{\min}\) : seuil actif de stabilisation.

L’erreur de conservation globale est calculée relativement à la norme L1 du RHS brut :

\[
\varepsilon_{\mathrm{cons}}
=
\frac{\left|\sum_i B_i^{\mathrm{sortie}}-\sum_i B_i^{\mathrm{brut}}\right|}
{\max\left(10^{-12},\sum_i |B_i^{\mathrm{brut}}|\right)}
\]

Cette normalisation reste interprétable lorsque la somme signée globale du RHS est proche de zéro.

## Comparaison avec le miroir CPU

Le miroir CPU reçoit le **RHS brut déjà quantifié par le readback RGBA16F**. Il compare donc le résultat GPU à l’état effectivement écrit et relu, pas à une valeur intermédiaire TSL non quantifiée.

Les métriques comprennent :

```text
MAE
RMSE
L∞
biais signé
erreur L1 relative
nombre d’échantillons modifiés
```

Cette comparaison ne prouve pas que le WGSL généré est textuellement ou algébriquement identique au TypeScript de référence. Elle mesure l’écart observable sur les champs lus.

## Résidu de pression

Pour chaque chemin, le diagnostic évalue l’opérateur de pression à apertures sur le champ de pression obtenu :

\[
r_i = L(p)_i - D_i\,\max(\alpha_i,\alpha_{\min})
\]

Le rapport produit des normes :

```text
ensemble des cellules fluides
├── L1
├── L2
└── L∞

petites cellules fluides seulement
├── L1
├── L2
└── L∞
```

Il calcule également les ratios redistribué/clamp pour `L2` et `L∞` lorsque le dénominateur est significatif.

Le résultat dépend du nombre d’itérations Jacobi courant. Il ne s’agit pas d’une preuve de convergence asymptotique.

## Obsolescence

Le panneau marque un rapport comme obsolète lorsque change au moins un des éléments suivants :

```text
collisionRevision
mode d’aperture demandé
mode d’aperture actif
méthode d’aperture
fraction fluide minimale
ouverture minimale de transfert
force de redistribution
nombre pair d’itérations de pression
profil ou génération du runtime
```

Un rebuild de collision incrémente aussi la génération du diagnostic. Un résultat tardif issu d’une ancienne géométrie est rejeté.

## Rapport et API navigateur

Le rapport autonome utilise :

```text
schemaVersion: 1
```

Le rapport runtime général passe à :

```text
schemaVersion: 25
```

L’API navigateur passe à :

```text
apiVersion: 10
```

Exemple :

```js
await window.__FLAME_LAB_TEST_API__.waitUntilReady();

const report = await window.__FLAME_LAB_TEST_API__
  .runSmallCellGpuRhsDiagnostic();

console.log(report.redistributed.gpuRelativeConservationError);
console.log(report.redistributed.gpuVsCpuMirror.relativeL1Error);
console.log(report.redistributed.pressureResidual.allFluidCells.l2);
```

Le résultat est aussi publié dans :

```text
window.__FLAME_LAB_SMALL_CELL_GPU_RHS_RESULT__
flame-lab:small-cell-gpu-rhs-complete
```

## Commandes de contrôle

```bash
npm run runtime-aperture:behavior
npm run small-cell-gpu:check
npm run small-cell-gpu:behavior
npm run small-cell-gpu-diagnostic:check
npm run small-cell-gpu-diagnostic:behavior
```

Les tests couvrent :

- interpolation linéaire RGBA8 coarse-to-fine ;
- clamp-to-edge et faces extérieures ouvertes ;
- décodage du canal rouge RGBA16F avec padding ;
- conservation globale sur une fixture synthétique ;
- comparaison GPU synthétique / miroir CPU ;
- résidus de pression finis ;
- cas sans petite cellule ;
- RHS de somme globale presque nulle ;
- contrats de lifecycle, API et absence de readback par frame.

## Limites

Ce diagnostic ne prouve pas :

- la conservation locale cut-cell ;
- la conservation de quantité de mouvement ou d’énergie ;
- une Weighted State Redistribution complète ;
- la redistribution des scalaires ou de la vitesse ;
- la parité formelle entre TSL, WGSL généré et oracle CPU ;
- la convergence du Jacobi pour toutes les géométries ;
- le comportement sur Chrome/Edge/NVIDIA tant que la gate navigateur n’a pas été exécutée.

Le **clamp reste le mode par défaut**. `redistribute-rhs` demeure expérimental et opt-in.
