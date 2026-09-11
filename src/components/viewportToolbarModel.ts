/**
 * Pure helpers for the unified 2D/3D viewport toolbar.
 * No React, no GPU. The toolbar is a chrome controller; capture stays
 * user-triggered (no per-frame readback).
 */
import {
  planarBookmarkFromRoi,
  type CameraBookmarkId,
  type CameraBookmarksState,
} from '../workbench/cameraBookmarks';
import type { VolumeCameraPose } from '../volume/volumeCamera';
import {
  MAX_VOLUME_RAY_STEPS,
  MIN_VOLUME_RAY_STEPS,
} from '../volume/renderQualityLimits';

export const PLANAR_SHORTCUTS_CROP = [
  { keys: 'Molette', label: 'Crop UV' },
  { keys: 'Glisser', label: 'Pan' },
  { keys: '2× clic', label: 'Full' },
  { keys: '1 2 3', label: 'Vues A B C' },
] as const;

export const PLANAR_SHORTCUTS_DENSIFY = [
  { keys: 'Molette', label: 'Crop · MAC au focus' },
  { keys: 'Glisser', label: 'Pan' },
  { keys: '2× clic', label: 'Full' },
  { keys: '1 2 3', label: 'Vues A B C' },
] as const;

export type CaptureWizardStep = 'seed' | 'steps' | 'export';
export type CaptureExportKind = 'still' | 'flipbook';

export function planarShortcutRows(densifyEnabled: boolean) {
  return densifyEnabled ? PLANAR_SHORTCUTS_DENSIFY : PLANAR_SHORTCUTS_CROP;
}

export function nextCaptureWizardStep(step: CaptureWizardStep): CaptureWizardStep {
  if (step === 'seed') return 'steps';
  if (step === 'steps') return 'export';
  return 'export';
}

export function previousCaptureWizardStep(step: CaptureWizardStep): CaptureWizardStep | null {
  if (step === 'export') return 'steps';
  if (step === 'steps') return 'seed';
  return null;
}

/** Empty / non-finite seed input is ignored (no unguarded Number parse). */
export function parseCaptureSeed(raw: string, min = 0, max = 65_535): number | null {
  if (raw === '') return null;
  const next = Number(raw);
  if (!Number.isFinite(next)) return null;
  return Math.max(min, Math.min(max, Math.round(next)));
}

export function clampCaptureRaySteps(steps: number): number {
  return Math.max(MIN_VOLUME_RAY_STEPS, Math.min(MAX_VOLUME_RAY_STEPS, steps));
}

/** Empty / non-finite input is ignored. Bounds match `sanitizeDeterministicBakeOptions`. */
export function parseFlipbookFrameCount(raw: string): number | null {
  return parseCaptureSeed(raw, 1, 256);
}

export function parseFlipbookFps(raw: string): number | null {
  return parseCaptureSeed(raw, 1, 120);
}

export function storeVolumeBookmark(
  state: CameraBookmarksState,
  id: CameraBookmarkId,
  pose: VolumeCameraPose,
): CameraBookmarksState {
  return {
    ...state,
    volume: {
      ...state.volume,
      [id]: { kind: 'volume3d', ...pose },
    },
  };
}

export function storePlanarBookmark(
  state: CameraBookmarksState,
  id: CameraBookmarkId,
  roi: Parameters<typeof planarBookmarkFromRoi>[0],
): CameraBookmarksState {
  return {
    ...state,
    planar: {
      ...state.planar,
      [id]: planarBookmarkFromRoi(roi),
    },
  };
}

/** Digit 1/2/3 (and numpad) map to camera slots A/B/C. */
export function bookmarkIdFromCode(code: string): CameraBookmarkId | null {
  if (code === 'Digit1' || code === 'Numpad1') return 'a';
  if (code === 'Digit2' || code === 'Numpad2') return 'b';
  if (code === 'Digit3' || code === 'Numpad3') return 'c';
  return null;
}
