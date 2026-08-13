/**
 * CPU mirror of T2.2 vorticity confinement (pure module, Node-testable).
 *
 * After velocity advection, the GPU fused pass (`volume/vorticity-confine`)
 * evaluates ω = ∇×u by centered differences, N = ∇|ω| / |∇|ω||, then
 *
 *   force = ε · h · (N × ω)
 *   u ← u + force · dt
 *
 * and a commit copies the confined field back to velocityB so divergence
 * still reads the post-force velocity (WebGPU forbids sampling and
 * storage-writing the same texture). Identifiant versionné :
 * `vorticity-confinement-fedkiw-v1`.
 *
 * `turbulence` remains the slow large-scale curl-noise table; this force
 * only sharpens existing vorticity. Default ε = 0 dispatches nothing.
 *
 * This mirror validates the formula's invariants in pure JS; it does not
 * prove the TSL compiles to identical arithmetic (see AGENTS.md honesty
 * invariants for GPU claims).
 */

export const VORTICITY_CONFINEMENT_METHOD = 'vorticity-confinement-fedkiw-v1' as const;

/** Below this ε the engine skips both vorticity dispatches (rollback). */
export const VORTICITY_CONFINEMENT_DISPATCH_EPS = 1e-4;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function finiteVec3(value: Vec3): boolean {
  return Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z);
}

export function vec3Length(value: Vec3): number {
  return Math.hypot(value.x, value.y, value.z);
}

export function vec3Cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/**
 * Centered-difference curl. `invCell` is 1/h per axis; the 2h stencil uses
 * `0.5 * invCell`, matching the TSL pass.
 */
export function vorticityFromCenteredPairs(
  right: Vec3,
  left: Vec3,
  up: Vec3,
  down: Vec3,
  front: Vec3,
  back: Vec3,
  invCell: Vec3,
): Vec3 {
  const inv2x = 0.5 * invCell.x;
  const inv2y = 0.5 * invCell.y;
  const inv2z = 0.5 * invCell.z;
  return {
    x: (up.z - down.z) * inv2y - (front.y - back.y) * inv2z,
    y: (front.x - back.x) * inv2z - (right.z - left.z) * inv2x,
    z: (right.y - left.y) * inv2x - (up.x - down.x) * inv2y,
  };
}

/**
 * Fedkiw confinement force ε·h·(N×ω). Returns a zero vector when ε is
 * inactive, |ω| is degenerate, or ∇|ω| cannot be normalized.
 */
export function vorticityConfinementForce(
  omega: Vec3,
  gradAbsOmega: Vec3,
  epsilon: number,
  cellSize: number,
): Vec3 {
  if (!(epsilon > VORTICITY_CONFINEMENT_DISPATCH_EPS) || !(cellSize > 0)) {
    return { x: 0, y: 0, z: 0 };
  }
  if (!finiteVec3(omega) || !finiteVec3(gradAbsOmega)) {
    return { x: 0, y: 0, z: 0 };
  }
  const etaLength = vec3Length(gradAbsOmega);
  if (!(etaLength > 1e-6)) {
    return { x: 0, y: 0, z: 0 };
  }
  const confinementNormal = {
    x: gradAbsOmega.x / etaLength,
    y: gradAbsOmega.y / etaLength,
    z: gradAbsOmega.z / etaLength,
  };
  const crossed = vec3Cross(confinementNormal, omega);
  return {
    x: crossed.x * epsilon * cellSize,
    y: crossed.y * epsilon * cellSize,
    z: crossed.z * epsilon * cellSize,
  };
}
