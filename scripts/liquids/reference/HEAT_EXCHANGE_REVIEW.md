# Bounded CPU review of the common heat transfer

The initial review below preceded the authorized runtime correction recorded
in the final section.

Scope: review only during the parent's water/control GPU freeze. No runtime
file was modified. The primitive under review is `th_exchange`:

`q = (Ea/Ca - Eb/Cb) * (1-exp(-h*dt*(1/Ca+1/Cb))) / (1/Ca+1/Cb)`

followed by `Ea -= q`, `Eb += q`.

The exact solution cannot spend more than the hot donor's sensible energy.
Its f32 evaluation can exceed that stock by one or more rounding units when
capacities differ greatly and the other phase has zero sensible energy.

## Observed CPU evidence

`heat-exchange-f32-review.mjs`, Portly `tmp_2c106160`, exit 0, produces
`artifacts/liquids/heat-exchange-f32-review.json`.

| Scalar arithmetic | Cases | Original negative stocks | Largest relative transfer excess |
| --- | ---: | ---: | ---: |
| f32 gradual underflow | 30,000 | 1,017 | 1.2666e-7 |
| f32 simulated FTZ | 30,000 | 984 | 1.1920e-7 |

Example: Ca=1.2966308537e-22 J/K, Cb=2.7375097275 J/K,
Ea=4.3744428875e-20 J, Eb=0, h=2.8514073047e-11 W/K,
dt=0.008333333768 s. The rounded transfer is 4.3744432106e-20 J,
leaving Ea'=-3.2311742678e-27 J. The two-cell global energy sum still closes
exactly in this example, so conservation alone cannot detect invalid stocks.

The samples vary independent capacities and coupling over broad normal ranges.
They prove a defect of the numerical primitive, not that every sampled tuple
is reachable from the current geometry/material laws. No new GPU failure is
attributed to heat exchange by these results.

## Candidate, tested only on CPU

For finite candidate q, use one shared signed transfer:

- q≥0: `qAccepted=min(q,Ea)`;
- q<0: `qAccepted=-min(-q,Eb)`.

Then apply the same qAccepted with opposite signs. Both stocks remain
nonnegative in all 60,000 sampled cases and the four explicit edge cases;
maximum relative energy residual after rounded stock writes is 5.91e-8.
This limits the transfer rather than clamping either resulting stock. A future
runtime patch must explicitly reject nonfinite candidate q before the minimum
operation, so a NaN cannot be silently replaced by a finite stock.

This does not establish all local temperature accuracy: finite precision can
still perturb equilibrium temperatures when one capacity is tiny. The test's
rounded `Math.exp` does not cover every WGSL allowed transcendental error, and
subnormal capacities may be flushed before an exchange, causing an explicit
zero-capacity skip. GPU compilation, race behavior and the relevant campaign
must be checked separately after the parent lifts the freeze.

## Authorized follow-up implementation

After the parent's water and no-water control campaigns completed, the parent
authorized this single correction. `th_exchange` now rejects a nonfinite q
before either minimum operation (stage 10, reason 1100), checks that source
energy is finite/nonnegative (reason 1101), limits the signed transfer, then
subtracts/adds that same value. Failure value and limit are in J. No final stock
clamp, new state field, metadata allocation, dispatch or threshold was added.

The oracle additionally asserts nonfinite-transfer rejection and checks the
generated WGSL source for validation-before-min ordering, both signed branches
and opposite updates using the same q. Parent owns adding
`node scripts/liquids/reference/heat-exchange-f32-review.mjs` to the grouped
`liquid-numerics:behavior` command.

Portly `tmp_ab25c099`, exit 0: 60,000 f32/FTZ cases, explicit edge cases,
generated source contract, MAC 10/10 and targeted TypeScript. Runtime frozen
for the parent's final replay at SHA-256
`5ed272f5de61370cff73ba98487e15f91f24822b6806e8e9dca74720a6fee337`.
No GPU campaign was launched by this reviewer.
