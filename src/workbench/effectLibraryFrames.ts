/**
 * World-space framing for each library card. Shared by the live apply path
 * and the capture bake. Never inferred from pixel brightness.
 */
export interface EffectLibraryCaptureFrame {
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  fov: number;
  /** Simulated seconds before the still. Capture only. */
  startTime: number;
  /** Bake plate. Capture only — applying a card does not recolor the studio. */
  plate: string;
}

export const EFFECT_LIBRARY_FRAMES: Record<string, EffectLibraryCaptureFrame> = {
  bougie: { position: [.9, 2, 2.8], target: [0, 1.65, 0], fov: 38, startTime: 3, plate: '#080a0e' },
  torche: { position: [2.4, 2.3, 5], target: [0, 1.9, 0], fov: 40, startTime: 3, plate: '#080a0e' },
  brasier: { position: [5.4, 2.8, 9.5], target: [0, 2.3, 0], fov: 40, startTime: 6, plate: '#080a0e' },
  foyer: { position: [3.8, 2.3, 7.2], target: [0, 2, 0], fov: 40, startTime: 6, plate: '#080a0e' },
  braise: { position: [2.1, 1.6, 4.4], target: [0, 1.4, 0], fov: 40, startTime: 3, plate: '#080a0e' },
  'fumee-froide': { position: [3, 1.9, 9.5], target: [0, 1.6, 0], fov: 42, startTime: 8, plate: '#3e4a58' },
  panache: { position: [5, 5.8, 18], target: [0, 5, 0], fov: 40, startTime: 9, plate: '#7f8b99' },
};
