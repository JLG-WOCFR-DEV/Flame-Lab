/** Presentation geometry only; never changes the fluid domain or its UVs. */
import { floorStainPlateScale } from '../interactions/floorStainModel.ts';
import type { VolumeEngineCoreHost } from './engine/volumeEngineHost';
export function sanitizeStudioScale(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(1, Math.min(4, value)) : 1;
}
export function studioBackdropDimensions(size: {x:number;y:number;z:number}, value: unknown, packing: 'amount' | 'albedo' = 'amount') {
  const scale = sanitizeStudioScale(value), plate = floorStainPlateScale(packing, size);
  return { room: [Math.max(size.x * 1.45, 14) * scale, Math.max(size.y * 1.25, 10) * scale,
    Math.max(size.z * 1.35, 16) * scale] as const,
    // Low uses an albedo image in mesh UVs. Keep its historical scale rather
    // than stretching the stain; Fluide+ samples the existing world-space UVs.
    floor: [plate.width * (packing === 'amount' ? scale : 1), plate.depth * (packing === 'amount' ? scale : 1)] as const };
}
export function applyStudioBackdropScale(host: VolumeEngineCoreHost, value: unknown): void {
  if (!host.studioRoom && !host.floor) return;
  const dimensions = studioBackdropDimensions(host.volumeWorldSize, value, host.floorStain?.packing ?? 'amount');
  if (host.studioRoom) { host.studioRoom.scale.set(...dimensions.room); host.studioRoom.updateMatrixWorld(true); }
  if (host.floor) { host.floor.scale.set(dimensions.floor[0], dimensions.floor[1], 1); host.floor.updateMatrixWorld(true); }
}
