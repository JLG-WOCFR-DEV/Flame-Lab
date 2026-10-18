import { Vector3, type Camera } from 'three/webgpu';
import type { VolumeInteractionHit, VolumeInteractionTool } from './interactionStroke.ts';

export const INTERACTION_PREVIEW_SEGMENTS = 32;
export interface InteractionPreviewViewport { left: number; top: number; width: number; height: number }
export interface InteractionPreviewProjection {
  center: readonly [number, number];
  outline: readonly (readonly [number, number])[];
}

/** CPU-only tangent-plane footprint. This is a tool radius, not a flame front. */
export function projectInteractionFootprint(
  camera: Camera, hit: VolumeInteractionHit, radius: number, viewport: InteractionPreviewViewport,
): InteractionPreviewProjection | null {
  if (![...hit.point, ...hit.normal, radius, viewport.left, viewport.top, viewport.width, viewport.height].every(Number.isFinite)
    || radius <= 0 || viewport.width <= 0 || viewport.height <= 0) return null;
  const center = new Vector3(...hit.point);
  const normal = new Vector3(...(hit.projectionNormal??(hit.surface === 'volume' ? hit.direction : hit.normal)));
  if (normal.lengthSq() < 1e-10) return null;
  normal.normalize();
  const tangent = new Vector3(Math.abs(normal.y) < 0.9 ? 0 : 1, Math.abs(normal.y) < 0.9 ? 1 : 0, 0)
    .cross(normal).normalize();
  const bitangent = new Vector3().crossVectors(normal, tangent);
  const vertex = new Vector3();
  const project = (): readonly [number, number] | null => {
    vertex.applyMatrix4(camera.matrixWorldInverse);
    if (vertex.z >= -1e-5) return null;
    vertex.applyMatrix4(camera.projectionMatrix);
    if (![vertex.x, vertex.y, vertex.z].every(Number.isFinite) || vertex.z < -1 || vertex.z > 1) return null;
    return [viewport.left + (vertex.x + 1) * viewport.width / 2, viewport.top + (1 - vertex.y) * viewport.height / 2];
  };
  vertex.copy(center);
  const projectedCenter = project();
  if (!projectedCenter) return null;
  const outline: (readonly [number, number])[] = [];
  for (let index = 0; index < INTERACTION_PREVIEW_SEGMENTS; index += 1) {
    const angle = index * Math.PI * 2 / INTERACTION_PREVIEW_SEGMENTS;
    vertex.copy(center).addScaledVector(tangent, Math.cos(angle) * radius).addScaledVector(bitangent, Math.sin(angle) * radius);
    const point = project();
    if (!point) return null; // Do not draw a misleading ring across the near plane.
    outline.push(point);
  }
  return { center: projectedCenter, outline };
}

export function interactionTargetCaption(hit: VolumeInteractionHit, tool: VolumeInteractionTool): string {
  const label = hit.targetLabel?.trim().replaceAll('_', ' ') || (hit.surface === 'floor' ? 'Sol' : 'Volume');
  if(tool==='breath')return `Souffle visuel · profondeur de ${label}`;
  if (hit.emitterId && tool === 'ignition') return `Source VFX entière · ${label}`;
  if (hit.emitterId && tool === 'water') return `Source entière et eau locale · ${label}`;
  if (hit.surface === 'emitter' && !hit.emitterId) return `Décor · geste local · ${label}`;
  return `${label} · geste local`;
}
