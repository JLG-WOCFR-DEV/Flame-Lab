/**
 * Flame Core v2 interactive tools → transient brushes. Pure CPU, no DOM, no
 * GPU: the UI aims (FlameCore.pickWorld), this module decides what the tool
 * injects, FlameCore.setToolBrushes() applies it on the next step.
 * Every tool is a visual effect; none claims physical extinction or
 * combustion chemistry.
 */
import { createBrush, type FlameBrush, type Vec3 } from './sim/emitters.ts';

export type ToolId = 'none' | 'lance' | 'souffle' | 'eau' | 'etincelle';

export const TOOLS: readonly { id: ToolId; label: string; hint: string }[] = [
  { id: 'none', label: 'Orbite', hint: 'Tourner autour de la scène.' },
  { id: 'lance', label: 'Lance-flammes', hint: 'Maintenir pour projeter du combustible enflammé.' },
  { id: 'souffle', label: 'Souffle', hint: 'Pousser les flammes et la fumée.' },
  { id: 'eau', label: 'Eau', hint: 'Refroidir et éteindre visuellement.' },
  { id: 'etincelle', label: 'Étincelle', hint: 'Allumer un combustible froid.' },
];

export interface ToolInput {
  /** Aimed world point inside the domain. */
  readonly point: Vec3;
  /** Camera forward direction (world). */
  readonly cameraForward: Vec3;
  /** Domain height (m): tool sizes scale with the scene. */
  readonly domainHeight: number;
}

/** Brushes for one held tool at one aimed point (empty for 'none'). */
export function createToolBrushes(tool: ToolId, input: ToolInput): FlameBrush[] {
  const h = input.domainHeight;
  const [fx, fy, fz] = input.cameraForward;
  const point = input.point;
  switch (tool) {
    case 'lance':
      return [createBrush('outil-lance', {
        kind: 'fuel', shape: 'sphere', a: point, radius: h * 0.025, softness: h * 0.02,
        fuelRate: 60, heat: 1, speed: h * 2.5, velocityResponse: 30,
        direction: [fx, Math.max(fy, 0) + 0.1, fz], flicker: 0.3,
      })];
    case 'souffle':
      return [createBrush('outil-souffle', {
        kind: 'force', shape: 'sphere', a: point, radius: h * 0.12, softness: h * 0.08,
        strength: h * 25, direction: [fx, 0.15, fz],
      })];
    case 'eau':
      return [createBrush('outil-eau', {
        kind: 'quench', shape: 'sphere', a: point, radius: h * 0.08, softness: h * 0.05, strength: 14,
      })];
    case 'etincelle':
      return [createBrush('outil-etincelle', {
        kind: 'heat', shape: 'sphere', a: point, radius: h * 0.03, softness: h * 0.02, heat: 1.2,
      })];
    default:
      return [];
  }
}
