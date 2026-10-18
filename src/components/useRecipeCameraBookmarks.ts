import { useEffect, useState } from 'react';
import { loadCameraBookmarks, parseVolumeCameraBookmark, RECIPE_CAMERA_BOOKMARK_EVENT } from '../workbench/cameraBookmarks';

/** Recipes seed A through an explicit event; B/C and manually saved views
 * remain plain CPU data. No listener survives the toolbar's unmount. */
export function useRecipeCameraBookmarks() {
  const [bookmarks, setBookmarks] = useState(loadCameraBookmarks);
  useEffect(() => {
    const applyRecipe = (event: Event) => {
      const bookmark = parseVolumeCameraBookmark((event as CustomEvent).detail);
      if (bookmark) setBookmarks(current => ({ ...current, volume: { ...current.volume, a: bookmark } }));
    };
    window.addEventListener(RECIPE_CAMERA_BOOKMARK_EVENT, applyRecipe);
    return () => window.removeEventListener(RECIPE_CAMERA_BOOKMARK_EVENT, applyRecipe);
  }, [setBookmarks]);
  return [bookmarks, setBookmarks] as const;
}
