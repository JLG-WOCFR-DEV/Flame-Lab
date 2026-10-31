export type ViewportBackgroundPattern = 'none' | 'grid' | 'dots' | 'checker';

export interface ViewportAppearance {
  color: string;
  pattern: ViewportBackgroundPattern;
}

export const DEFAULT_VIEWPORT_APPEARANCE: ViewportAppearance = {
  // Lighter than the former #050508 so dark soot remains legible by default.
  color: '#151d25',
  pattern: 'none',
};

export const VIEWPORT_BACKGROUND_PRESETS = [
  { id: 'night', label: 'Nuit', color: '#050508' },
  { id: 'studio', label: 'Studio', color: '#151d25' },
  { id: 'slate', label: 'Ardoise', color: '#2a3640' },
  { id: 'warm', label: 'Terre', color: '#443a32' },
  { id: 'light', label: 'Clair', color: '#d8d3c8' },
] as const;

export const VIEWPORT_BACKGROUND_PATTERNS = [
  { id: 'none', label: 'Aucun' },
  { id: 'grid', label: 'Grille' },
  { id: 'dots', label: 'Points' },
  { id: 'checker', label: 'Damier' },
] as const satisfies readonly { id: ViewportBackgroundPattern; label: string }[];

const STORAGE_KEY = 'flame-lab-viewport-appearance-v1';
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const PATTERNS = new Set<ViewportBackgroundPattern>(
  VIEWPORT_BACKGROUND_PATTERNS.map((item) => item.id),
);

export function sanitizeViewportColor(value: unknown): string {
  return typeof value === 'string' && HEX_COLOR.test(value)
    ? value.toLowerCase()
    : DEFAULT_VIEWPORT_APPEARANCE.color;
}

export function sanitizeViewportAppearance(value: unknown): ViewportAppearance {
  const source = typeof value === 'object' && value !== null
    ? value as Partial<ViewportAppearance>
    : {};
  return {
    color: sanitizeViewportColor(source.color),
    pattern: PATTERNS.has(source.pattern as ViewportBackgroundPattern)
      ? source.pattern as ViewportBackgroundPattern
      : DEFAULT_VIEWPORT_APPEARANCE.pattern,
  };
}

export function loadViewportAppearance(): ViewportAppearance {
  if (typeof window === 'undefined') return { ...DEFAULT_VIEWPORT_APPEARANCE };
  try {
    return sanitizeViewportAppearance(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return { ...DEFAULT_VIEWPORT_APPEARANCE };
  }
}

export function saveViewportAppearance(appearance: ViewportAppearance): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeViewportAppearance(appearance)));
  } catch {
    // A visual preference must never block the WebGPU runtime when storage is unavailable.
  }
}

export function viewportColorToLinearRgb(color: string): readonly [number, number, number] {
  const safe = sanitizeViewportColor(color);
  const toLinear = (offset: number): number => {
    const srgb = Number.parseInt(safe.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return [toLinear(1), toLinear(3), toLinear(5)];
}

export function viewportPatternInk(color: string): string {
  const safe = sanitizeViewportColor(color);
  const channels = [1, 3, 5].map((offset) => Number.parseInt(safe.slice(offset, offset + 2), 16) / 255);
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance > 0.52 ? 'rgba(8, 10, 13, 0.48)' : 'rgba(244, 244, 245, 0.42)';
}
