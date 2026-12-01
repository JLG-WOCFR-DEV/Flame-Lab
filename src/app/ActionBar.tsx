import { useEffect, useRef, useState, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { SceneDocument } from '../core/persistence/sceneDocument.ts';
import { createShareUrl } from '../core/persistence/share.ts';
import { Icon } from './Icon.tsx';
import { SheetDialog } from './SheetDialog.tsx';
import { useDesktopCommands } from './useDesktopCommands.ts';

import { useClipRecording } from './useClipRecording.ts';
import type { HistoryView } from './sceneHistory.ts';

type SpectacleAction = { active: boolean; toggle: () => void };

export function ActionBar({ ready, canvasRef, coreRef, snapshotDocument, onReset, notice, canRecoverDraft, onRecoverDraft, paused, onTogglePause, history, onUndo, onRedo, spectacle }: {
  ready: boolean; canvasRef: RefObject<HTMLCanvasElement | null>; coreRef: RefObject<FlameEngine | null>;
  snapshotDocument: () => SceneDocument; onReset: () => Promise<void>; notice: string;
  canRecoverDraft: boolean; onRecoverDraft: () => void;
  paused: boolean; onTogglePause: () => void;
  history: HistoryView; onUndo: () => void; onRedo: () => void;
  spectacle?: SpectacleAction;
}) {
  const [message, setMessage] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const shareTrigger = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  // Latest readiness, read after the photo chunk import (the prop in a closure is stale).
  const readyNow = useRef(ready);
  readyNow.current = ready;
  const downloads = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    alive.current = true;
    const pending = downloads.current;
    return () => {
      alive.current = false;
      for (const [url, timer] of pending) { clearTimeout(timer); URL.revokeObjectURL(url); }
      pending.clear();
    };
  }, []);
  useEffect(() => { if (shareUrl) { field.current?.focus(); field.current?.select(); } }, [shareUrl]);

  const share = async () => {
    // The decoder already makes this tiny module critical. Keep clipboard
    // access in the original user gesture, without waiting for another chunk.
    const url = createShareUrl(snapshotDocument());
    try {
      await navigator.clipboard.writeText(url);
      if (alive.current) {
        setShareUrl('');
        setMessage(window.location.protocol === 'flame-lab:'
          ? 'Lien Flame Lab copié (s’ouvre avec l’app Flame Lab).'
          : 'Lien de scène copié.');
      }
    } catch {
      if (alive.current) { setShareUrl(url); setMessage('Copie automatique indisponible. Sélectionnez et copiez le lien.'); }
    }
  };
  const download = (blob: Blob, name: string, extension = 'png') => {
    if (!alive.current) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`;
    document.body.append(link);
    link.click();
    link.remove();
    downloads.current.set(url, setTimeout(() => { URL.revokeObjectURL(url); downloads.current.delete(url); }, 10_000));
  };
  const clip = useClipRecording(ready, setMessage);
  const clipBusy = clip.busy;
  const canCapture = ready && !capturing && !sheetOpen;
  const canExport = canCapture && !clipBusy;
  const toggleClip = () => {
    const canvas = canvasRef.current;
    if (!canvas || !canCapture) return;
    const preset = snapshotDocument().preset;
    clip.toggle(canvas, (blob) => download(blob, `flame-lab-${preset}`, 'webm'));
  };
  const openSheet = () => {
    if (coreRef.current?.exportFrames) { setMessage(''); setSheetOpen(true); }
    else setMessage('La planche n’est pas disponible avec ce moteur.');
  };
  const photo = async () => {
    const canvas = canvasRef.current;
    const core = coreRef.current;
    if (!canvas || !core || !canExport) return;
    const preset = snapshotDocument().preset;
    setCapturing(true);
    try {
      const { captureStudioPhoto } = await import('./sceneActions.ts');
      if (!alive.current) return;
      // A recipe, quality or scene change may have started while the chunk loaded.
      if (!readyNow.current || coreRef.current !== core || snapshotDocument().preset !== preset) {
        setMessage('Photo annulée : la scène a changé pendant sa préparation.');
        return;
      }
      const blob = await captureStudioPhoto(canvas, core);
      if (!alive.current) return;
      download(blob, `flame-lab-${preset}`);
      setMessage('Photo PNG téléchargée.');
    } catch (error) {
      if (alive.current) setMessage(error instanceof Error ? error.message : 'Photo impossible. Réessayez.');
    } finally { if (alive.current) setCapturing(false); }
  };
  // Electron studio menu: same actions as the bar, plus pause and field reset.
  useDesktopCommands({
    capture: () => { void photo(); },
    'new-scene': () => { if (canExport) { setShareUrl(''); setMessage(''); void onReset(); } },
    'reset-runtime': () => { if (ready && !sheetOpen) coreRef.current?.resetSimulation(); },
    'toggle-pause': () => {
      if (!ready) return;
      onTogglePause();
      setMessage('');
    },
  });
  // The running/paused state is only true once the core is ready; before that,
  // or after a startup failure, the preparation status or error speaks alone.
  const runState = ready ? (paused ? 'Simulation en pause.' : 'Simulation en cours.') : '';
  const statusMessage = [notice, runState, clipBusy && ready ? 'Enregistrement du clip WebM en cours.' : '', message].filter(Boolean).join(' ');
  return <aside className="scene-actions" aria-label="Actions de la scène">
    <div className="action-bar surface" data-spectacle={Boolean(spectacle)} role="group" aria-label="Lecture et actions de scène">
      <button type="button" disabled={!ready} className="playback-toggle" aria-label={paused ? 'Reprendre l’animation' : 'Mettre en pause'} aria-pressed={paused} aria-keyshortcuts="P" onClick={onTogglePause}><span aria-hidden="true">{paused ? '▶' : 'Ⅱ'}</span>{paused ? 'Lecture' : 'Pause'}</button>
      <SpectacleButton spectacle={spectacle} enabled={canCapture} />
      <HistoryButton kind="undo" ready={ready} enabled={history.canUndo} label={history.undoLabel} onClick={onUndo} />
      <HistoryButton kind="redo" ready={ready} enabled={history.canRedo} label={history.redoLabel} onClick={onRedo} />
      <button type="button" disabled={!canExport} onClick={() => { setShareUrl(''); setMessage(''); void onReset(); }}><Icon name="reset" size={16} />Réinitialiser</button>
      <details className="export-menu"><summary>Exporter</summary><div className="export-items surface">
      <button ref={shareTrigger} type="button" disabled={!ready} onClick={() => { void share(); }}><Icon name="share" size={16} />Partager</button>
      <button type="button" disabled={!canExport} aria-busy={capturing} onClick={() => { void photo(); }}><Icon name="photo" size={16} />{capturing ? 'Photo…' : 'Photo'}</button>
      <ClipButton clip={clip} disabled={!canCapture} onClick={toggleClip} />
      <button type="button" disabled={!canExport || !coreRef.current?.exportFrames} aria-haspopup="dialog" aria-expanded={sheetOpen} onClick={openSheet}><SheetIcon />Planche</button>
      </div></details>

    </div>
    <p ref={status} className="action-notice" role="status" aria-live="polite" aria-atomic="true" tabIndex={-1}>{statusMessage}</p>
    {canRecoverDraft && <button type="button" className="recover-draft surface" disabled={!ready} onClick={() => {
      status.current?.focus({ preventScroll: true });
      onRecoverDraft();
    }}>Réappliquer le brouillon</button>}
    {shareUrl && <div className="share-fallback surface" onKeyDown={(event) => {
      if (event.key === 'Escape') { event.preventDefault(); setShareUrl(''); shareTrigger.current?.focus(); }
    }}>
      <label htmlFor="scene-share-url">Lien de cette scène</label>
      <input ref={field} id="scene-share-url" type="text" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} />
      <button type="button" onClick={() => { setShareUrl(''); shareTrigger.current?.focus(); }}>Fermer le lien</button>
    </div>}
    <SheetDialog open={sheetOpen} coreRef={coreRef} preset={() => snapshotDocument().preset} firstPerson={Boolean(coreRef.current?.firstPerson)} onClose={() => setSheetOpen(false)}
      onMessage={(text) => { if (alive.current) setMessage(text); }} onDownload={download} />
  </aside>;
}

function SpectacleButton({ spectacle, enabled }: { spectacle?: SpectacleAction; enabled: boolean }) {
  if (!spectacle) return null;
  return <button type="button" disabled={!enabled} data-spectacle-toggle
    aria-pressed={spectacle.active} title={spectacle.active ? 'Arrêter le spectacle (Échap)' : 'Jouer le spectacle'}
    onClick={spectacle.toggle}>Spectacle</button>;
}

function ClipButton({ clip, disabled, onClick }: { clip: ReturnType<typeof useClipRecording>; disabled: boolean; onClick: () => void }) {
  return <button type="button" className="clip-button" disabled={disabled || !clip.available || clip.stopping}
        aria-label={clip.busy ? 'Arrêter le clip' : 'Enregistrer un clip WebM'} aria-pressed={clip.busy}
        title={clip.available ? 'Enregistrer le canevas en WebM' : 'Enregistrement WebM indisponible sur ce navigateur'}
        onClick={onClick}>{clip.busy ? 'Arrêter' : 'Clip'}</button>;
}

/** C123: aria-disabled keeps the buttons focusable and their label readable. */
function HistoryButton({ kind, ready, enabled, label, onClick }: { kind: 'undo' | 'redo'; ready: boolean; enabled: boolean; label: string; onClick: () => void }) {
  const verb = kind === 'undo' ? 'Annuler' : 'Rétablir';
  const active = ready && enabled;
  const name = enabled ? `${verb} : ${label}` : `${verb} (aucun réglage)`;
  return <button type="button" className="history-button" aria-label={name} title={name} aria-disabled={!active}
    aria-keyshortcuts={kind === 'undo' ? 'Meta+Z Control+Z' : 'Meta+Shift+Z Control+Shift+Z Control+Y'}
    onClick={() => { if (active) onClick(); }}><Icon name={kind} size={16} /></button>;
}

function SheetIcon() {
  return <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" /></svg>;
}
