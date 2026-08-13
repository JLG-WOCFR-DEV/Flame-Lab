import type { VolumeControls } from '../types';

export type VolumeControlChange = <Key extends keyof VolumeControls>(
  key: Key,
  value: VolumeControls[Key],
) => void;

export function applyVolumeControlGroup(
  onChange: VolumeControlChange,
  group: Partial<VolumeControls>,
): void {
  for (const [key, value] of Object.entries(group) as Array<
    [keyof VolumeControls, VolumeControls[keyof VolumeControls]]
  >) {
    onChange(key, value);
  }
}

export function formatVolumeArea(area: number): string {
  if (!Number.isFinite(area) || area <= 0) return '0';
  if (area < 0.01) return area.toExponential(2);
  return area.toFixed(area < 10 ? 3 : 2);
}

export function formatVolumeBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 octet';
  if (bytes < 1024) return `${Math.round(bytes)} octets`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Kio`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mio`;
}
