# Liquid CPU references

Pure CPU numerical and thermochemical oracles for the provisional liquid
module. Run bounded commands through Portly from the repository root:

```sh
portly temp 'npm run liquid-numerics:behavior' --path /Volumes/Dev/Code/ChatGPT-Flame-lab --name liquid-reference --timeout 30m
portly wait <returned-id>
```

- `behavior.mjs`: 16 elementary numerical contracts.
- `dynamic-behavior.mjs`: 4 coupled cold MAC/VOF cases.
- `thermo-behavior.mjs`: 7 spatial thermal cases on fixed liquid geometry.
- `thermal-mac-behavior.mjs`: 10 transport/initialization/contract cases using prescribed MAC
  velocities and the exact final liquid volume fluxes. No shader execution.
- `thermal-forces-behavior.mjs`: 8 pure reduced-force/bound cases, no GPU.
- `thermal-initial.mjs`: independent subcell phase energy initialization.
- `gpu-geometry-review.mjs`: f32 arithmetic PLIC comparison against clipping.
- `gpu-pressure-review.mjs`: f64 hydrostatic pressure shift equivalence.
- `capacity-flux-review.mjs` and `capacity-flux-f32.mjs`: shared final-face
  admissibility, finite sweep budgets and explicit failure counterexamples.
- `reaction-f32-behavior.mjs`: common stoichiometric budget and f32 rounding.
- `evaporation-enthalpy-behavior.mjs`: donor-local liquid/vapour enthalpy partition.
- `thermal-transport-cap-review.mjs`: donor retention, conservation and
  conditioning of specific-energy transport.
- `thermal-specific-behavior.mjs`: local specific-energy bounds, trace
  underflow and arithmetic that flushes subnormal results to zero.

The grouped command is also included in `validate:static`. It exercises CPU
references and generated shader contracts; real browser campaigns remain
separate, explicitly launched commands.

Results, snapshots and generated review shaders go to `artifacts/liquids/`,
never beside source files. Earlier failed experiments are retained. The ADR,
units, formulas, hard limits, actual outcomes and unexecuted checks are in
[`docs/LIQUID_MODEL.md`](../../../docs/LIQUID_MODEL.md).

CPU passes do not validate GPU compilation, f32 convergence, performance,
a moving immiscible water blanket, or a physically predictive flame. In the
thermal coverage experiment, water is explicitly drained before relighting.
Fuel exported unburned is accounted separately from fuel consumed by reaction.
