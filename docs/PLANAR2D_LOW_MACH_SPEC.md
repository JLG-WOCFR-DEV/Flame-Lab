# Spécification Track B — Planar2D low-Mach

**Statut :** plan research-grade, après métriques B0.

## 1. Pourquoi ne pas modifier immédiatement v0.3

Le solveur actuel impose `∇·u = 0` à densité constante. Avant d’introduire densité variable et thermodynamique, il faut mesurer divergence, résidu, conservation, advection et frontières sur le socle existant.

## 2. Variables cibles

Sur grille MAC :

```text
u, v faces
pressure correction cell-centered
rho
enthalpy h
fuel Yf
oxygen Yo
products/progress
soot
mixture molecular weight optional
```

## 3. Modèle low-Mach

Masse :

\[
\partial_t \rho + \nabla\cdot(\rho u)=0
\]

Espèces :

\[
\partial_t(\rho Y_k)+\nabla\cdot(\rho uY_k)
=\nabla\cdot(\rho D_k\nabla Y_k)+\dot\omega_k
\]

Enthalpie :

\[
\partial_t(\rho h)+\nabla\cdot(\rho uh)
=\nabla\cdot(k\nabla T)+\dot q_{chem}-\dot q_{loss}
\]

Projection :

\[
\nabla\cdot\left(\frac{\Delta t}{\rho}\nabla\pi\right)
=\nabla\cdot u^* - S_{thermo}
\]

Le terme `S_thermo` est dérivé du modèle thermodynamique, pas un bruit visuel.

## 4. Ordre d’implémentation

### B0 — métriques

- réduction L2/L∞ divergence ;
- résidu pression ;
- min/max/NaN ;
- masse scalaires ;
- cas manufacturés.

### B1 — densité advectée sans réaction complexe

- équation d’état simplifiée ;
- coefficient `1/rho` aux faces ;
- Poisson variable ;
- tests solution manufacturée.

### B2 — enthalpie et source de divergence

- conversion h↔T ;
- expansion thermique ;
- ordre splitting documenté ;
- conservation.

### B3 — espèces/réaction

- transport conservatif borné ;
- réaction globale puis table ;
- renormalisation contrôlée ;
- positivity preserving.

### B4 — Cantera tables

- génération offline ;
- version du mécanisme ;
- axes `Z,c,Δh` ;
- interpolation GPU ;
- validation 1D.

### B5 — frontières/cut-cells

- volume/face fractions ;
- opérateur variable ;
- flux thermique ;
- solides.

## 5. Multigrille variable

Le multigrille actuel à coefficient constant ne peut pas être simplement renommé. Il faut :

- définir coefficients de faces ;
- opérateur discret ;
- restriction/prolongation cohérentes ;
- lisseur adapté ;
- traitement des frontières ;
- null space/pression moyenne ;
- cas manufacturé avec `rho(x,y)`.

## 6. Transport

BFECC borné reste utile pour le visuel mais n’est pas strictement conservatif. Pour les espèces :

- comparer finite-volume/MacCormack conservatif ;
- limiter sans casser la somme ;
- mesurer bilan ;
- éventuellement conserver deux modes `visual` et `conservative` clairement nommés.

## 7. Thermochimie tabulée

Cantera reste hors runtime. Pipeline :

```text
mechanism + cases
→ generate tables
→ validate monotonicity/ranges
→ compress/quantize if needed
→ versioned asset
→ GPU interpolation
```

Le preset stocke l’identifiant et le hash de la table.

## 8. Validation

- flamme prémélangée 1D ;
- counterflow ;
- jet de diffusion 2D ;
- Bunsen ;
- obstacle froid ;
- O₂ limité ;
- convergence 160²/320²/640² ;
- bilans mass/energy.

## 9. Claims

Jusqu’à validation B4/B5 : « solveur low-Mach expérimental » uniquement. Les erreurs, cas et résolutions sont publiés avec toute comparaison.
