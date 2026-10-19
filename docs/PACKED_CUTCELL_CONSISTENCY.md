# Cohérence du packing cut-cell `RGBA8` — `0.6.6-alpha.3`

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

## Contrat runtime

Le solveur Volume3D consomme un champ compact :

```text
R  ouverture de la face +X
G  ouverture de la face +Y
B  ouverture de la face +Z
A  fraction fluide de la cellule
```

Le mode `geometric-cutcell` construit d’abord des champs `Float32`, puis les quantifie en `uint8`. Le nouveau diagnostic :

```text
rgba8-shared-face-cell-volume-operator-consistency-v1
```

fait passer les champs par le **même packer** que le runtime, les décode et mesure la perturbation introduite.

## Erreur scalaire

Pour une quantification par arrondi :

\[
q(x)=\frac{\operatorname{round}(255x)}{255}
\]

l’erreur théorique maximale est approximativement :

\[
\frac{1}{2\times255}
\]

Le diagnostic rapporte séparément :

- erreur moyenne, RMS, maximale et biais des ouvertures de faces ;
- erreur moyenne, RMS, maximale et biais des fractions fluides ;
- respect ou non de la borne de demi-marche ;
- faces de frontière négative non représentables dans le packing positif.

Le stockage conserve une seule face positive par cellule. Les limites négatives du domaine sont implicitement ouvertes. Un solide touchant ces limites est donc signalé comme non représentable par ce contrat compact.

## Perturbation de l’opérateur de pression

Sur les petites grilles, le diagnostic construit une pression manufacturée, puis :

```text
opérateur Float32 source
→ divergence manufacturée
→ résidu source

même pression + même divergence
→ géométrie décodée RGBA8
→ résidu de l’opérateur quantifié
```

Les normes `L1`, `L2` et `L∞` permettent de distinguer :

- une erreur de stockage bornée ;
- son effet réel sur le stencil à coefficients variables.

L’oracle est limité par défaut à **131 072 cellules**. Au-delà, la vérification scalaire reste exécutée, mais l’oracle de pression est explicitement marqué « non exécuté » afin d’éviter des allocations `Float64` et un coût CPU disproportionnés pendant chaque reconstruction.

## Intégration

Les métriques remontent dans :

- `SolidVoxelizationMetrics` ;
- le panneau **Solides et collisions** ;
- le rapport runtime `schemaVersion: 25` ;
- le contrôle de fiabilité du champ cut-cell.

Commandes :

```bash
npm run cutcell-packed:behavior
npm run polygon-boolean-cutcell:check
npm run cutcell:behavior
```

## Portée

Ce diagnostic compare l’opérateur CPU de référence avant et après quantification. Il ne valide pas encore :

- le WGSL produit par TSL ;
- l’échantillonnage réel de la texture dans le navigateur ;
- les règles de précision du GPU ;
- la convergence effective du Jacobi WebGPU ;
- une comparaison bit à bit CPU/GPU.

Ces points restent dans la gate navigateur `0.6.6-browser-scripted-rigid-motion-campaign-validation`.
