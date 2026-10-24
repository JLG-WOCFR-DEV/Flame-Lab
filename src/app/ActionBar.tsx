import { useEffect, useRef, useState, type RefObject } from 'react';
import type { FlameCore } from '../core/FlameCore.ts';
import type { SceneDocument } from '../core/persistence/sceneDocument.ts';
import { scenePersistence } from '../core/persistence/client.ts';
import { Icon } from './Icon.tsx';
import { useDesktopCommands } from './useDesktopCommands.ts';

export function ActionBar({ ready, canvasRef, coreRef, snapshotDocument, onReset, notice, paused, onTogglePause }: {
  ready: boolean; canvasRef: RefObject<HTMLCanvasElement | null>; coreRef: RefObject<FlameCore | null>;
  snapshotDocument: () => SceneDocument; onReset: () => Promise<void>; notice: string;
  paused: boolean; onTogglePause: () => void;
}) {
  const [message, setMessage] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [capturing, setCapturing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const shareTrigger = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  const photoRequest = useRef<AbortController | null>(null);
  const shareRequest = useRef<AbortController | null>(null);
  // Latest readiness, read after the photo chunk import (the prop in a closure is stale).
  const readyNow = useRef(ready);
  readyNow.current = ready;
  const downloads = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    alive.current = true;
    const pending = downloads.current;
    return () => {
      alive.current = false;
      photoRequest.current?.abort();
      photoRequest.current = null;
      shareRequest.current?.abort();
      shareRequest.current = null;
      for (const [url, timer] of pending) { clearTimeout(timer); URL.revokeObjectURL(url); }
      pending.clear();
    };
  }, []);
  useEffect(() => { if (shareUrl) { field.current?.focus(); field.current?.select(); } }, [shareUrl]);

  const share = async () => {
    // One native write at a time: it cannot be cancelled after dispatch.
    if (shareRequest.current) return;
    const controller = new AbortController();
    shareRequest.current = controller;
    try {
      // share() starts writeText synchronously, before its first await/import.
      const result = await scenePersistence.share(snapshotDocument(), { signal: controller.signal });
      if (alive.current && !controller.signal.aborted) {
        if (result.copied) {
          setShareUrl('');
          setMessage(window.location.protocol === 'flame-lab:'
            ? 'Lien Flame Lab copié (s’ouvre avec l’app Flame Lab).'
            : 'Lien de scène copié.');
        } else { setShareUrl(result.url); setMessage(result.message); }
      }
    } catch (error) {
      if (alive.current && !controller.signal.aborted) setMessage(error instanceof Error ? error.message : 'Création du lien de scène impossible.');
    } finally {
      if (shareRequest.current === controller) shareRequest.current = null;
    }
  };
  const photo = async () => {
    const canvas = canvasRef.current;
    const core = coreRef.current;
    if (!canvas || !core || !ready || photoRequest.current) return;
    const preset = snapshotDocument().preset;
    const controller = new AbortController();
    photoRequest.current = controller;
    const current = () => alive.current && readyNow.current && canvasRef.current === canvas
      && coreRef.current === core && snapshotDocument().preset === preset;
    const changed = 'Photo annulée : la scène a changé pendant sa préparation.';
    setCapturing(true);
    try {
      const { captureStill } = await import('./sceneActions.ts');
      controller.signal.throwIfAborted();
      // A recipe, quality or scene change may have started while the chunk loaded.
      if (!current()) {
        setMessage(changed);
        return;
      }
      const blob = await captureStill({ canvas, renderFrame: () => {
        // Recheck after the Effect chunk import, immediately before the draw.
        controller.signal.throwIfAborted();
        if (!current()) throw new Error(changed);
        core.renderFrame();
      } }, { signal: controller.signal });
      controller.signal.throwIfAborted();
      if (!current()) { setMessage(changed); return; }
      const url = URL.createObjectURL(blob);
      let link: HTMLAnchorElement | undefined;
      try {
        link = document.createElement('a');
        link.href = url;
        link.download = `flame-lab-${preset}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
        document.body.append(link);
        link.click();
      } catch (error) { URL.revokeObjectURL(url); throw error; }
      finally { link?.remove(); }
      downloads.current.set(url, setTimeout(() => { URL.revokeObjectURL(url); downloads.current.delete(url); }, 10_000));
      setMessage('Photo PNG téléchargée.');
    } catch (error) {
      if (alive.current && !controller.signal.aborted) setMessage(!current() ? changed
        : error instanceof Error ? error.message : 'Photo impossible. Réessayez.');
    } finally {
      if (photoRequest.current === controller) {
        photoRequest.current = null;
        if (alive.current) setCapturing(false);
      }
    }
  };
  // Electron studio menu: same actions as the bar, plus pause and field reset.
  useDesktopCommands({
    capture: () => { void photo(); },
    'new-scene': () => { if (ready && !capturing) { setShareUrl(''); setMessage(''); void onReset(); } },
    'reset-runtime': () => { if (ready) coreRef.current?.resetSimulation(); },
    'toggle-pause': () => {
      if (!ready) return;
      onTogglePause();
      setMessage('');
    },
  });
  // The running/paused state is only true once the core is ready; before that,
  // or after a startup failure, the preparation status or error speaks alone.
  const runState = ready ? (paused ? 'Simulation en pause.' : 'Simulation en cours.') : '';
  const statusMessage = [notice, runState, message].filter(Boolean).join(' ');
  return <aside className="scene-actions" aria-label="Actions de la scène">
    <div className="action-bar surface" role="group" aria-label="Partager et sauvegarder">
      <button type="button" disabled={!ready} aria-label={paused ? 'Reprendre l’animation' : 'Mettre en pause'} aria-pressed={paused} aria-keyshortcuts="P" onClick={onTogglePause}>{paused ? 'Reprendre' : 'Pause'}</button>
      <button ref={shareTrigger} type="button" disabled={!ready} onClick={() => { void share(); }}><Icon name="share" size={16} />Partager</button>
      <button type="button" disabled={!ready || capturing} aria-busy={capturing} onClick={() => { void photo(); }}><Icon name="photo" size={16} />{capturing ? 'Photo…' : 'Photo'}</button>
      <button type="button" disabled={!ready || capturing} onClick={() => { setShareUrl(''); setMessage(''); void onReset(); }}><Icon name="reset" size={16} />Réinitialiser</button>
    </div>
    <p className="action-notice" role="status" aria-live="polite" aria-atomic="true">{statusMessage}</p>
    {shareUrl && <div className="share-fallback surface" onKeyDown={(event) => {
      if (event.key === 'Escape') { event.preventDefault(); setShareUrl(''); shareTrigger.current?.focus(); }
    }}>
      <label htmlFor="scene-share-url">Lien de cette scène</label>
      <input ref={field} id="scene-share-url" type="text" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} />
      <button type="button" onClick={() => { setShareUrl(''); shareTrigger.current?.focus(); }}>Fermer le lien</button>
    </div>}
  </aside>;
}
