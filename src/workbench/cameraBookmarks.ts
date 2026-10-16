/**
 * Camera / placement bookmarks A/B/C. Numbers only — no GPU, no Three, no scene.
 */

import { clampPlanarRoi, type PlanarRoi } from '../simulation/planarViewRoi.ts';

export const CAMERA_BOOKMARKS_STORAGE_KEY = 'flame-lab-camera-bookmarks-v1';
export const RECIPE_CAMERA_BOOKMARK_EVENT = 'flame-lab-recipe-camera-a';
export const CAMERA_BOOKMARK_IDS = ['a', 'b', 'c'] as const;
export type CameraBookmarkId = (typeof CAMERA_BOOKMARK_IDS)[number];

export interface VolumeCameraBookmark {
  kind: 'volume3d';
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  fov: number;
  freeFly: boolean;
}

export interface PlanarCameraBookmark {
  kind: 'planar2d';
  centerU: number;
  centerV: number;
  scale: number;
}

export type CameraBookmark = VolumeCameraBookmark | PlanarCameraBookmark;

export interface CameraBookmarksState {
  volume: Record<CameraBookmarkId, VolumeCameraBookmark | null>;
  planar: Record<CameraBookmarkId, PlanarCameraBookmark | null>;
}

const EMPTY_TRIPLE = { a: null, b: null, c: null } as const;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function parseVec3(value: unknown): readonly [number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const x = finite(value[0], Number.NaN);
  const y = finite(value[1], Number.NaN);
  const z = finite(value[2], Number.NaN);
  if (![x, y, z].every(Number.isFinite)) return null;
  return [x, y, z];
}

export function parseVolumeCameraBookmark(raw: unknown): VolumeCameraBookmark | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<VolumeCameraBookmark>;
  if (value.kind !== 'volume3d') return null;
  const position = parseVec3(value.position);
  const target = parseVec3(value.target);
  if (!position || !target) return null;
  return {
    kind: 'volume3d',
    position,
    target,
    fov: Math.max(12, Math.min(90, finite(value.fov, 48))),
    freeFly: value.freeFly === true,
  };
}

export function parsePlanarCameraBookmark(raw: unknown): PlanarCameraBookmark | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<PlanarCameraBookmark>;
  if (value.kind !== 'planar2d') return null;
  const roi = clampPlanarRoi({
    centerU: finite(value.centerU, 0.5),
    centerV: finite(value.centerV, 0.5),
    scale: finite(value.scale, 1),
  });
  return { kind: 'planar2d', ...roi };
}

export function planarBookmarkFromRoi(roi: PlanarRoi): PlanarCameraBookmark {
  const clamped = clampPlanarRoi(roi);
  return { kind: 'planar2d', ...clamped };
}

function emptyState(): CameraBookmarksState {
  return {
    volume: { ...EMPTY_TRIPLE },
    planar: { ...EMPTY_TRIPLE },
  };
}

export function loadCameraBookmarks(): CameraBookmarksState {
  if (typeof window === 'undefined') return emptyState();
  try {
    const raw = window.localStorage.getItem(CAMERA_BOOKMARKS_STORAGE_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as Partial<CameraBookmarksState>;
    const next = emptyState();
    for (const id of CAMERA_BOOKMARK_IDS) {
      next.volume[id] = parseVolumeCameraBookmark(parsed.volume?.[id]);
      next.planar[id] = parsePlanarCameraBookmark(parsed.planar?.[id]);
    }
    return next;
  } catch {
    return emptyState();
  }
}

export function saveCameraBookmarks(state: CameraBookmarksState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CAMERA_BOOKMARKS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Quota / private mode — bookmarks stay in memory.
  }
}

/** Selecting a recipe seeds its authored A view; B/C remain user-owned. */
export function seedRecipeCameraBookmarkA(pose: Omit<VolumeCameraBookmark, 'kind' | 'freeFly'>): void {
  const bookmark = parseVolumeCameraBookmark({ ...pose, kind: 'volume3d', freeFly: false });
  if (!bookmark || typeof window === 'undefined') return;
  const current = loadCameraBookmarks();
  saveCameraBookmarks({ ...current, volume: { ...current.volume, a: bookmark } });
  window.dispatchEvent(new CustomEvent(RECIPE_CAMERA_BOOKMARK_EVENT, { detail: bookmark }));
}
