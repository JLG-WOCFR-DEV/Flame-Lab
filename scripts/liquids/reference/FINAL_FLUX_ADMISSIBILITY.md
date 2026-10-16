# Final liquid flux admissibility — independent bounded review

The 60 s rest campaign stopped after 25 steps at 0.2083334 simulated seconds.
The committed maximum fraction was 1.0000009536743164; the rejected candidate
reached 1.000001072883605957. Report:
`artifacts/liquids/browser-64-rest-60s/report.json`.
No runtime edits were made for this review.

## Why anti-diffusive FCT cannot fix this case

For an initially full, uniform phase, donor upwind gives
`alphaLow = 1 - dt*div(u)`. A small permitted compression therefore makes
`alphaLow > 1`. PLIC's high and low fluxes are equal in a full cell, so their
anti-diffusive difference can be zero. Limiting zero corrections cannot repair
an inadmissible base. The existing gas budget formed from `1-LOWW-LOWF`
then starts negative. A larger headroom applied only to anti-diffusion does
not address this cause; a stricter pressure tolerance alone is not a long-run
bound under f32 rounding.

## Conservative candidate operator

For each face, retain the two signed candidate phase volumes and one scale
lambda in [0,1]. Gather positive incoming/outgoing amounts per cell/phase.
The candidate Jacobi iteration uses:

- donor capacity per phase = `alphaPhase + incomingPhase`;
- recipient capacity for total liquid = `1-alphaW-alphaF + outgoingTotal`;
- one common face ratio, the minimum of every applicable donor and recipient
  ratio; multiply the old face scale by this ratio.

Keep the signed initial void until after adding outgoing total. Replacing it
by `max(void,0)` too early would preserve a previously committed tiny overfill.
Store each final face transfer once, subtract exactly that transfer from one
cell and add it to the other. The exact-arithmetic sum of each phase is then
conserved. A final admissibility check is still required in f32.

All scales decrease monotonically, but this **does not prove convergence
within 64 sweeps**. Zero transfers form an admissible solution when the initial
state is admissible, yet a local iteration may reach it only after a long
propagation path. An unresolved candidate must be rejected or use an explicit,
separately qualified fallback. Neither a state clamp nor a hidden mass source
is an acceptable numerical repair.

Gather as `old + (sumIncoming - sumOutgoing)`, not repeated additions of tiny
fluxes to the stock. This reduces cancellation error; it is not a proof of
exact global f32 conservation. The shared final liquid fluxes must feed
EW/EF, boundary ledgers and the complement used for gas volume transfer.

## Actual CPU counterexamples

`capacity-flux-review.mjs` was run with Portly `tmp_7ab0e1b1`, exit 0.
Expected counterexamples are recorded as data; exit 0 means the constructions
and asserted outcomes matched, **not** that every candidate is admissible.

1. Repeated f32 compression increments of 2e-7 on a full cell exceed 1e-6
   overfill at the fifth update. The two-cell final-flux limiter rejects the
   unreceivable transfer and conserves both phase sums exactly in f64.
2. A two-phase circulation with dt-divergence at most 5e-7 retains an excess
   of 5.999478e-8 after 64 sweeps. This is below the GPU 1e-6 tolerance but
   fails the oracle's strict 1e-12 criterion. Both phase sums are conserved.
3. A 130-cell full chain with flux 5e-6, within the nominal 1e-5 divergence
   limit at its ends, retains 5e-6 excess after 64 sweeps. 160 sweeps remove
   the blocked transfers and yield zero excess. No threshold was increased.
4. In f32, `(1+5e-8)-5e-8 = 0.9999999403953552`, while
   `1+(5e-8-5e-8) = 1`. The real net flux is zero.
5. A full two-phase circulation has a valid update
   `water=[.9,.2,.3,.4] -> [.89,.214,.298,.398]` with constant total occupancy.
   A sequential pairwise method requiring recipient void accepts no first
   transfer and freezes all four faces.

## Pairwise fallback under consideration by the runtime owner

Disjoint row/column sweeps can process the downstream outgoing transfer before
an upstream incoming transfer. Bounding each pairwise transfer by donor stock
and recipient void preserves admissibility in exact arithmetic without an
iterative convergence requirement. The stored accepted flux remains
conservative. f32 headroom and final validation remain necessary.

However, it can suppress a valid closed circulation in a full region, including
material and sensible-heat advection. Axis/order splitting can introduce
anisotropy. Therefore record activation, affected faces and reduced phase
transport, preserve the original candidate when admissible, and qualify the
fallback on rest, jet, two-phase mixing and warm transport. Passing rest alone
does not validate its physical fidelity. This note neither edits nor certifies
the owner's implementation.

## Review of the implemented iterative GPU candidate

Source reviewed on 2026-09-25 (no runtime edits by the reviewer):

- `LiquidKernels.ts`: SHA-256 `ecc99b8c07303a99587fa9d4ed278233bac7265e531ae78c683195890179a568`.
- `LiquidGpuSolver.ts`: `47c4605efcc1191b52579b239115dfa4066680612133b06560d9e160ace8bd52`.
- `LiquidThermalKernels.ts`: `fdb2576b129119c26ea9cc5382ebdc2dd211af35c674423308aa4a0710b1bb79`.

The implemented candidate is the simultaneous iterative limiter, not the
pairwise alternative discussed above. Each phase uses its signed donor ratio;
the recipient ratio uses the sign of the **net liquid face flux** W+F. Applying
one common scale to both phase fluxes preserves this net sign and permits
opposite phase transfers without inventing recipient capacity. The scalar
f64 oracle earlier in this note is more restrictive for opposite phase fluxes
because it applies recipient limits separately to each incoming phase.

The reviewer found no sign or scheduling defect in the new repair block:

- One workgroup owns all cells/faces. `storageBarrier` separates budget writes
  from face reads, then face writes from candidate gathers. Workgroup barriers
  protect the max reduction. Exit and loop termination read a uniform flag.
- Every interior face has one writer; budget fields are read-only during face
  scaling. A later sweep cannot race the previous gather/reduction.
- Top outlet has an exterior recipient (-1), so only interior donor limits
  apply. Bottom/wall faces retain zero transfers.
- The second `gatherValidate` runs after repair. Unresolved repair raises 513;
  thermal and cold commits then reject the candidate. No inventory is clamped.
- Thermal EW/EF transport, gas-volume complement, fuel formation-energy outlet
  and cold boundary ledgers all read the repaired final phase faces.
- Active/iteration/failure metrics reset each substep; attempts are cumulative.
  Limited-face count counts reduction events, possibly repeatedly on one face.

An actionable rounding issue was reported to the owner and corrected: low
update, final gather and repair convergence gather now use the same canonical
`old + ((left+bottom)-(right+top))` expression per phase. This reduces rounding
when a small balanced transfer crosses a full cell; it does not guarantee exact
global conservation after separate f32 cell writes.

The `nx+ny+2` sweep count bounds cost, not convergence. Even a four-cell cycle
can need more iterations than its diameter because the accepted state carries
rounding excess. Obstacles may also create paths longer than nx+ny. A maximum
one-ULP repaired excess is accepted by this candidate, while the ordinary
fraction validator remains at 1e-6. A later transport-free overfilled state
cannot be repaired by scaling zero faces and must fail explicitly.

## f32 repeated-step constructions

`capacity-flux-f32.mjs` rounds each scalar operation and uses the canonical
gather. Its four face slots are left/right/bottom/top. Scalar budget sums are
left-associated; WGSL dot products and compiler contraction can use another
arithmetic order. This is a numerical counterexample/oracle, **not bitwise GPU
parity**, shader compilation, pressure convergence or performance evidence.

Observed results in `artifacts/liquids/capacity-flux-f32.json`:

- 2,000 full-cell circulation steps at face flux 5e-8: every water fraction
  remains exactly 1; zero repairs. The old serial one-cell expression loses
  one half-ULP at the first step.
- Nonuniform full W/F circulation at flux 0.02, with relative compression
  alternating by 2e-5: budgets 6 and 10 refuse step 10 at two ULP excess.
  These are deliberately retained **failed candidates**, not passing runs.
- Budget 226 completes 2,000 steps, with 293 repair activations and at most
  66 iterations. Maximum accepted excess is one ULP. Global phase-fraction
  residuals are +3.5763e-7 water and -1.3113e-6 fuel. Material circulation
  proceeds instead of freezing a full domain.
- Top outlet uses a common factor for a 1:2 phase transfer and closes the
  per-phase stock-plus-outlet balance within f32 rounding.
- A preexisting 4-ULP overfill with no faces remains unchanged and fails;
  the oracle never conceals it with a state clamp.

The thermal interface source test now derives the cold meta offset from
`LIQUID_META`, checks contiguous unique indices, absence of overlap, matching
`LIQUID_META_BYTES` and aligned capacity. Current layout: 37 cold plus 33
thermal values = 280 useful bytes, 288 aligned bytes. The generator test also
passes the required pressure-lane argument explicitly and rejects accidental
`undefined` or `NaN` text. This checks source contracts only.

Final execution: Portly `tmp_4b182f1f`, exit 0 (f32 constructions and thermal
MAC 10/10). Earlier jobs `tmp_cca4a70e` and `tmp_a83ba739` exited 1 because the
initial test incorrectly expected the 10-sweep mixed case to complete. That
failure was investigated and retained as a rejected candidate above; no
convergence threshold was relaxed. No GPU/browser, full project validation,
physical extinction or performance campaign was executed by this review.
