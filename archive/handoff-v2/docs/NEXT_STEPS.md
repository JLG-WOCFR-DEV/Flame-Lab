# Suite après le jalon 0.3 — index des deux tracks

Ce fichier historique indiquait auparavant que le low-Mach était immédiatement le jalon 0.4. La découverte de l’exemple volumétrique Three.js a changé l’ordre produit, sans supprimer la trajectoire scientifique.

## Prochaine étape effective

```text
PR-000 baseline Planar2D v0.3
→ PR-001 reproductibilité/CI
→ PR-002 provenance Three.js r185
→ PR-003 parité Volume3D isolée
```

Voir :

- `docs/BASELINE_RUNBOOK.md` ;
- `docs/PR_SEQUENCE.md` ;
- `docs/ROADMAP_REVISED.md` Track A.

## Suite Planar2D research-grade

Le plan low-Mach est maintenu comme Track B :

### B1 — Low-Mach à densité variable

1. enthalpie transportée ;
2. densité, masse molaire et produits ;
3. source de divergence thermodynamique `S_thermo` ;
4. contrainte `∇·u = S_thermo` ;
5. projection `∇·(1/ρ ∇p)` ;
6. coefficients variables multigrille ;
7. bilans, positivité et résidu.

### B2 — Thermochimie tabulée

- tables Cantera `Z × c × Δh` ;
- fraction de mélange et variable de progrès ;
- extinction/réallumage ;
- calibration 1D.

### B3 — Conservation et frontières

- cut-cells/fractions ouvertes ;
- advection conservative ;
- diffusion ;
- solides thermiques.

### B4/B5 — Rendu et validation

- suie et émission physiquement informées ;
- diagnostics GPU ;
- convergence ;
- Cantera/FDS/PeleLMeX.

Voir `docs/PHYSICS_VALIDATION_PLAN.md` et Track B de la roadmap.
