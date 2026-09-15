/**
 * Pure performance triage for HUD / runtime health / agent dumps.
 * No GPU readback — classifies already-published frame metrics only.
 */

export const PERFORMANCE_ADVICE_METHOD = 'flame-lab-performance-advice-v1' as const;
export const FRAME_BUDGET_60HZ_MS = 1000 / 60;

export type PerfBottleneck =
  | 'idle'
  | 'balanced'
  | 'cpu-frame'
  | 'cpu-simulation'
  | 'gpu-compute'
  | 'gpu-render'
  | 'display-pacing'
  | 'sim-overload'
  | 'unknown';

export type PerfSeverity = 'ok' | 'warn' | 'bad' | 'idle';

export interface PerformanceAdviceInput {
  backend?: string;
  fps?: number;
  frameCpuMs?: number;
  frameCpuP95Ms?: number;
  /** Wall interval between rAF callbacks (true frametime). */
  frameIntervalMs?: number;
  frameIntervalP95Ms?: number;
  simulationCpuMs?: number;
  renderCpuMs?: number;
  gpuTimingStatus?: string | null;
  gpuComputeMs?: number;
  gpuComputeP95Ms?: number;
  gpuRenderMs?: number;
  gpuRenderP95Ms?: number;
  overloadFrames?: number;
  droppedSimulationSeconds?: number;
  substeps?: number;
  dispatches?: number;
  pressureIterations?: number;
  raySteps?: number;
  effectiveRaySteps?: number;
  effectivePressureIterations?: number;
  adaptiveRayActive?: boolean;
  hybridMode?: string;
  renderScale?: number;
  effectiveRenderScale?: number;
  emissionEnabled?: boolean;
  activeEmitterCount?: number;
  emittedSampleWork?: number;
  resolveDispatched?: boolean;
  quality?: string;
}

export interface PerformanceLever {
  id: string;
  label: string;
  impact: 'high' | 'medium' | 'low';
}

export interface PerformanceAdvice {
  method: typeof PERFORMANCE_ADVICE_METHOD;
  bottleneck: PerfBottleneck;
  severity: PerfSeverity;
  headline: string;
  recommendations: string[];
  levers: PerformanceLever[];
  scores: {
    frameBudgetMs: number;
    frameCpuRatio: number;
    frameCpuP95Ratio: number;
    frameIntervalMs: number;
    frameIntervalP95Ms: number;
    simShare: number;
    renderShare: number;
    gpuComputeMs: number;
    gpuRenderMs: number;
    gpuDominant: 'compute' | 'render' | 'unknown' | 'none';
  };
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Classify the dominant cost and suggest safe, product-aligned levers.
 * Heuristic only — specific to the captured frame window, not a SLA claim.
 */
export function analyzePerformance(input: PerformanceAdviceInput): PerformanceAdvice {
  const fps = finite(input.fps);
  const frameCpuMs = finite(input.frameCpuMs);
  const frameCpuP95Ms = finite(input.frameCpuP95Ms) || frameCpuMs;
  const frameIntervalMs = finite(input.frameIntervalMs);
  const frameIntervalP95Ms = finite(input.frameIntervalP95Ms) || frameIntervalMs;
  const simulationCpuMs = finite(input.simulationCpuMs);
  const renderCpuMs = finite(input.renderCpuMs);
  const gpuComputeMs = Math.max(finite(input.gpuComputeMs), finite(input.gpuComputeP95Ms) * 0.85);
  const gpuRenderMs = Math.max(finite(input.gpuRenderMs), finite(input.gpuRenderP95Ms) * 0.85);
  const overloadFrames = finite(input.overloadFrames);
  const dropped = finite(input.droppedSimulationSeconds);
  const raySteps = finite(input.raySteps);
  const renderScale = finite(input.renderScale);
  const pressureIterations = finite(input.pressureIterations);
  const gpuReady = input.gpuTimingStatus === 'active';
  const substeps = finite(input.substeps);
  const dispatches = finite(input.dispatches);

  const frameCpuRatio = frameCpuMs / FRAME_BUDGET_60HZ_MS;
  const frameCpuP95Ratio = frameCpuP95Ms / FRAME_BUDGET_60HZ_MS;
  const simShare = frameCpuMs > 0.05 ? clamp01(simulationCpuMs / frameCpuMs) : 0;
  const renderShare = frameCpuMs > 0.05 ? clamp01(renderCpuMs / frameCpuMs) : 0;

  let gpuDominant: PerformanceAdvice['scores']['gpuDominant'] = 'none';
  if (gpuReady) {
    if (gpuRenderMs <= 0.05 && gpuComputeMs <= 0.05) gpuDominant = 'unknown';
    else if (gpuRenderMs >= gpuComputeMs * 1.08) gpuDominant = 'render';
    else if (gpuComputeMs >= gpuRenderMs * 1.08) gpuDominant = 'compute';
    else gpuDominant = 'unknown';
  }

  const idle = fps <= 0 && frameCpuMs <= 0 && gpuComputeMs <= 0 && gpuRenderMs <= 0;
  let bottleneck: PerfBottleneck = 'unknown';
  let severity: PerfSeverity = 'ok';
  let headline = 'Budget frame stable.';
  const recommendations: string[] = [];
  const levers: PerformanceLever[] = [];

  const pushLever = (id: string, label: string, impact: PerformanceLever['impact']) => {
    if (!levers.some((item) => item.id === id)) levers.push({ id, label, impact });
  };

  if (idle) {
    bottleneck = 'idle';
    severity = 'idle';
    headline = 'En attente de métriques (runtime non prêt ou onglet masqué).';
  } else if (overloadFrames > 30 || dropped > 0.5) {
    bottleneck = 'sim-overload';
    severity = 'bad';
    headline = `Surcharge simulation (${overloadFrames} frames · drop ${dropped.toFixed(2)} s).`;
    recommendations.push(
      'Baisser simulationSpeed ou passer en profil Économe, puis Fluide.',
      'Réduire pressureIterations (pair, min 2) et max sous-pas déjà bornés à 4.',
    );
    pushLever('quality-low', 'Profil Économe · machine limitée', 'high');
    pushLever('quality-safe', 'Profil Fluide · 60 Hz', 'high');
    pushLever('sim-speed', 'simulationSpeed ≤ 1.0', 'high');
    pushLever('pressure', 'pressureIterations → 2', 'medium');
  } else if (gpuReady && gpuRenderMs >= 14 && gpuDominant === 'render') {
    bottleneck = 'gpu-render';
    severity = gpuRenderMs > 22 || (fps > 0 && fps < 30) ? 'bad' : 'warn';
    headline = `Rendu GPU dominant (~${gpuRenderMs.toFixed(1)} ms) — raymarch / composite.`;
    recommendations.push(
      'Réduire raySteps (levier #1 anti-coût rendu) ou renderScale.',
      'Désactiver denoise full-screen et ombres volumétriques si actives.',
      'Profil Performance : shadows off, sampling full ou cheap selon besoin look.',
    );
    pushLever('ray-steps', `raySteps (actuel ${raySteps || '—'})`, 'high');
    pushLever('render-scale', `renderScale (actuel ${renderScale || '—'})`, 'high');
    pushLever('denoise-off', 'denoise off (blur plein écran)', 'medium');
    pushLever('shadows-off', 'ombres volume / spot off', 'medium');
  } else if (gpuReady && gpuComputeMs >= 12 && gpuDominant === 'compute') {
    bottleneck = 'gpu-compute';
    severity = gpuComputeMs > 20 || (fps > 0 && fps < 30) ? 'bad' : 'warn';
    headline = `Compute GPU dominant (~${gpuComputeMs.toFixed(1)} ms) — advection / pression / émission.`;
    recommendations.push(
      `Réduire pressureIterations (actuel ${pressureIterations || '—'}, garder pair).`,
      'Moins d’émetteurs actifs ou surfaceSampleCount plus bas.',
      'Grille plus petite (profil Performance) — coût ~voxels × dispatches.',
    );
    pushLever('pressure', 'pressureIterations ↓', 'high');
    pushLever('quality-low', 'Profil Économe (grille 40×40×80)', 'high');
    pushLever('quality-grid', 'Profil Fluide (grille 64×64×128)', 'high');
    pushLever('samples', 'surfaceSampleCount / émetteurs ↓', 'medium');
  } else if (
    frameIntervalP95Ms > 22
    && frameCpuP95Ms <= 12
    && (!gpuReady || (gpuComputeMs < 12 && gpuRenderMs < 14))
  ) {
    bottleneck = 'display-pacing';
    severity = frameIntervalP95Ms > 40 || (fps > 0 && fps < 25) ? 'bad' : 'warn';
    headline = `Frametime rAF élevé (p95 ${frameIntervalP95Ms.toFixed(1)} ms) alors que le CPU frame reste bas.`;
    recommendations.push(
      'L’intervalle rAF n’est pas le travail CPU : vsync, onglet en arrière-plan, headless, ou GPU présent trop tard.',
      'Comparer GPU compute/render dans le HUD avant de baisser la qualité.',
    );
    pushLever('snapshot', 'getPerformanceSnapshot() · frameInterval vs frameCpu', 'low');
  } else if (frameCpuP95Ms > 22 || frameCpuRatio > 1.15) {
    if (simShare >= 0.55) {
      bottleneck = 'cpu-simulation';
      severity = frameCpuP95Ms > 35 ? 'bad' : 'warn';
      headline = `CPU simulation lourd (share ${(simShare * 100).toFixed(0)} % · p95 ${frameCpuP95Ms.toFixed(1)} ms).`;
      recommendations.push(
        `Sous-pas ${substeps || '—'} · dispatches ${dispatches || '—'} — baisser speed ou itérations pression.`,
        'Vérifier collisions building / diagnostics user-triggered en cours.',
      );
      pushLever('sim-speed', 'simulationSpeed ↓', 'high');
      pushLever('pressure', 'pressureIterations ↓', 'medium');
    } else {
      bottleneck = 'cpu-frame';
      severity = frameCpuP95Ms > 35 ? 'bad' : 'warn';
      headline = `CPU frame au-dessus du budget 60 Hz (p95 ${frameCpuP95Ms.toFixed(1)} ms).`;
      recommendations.push(
        'Overhead soumission/React — réduire DPR, canvas, DialKit ouvert, ou qualité.',
        'Si GPU render aussi haut : baisser raySteps en parallèle.',
      );
      pushLever('dpr', 'devicePixelRatio / canvas ↓', 'medium');
      pushLever('ray-steps', 'raySteps ↓ si GPU render élevé', 'medium');
    }
  } else if (fps > 0 && fps < 45) {
    bottleneck = 'unknown';
    severity = fps < 25 ? 'bad' : 'warn';
    headline = `FPS bas (${fps.toFixed(1)}) sans dominant unique clair.`;
    recommendations.push(
      'Comparer gpuCompute vs gpuRender dans le HUD étendu.',
      'Snapshot JSON via Copier / getPerformanceSnapshot() pour triage agent.',
      'Sur une machine limitée, passer Qualité → Économe.',
    );
    pushLever('quality-low', 'Profil Économe · machine limitée', 'high');
    pushLever('snapshot', 'getPerformanceSnapshot() + qualityProfile', 'low');
  } else {
    bottleneck = 'balanced';
    severity = 'ok';
    headline = fps > 0
      ? `Stable ~${fps.toFixed(1)} fps · budget frame ${(frameCpuRatio * 100).toFixed(0)} %.`
      : 'Métriques dans le budget 60 Hz (repère d’affichage).';
  }

  // Emission debug hints (teapot / mesh path) — not a bottleneck but high-value.
  if (input.emissionEnabled && finite(input.activeEmitterCount) > 0) {
    if (input.resolveDispatched === false) {
      recommendations.push(
        'Aucun resolve d’émission ce sous-pas — vérifier lifecycle / envelope des émetteurs.',
      );
    } else if (finite(input.emittedSampleWork) === 0 && input.resolveDispatched) {
      recommendations.push(
        'Resolve actif sans samples surface : seed volumétrique slot seulement (normal pour fallback).',
      );
    }
  }

  if (input.adaptiveRayActive || (input.hybridMode && input.hybridMode !== 'balanced')) {
    recommendations.push(
      `Hybrid ${input.hybridMode ?? 'throttle'} : ray ${finite(input.effectiveRaySteps) || '—'}`
      + `/${finite(input.raySteps) || '—'}`
      + `, pression ${finite(input.effectivePressureIterations) || '—'}`
      + `/${finite(input.pressureIterations) || '—'}`
      + (finite(input.effectiveRenderScale) > 0
        ? `, scale ${finite(input.effectiveRenderScale).toFixed(2)}`
        : '')
      + ' — CPU pilote le budget GPU.',
    );
  }

  if (recommendations.length === 0 && bottleneck === 'balanced') {
    recommendations.push(
      'Pour plus de fidélité : profil Équilibré/Cinéma (plus de steps + denoise).',
      'Pour plus de marge : baisser raySteps avant la grille.',
    );
  }

  return {
    method: PERFORMANCE_ADVICE_METHOD,
    bottleneck,
    severity,
    headline,
    recommendations: recommendations.slice(0, 6),
    levers: levers.slice(0, 6),
    scores: {
      frameBudgetMs: FRAME_BUDGET_60HZ_MS,
      frameCpuRatio,
      frameCpuP95Ratio,
      frameIntervalMs,
      frameIntervalP95Ms,
      simShare,
      renderShare,
      gpuComputeMs: finite(input.gpuComputeMs),
      gpuRenderMs: finite(input.gpuRenderMs),
      gpuDominant,
    },
  };
}
