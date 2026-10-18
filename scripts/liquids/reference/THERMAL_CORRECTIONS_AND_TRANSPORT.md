# Thermal corrections and separate transport decision

## 1. Reaction: resolved negative-oxygen refusal

The diagnostic replay `tmp_04bb2fba` rejected at the same committed step 210:
stage 5 / reason 203 / cell 352 / oxygen -7.105427357601002e-15 kg. This
identifies the immediate failure, independently of the hot trace phenomenon.

Reaction now computes a single extent dm bounded by fuel, oxygen and kinetics.
The oxygen budget uses multiplication by the f32 immediately below 1/3,
`0x1.555554p-2`, then takes the positive f32 predecessor of the common extent.
Fuel consumes dm, oxygen consumes 3 dm, products gain dm + transferred oxygen,
and heat/ledger use the same dm. No remaining stock is clamped.

For normal finite inputs, the predecessor of a correctly rounded positive
product is at or below its exact product, itself below O/3. Thus even fused
`O-3*dm` cannot become negative from budget rounding. The reciprocal approach
avoids relying on correctly rounded division: the [WGSL accuracy contract]
(https://www.w3.org/TR/WGSL/#floating-point-accuracy) permits 2.5 ULP for f32
division, while multiplication is correctly rounded. GPU subnormal flushing
can still affect trace conservation; final validation remains active.

`reaction-f32-behavior.mjs`: 83,000 sampled finite f32 inputs plus six edge
cases; zero new negative residual stocks with fused/nonfused subtraction.
The old operator has 27,694 counterexamples in that construction. Maximum
relative mass residual is 3.974e-8. Portly `tmp_216718fc`, exit 0; MAC 10/10.
This is CPU arithmetic evidence, not GPU execution.

Separate intermediate source archive:
`artifacts/liquids/LiquidThermalKernels-reaction-only.ts`, SHA-256
`b95e1040dc409acced84eea08c040288f02ec7c67c417392c33b9480bb8ae8b3`.

## 2. Evaporation: common-temperature enthalpy

After receiver capacity budgeting, gather the donor's accepted mass dm and
compute actual remaining f32 fraction a', then m'=a' V rho. Resolve:

`theta = (Eold - Lref*dm) / (cpL*m' + cpV*dm)`.

Apply liquid energy `cpL*m'*theta` directly and send `cpV*dm_face*theta` to
each receiver. The latent reference contribution is unchanged. Inputs,
demands and receiver caps are unchanged. Negative/nonfinite budgets reject
with stage 8 and reason 900/901/902; no state clamp is introduced.

`th_evapResolve` is a new cell dispatch between budget and apply. It reuses
EV_TW/TF for excess temperature, not absolute Kelvin. Its phase-local writes
precede every receiver read in apply. Apply reads only immutable demand,
receiver factors and excess temperatures for neighboring cells. A zero dm
does not rewrite fraction or liquid energy. Total thermal dispatches: 215;
field and meta layouts unchanged.

`evaporation-enthalpy-behavior.mjs`: 60 sampled f32 water/fuel cases spanning
five fraction scales and six temperatures, full-conversion zero-orphan-energy
cases, zero-transfer identity, invalid-budget rejection and the hot fuel
counterexample. Maximum sampled relative residuals: energy 1.2172e-7, mass
1.2149e-7. Portly `tmp_958d65a1`, exit 0, also MAC 10/10 and targeted typecheck.
The updated spatial f64 reference passes its seven previous scenarios via
`tmp_eadf3202`, exit 0, with unchanged thresholds. Prescribed ventilation and
static liquid fractions remain limitations of those f64 scenarios.

Runtime frozen for the parent's replay: `LiquidThermalKernels.ts` SHA-256
`ded920705e775d6af0758accb8020a9f02d24b49e86bc578d58b5b2cabe8f0f1`.
No GPU was run by this reviewer.

## 3. Separate unresolved transport closure

The energy donor limiter still guarantees only nonnegative sensible energy
under its explicit donor model. It does not guarantee bounded specific
energy when the final mass outflow is funded by simultaneous incoming mass.
The counterexample in `thermal-hot-trace-review.json` remains applicable:
old mass 1 plus incoming mass 1 minus outgoing 1.999999 leaves mass 1e-6;
old energy 1 plus incoming 10 minus capped outgoing 1 leaves energy 10.
Specific energy then exceeds 1e7, despite incoming specific energies ≤10.
This mechanism is distinct from evaporation and was **not changed** in the
reaction/evaporation patch. Exact replay should isolate those two fixes first.

### Candidate implicit donor mixing (proposal, not implemented)

For one liquid, let m0 be old mass, m1 the already fixed final mass, qji≥0
incoming accepted mass and qik≥0 outgoing accepted mass. Solve for specific
sensible energy e1:

`(m1_i + sum_k qik) e1_i - sum_j qji e1_j = E0_i`.

With exact mass continuity, the diagonal is `m0_i + sum_j qji`. Each equation
is a convex weighted average of old and incoming specific energies. Anchored
connected components therefore obey a maximum principle; all-empty closed
circulations can be singular and need an explicit zero-energy convention.
The same shared face energy `qij*e1_i` enters/leaves adjacent cells. A converged
solution conserves total sensible energy with explicit boundary transfers.

For a three-cell chain with old masses [1,1,0], energies [10,1,0] and transfers
q01=1, q12=1.999999, the donor energies are [10,5.5,5.5]. Final energies are
[0,5.5e-6,10.9999945], summing to 11. The tiny middle-cell mass does not cause
an unbounded temperature. This implicit transport introduces additional
mixing and needs a stated accuracy/cost tradeoff.

Finite Jacobi iterations alone are **not a conservative solution**. An
implementation would need frozen mass fluxes, ping-pong specific-energy
scratch, explicit residual validation, shared final energy face fluxes, and a
conservative gather before commit. Bounding intermediate iterates is not
enough to claim that the final conservative gather remains positive/bounded.
The iteration contraction can be arbitrarily slow when incoming mass greatly
exceeds old stock. Use a fixed GPU budget and an explicit failure criterion,
not CPU retries or a silently widened tolerance. No budget has yet been
qualified, and this note authorizes no runtime replacement by itself.

## 4. Follow-up: authorized reactive donor cap and explicit guard

After the enthalpy replay passed but retained hot traces, the parent authorized
Sol's reactive-only old-stock donor cap (retention target 0.001), retaining the
cold branch. Independent review of core SHA
`9fb5d95cb04ecf4e717e8adb1f0ec22d5ff27d856b340445531aa83d5725318c` found
donor signs, zero-stock ratios, common phase-face scaling, top outlet and
single-workgroup barriers consistent. The convergence check accepts an outflow
ratio up to 0.9995 plus one ULP; this is a numerical acceptance guard, weaker
than the budget target, and remains subject to thermal validation.

The thermal patch additionally changes `q*E/alpha` to `q*(E/alpha)`. With
alpha=1e-26 and E/alpha=1e6, the old intermediate product underflows to zero
even though the correct energy flux is normal f32. This error alone can leave
all old energy in a 0.001 retained fraction. The case reproduces with gradual
underflow and simulated flush-to-zero (FTZ).

Before heat/reaction, a relative specific-energy guard checks the old local
and actually incoming upstream envelope. Its tolerance is eight ULPs at unity
(8*2^-23), divided by max(0.001, retained/old). No Kelvin limit is introduced.
Stage 9 reasons are 1000+p below, 1010+p above, 1020+p orphan energy,
1030+p historical energy fallback requested, 1040+p invalid specific energy.
The fallback now rejects instead of silently modifying phase energy faces.
No new metadata, slab fields or dispatches are required.

Thermal SHA frozen for the next parent campaign:
`ae7fe600a51e68629f54708487ca53705e60038f1fb16f1581ca0c491f93e3d5`.
The reaction and evaporation operators remain unchanged from section 2.

Actual tests: Portly `tmp_d08d191c` and final `tmp_da62eb86`, exit 0.
`thermal-specific-behavior.mjs` tests 4,000 f32/FTZ transport constructions,
the underflow regression, orphan detection, and a separate capacity-order
FTZ counterexample. Maximum sampled relative envelope excursion: 2.178e-5,
within the declared conditioning margin. MAC 10/10 and targeted typecheck
also pass; the MAC energy-only case is now explicitly labelled historical.
Sol owns `thermal-transport-cap-review.mjs`, with its independent 2,000-case
cap construction. No browser was launched by this review.

Unchanged limitation: at alpha=1e-36, evaluating alpha*CELL before multiplying
rho*cp can flush an otherwise normal final capacity to zero under FTZ. The new
oracle records this concrete counterexample; no broad capacity rewrite is
included. Repeated high-temperature evaporation with constant heat capacities
also retains the model's negative effective latent-heat limitation. A bounded
single transfer does not establish a physically valid high-temperature EOS.

## 5. Early lower-envelope refusal: diagnostic context, no tolerance change

The parent's next replay `tmp_a0b651ce` stops after four committed steps at
0.033333335 s, stage 9 / reason 1001 / cell 548: specific energy 0 versus lower
bound 126.80443573. The committed cell is empty; donor 484 has alphaF
1.16048593e-19 and EF 1.471549e-17 J. Committed values alone do not reveal the
rejected candidate or its incoming face transfer. Neither FTZ nor compiler
reassociation is established as the cause yet.

For the next explicit snapshot, twelve f32 context metas were appended:
indices 38..41 are failureAlpha1/Alpha2/Energy1/Energy2; 42..45 are
failureFluxL/R/B/T; 46..49 are failureEnergyFluxL/R/B/T. Faces retain their raw
positive-X/Y orientation without diagnostic arithmetic. One atomicOr-elected
reporter writes both the original failure payload and these values, keeping
the cell context coherent. Non-specific failures write zero context. There
are now 50 thermal metas; no extra simulation fields or dispatches.

Only instrumentation changed, frozen at SHA
`95472b8bcc2138ef076115d64ceea433f173a790ab021b1c479ba2726770fa33`.
MAC 10/10 and targeted typecheck passed via Portly `tmp_96b814a9`. The parent
owns the GPU replay. No threshold was relaxed and no speculative transport
or capacity patch was made.

## 6. Normal expected energy flux stored as zero: materialized quotient

The instrumented parent replay `tmp_ab829df3` failed at five steps in cell
612. Its old fraction/energy and new energy were zero; new fraction and bottom
incoming phase flux were both 2.50599948577872e-36, a **normal** f32. All four
energy faces were zero, despite donor specific energy ~69.0619 and expected
incoming energy ~1.7307e-34 J, also normal. Therefore final-result FTZ alone
cannot explain the missing flux. Compiler reassociation remains a plausible
inference; generated GPU machine code was not inspected.

The authorized fix adds `th_liquidSpecific` immediately before liquid X/Y flux
dispatches. It writes E1/alpha1 into LIQUID_SPECIFIC_W/F. The flux kernels now
multiply q by that scratch read and have no access to the original quotient
operands in their formula. The intervening dispatch/storage dependency prevents
compiler reassociation across the arithmetic. Two scratch fields were added,
thermal metadata remains at 50 entries, dispatch count becomes 216. The
existing specific-energy guard and tolerances remain unchanged.

The CPU normal/FTZ fixture uses the observed q: the reassociated expression
gives zero, while a materialized f32 quotient gives 1.7306910e-34 J. The source
contract checks scratch names, entry order, absence of donor-energy/fraction
division in both flux kernels, and the new dispatch count. Portly
`tmp_3bcaa48d`, exit 0: specific/FTZ constructions, MAC 10/10 and targeted
typecheck. No browser was launched by the reviewer.

Runtime freeze for replay: SHA
`0f39efda227961179c57e350896f1ee9d5208ee8385a71ac301600270fdad97d`.

## 7. True final-result FTZ: energy-space envelope with explicit absolute bound

The scratch replay `tmp_1e517479` reached a different trace: cell 537 had
incoming fraction 3.01092324056e-36 and donor specific energy 0.001492264.
Expected energy 4.4930926e-39 J is subnormal, unlike the preceding normal
energy-flux defect. The parent authorized a bounded FTZ precision allowance.

The guard now compares E2 against alpha2 times the upstream specific-energy
envelope. The relative term is unchanged. Added terms, with n=2^-126:

`absoluteEnergy = 16*n J = 1.88079096131566e-37 J`

`fractionContribution = 9*n [fraction] * maxUpstreamSpecific [J/fraction]`.

The 16-event budget conservatively counts four donor-energy reads, four face
energy formations, one local energy read, four gather results, two envelope
products and one final comparison operation. The donor mass cap q/alpha≤1
bounds propagation of a flushed donor energy. The separate nine fraction
events are four face inputs, one old fraction input and four canonical gather
operations. Counting both energy and fraction errors avoids converting the
guard into an unbounded specific-temperature exception near zero mass.

This allowance changes validation only. No flux, phase mass or sensible
energy is clamped; there is no invented compensating heat source. Positivity,
finite-value validation and orphan-energy refusal remain strict. Diagnostic
reason bases 1000/1010 now carry value/limit in **J**, not J/fraction; context
still carries phase fractions and raw face transfers, with energies in J.

The true subnormal case accepts zero within 1.88237e-37 J total margin. The
previous normal expected energy 1.73069e-34 J still rejects zero: its full
margin including fraction FTZ is only 7.49461e-36 J. A separate mixed-FTZ
oracle isolates why fraction*upstream-specific must be included. The bound
is local per cell/phase/step; its contribution to any global rounding budget
must sum those quantities, not assume a universal Kelvin error.

Portly `tmp_f356d251`, exit 0: 4,000 constructions and FTZ regressions, MAC
10/10, targeted typecheck. Runtime frozen at SHA
`bb62f7ca037df189b1f76f72b38255a7bb027f30f19c7c5078d9087f452d9937`.
No layout, dispatch, reaction, evaporation or thermal-force changes.
