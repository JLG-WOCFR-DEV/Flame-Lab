# GPU thermal validation — bounded review and executable campaign contract

Review scope: `LiquidGpuSolver.snapshot()` and
`run-liquid-browser-campaign.mjs`, 25 September 2026. No GPU launched by this
review. Runtime is frozen during the first Chrome campaign.

## Current coverage and gaps

The existing reactive campaign is a **passive compilation/pouring smoke**:
held commands use `ignitionWatts: 0`. Finite positive thermal fields and finite
diagnostics do not establish heating, combustion, extinction or reignition.
The runtime snapshot already returns the eight conserved thermal fields and
all required ledgers. No additional per-frame readback is needed.

- `massResidualKg` and `energyResidualJ` are the latest step residuals, not
  cumulative initial/final conservation checks.
- No global thermal mass/energy assertion or per-species stoichiometry exists
  in the passive campaign. It does not test density caps in every cell.
- `displacedAirKg = acceptedVolume * 1.2` in the cold ledger is an estimate.
  Use the five actual `displaced*` thermal counters for physical budgets.
- The pause hash initially omitted thermal fields. Parent corrected it before
  `tmp_1074b24b`; the current script includes all eight. Still assert pause
  stability of the ledgers, steps and time separately.
- Record full scene/fixture and source hashes. The abbreviated passive report
  omits initial temperatures and geometry needed to reconstruct initial energy.
- A reset while paused is required before the initial diagnostic; otherwise
  pre-snapshot heating or loss can hide initialization defects.
- Read back committed fields, never candidate/scratch. Preserve raw checkpoint
  snapshots so cellwise limits and totals can be independently recomputed.

## Inventories from two explicit checkpoints A, B

Let `dX = X_B-X_A` for cumulative ledgers; use JS f64 accumulation of returned
f32 arrays. `V=dx*dy*depth`, `mW=1000*V*sum(alphaW)`,
`mF=750*V*sum(alphaF)`. Gas fields F/O/P/S/N are kg per cell.

```
M = mW + mF + sum(F+O+P+S+N)
Sensible = sum(EW+EF+EG)
E = Sensible + 30e6*mF + 30.3e6*sum(F) + 2.26e6*sum(S)
```

Chemical and latent formation energy MUST be included. Do not add combustion
heat to energy input: reaction converts energy already present in formation.
`limitedEnergyTransport` is a modification of internal fluxes, not energy loss.

```
Rmass = M_B-M_A + d(outW*1000 + outF*750)
      + sum(d(outSpecies + displacedSpecies - inSpecies)) - d(sourceMass)

Renergy = E_B-E_A + d(outEnergy + displacedEnergy + liquidOutEnergy + heatLoss)
        - d(sourceEnergy + igniterEnergy + inEnergy)
```

Check each liquid independently:
`dmW + 1000*d(outWaterM3-acceptedWaterM3) + d(evaporatedWater) = 0`,
likewise fuel with density 750. Evaporation is transfer, not domain mass loss.

For `B=d(burnedFuel)`, `eF=d(evaporatedFuel)`, `eW=d(evaporatedWater)`, define
`net_k = Gk_B-Gk_A + d(out_k+displaced_k-in_k)`:

| Inventory | Required residual |
| --- | --- |
| Gas fuel | `net_F - eF + B` |
| Oxygen | `net_O + 3*B` |
| Products | `net_P - 4*B` |
| Steam | `net_S - eW` |
| Inert air | `net_N` |

Cross-check `sourceMass = 1000*acceptedW + 750*acceptedF`. For commands at the
scene ambient temperature, independently derive source energy from accepted
phase masses, their cp and fuel chemical energy. Ambient gas entry supplies
O/N at .233/.767 and sensible enthalpy; ambient entry F/P/S remains zero.

A second sensible-energy residual prevents 112.5 kJ of fuel chemical energy
from hiding a small heating failure. Remove formation terms from source,
boundary, displacement and liquid-out ledgers, then check:

```
Rsensible = dSensible + outSensible + displacedSensible + liquidOutSensible
          + dHeatLoss + 300000*eF + 2260000*eW
          - sourceSensible - dIgniter - inSensible - 30300000*B
```

## Cellwise and lifecycle checks

Require expected field names and lengths; all thermal values finite and
nonnegative. Check gas inventory and heat zero in solid cells. Recompute
`Cgas=2000F+918O+1500P+1860S+1040N` and current temperatures from sensible
energy; an empty-capacity cell cannot retain heat. The diagnostic Tmax is a
historical maximum, not the current peak.

For every nonsolid cell, with `Vg=max(0,1-alphaW-alphaF)*V`:

- `F+O+P+S+N <= 1.1*1.2*Vg + 2e-6*1.2*V`;
- `F+S <= .1*1.2*Vg + 2e-6*1.2*V`.

Use the same absolute f32 capacity tolerance as the runtime. A peak *ratio*
comparison alone is invalid in a trace gas cell. No values are clamped by the
validator. Require pressure/flag/halt/CFL/divergence success and actual time
and step progress, so an empty or halted run cannot pass from zeros alone.
Hash all committed mechanical and thermal arrays in pause, and compare
ledgers exactly. Readbacks happen only at declared phase boundaries.

## Predeclared tolerances

For the bounded first campaign:

- Global and individual mass budgets: `max(1e-9 kg, 1e-4 * relevantMassScale)`.
- Total energy: `max(1e-4 J, 1e-4 * energyAccountedScale)`.
- Sensible energy: `max(1e-4 J, 2e-4 * sensibleTurnover,
  8*u * formationSubtractions)`, `u=2^-24`.
- No relaxed nonnegativity or cap thresholds beyond those stated above.

A mass scale is the initial inventory of that material/species plus its
sources/transfers over the interval, not the unrelated water/air inventory.
Energy accounted scale includes initial formation inventory and external
energy inputs. Sensible turnover includes sensible initial inventory, heat,
latent transfer and reaction heat. Formation subtraction allowance exposes
rounding when two large f32 ledgers are subtracted to obtain small sensible
energy; report it as a separate term.

For the 5 mL fixture: initial fuel is 3.75 g, chemical energy 112500 J;
initial gas is about .352259625 kg. A total-mass threshold alone would allow
35.6 mg drift, almost 1% of the fuel. Therefore the fuel-specific threshold
(0.375 mg at the initial stock) is mandatory. Total-energy tolerance initially
11.25 J is also insufficient to prove small heating; require delivered
igniter energy, temperature rise and the sensible balance separately.

These are provisional numerical acceptance thresholds, not measured physical
accuracy. Positive f32 cumulative ledgers have summation error bounded by
`gamma_K=K*u/(1-K*u)` relative to monotone increments, excluding kernel errors.
At 1024 steps gamma is about 6.1e-5; at 14400 it is about 8.6e-4. Record step
count and this estimate. Do not silently increase tolerances for long burns:
fail the fixed assertion, preserve the report, and investigate compensated
ledgers or more checkpoints. A checkpoint does not reset accumulated rounding.

## Heating, combustion, suppression and reignition gates

`run-liquid-thermal-campaign.mjs` first imports the finite-fuel fixture while
paused, then runs native-rAF phases with configurable frame budgets:
initial → 5000 W igniter at (1,.18), radius .12 → igniter off → optional water
→ optional no-command suppression observation → optional igniter again.
Time windows are the measured GPU simulated times, never frame count seconds.

Default success is **compilation + numerical budgets + heating** only:
igniter joules >0 and current Tmax rise ≥1 K. Combustion observation requires
burnedFuel increase beyond counter roundoff and at least 1 mg, plus all
species assertions. An optional `--require-combustion` turns that observation
into a gate. Remaining liquid disappearing by export is not fuel burned.

For extinction, compare reaction rates over two windows with all igniters off.
Both windows must last ≥1 simulated second. Require a resolved burning
baseline, accepted water, >20% of initial liquid fuel remaining, and
`(burnQuench + noiseQuench)/dtQuench < .01*(burnBaseline-noiseBase)/dtBase`.
Use a predeclared conservative counter floor `noise=max(1e-10 kg,
(K+8)*u*max(abs(counterA),abs(counterB)))`, exposing cumulative f32 resolution.
If the rate is unresolved, report **inconclusive**, not extinction. An
allumer removed without water is not water suppression.

The within-run rate reduction is not, by itself, causal evidence that water
extinguished the flame: finite fuel and cooling could stop it without water.
Repeat with `--control-water-phase` and otherwise identical arguments. This
control replaces the water commands with an empty command list for the same
frame budget and is never labelled extinction. Compare the actual simulated
time windows and starting inventories, since identical rAF counts do not
guarantee identical simulated duration. A control that also dies out cannot
establish a water-specific effect. Archive both reports with the same runtime.

Reignition requires a previously resolved suppression window and renewed
reaction with the original remaining fuel after the explicit igniter action.
No drain/reset/refuel is inserted to force success. A covering water layer
may prevent reignition: preserve that outcome. Exported unburned fuel is
reported independently. Full depletion must report the burned fraction of
initial/accepted fuel and the unburned exported fraction, not merely an empty
liquid reservoir. Dynamic E1 remains unvalidated until these stages pass.

## Campaign commands and delivery status

Script delivered but **not executed against a browser by its author**. Only
`node --check` was invoked through Portly; that does not run the module.
Server lifecycle remains owned by Portly outside this script.

```sh
node scripts/liquids/run-liquid-thermal-campaign.mjs \
  --url http://127.0.0.1:5199 --heat-frames 120 --off-frames 120
```

Default Chrome is headless; `--headed` opts into a visible window. Water is
opt-in with `--water-frames 120 --water-lps 0.1`; `--quench-frames 120` selects
the subsequent no-command window. `--relight-frames 120` adds an explicit
igniter attempt without drainage. `--require-combustion`,
`--require-extinction`, `--require-reignition` promote observations to gates.
The default pass remains **numerical budgets + heating**, never extinction.
Frames per phase accept 2–1200 for heat/off; optional phases accept 0–1200.
`--phase-timeout-ms` bounds the wall time of a phase (default 180000).
Outputs default to `artifacts/liquids/thermal-browser-<timestamp>/` with raw
checkpoint JSON, PNG captures and a summary report. `--fixture` and `--out`
are explicit overrides. Full conservation checks run on adjacent intervals
and again from initial state to later phases; no runtime file is modified.

## Pilotage explicite opt-in (relais Grok, 25 septembre)

Pour reproduire le même état avant intervention, utiliser `--explicit-substeps`
avec les cinq options `--heat-steps 240 --off-steps 360 --water-steps 360
--quench-steps 720 --relight-steps 0`. Répéter le même appel avec
`--control-water-phase` pour le témoin, via Portly et sans campagnes navigateur
concurrentes. Conserver `--require-combustion` ; demander `--require-extinction`
uniquement dans le cas avec eau. Les rapports indiquent les budgets et les pas
réellement commités. Les diagnostics restent limités aux checkpoints.

Le parcours sans ce flag conserve les budgets rAF. Les options de phases en
frames sont refusées en mode explicite et les options de pas sont refusées
en mode rAF. `--pause-frames` mesure toujours l’immobilité pendant une pause.
