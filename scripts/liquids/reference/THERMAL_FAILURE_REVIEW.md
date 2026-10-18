# First hot campaign: bounded independent diagnosis

Input: `artifacts/liquids/browser-64-thermal-heating-first/heated.json`, stopped
at 210 committed steps / 1.550766 s, flag 1027. The original snapshot contains
committed fields, not the rejected thermal candidate. Therefore the exact
refusal stage cannot be reconstructed from this snapshot alone. Its last
global residuals may belong to the preceding accepted step if transport or
local validation rejected the new candidate before `th_balance`.

## Diagnostic instrumentation only

`LiquidThermalKernels.ts` SHA-256
`4d798dc3318ebfa3b26438d3db307796af38fc46cb698d45d2924bb9d3626dc3` adds:

| Thermal meta index | Field | Encoding |
| --- | --- | --- |
| 33 | failureStage | u32 |
| 34 | failureReason | u32 |
| 35 | failureCell | u32; 0xffffffff for global reduction |
| 36 | failureValue | f32 |
| 37 | failureLimit | f32 |

First caller to set the thermal failure bit with `atomicOr` owns the payload.
Concurrent callers cannot overwrite its stage/cell/reason. The recorded cell
is the first scheduled reporter, not a deterministic minimum-index offender.
All existing rejection thresholds and operators remain unchanged. A shader
dispatch boundary precedes the explicit snapshot; no per-frame readback was
introduced. Sol owns buffer sizing and snapshot decoding.

Stages: initialize 1, prepare 2, transport 3, igniter 4, final validation 5,
global balance 6, thermal force 7 (caller updated by Sol in the cold shader).
Reasons are exported as `THERMAL_FAILURE_REASON`: channel
nonfinite 100+k, channel negative 200+k, gas cap 300, vapour cap 301, fraction
nonfinite 400+p, fraction negative 410+p, solid inventory 500, temperature
invalid 600+p, global mass 700, global energy 701. Channels k follow
EW, EF, GF, GO, GP, GS, GN, EG. Phases p follow water, fuel, gas. Initial/source
temperature and igniter-power reasons are 1/2/3. Invalid thermal force is 800.

## Confirmed committed hot traces

The independent snapshot calculation agrees with the parent:

- Fuel cell 417 (33,6): alpha 2.199265e-11, EF 1.6782165e-4 J,
  heat capacity 3.543738e-9 J/K, temperature 47,650.39 K.
- Maximum current gas temperature: 2,057.18 K in cell 351.
- The diagnostic maximum 57,554.9 K is historical and cannot be assigned to
  an operator from this final committed snapshot.

Global conservation alone cannot validate local specific energy. The following
two mechanisms are demonstrated mathematically, but their relative contribution
to cell 417 or the exact rejection remains unproven until instrumented replay.

### Evaporation closure

Current fuel removal carries `dm*(Lref+cpV*(T-Tref))`, with cpL=2200,
cpV=2000 J/kg/K, Lref=300,000 J/kg and Tref=293.15 K. The difference relative
to the removed liquid sensible energy is
`L_eff = Lref + (cpV-cpL)*(T-Tref)`, negative above **1793.15 K**.
With sufficient receiver demand, the existing demand bound then permits
nearly complete evaporation while leaving finite sensible energy in the trace.

The CPU construction applies the actual current demand bound. For 1 mg fuel
at 2213 K, dm=m*(1-1e-6), remaining energy is 0.083974 J and the remaining
trace reaches 38.17 million K. The total sensible-plus-latent ledger still
closes to f64 roundoff. Thus this is a real defect of the local closure's
high-temperature behavior, independent of whether it caused the GPU refusal.

The parent's proposed common-temperature enthalpy partition is regular:

`theta = (Eold-Lref*dm)/(cpL*mRemaining+cpV*dm)`

`Eremaining=cpL*mRemaining*theta`, `Evapour=cpV*dm*theta`.

For the same example it gives 2254.98 K and 4.316e-6 J in the trace. This is
slightly above the initial temperature because the model's phase heat
capacities differ; it is not claimed to be a real high-temperature EOS.
The formula conserves the stated reference enthalpy, stays finite as the
remaining mass vanishes, and does not discard residual energy.

Proposed race-free GPU order, **not yet implemented in this diagnostic patch**:
after receiver budgets, a donor resolve pass gathers its accepted dm and
writes resolved temperatures; the apply pass gathers vapour sensible energy
from those immutable temperatures and writes remaining liquid energy directly.
Use the actual f32 remaining fraction when constructing its heat capacity,
rather than subtracting two large energies to recover a tiny residual.

### Energy-only donor limiter

Final liquid mass outflow may exceed the old stock when incoming flux finances
it. The explicit energy donor limiter can spend only old energy. A local
example has old mass 1, incoming mass 1, outgoing mass 1.999999, old energy 1,
incoming energy 10. Limited energy outflow is 1: remaining energy 10 is stored
in mass 1e-6, specific energy ~1e7 despite incoming values at most 10.

This proves positivity and global conservation do not enforce a temperature
maximum principle. It does not prove this flow occurred in the captured cell.
A separate transport closure may be needed after the diagnostic replay;
changing evaporation alone does not eliminate this independent mechanism.

## Actual execution and limits

- Portly `tmp_b3d1c3cf`: MAC tests 10/10 and initial closure construction passed;
  command ultimately exited 1 because targeted TypeScript required
  `--ignoreConfig` (TS5112).
- Portly `tmp_2e71cd7f`: corrected targeted TypeScript, exit 0.
- Portly `tmp_a93e9807`: snapshot inspection and bounded evaporation/transport
  constructions, exit 0. Results: `artifacts/liquids/thermal-hot-trace-review.json`.
- No GPU launch, no new combustion/extinction claim. Shader compilation and
  instrumented rejection identification remain the parent's next campaign.
