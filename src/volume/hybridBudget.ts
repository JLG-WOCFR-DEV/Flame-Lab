/**
 * CPU-side closed-loop budget for GPU work.
 * Uses previous-frame CPU timings + GPU timestamps (when available) to ease
 * ray steps, pressure iterations, render scale and substep caps — without
 * mutating user controls. Hybrid = CPU decides, GPU executes.
 */

export const HYBRID_BUDGET_METHOD = 'flame-lab-hybrid-budget-v3' as const;
export const HYBRID_RENDER_SCALE_STEP = 1 / 16;
export const HYBRID_GPU_TIMING_MIN_SAMPLES = 3;
const RECENT_OVERLOAD_DECAY = 0.92;

export type HybridQualityPolicy = 'auto' | 'fixed' | 'capture';

export type HybridBudgetMode =
  | 'balanced'
  | 'gpu-render'
  | 'gpu-compute'
  | 'cpu-sim'
  | 'overload';

export interface HybridBudgetRequest {
  /** Capture is transient and must never be persisted as a scene control. */
  policy?: HybridQualityPolicy;
  /** Numerical throttling is opt-in; render adaptation remains independent. */
  allowSimulationAdaptation?: boolean;
  /**
   * Manual simulation fidelity in [0.25, 1].
   * 1 = full authored pressure / substep budgets.
   * Lower values intentionally approximate the fluid solve to free GPU for look.
   */
  simulationQuality?: number;
  raySteps: number;
  pressureIterations: number;
  renderScale: number;
  /** Hard cap from engine (usually 4). */
  maxSubstepsCap: number;
  fps?: number;
  frameCpuMs?: number;
  simulationCpuMs?: number;
  gpuTimingStatus?: string | null;
  gpuComputeMs?: number;
  gpuRenderMs?: number;
  overloadFrames?: number;
  droppedSimulationSeconds?: number;
  substeps?: number;
  /** Surface emission work units last substep — high values bias gpu-compute. */
  emittedSampleWork?: number;
  activeEmitterSlots?: number;
}

export interface HybridBudgetState {
  method: typeof HYBRID_BUDGET_METHOD;
  policy: HybridQualityPolicy;
  mode: HybridBudgetMode;
  effectiveRaySteps: number;
  effectivePressureIterations: number;
  effectiveRenderScale: number;
  maxSubsteps: number;
  adaptiveRayActive: boolean;
  adaptivePressureActive: boolean;
  adaptiveScaleActive: boolean;
  adaptiveSubstepsActive: boolean;
  /** 0 = fully throttled, 1 = full quality request. */
  qualityRetention: number;
  /** Decaying load signals derived from monotonic lifetime counters. */
  recentOverloadFrames: number;
  recentDroppedSimulationSeconds: number;
  lastOverloadFrames: number;
  lastDroppedSimulationSeconds: number;
}

export interface HybridGpuTimingSignalInput {
  status?: string | null;
  sampleCount?: number;
  computeP95Ms?: number;
  renderP95Ms?: number;
  computeLatestMs?: number;
  renderLatestMs?: number;
}

/**
 * Ignore cold-start timestamp noise until a small bounded window exists, then
 * steer the controller from p95 rather than one potentially lucky frame.
 */
export function selectHybridGpuTimingSignal(
  input: HybridGpuTimingSignalInput,
): { status: 'active' | 'warming' | 'unavailable'; computeMs: number; renderMs: number } {
  if (input.status !== 'active') {
    return {
      status: input.status === 'warming' ? 'warming' : 'unavailable',
      computeMs: 0,
      renderMs: 0,
    };
  }
  if (finite(input.sampleCount) < HYBRID_GPU_TIMING_MIN_SAMPLES) {
    return { status: 'warming', computeMs: 0, renderMs: 0 };
  }
  return {
    status: 'active',
    computeMs: Math.max(0, finite(input.computeP95Ms, finite(input.computeLatestMs))),
    renderMs: Math.max(0, finite(input.renderP95Ms, finite(input.renderLatestMs))),
  };
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function evenPressure(value: number): number {
  const integer = Math.max(2, Math.min(32, Math.round(value)));
  return integer % 2 === 0 ? integer : Math.min(32, integer + 1);
}

/** Clamp UI / scene simulation fidelity (0.25 ≈ very approx, 1 = full). */
export function clampSimulationQuality(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return 1;
  return Math.min(1, Math.max(0.25, numeric));
}

/** Authored pressure iterations reduced by simulation fidelity. */
export function simulationQualityPressure(
  authoredPressure: number,
  simulationQuality: number,
): number {
  const quality = clampSimulationQuality(simulationQuality);
  const authored = evenPressure(authoredPressure);
  if (quality >= 0.999) return authored;
  return evenPressure(2 + (authored - 2) * quality);
}

/** Substep cap reduced by simulation fidelity. */
export function simulationQualitySubsteps(
  maxSubstepsCap: number,
  simulationQuality: number,
): number {
  const quality = clampSimulationQuality(simulationQuality);
  const cap = Math.max(1, Math.min(8, Math.round(finite(maxSubstepsCap, 4))));
  if (quality >= 0.999) return cap;
  return Math.max(1, Math.round(1 + (cap - 1) * quality));
}

function ease(previous: number, target: number, alpha: number, min: number, max: number): number {
  const next = previous + (target - previous) * alpha;
  return Math.min(max, Math.max(min, next));
}

/**
 * Quantize only the scale applied to the render target. The controller keeps
 * its continuous eased state so recovery cannot stall between two steps.
 * Returning the exact requested scale near the top preserves authored profile
 * values such as 0.58 instead of silently replacing them with 0.50.
 */
export function quantizeHybridRenderScale(
  effectiveScale: number,
  requestedScale: number,
): number {
  const requested = Math.min(1, Math.max(0.25, finite(requestedScale, 0.5)));
  const effective = Math.min(requested, Math.max(0.25, finite(effectiveScale, requested)));
  if (requested - effective < HYBRID_RENDER_SCALE_STEP * 0.5) return requested;
  const quantized = Math.round(effective / HYBRID_RENDER_SCALE_STEP)
    * HYBRID_RENDER_SCALE_STEP;
  return Math.min(requested, Math.max(0.25, quantized));
}

/** Minimum delay between two hybrid-driven render-target resizes. */
export const HYBRID_RENDER_SCALE_MIN_APPLY_INTERVAL_MS = 500;

export interface HybridRenderScaleApplyInput {
  /** Quantized scale the controller wants applied now. */
  nextScale: number;
  /** Scale currently applied to the render target (null before first apply). */
  appliedScale: number | null | undefined;
  /** Forced post-processing rebuild (remount, debug view, denoise change…). */
  forced: boolean;
  /** The user changed the requested renderScale control since last apply. */
  requestedScaleChanged: boolean;
  nowMs: number;
  /** Timestamp of the last applied resize (-Infinity before first apply). */
  lastAppliedAtMs: number;
  minIntervalMs?: number;
}

/**
 * Hysteresis for applying the quantized hybrid render scale to the render
 * target. The controller keeps easing its continuous state every frame; the
 * render target itself only resizes on forced rebuilds, on explicit user
 * scale changes, or after a minimum interval. Adjacent 1/16-step hybrid
 * oscillations otherwise caused render-target resize storms.
 */
export function shouldApplyHybridRenderScale(input: HybridRenderScaleApplyInput): boolean {
  if (input.forced) return true;
  const applied = Number.isFinite(input.appliedScale ?? Number.NaN)
    ? (input.appliedScale as number)
    : null;
  if (applied === null) return true;
  if (Math.abs(finite(input.nextScale, applied) - applied) <= 1e-4) return false;
  if (input.requestedScaleChanged) return true;
  const interval = finite(input.minIntervalMs, HYBRID_RENDER_SCALE_MIN_APPLY_INTERVAL_MS);
  return input.nowMs - input.lastAppliedAtMs >= interval;
}

function classifyMode(
  input: HybridBudgetRequest,
  recentOverloadFrames: number,
  recentDroppedSimulationSeconds: number,
): HybridBudgetMode {
  const gpuReady = input.gpuTimingStatus === 'active';
  const gpuCompute = finite(input.gpuComputeMs);
  const gpuRender = finite(input.gpuRenderMs);
  const frameCpu = finite(input.frameCpuMs);
  const simCpu = finite(input.simulationCpuMs);
  const simShare = frameCpu > 0.05 ? simCpu / frameCpu : 0;

  const emissionHeavy = finite(input.emittedSampleWork) > 8_000
    || finite(input.activeEmitterSlots) >= 4;

  if (recentOverloadFrames > 6 || recentDroppedSimulationSeconds > 0.08) return 'overload';
  if (gpuReady && gpuRender >= 16 && gpuRender >= gpuCompute * 1.05) return 'gpu-render';
  // Emission-heavy scenes tilt toward compute even when render is close.
  if (
    gpuReady
    && (gpuCompute >= 12 || emissionHeavy)
    && gpuCompute >= gpuRender * (emissionHeavy ? 0.85 : 1.05)
  ) {
    return 'gpu-compute';
  }
  if (frameCpu > 14 && simShare >= 0.5) return 'cpu-sim';
  if (gpuReady && (gpuRender > 18 || gpuCompute > 16)) {
    return gpuRender >= gpuCompute ? 'gpu-render' : 'gpu-compute';
  }
  return 'balanced';
}

/**
 * Evolve hybrid budgets from previous state + latest telemetry.
 * Drop quality quickly under load, recover slowly to avoid flicker.
 */
export function updateHybridBudget(
  previous: HybridBudgetState | null,
  request: HybridBudgetRequest,
): HybridBudgetState {
  const simulationQuality = clampSimulationQuality(request.simulationQuality ?? 1);
  const requestedRay = Math.max(8, Math.round(finite(request.raySteps, 22)));
  const authoredPressure = evenPressure(finite(request.pressureIterations, 2));
  // Manual fidelity first: intentionally approximates the fluid solve.
  const requestedPressure = simulationQualityPressure(authoredPressure, simulationQuality);
  const requestedScale = Math.min(1, Math.max(0.25, finite(request.renderScale, 0.5)));
  const authoredCap = Math.max(1, Math.min(8, Math.round(finite(request.maxSubstepsCap, 4))));
  const cap = simulationQualitySubsteps(authoredCap, simulationQuality);
  const policy = request.policy ?? 'auto';
  const overloadFrames = Math.max(0, finite(request.overloadFrames));
  const droppedSimulationSeconds = Math.max(0, finite(request.droppedSimulationSeconds));
  const overloadDelta = previous && overloadFrames >= previous.lastOverloadFrames
    ? overloadFrames - previous.lastOverloadFrames
    : overloadFrames;
  const droppedDelta = previous
    && droppedSimulationSeconds >= previous.lastDroppedSimulationSeconds
    ? droppedSimulationSeconds - previous.lastDroppedSimulationSeconds
    : droppedSimulationSeconds;
  const recentOverloadFrames = (previous?.recentOverloadFrames ?? 0)
    * RECENT_OVERLOAD_DECAY + overloadDelta;
  const recentDroppedSimulationSeconds = (previous?.recentDroppedSimulationSeconds ?? 0)
    * RECENT_OVERLOAD_DECAY + droppedDelta;
  const classifiedMode = classifyMode(
    request,
    recentOverloadFrames,
    recentDroppedSimulationSeconds,
  );
  const mode = policy === 'auto' ? classifiedMode : 'balanced';
  // Auto adaptation may cut further when the user opts in, or when they already
  // dialed simulation fidelity below full (they accepted approx for look budget).
  const allowSimulationAdaptation = policy === 'auto'
    && (
      request.allowSimulationAdaptation === true
      || simulationQuality < 0.999
    );
  // When sim is intentionally light, protect look slightly under render pressure.
  const renderProtect = simulationQuality < 0.999
    ? 1 + (1 - simulationQuality) * 0.22
    : 1;

  let rayTarget = requestedRay;
  let pressureTarget = requestedPressure;
  let scaleTarget = requestedScale;
  let substepTarget = cap;

  switch (mode) {
    case 'gpu-render':
      // Prefer scale first (cheaper look lever); keep ray denser for silhouette.
      rayTarget = Math.max(
        16,
        Math.round(requestedRay * Math.min(0.95, 0.88 * renderProtect)),
      );
      scaleTarget = Math.max(
        0.32,
        requestedScale * Math.min(0.92, 0.78 * renderProtect),
      );
      pressureTarget = requestedPressure;
      break;
    case 'gpu-compute':
      if (allowSimulationAdaptation) {
        pressureTarget = evenPressure(Math.max(2, requestedPressure - 2));
        if (requestedPressure >= 6) {
          pressureTarget = evenPressure(Math.max(2, Math.round(requestedPressure * 0.5)));
        }
        substepTarget = Math.max(1, Math.min(cap, 3));
      }
      break;
    case 'cpu-sim':
      if (allowSimulationAdaptation) {
        substepTarget = Math.max(1, Math.min(cap, 2));
        pressureTarget = evenPressure(
          Math.max(2, requestedPressure - (requestedPressure > 4 ? 2 : 0)),
        );
      }
      break;
    case 'overload':
      rayTarget = Math.max(
        8,
        Math.round(requestedRay * Math.min(0.85, 0.55 * renderProtect)),
      );
      scaleTarget = Math.max(
        0.32,
        requestedScale * Math.min(0.92, 0.78 * renderProtect),
      );
      if (allowSimulationAdaptation) {
        pressureTarget = 2;
        substepTarget = 1;
      }
      break;
    default:
      break;
  }

  const drop = mode !== 'balanced';
  // Fixed and transient capture policies are exact, including immediately
  // after an Auto throttle. Auto alone uses eased transitions.
  const alpha = policy === 'auto' ? (drop ? 0.4 : 0.1) : 1;
  const prevRay = previous?.effectiveRaySteps ?? requestedRay;
  const prevPressure = previous?.effectivePressureIterations ?? requestedPressure;
  const prevScale = previous?.effectiveRenderScale ?? requestedScale;
  const prevSub = previous?.maxSubsteps ?? cap;

  const effectiveRaySteps = Math.round(ease(prevRay, rayTarget, alpha, 8, requestedRay));
  const effectivePressureIterations = evenPressure(
    ease(prevPressure, pressureTarget, alpha, 2, requestedPressure),
  );
  const effectiveRenderScale = ease(prevScale, scaleTarget, alpha, 0.25, requestedScale);
  const maxSubsteps = Math.round(ease(prevSub, substepTarget, alpha, 1, cap));

  const rayRetention = requestedRay > 0 ? effectiveRaySteps / requestedRay : 1;
  const pressureRetention = requestedPressure > 0
    ? effectivePressureIterations / requestedPressure
    : 1;
  const scaleRetention = requestedScale > 0 ? effectiveRenderScale / requestedScale : 1;
  const subRetention = cap > 0 ? maxSubsteps / cap : 1;
  const qualityRetention = (rayRetention + pressureRetention + scaleRetention + subRetention) / 4;

  return {
    method: HYBRID_BUDGET_METHOD,
    policy,
    mode,
    effectiveRaySteps,
    effectivePressureIterations,
    effectiveRenderScale,
    maxSubsteps,
    adaptiveRayActive: effectiveRaySteps < requestedRay - 0.5,
    adaptivePressureActive: effectivePressureIterations < requestedPressure - 0.5,
    adaptiveScaleActive: effectiveRenderScale < requestedScale - 0.01,
    adaptiveSubstepsActive: maxSubsteps < cap - 0.5,
    qualityRetention,
    recentOverloadFrames,
    recentDroppedSimulationSeconds,
    lastOverloadFrames: overloadFrames,
    lastDroppedSimulationSeconds: droppedSimulationSeconds,
  };
}

export function createDefaultHybridBudget(request: HybridBudgetRequest): HybridBudgetState {
  return updateHybridBudget(null, request);
}
