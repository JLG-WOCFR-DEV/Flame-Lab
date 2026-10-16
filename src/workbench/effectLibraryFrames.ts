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
  torche: { position: [3.8, 4.3, 7.6], target: [0, 3.2, 0], fov: 34, startTime: 3, plate: '#080a0e' },
  brasier: { position: [2.4, 2.9, 4.8], target: [0, 2, 0], fov: 38, startTime: 3, plate: '#080a0e' },
  foyer: { position: [2.4, 2.8, 4.8], target: [0, 1.8, 0], fov: 32, startTime: 3, plate: '#080a0e' },
  braise: { position: [2.1, 2.4, 3.8], target: [0, 0.7, 0], fov: 34, startTime: 3, plate: '#080a0e' },
  'fumee-froide': { position: [3.4, 1.2, 5.2], target: [0, 0.95, 0], fov: 42, startTime: 8, plate: '#3e4a58' },
  panache: { position: [2, 9, 19], target: [0, 8, 0], fov: 50, startTime: 9, plate: '#7f8b99' },
};
