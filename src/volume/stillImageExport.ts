/**
 * CPU still compose for user-triggered HQ export.
 * Does not resize the live WebGPU canvas. Transparent PNG uses the flipbook
 * black-plate heuristic — not volume-pass or cut-cell alpha.
 */
import { PNG_ALPHA_METHOD, COVERAGE_PNG_ALPHA_METHOD, deriveStraightAlphaPixels, deriveCoveredStraightAlphaPixels, type PngAlphaMethod } from './deterministicBake.ts';
import { sanitizeViewportColor } from '../viewport/viewportAppearance.ts';

export const STILL_IMAGE_EXPORT_METHOD = 'still-image-compose-v1' as const;
export const STILL_IMAGE_MIN_EDGE = 64;
export const STILL_IMAGE_MAX_EDGE = 4096;

export const STILL_IMAGE_SIZE_PRESETS = [
  { id: 'canvas', label: 'Canvas actuel' },
  { id: '1920x1080', label: '1920 × 1080', width: 1920, height: 1080 },
  { id: '1280x720', label: '1280 × 720', width: 1280, height: 720 },
  { id: '1080x1080', label: '1080 × 1080', width: 1080, height: 1080 },
  { id: 'custom', label: 'Personnalisé' },
] as const;

export const STILL_IMAGE_BACKGROUND_CHOICES = [
  { id: 'viewport', label: 'Fond actuel' },
  { id: 'transparent', label: 'Transparent' },
  { id: 'night', label: 'Nuit', color: '#050508' },
  { id: 'light', label: 'Clair', color: '#d8d3c8' },
] as const;

export type StillImageFraming = 'canvas' | 'contain' | 'cover';
export type StillImageBackgroundMode = 'viewport' | 'transparent' | 'solid';
export type StillImageSizePresetId = (typeof STILL_IMAGE_SIZE_PRESETS)[number]['id'];
export type StillImageBackgroundChoiceId = (typeof STILL_IMAGE_BACKGROUND_CHOICES)[number]['id'];

export interface StillImageExportRequest {
  width?: number;
  height?: number;
  framing?: StillImageFraming;
  background?: StillImageBackgroundMode;
  backgroundColor?: string;
  alphaThreshold?: number;
  /** Export-only rollback, omitted from sanitized metadata. */
  legacyAlpha?: boolean;
}

export interface SanitizedStillImageExport {
  method: typeof STILL_IMAGE_EXPORT_METHOD;
  width: number;
  height: number;
  framing: StillImageFraming;
  background: StillImageBackgroundMode;
  backgroundColor: string;
  alphaMethod: PngAlphaMethod | null;
  alphaThreshold: number;
}

export interface StillImagePlacement {
  destX: number;
  destY: number;
  destWidth: number;
  destHeight: number;
  sourceX: number;
  sourceY: number;
  sourceWidth: number;
  sourceHeight: number;
}

export interface ComposedStillImage {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  framing: StillImageFraming;
  alphaMethod: PngAlphaMethod | null;
}

const FRAMINGS = new Set<StillImageFraming>(['canvas', 'contain', 'cover']);
const BACKGROUNDS = new Set<StillImageBackgroundMode>(['viewport', 'transparent', 'solid']);

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function parseStillImageDimension(raw: string): number | null {
  if (raw === '') return null;
  const next = Number(raw);
  if (!Number.isFinite(next)) return null;
  return Math.max(
    STILL_IMAGE_MIN_EDGE,
    Math.min(STILL_IMAGE_MAX_EDGE, Math.round(next)),
  );
}

export function clampStillImageEdge(value: unknown, fallback: number): number {
  return Math.max(
    STILL_IMAGE_MIN_EDGE,
    Math.min(STILL_IMAGE_MAX_EDGE, Math.round(finite(value, fallback))),
  );
}

export function sanitizeStillImageExport(
  requested: StillImageExportRequest = {},
): SanitizedStillImageExport {
  const framing = FRAMINGS.has(requested.framing as StillImageFraming)
    ? requested.framing as StillImageFraming
    : 'canvas';
  const background = BACKGROUNDS.has(requested.background as StillImageBackgroundMode)
    ? requested.background as StillImageBackgroundMode
    : 'viewport';
  return {
    method: STILL_IMAGE_EXPORT_METHOD,
    width: clampStillImageEdge(requested.width, 1920),
    height: clampStillImageEdge(requested.height, 1080),
    framing,
    background,
    backgroundColor: sanitizeViewportColor(requested.backgroundColor),
    alphaMethod: background === 'transparent' ? PNG_ALPHA_METHOD : null,
    alphaThreshold: Math.min(0.95, Math.max(0, finite(requested.alphaThreshold, 0.01))),
  };
}

export function resolveStillImageOutputSize(
  sourceWidth: number,
  sourceHeight: number,
  still: SanitizedStillImageExport,
): { width: number; height: number } {
  const sourceW = Math.max(1, Math.round(finite(sourceWidth, 1)));
  const sourceH = Math.max(1, Math.round(finite(sourceHeight, 1)));
  if (still.framing === 'canvas') {
    return {
      width: Math.min(STILL_IMAGE_MAX_EDGE, sourceW),
      height: Math.min(STILL_IMAGE_MAX_EDGE, sourceH),
    };
  }
  return { width: still.width, height: still.height };
}

export function stillImagePlateColor(
  still: SanitizedStillImageExport,
  viewportColor: string,
): string {
  if (still.background === 'transparent') return '#000000';
  if (still.background === 'solid') return still.backgroundColor;
  return sanitizeViewportColor(viewportColor);
}

export function stillImagePlacement(
  sourceWidth: number,
  sourceHeight: number,
  destWidth: number,
  destHeight: number,
  framing: StillImageFraming,
): StillImagePlacement {
  const sourceW = Math.max(1, sourceWidth);
  const sourceH = Math.max(1, sourceHeight);
  const destW = Math.max(1, destWidth);
  const destH = Math.max(1, destHeight);
  if (framing === 'canvas' || framing === 'cover') {
    const scale = framing === 'canvas'
      ? 1
      : Math.max(destW / sourceW, destH / sourceH);
    const visibleW = destW / scale;
    const visibleH = destH / scale;
    return {
      destX: 0,
      destY: 0,
      destWidth: destW,
      destHeight: destH,
      sourceX: Math.max(0, (sourceW - visibleW) / 2),
      sourceY: Math.max(0, (sourceH - visibleH) / 2),
      sourceWidth: Math.min(sourceW, visibleW),
      sourceHeight: Math.min(sourceH, visibleH),
    };
  }
  const scale = Math.min(destW / sourceW, destH / sourceH);
  const destWidthFitted = Math.max(1, Math.round(sourceW * scale));
  const destHeightFitted = Math.max(1, Math.round(sourceH * scale));
  return {
    destX: Math.floor((destW - destWidthFitted) / 2),
    destY: Math.floor((destH - destHeightFitted) / 2),
    destWidth: destWidthFitted,
    destHeight: destHeightFitted,
    sourceX: 0,
    sourceY: 0,
    sourceWidth: sourceW,
    sourceHeight: sourceH,
  };
}

function hexToRgb(color: string): readonly [number, number, number] {
  const safe = sanitizeViewportColor(color);
  return [
    Number.parseInt(safe.slice(1, 3), 16),
    Number.parseInt(safe.slice(3, 5), 16),
    Number.parseInt(safe.slice(5, 7), 16),
  ];
}

function sampleNearest(
  source: Uint8ClampedArray,
  sourceWidth: number,
  sourceHeight: number,
  sx: number,
  sy: number,
): readonly [number, number, number, number] {
  const x = Math.max(0, Math.min(sourceWidth - 1, Math.floor(sx)));
  const y = Math.max(0, Math.min(sourceHeight - 1, Math.floor(sy)));
  const offset = (y * sourceWidth + x) * 4;
  return [
    source[offset],
    source[offset + 1],
    source[offset + 2],
    source[offset + 3],
  ];
}

export function composeStillImage(input: {
  source: Uint8ClampedArray;
  coverage?: Uint8Array;
  sourceWidth: number;
  sourceHeight: number;
  still: SanitizedStillImageExport;
}): ComposedStillImage {
  const sourceWidth = Math.max(1, Math.round(input.sourceWidth));
  const sourceHeight = Math.max(1, Math.round(input.sourceHeight));
  const expected = sourceWidth * sourceHeight * 4;
  if (input.source.length < expected) {
    throw new Error('Pixels source incomplets pour la composition du still.');
  }
  if(input.still.alphaMethod===COVERAGE_PNG_ALPHA_METHOD&&!input.coverage)throw new Error('Couverture alpha absente.');
  const covered=input.still.background==='transparent'&&input.coverage;
  const source = covered
    ? deriveCoveredStraightAlphaPixels(input.source,input.coverage!,input.still.alphaThreshold)
    : input.still.alphaMethod
    ? deriveStraightAlphaPixels(input.source, input.still.alphaThreshold)
    : input.source;
  const outputSize = resolveStillImageOutputSize(sourceWidth, sourceHeight, input.still);
  const placement = stillImagePlacement(
    sourceWidth,
    sourceHeight,
    outputSize.width,
    outputSize.height,
    input.still.framing,
  );
  const pixels = new Uint8ClampedArray(outputSize.width * outputSize.height * 4);
  if (input.still.background !== 'transparent') {
    const [red, green, blue] = hexToRgb(input.still.backgroundColor);
    for (let offset = 0; offset < pixels.length; offset += 4) {
      pixels[offset] = red;
      pixels[offset + 1] = green;
      pixels[offset + 2] = blue;
      pixels[offset + 3] = 255;
    }
  }
  for (let y = 0; y < placement.destHeight; y += 1) {
    const destY = placement.destY + y;
    if (destY < 0 || destY >= outputSize.height) continue;
    const sourceY = placement.sourceY + ((y + 0.5) * placement.sourceHeight) / placement.destHeight;
    for (let x = 0; x < placement.destWidth; x += 1) {
      const destX = placement.destX + x;
      if (destX < 0 || destX >= outputSize.width) continue;
      const sourceX = placement.sourceX + ((x + 0.5) * placement.sourceWidth) / placement.destWidth;
      const [red, green, blue, alpha] = sampleNearest(
        source,
        sourceWidth,
        sourceHeight,
        sourceX,
        sourceY,
      );
      const offset = (destY * outputSize.width + destX) * 4;
      pixels[offset] = red;
      pixels[offset + 1] = green;
      pixels[offset + 2] = blue;
      pixels[offset + 3] = alpha;
    }
  }
  return {
    width: outputSize.width,
    height: outputSize.height,
    pixels,
    framing: input.still.framing,
    alphaMethod: covered ? COVERAGE_PNG_ALPHA_METHOD : input.still.alphaMethod,
  };
}

export function stillImageFileSuffix(still: SanitizedStillImageExport, output: {
  width: number;
  height: number;
}): string {
  const background = still.background === 'transparent' ? 'alpha' : still.background;
  return `${output.width}x${output.height}-${still.framing}-${background}`;
}
