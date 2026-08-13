/**
 * Planar focus densify protocol — pure helpers for contracts + smoke tests.
 *
 * Class of bug: mid-zoom rebuild that allocates a denser MAC grid while the
 * previous grid is still live → dual GPU peak → OOM / device lost → sim stops.
 *
 * Safe protocol (must match FlameViewport.rebuildSolverForPlacement):
 * 1. pause stepping (focusRebuildBusy)
 * 2. await queue.onSubmittedWorkDone()
 * 3. dispose previous solver + external texture
 * 4. create next solver
 * 5. on create failure → recreate at previous resolution (fallback)
 * 6. bind texture, resume
 */

import {
  PLANAR_BASE_RESOLUTION,
  PLANAR_CLOSE_RESOLUTION,
  PLANAR_DETAIL_RESOLUTION,
  PLANAR_FOCUS_RESOLUTION,
  planarResolutionForRoiScale,
} from './planarViewRoi.ts';

/** Hard ceiling for densified MAC grids (must stay ≤ this in ROI helper). */
export const PLANAR_FOCUS_MAX_RESOLUTION = 1024;

const BYTES: Record<string, number> = {
  r32float: 4,
  rgba16float: 8,
};

function texture2d(width: number, height: number, format: keyof typeof BYTES, count = 1): number {
  return width * height * BYTES[format] * count;
}

/**
 * Conservative raw texture budget for one FlameMacSolver instance (textures only).
 * Matches the structure used by scripts/estimate-gpu-memory.mjs planar2d().
 */
export function estimatePlanarSolverTextureBytes(resolution: number): number {
  const width = Math.max(64, Math.round(resolution));
  const height = width;
  let total = 0;
  // velocity MAC ping-pong
  total += texture2d(width + 1, height, 'r32float', 2);
  total += texture2d(width, height + 1, 'r32float', 2);
  // scalar ping-pong
  total += texture2d(width, height, 'rgba16float', 2);
  // BFECC velocity scratch
  total += texture2d(width + 1, height, 'r32float', 2);
  total += texture2d(width, height + 1, 'r32float', 2);
  // BFECC scalar scratch
  total += texture2d(width, height, 'rgba16float', 2);
  // divergence + curl
  total += texture2d(width, height, 'r32float', 2);
  // HDR output
  total += texture2d(width, height, 'rgba16float', 1);
  // multigrid pressure/SDF/RHS (geometric series of levels)
  let levelW = width;
  let levelH = height;
  while (true) {
    total += texture2d(levelW, levelH, 'r32float', 2); // pressure pair
    total += texture2d(levelW, levelH, 'r32float', 1); // sdf
    if (Math.min(levelW, levelH) > 10) {
      total += texture2d(levelW, levelH, 'r32float', 1); // rhs (non-base approx)
    }
    if (Math.min(levelW, levelH) <= 10) break;
    levelW = Math.max(1, Math.ceil(levelW / 2));
    levelH = Math.max(1, Math.ceil(levelH / 2));
  }
  // CFL reduction pyramid
  let cflW = Math.max(1, Math.ceil(width / 4));
  let cflH = Math.max(1, Math.ceil(height / 4));
  while (true) {
    total += texture2d(cflW, cflH, 'r32float', 1);
    if (cflW === 1 && cflH === 1) break;
    cflW = Math.max(1, Math.ceil(cflW / 4));
    cflH = Math.max(1, Math.ceil(cflH / 4));
  }
  return total;
}

export function mib(bytes: number): number {
  return bytes / (1024 * 1024);
}

/** Dual-live peak if new grid is created before old dispose. */
export function estimateDualAllocPeakBytes(fromResolution: number, toResolution: number): number {
  return estimatePlanarSolverTextureBytes(fromResolution)
    + estimatePlanarSolverTextureBytes(toResolution);
}

/** Dispose-first peak: only the larger of the two grids is live at once. */
export function estimateDisposeFirstPeakBytes(fromResolution: number, toResolution: number): number {
  return Math.max(
    estimatePlanarSolverTextureBytes(fromResolution),
    estimatePlanarSolverTextureBytes(toResolution),
  );
}

export function assertPlanarFocusResolutionPolicy(): {
  ok: true;
  maxResolution: number;
  bands: { scale: number; resolution: number }[];
} {
  const caps = [
    PLANAR_BASE_RESOLUTION,
    PLANAR_FOCUS_RESOLUTION,
    PLANAR_CLOSE_RESOLUTION,
    PLANAR_DETAIL_RESOLUTION,
  ];
  for (const value of caps) {
    if (value > PLANAR_FOCUS_MAX_RESOLUTION) {
      throw new Error(
        `Planar densify cap violé : ${value} > PLANAR_FOCUS_MAX_RESOLUTION (${PLANAR_FOCUS_MAX_RESOLUTION}).`,
      );
    }
  }
  const bands = [1, 1.2, 1.5, 2, 3, 4].map((scale) => ({
    scale,
    resolution: planarResolutionForRoiScale(scale),
  }));
  for (const band of bands) {
    if (band.resolution > PLANAR_FOCUS_MAX_RESOLUTION) {
      throw new Error(
        `planarResolutionForRoiScale(${band.scale}) = ${band.resolution} dépasse le plafond ${PLANAR_FOCUS_MAX_RESOLUTION}.`,
      );
    }
  }
  if (planarResolutionForRoiScale(1) !== PLANAR_BASE_RESOLUTION) {
    throw new Error('scale=1 doit rester à PLANAR_BASE_RESOLUTION.');
  }
  return { ok: true, maxResolution: PLANAR_FOCUS_MAX_RESOLUTION, bands };
}

/**
 * Memory safety: dispose-first peak must stay under dual-alloc peak for any
 * densify step we advertise, and dual peak for forbidden 1536 path would
 * exceed a soft budget used as a canary.
 */
export function assertDensifyMemoryAdvantage(): {
  ok: true;
  samples: Array<{
    from: number;
    to: number;
    dualMib: number;
    disposeFirstMib: number;
    savingsMib: number;
  }>;
} {
  const samples: Array<{
    from: number;
    to: number;
    dualMib: number;
    disposeFirstMib: number;
    savingsMib: number;
  }> = [];
  for (const [from, to] of [
    [768, 1024],
    [1024, 768],
    [768, 768],
  ] as const) {
    const dual = estimateDualAllocPeakBytes(from, to);
    const disposeFirst = estimateDisposeFirstPeakBytes(from, to);
    if (disposeFirst > dual + 1) {
      throw new Error('Dispose-first peak cannot exceed dual-alloc peak.');
    }
    samples.push({
      from,
      to,
      dualMib: mib(dual),
      disposeFirstMib: mib(disposeFirst),
      savingsMib: mib(dual - disposeFirst),
    });
  }
  // Historical bug canary: 768→1536 dual peak must be treated as hazardous.
  const legacyDual = estimateDualAllocPeakBytes(768, 1536);
  if (mib(legacyDual) < 200) {
    throw new Error('Legacy 1536 dual estimate unexpectedly low — estimator drifted.');
  }
  return { ok: true, samples };
}
