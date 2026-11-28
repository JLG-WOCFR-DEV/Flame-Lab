import { useLayoutEffect, useRef } from 'react';
import type { PresetId } from '../core/presets.ts';
import { adoptInitialPreview, type PreparationPreview as Preview } from './preparationPreview.ts';

export function PreparationPreview({ preset, sceneId, ready, failed }: { preset: PresetId; sceneId: string | null; ready: boolean; failed: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<Preview | null>(null);
  useLayoutEffect(() => {
    if (!host.current) return;
    const current = adoptInitialPreview(host.current, preset, sceneId);
    preview.current = current;
    return () => { current.dispose(); preview.current = null; };
    // This owns one DOM lifetime; recipe/playback changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    const current = preview.current;
    if (!current) return;
    if (ready) current.hide();
    else if (failed) current.freeze();
    else if (current.element.dataset.preset !== preset || current.element.dataset.sceneId !== (sceneId ?? '')
      || current.element.dataset.state === 'hidden' || current.element.dataset.state === 'fading'
      || current.element.dataset.state === 'error') current.show(preset, sceneId);
  }, [preset, sceneId, ready, failed]);
  return <div className="preparation-slot" ref={host} />;
}
