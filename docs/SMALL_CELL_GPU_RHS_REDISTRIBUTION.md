# Redistribution GPU expérimentale du RHS de pression — `0.6.6-alpha.3`

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

## Statut

Le backend Volume3D propose désormais trois stabilisations des petites cellules :

```text
clamp
└── mode par défaut, historique et robuste

redistribute-rhs
└── passe TSL expérimentale one-ring, explicitement opt-in

redistribute-rhs-ownership
└── passe TSL expérimentale ownership CSR (gather inversé), opt-in
```

Les méthodes expérimentales sont identifiées par :

```text
open-face-weighted-pressure-rhs-gather-v1          (one-ring)
csr-ownership-weighted-pressure-rhs-gather-v1     (ownership CSR)
```

Elles ne sont pas activées lors du chargement d'une ancienne scène et ne remplacent pas automatiquement le clamp.

### Ownership CSR — prebuild + TSL opt-in

```text
csr-ownership-weighted-pressure-rhs-gather-v1
layout GPU : csr-recipient-gather-offsets-sources-weights-v1
```

- voisinages recouvrants CSR rebuild **uniquement** à la révision collision ;
- export scatter source-oriented (`exportNeighborhoodPlanCsrBuffers`) ;
- export gather recipient-oriented (`exportInvertedOwnershipGatherCsr`) pour le finalize TSL ;
- mode solver `redistribute-rhs-ownership` : bind storage buffers + gather dans
  `volume/divergence-finalize` ; **fallback clamp** si plan absent, collision non prête
  ou budget membership dépassé (troncature partielle possible) ;
- diagnostic user-triggered `clamp-one-ring-csr-ownership-gpu-divergence-parity-v2`
  (`runSmallCellOwnershipCsrDiagnostic`) : three-way CPU + finalize GPU ownership
  + readback divergence vs miroir CPU (UI + `__FLAME_LAB_OWNERSHIP_CSR_RESULT__`) ;
- clamp reste le défaut ; one-ring et ownership sont mutuellement exclusifs et opt-in.

## Problème traité

Avec une fraction fluide locale très faible, la normalisation directe du RHS de pression peut concentrer une variation importante dans une petite cellule :

\[
D_i = \frac{B_i}{\max(\alpha_i,\alpha_{\min})}
\]

où :

- \(B_i\) est le RHS discret avant normalisation par la fraction fluide ;
- \(\alpha_i\) est la fraction fluide de la cellule ;
- \(\alpha_{\min}\) est le seuil de stabilisation.

Le mode expérimental répartit d'abord \(B_i\) entre la cellule source et ses six voisines cartésiennes, puis applique la même normalisation stabilisée.

## Pipeline GPU

Le précédent passage de divergence est scindé en deux dispatches :

```text
volume/divergence-raw
├── flux de faces pondérés par les apertures
├── somme nette avant normalisation locale
└── écriture temporaire dans pressureB

volume/divergence-finalize
├── lecture du RHS brut de la cellule courante
├── si ownership actif → gather CSR inversé (offsets/sources/weights storage)
├── sinon si one-ring → gather 6 voisines cartésiennes
├── sinon → identité (clamp)
├── mélange clamp / redistribution (force × mode)
├── division par max(fraction fluide, seuil)
└── écriture dans divergence
```

`pressureA` conserve le warm start du solveur Jacobi. `pressureB` est utilisé comme scratch uniquement avant la première itération Jacobi, qui le réécrit ensuite.

Le coût structurel est donc :

```text
+1 dispatch compute par sous-pas
+ rebuild CSR CPU uniquement quand collisionRevision change (ownership)
```

## Pondération à un anneau

Pour une petite cellule source \(s\), le voisinage contient :

```text
source
+X / -X
+Y / -Y
+Z / -Z
```

Le poids propre est :

\[
w_{s\rightarrow s}=\max(\alpha_s,1/255)
\]

Le poids d'un voisin admissible \(j\) est :

\[
w_{s\rightarrow j}=A_{sj}\alpha_j
\]

où \(A_{sj}\) est l'ouverture partagée de la face. Une face inférieure au réglage `collisionSmallCellMinimumOpenFace` n'est pas utilisée.

Les poids d'une source sont normalisés :

\[
\widehat w_{s\rightarrow j}
=
\frac{w_{s\rightarrow j}}
{\sum_k w_{s\rightarrow k}}
\]

La somme du RHS discret avant normalisation est ainsi conservée en arithmétique idéale :

\[
\sum_i B_i^{\mathrm{redistribué}}
=
\sum_i B_i
\]

Le réglage `collisionSmallCellRedistributionStrength` permet un mélange continu :

\[
B_i^{\mathrm{effectif}}
=
(1-\lambda)B_i
+
\lambda B_i^{\mathrm{redistribué}}
\]

avec \(0\leq\lambda\leq1\).

## Couplage exact avec le Jacobi actuel

Le passage `volume/divergence-finalize` écrit :

\[
D_i = \frac{B_i^{\mathrm{effectif}}}{\alpha_i^{\mathrm{stabilisé}}}
\]

Le Jacobi reconstruit ensuite le terme extensif dans son numérateur :

\[
D_i\,\alpha_i^{\mathrm{stabilisé}} = B_i^{\mathrm{effectif}}
\]

Le seuil de fraction fluide reste donc utile pour le champ de divergence exposé, les diagnostics et la compatibilité avec l'opérateur existant, mais le RHS de pression effectivement soustrait est le RHS extensif redistribué. La comparaison navigateur devra mesurer séparément la divergence affichée, la convergence du Jacobi et la vitesse projetée, plutôt que d'interpréter le seuil comme une correction conservative complète.

## Contrôles

L'interface expose :

```text
Stabilisation petite cellule
├── Clamp local · défaut robuste
└── Redistribution RHS 1 anneau · expérimental

Force redistribution RHS
└── 0 à 1

Ouverture minimale de transfert
└── 0 à 0,25 dans l'interface
```

Le sweep historique `2 / 5 / 10 / 20 / 35 %` force volontairement le mode `clamp`, afin que ses résultats restent comparables aux campagnes précédentes. Une calibration clamp est marquée non applicable lorsque le runtime actif utilise `redistribute-rhs`.

## Oracle CPU miroir

Le module pur :

```text
src/volume/smallCellGpuRhsRedistribution.ts
```

reproduit le gather à un anneau sur des tableaux CPU. Il contrôle :

- la conservation de la somme discrète, normalisée par la norme L1 du RHS source afin de rester interprétable pour les champs globalement à somme nulle ;
- la parité entre une formulation CPU *scatter* par source et une formulation *gather* par destinataire correspondant au shader TSL ;
- l'identité lorsque la force vaut zéro ;
- l'identité lorsque le mode est désactivé ;
- les petites cellules isolées ;
- les champs réguliers ;
- les entrées non finies ;
- un champ 3D pseudo-aléatoire déterministe.

Commandes :

```bash
npm run small-cell-gpu:check
npm run small-cell-gpu:behavior
```

Le diagnostic utilisateur de `0.6.6-alpha.3` rejoue ce miroir contre les champs réellement lus sur GPU, sans readback par frame. Voir [`SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md`](SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md).

```bash
npm run runtime-aperture:behavior
npm run small-cell-gpu-diagnostic:check
npm run small-cell-gpu-diagnostic:behavior
```

## Rapport runtime

Le rapport général passe à :

```text
schemaVersion: 25
```

Il enregistre notamment :

```text
collision.faceApertures.smallCellStabilization
├── mode
├── méthode
├── force
├── ouverture minimale
├── quantité redistribuée
└── intention de conservation
```

Il distingue explicitement l'oracle CPU à voisinages recouvrants de la nouvelle passe GPU à un anneau.

## Limites

Cette tranche ne constitue pas une implémentation complète de Weighted State Redistribution :

- aucun plan de voisinages recouvrants n'est construit sur GPU ;
- aucune ownership pass n'est exécutée ;
- la fumée, la température, la vitesse et la quantité de mouvement ne sont pas redistribuées ;
- les flux advectifs ne sont pas rendus conservatifs ;
- seule la somme globale du RHS discret pré-normalisé est visée ;
- la conservation locale, l'énergie et le spectre turbulent ne sont pas garantis ;
- la normalisation finale utilise toujours la fraction fluide minimale ;
- la compilation TSL/WGSL et l'exécution WebGPU n'ont pas encore été validées dans le navigateur cible.

Le mode reste donc expérimental et opt-in jusqu'à la gate navigateur.

## Gate suivante

```text
0.6.6-browser-scripted-rigid-motion-campaign-validation
```

Elle doit comparer `clamp` et `redistribute-rhs` sur les mêmes scènes, profils et seuils, avec :

- pénétration normale ;
- flux entrant ;
- fumée dans le solide ;
- divergence à l'interface ;
- convergence Jacobi ;
- coût compute GPU ;
- stabilité sur cinquante reconstructions ;
- soak de dix minutes ;
- comparaison avec l'oracle CPU à voisinages recouvrants ;
- conservation globale du RHS relu ;
- écart au miroir CPU à un anneau ;
- résidus de pression clamp et redistribué.
