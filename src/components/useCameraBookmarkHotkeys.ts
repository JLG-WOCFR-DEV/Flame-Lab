import { useEffect } from 'react';
import { isCameraTypingTarget } from '../volume/volumeCamera';
import type { CameraBookmarkId } from '../workbench/cameraBookmarks';
import { bookmarkIdFromCode } from './viewportToolbarModel';

/**
 * 1/2/3 apply a filled slot; empty slot or Shift stores. Skips typing targets.
 */
export function useCameraBookmarkHotkeys({
  hasSlot,
  onApply,
  onStore,
}: {
  hasSlot: (id: CameraBookmarkId) => boolean;
  onApply: (id: CameraBookmarkId) => void;
  onStore: (id: CameraBookmarkId) => void;
}): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.repeat) return;
      if (isCameraTypingTarget(event.target)) return;
      const id = bookmarkIdFromCode(event.code);
      if (!id) return;
      event.preventDefault();
      if (event.shiftKey || !hasSlot(id)) onStore(id);
      else onApply(id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasSlot, onApply, onStore]);
}
