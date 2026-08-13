# Spécification progressive — combustion et extinction causales

**Statut :** roadmap A6/B1–B5, non implémenté dans Volume3D.

## 1. Séparation des niveaux

### Niveau C0 — parité visuelle

```text
density/smoke
reduced temperature/fire visual
age/lifespans
```

Arrêt de l’émetteur uniquement.

### Niveau C1 — réaction gazeuse réduite

```text
fuel
O₂
products/progress
enthalpy or reduced temperature
soot
```

Réaction globale bornée, extinction par manque de réactif.

### Niveau C2 — solide combustible

```text
surface/solid fuel
solid temperature
moisture optional
pyrolysis rate
char/burned fraction
```

Le gaz combustible est produit causalement par le solide.

### Niveau C3 — eau/refroidissement

```text
droplets
water mass
vapor
latent heat
solid/gas cooling
```

Extinction locale par baisse d’énergie et de pyrolyse.

## 2. Variables C1 proposées

Par voxel :

```text
Y_fuel
Y_o2
Y_products or progress c
h or T_reduced/T_kelvin selon modèle
Y_soot
rho future low-Mach
```

Invariants :

- valeurs finies ;
- fractions non négatives ;
- somme contrôlée si fractions massiques ;
- réaction bornée par réactif limitant ;
- énergie libérée liée à la quantité consommée ;
- aucun fuel créé par clamp numérique.

## 3. Réaction globale initiale

Pour un MVP VFX physiquement inspiré :

```text
extent = min(fuel available, oxygen available / stoichiometricRatio)
reacted = extent * rate(T, mixing) * dt, bounded by extent
fuel -= reacted
o2 -= stoichiometricRatio * reacted
products += productRatio * reacted
enthalpy += heatRelease * reacted
soot += sootYield(phi, T) * reacted
```

Les coefficients doivent être nommés comme paramètres de modèle, pas constantes universelles.

## 4. Ignition et extinction

### Ignition

- température/enthalpie au-dessus d’un seuil ;
- fuel et O₂ suffisants ;
- ou source d’ignition explicite ;
- hystérésis possible pour éviter flicker.

### Extinction

Condition persistante, par exemple :

```text
heat release < epsilon
AND pyrolysis < epsilon
AND no reignition condition
FOR a defined window
```

Causes enregistrées : fuel depleted, oxygen starved, cooling, water, inerting.

## 5. Solide C2

Modèle de première étape :

```text
solid heat capacity
surface heat flux
ignition threshold
pyrolysis Arrhenius or calibrated curve
remaining fuel
char fraction
```

Couplage :

```text
volume radiation/convection → solid heating
solid pyrolysis → gas fuel emission
reaction → heat back to solid/volume
char → reduced conductivity/pyrolysis modifier future
```

Pour le premier incrément, une texture UV de surface peut être plus simple qu’un volume solide complet, mais ses limites sur seams et topologie sont documentées.

## 6. Eau C3

Gouttelettes lagrangiennes simplifiées :

- position/vitesse/rayon/masse/température ;
- gravité/drag ;
- collision surface ;
- transfert de masse/chaleur ;
- évaporation bornée ;
- vapeur injectée ;
- chaleur latente retirée ;
- réduction de température et pyrolyse.

Ne pas modéliser « eau » par un alpha bleu ou une simple baisse arbitraire sans bilan annoncé.

## 7. Rendu

- feu lumineux piloté par chaleur/réaction et suie ;
- fumée pilotée par suie/produits ;
- vapeur séparée ;
- couleur blackbody/LUT avec unités/calibration claires ;
- compositing non utilisé pour masquer des bilans instables.

## 8. Validation

### C1

- cellule bien mélangée ;
- stœchiométrie ;
- fuel-limited/O₂-limited ;
- positivité ;
- énergie ;
- extinction starvation.

### C2

- plaque chauffée ;
- délai ignition ;
- masse solide restante ;
- arrêt par depletion/refroidissement.

### C3

- goutte chaude/froide simplifiée ;
- conservation masse eau/vapeur ;
- énergie latente ;
- baisse de pyrolyse ;
- extinction locale et non globale artificielle.

## 9. UI

Afficher séparément :

```text
Emission source
Ignition source
Fuel remaining
O₂
Heat release
Solid temperature
Pyrolysis
Water flow
Vapor
Extinction cause
```

L’UI grise les champs non modélisés au lieu d’afficher des valeurs fictives.
