import type { VolumeCameraPose } from '../types';
import type { SceneLibraryEntry, SceneLibraryId } from './sceneLibrary';

export interface SceneLibraryView extends Omit<VolumeCameraPose, 'freeFly'> {
  label: string;
}

// Editorial views for the original guided recipes. They change only the camera;
// no time seeking, scene reload, source command or bookmark overwrite.
const DETAILS: Record<SceneLibraryId, SceneLibraryView> = {
  nappe: { label: 'Surface', position: [3.6, 3.5, 4.5], target: [0, 1, 0], fov: 42 },
  bois: { label: 'Bûches', position: [3.1, 2.65, 3.9], target: [0, 1.25, 0], fov: 38 },
  piece: { label: 'Mobilier', position: [0.8, 2.6, 5.4], target: [-0.1, 1.5, -0.45], fov: 38 },
};
const PLUMES: Record<SceneLibraryId, SceneLibraryView> = {
  nappe: { label: 'Panache', position: [6.5, 5.8, 9], target: [0, 3, 0], fov: 42 },
  bois: { label: 'Panache', position: [7.4, 6.2, 10.5], target: [0, 3.2, 0], fov: 42 },
  piece: { label: 'Panache', position: [7.4, 6.2, 10.5], target: [0, 3.2, -0.4], fov: 42 },
};

export function sceneLibraryViews(entry: SceneLibraryEntry): readonly SceneLibraryView[] {
  return [{ label: 'Ensemble', ...entry.camera }, DETAILS[entry.id], PLUMES[entry.id]];
}
