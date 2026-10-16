import type { PerspectiveCamera } from 'three/webgpu';
import type { InteractionStrokeV1 } from '../interactions/interactionStroke';
import type { FlamethrowerGesture } from '../interactions/flamethrowerGesture.ts';
import { flamethrowerStrength } from '../interactions/flamethrowerGesture.ts';
import { prefersReducedMotion } from './prefersReducedMotion.ts';

interface ShakeHost {
  camera: PerspectiveCamera;
  canvas: { clientWidth: number; clientHeight: number };
  simulationTime: number;
  interactionSustainStroke: InteractionStrokeV1 | null;
  flamethrowerGesture: FlamethrowerGesture | null;
  renderPipeline: { render(): void };
}
/** Gameplay projection only. Camera pose and any prior view offset survive exceptions. */
export function renderWithFlamethrowerShake(host: ShakeHost, reducedMotion = prefersReducedMotion): void {
  const stroke = host.interactionSustainStroke, gesture = host.flamethrowerGesture;
  if (!stroke?.cameraShake || !gesture || reducedMotion()) return host.renderPipeline.render();
  const gain = flamethrowerStrength(gesture, host.simulationTime);
  const { clientWidth: width, clientHeight: height } = host.canvas;
  if (!(gain > 0 && width > 0 && height > 0)) return host.renderPipeline.render();
  const radius = (2 + 2 * gain) * gain;
  const phase = host.simulationTime * Math.PI * 2 * 11.3 + (stroke.seed & 0xffff) * .01
    + .3 * Math.sin(host.simulationTime * Math.PI * 2 * 3.7);
  const camera = host.camera, view = camera.view ? { ...camera.view } : null, aspect = camera.aspect;
  try {
    camera.setViewOffset(width, height, Math.cos(phase) * radius, Math.sin(phase) * radius, width, height);
    host.renderPipeline.render();
  } finally {
    camera.view = view; camera.aspect = aspect; camera.updateProjectionMatrix();
  }
}
