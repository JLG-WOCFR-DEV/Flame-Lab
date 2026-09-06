/**
 * Single Look ↔ Physics budget lever for the workbench.
 * Maps a continuous triad in [0, 1] onto simulation/render controls.
 * 0 = look-first (approx sim, higher ray/scale), 1 = physics-first (full sim).
 */

import type { VolumeControls } from '../types';

export const BUDGET_TRIAD_METHOD = 'flame-lab-budget-triad-v1' as const;

export function clampBudgetTriad(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return 0.5;
  return Math.min(1, Math.max(0, numeric));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Inverse: estimate triad position from current controls (sim fidelity dominant). */
export function estimateBudgetTriad(controls: Pick<
  VolumeControls,
  'simulationQuality' | 'raySteps' | 'renderScale' | 'qualityPolicy'
>): number {
  const simT = (clampBudgetTriad(controls.simulationQuality) - 0.55) / 0.45;
  const rayT = 1 - (Math.min(72, Math.max(40, controls.raySteps)) - 40) / 32;
  const scaleT = 1 - (Math.min(0.9, Math.max(0.5, controls.renderScale)) - 0.5) / 0.4;
  const policyBias = controls.qualityPolicy === 'fixed' ? 0.12 : 0;
  return clampBudgetTriad(simT * 0.62 + rayT * 0.2 + scaleT * 0.18 + policyBias);
}

/**
 * Patch to apply when the user drags the Look↔Physics triad.
 * Does not touch domain, collisions, emitters, or colors.
 */
export function applyBudgetTriad(value: number): Partial<VolumeControls> {
  const t = clampBudgetTriad(value);
  const simulationQuality = Number(lerp(0.55, 1, t).toFixed(2));
  // Keep ray dense; move cost mainly on render scale.
  const raySteps = Math.round(lerp(56, 40, t) / 2) * 2;
  const renderScale = Number(lerp(0.72, 0.48, t).toFixed(2));
  const pressureIterations = t < 0.35 ? 2 : t > 0.75 ? 8 : 4;
  return {
    simulationQuality,
    raySteps: Math.max(40, Math.min(64, raySteps)),
    renderScale: Math.max(0.4, Math.min(0.95, renderScale)),
    pressureIterations,
    qualityPolicy: t > 0.72 ? 'fixed' : 'auto',
    adaptiveSimulationQuality: t < 0.42,
    temporalDenoise: t < 0.45,
    temporalDenoiseDamp: 0.82,
    sharpen: t < 0.5,
    sharpenAmount: t < 0.5 ? 0.5 : 0.35,
    denoise: false,
    bloom: true,
  };
}

export function budgetTriadLabel(value: number): string {
  const t = clampBudgetTriad(value);
  if (t < 0.33) return 'Look d’abord';
  if (t > 0.67) return 'Physique d’abord';
  return 'Équilibré';
}

/**
 * One-click “60 Hz look” patch: light sim + sharpen + auto hybrid.
 * Temporal after-image stays opt-in because its full-frame history targets can
 * dominate render cost independently of the volume render scale.
 * Grid quality is applied separately via changeQuality('safe').
 */
export function applySixtyHzLookPreset(): Partial<VolumeControls> {
  return {
    ...applyBudgetTriad(0.2),
    qualityPolicy: 'auto',
    adaptiveSimulationQuality: true,
    simulationQuality: 0.55,
    raySteps: 48,
    renderScale: 0.5,
    denoise: false,
    temporalDenoise: false,
    temporalDenoiseDamp: 0.84,
    sharpen: true,
    sharpenAmount: 0.55,
    toneLut: 0.5,
    bloom: true,
    bloomStrength: 0.04,
    cameraFollowEmitter: true,
  };
}
