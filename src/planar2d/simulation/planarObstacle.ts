import type { FlameControls, ObstacleMode } from '../types';

/**
 * Keep planar obstacles from sealing the domain or burying the ground source.
 * UV-space extents: source band is around y≈0.05–0.13; leave a free corridor.
 */
export function sanitizePlanarObstacleFields(
  controls: Pick<
    FlameControls,
    | 'obstacleMode'
    | 'obstacleX'
    | 'obstacleY'
    | 'obstacleSize'
    | 'obstacleAspect'
    | 'obstacleAngle'
    | 'obstacleRoundness'
  >,
): {
  obstacleMode: ObstacleMode;
  obstacleX: number;
  obstacleY: number;
  obstacleSize: number;
  obstacleAspect: number;
  obstacleAngle: number;
  obstacleRoundness: number;
} {
  const mode = controls.obstacleMode;
  const clamp = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

  if (mode === 'none') {
    return {
      obstacleMode: 'none',
      obstacleX: clamp(controls.obstacleX, 0.08, 0.92),
      obstacleY: clamp(controls.obstacleY, 0.16, 0.84),
      obstacleSize: clamp(controls.obstacleSize, 0.02, 0.18),
      obstacleAspect: clamp(controls.obstacleAspect, 0.15, 2.2),
      obstacleAngle: clamp(controls.obstacleAngle, -90, 90),
      obstacleRoundness: clamp(controls.obstacleRoundness, 0, 0.9),
    };
  }

  let size = clamp(controls.obstacleSize, 0.02, 0.16);
  let aspect = clamp(controls.obstacleAspect, 0.15, 2.2);
  let x = clamp(controls.obstacleX, 0.1, 0.9);
  let y = clamp(controls.obstacleY, 0.18, 0.82);
  const angle = clamp(controls.obstacleAngle, -90, 90);
  const roundness = clamp(controls.obstacleRoundness, 0, 0.9);

  // Half-extents in UV (disc uses size as radius; baffle/pillars use size × aspect).
  if (mode === 'disc') {
    size = Math.min(size, 0.14);
    // Keep disc above the ground source band.
    y = Math.max(y, 0.12 + size + 0.04);
    y = Math.min(y, 0.88 - size);
  } else if (mode === 'baffle') {
    // Prevent a full-width wall: max span across X after rotation ≈ size * 2.
    size = Math.min(size, 0.14);
    aspect = Math.min(aspect, 1.6);
    const halfY = size * aspect;
    y = Math.max(y, 0.16 + halfY);
    y = Math.min(y, 0.86 - halfY * 0.35);
  } else if (mode === 'pillars') {
    // Two columns at ±size*1.55 — keep a center corridor and free bottom.
    size = Math.min(size, 0.12);
    aspect = Math.min(aspect, 1.8);
    const halfY = size * aspect;
    y = Math.max(y, 0.16 + halfY * 0.55);
    y = Math.min(y, 0.84 - halfY * 0.25);
    // Keep pillars from hugging the side walls completely.
    x = clamp(x, 0.22, 0.78);
  }

  return {
    obstacleMode: mode,
    obstacleX: x,
    obstacleY: y,
    obstacleSize: size,
    obstacleAspect: aspect,
    obstacleAngle: angle,
    obstacleRoundness: roundness,
  };
}
