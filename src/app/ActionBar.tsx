import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { SceneDocument } from '../core/persistence/sceneDocument.ts';
import { createShareUrl } from '../core/persistence/share.ts';
import { urlWithFire } from './welcomeFire.ts';
import { prepareSaving, saveFile } from '../shared/saveFile.ts';
import { Icon } from './Icon.tsx';
import { SheetDialog } from './SheetDialog.tsx';
import { useDesktopCommands } from './useDesktopCommands.ts';

import { ClipFinder } from './ClipFinder.tsx';
import { useClipRecording } from './useClipRecording.ts';
import type { HistoryView } from './sceneHistory.ts';

import { SpectacleButton, type SpectacleAction } from './SpectacleButton.tsx';
import type { ActionCapability, ActionId } from './actionCapabilities.ts';

export function ActionBar({ ready, canvasRef, coreRef, snapshotDocument, onReset, notice, canRecoverDraft, onRecoverDraft, paused, onTogglePause, history, onUndo, onRedo, spectacle, exportMount, capabilities, onExportingChange, ambienceLink, audio }: {
  ready: boolean; canvasRef: RefObject<HTMLCanvasElement | null>; coreRef: RefObject<FlameEngine | null>;
  snapshotDocument: () => SceneDocument; onReset: () => Promise<void>; notice: string;
  canRecoverDraft: boolean; onRecoverDraft: () => void;
  paused: boolean; onTogglePause: () => void;
  history: HistoryView; onUndo: () => void; onRedo: () => void;
  spectacle?: SpectacleAction;
  /** Where the export menu is drawn (top right of the header); inline without it. */
  exportMount?: HTMLElement | null;
  capabilities?: Record<ActionId, ActionCapability>;
  onExportingChange?: (exporting: boolean) => void;
  /** C204: the address naming the décor, weather and looks on screen. */
  ambienceLink: (href: string) => string;
  /** C232a: a clip takes the studio's sound. */
  audio: { muted: boolean; record: (feed: ((stream: MediaStream) => void) | null) => void };
}) {
  const [speed, setSpeed] = useState(() => coreRef.current?.timeScale ?? 1);
  const canSpeed = typeof coreRef.current?.timeScale === 'number';
  useEffect(() => { if (ready && coreRef.current && typeof coreRef.current.timeScale === 'number') coreRef.current.timeScale = speed; }, [ready, speed, coreRef]);
  // Bullet time: ×0.02 and a slow orbit; leaving it restores the previous speed.
  const [bullet, setBullet] = useState<number | null>(null);
  // The speed strip opens from the ×1 key of the action row (C214: on wide screens too).
  const [speedOpen, setSpeedOpen] = useState(false);
  const speedArea = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!speedOpen) return;
    const away = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!speedArea.current?.contains(target)) setSpeedOpen(false);
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setSpeedOpen(false); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', key); };
  }, [speedOpen]);
  useEffect(() => { if (ready) coreRef.current?.setAutoOrbit?.(bullet !== null); }, [ready, bullet, coreRef]);
  const toggleBullet = () => {
    if (bullet !== null) { setSpeed(bullet); setBullet(null); }
    else { setBullet(speed === BULLET_SPEED ? 1 : speed); setSpeed(BULLET_SPEED); }
  };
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
    const url = ambienceLink(createShareUrl(snapshotDocument(), urlWithFire(location.href, coreRef.current?.foyerMode ?? null)));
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
  const link = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    downloads.current.set(url, setTimeout(() => { URL.revokeObjectURL(url); downloads.current.delete(url); }, 10_000));
  };
  useEffect(() => { void prepareSaving(); }, []);
  /** True once the file is with the person; otherwise the reason is shown. */
  const download = async (blob: Blob, name: string, extension = 'png') => {
    if (!alive.current) return false;
    const outcome = await saveFile(blob, `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`, link);
    if (outcome !== 'saved' && alive.current) setMessage(outcome === 'declined' ? 'Fichier non enregistré.' : 'La page n’a pas pu enregistrer le fichier.');
    return outcome === 'saved' && alive.current;
  };
  const clip = useClipRecording({ ready, canvasRef, coreRef, listen: audio.record, report: setMessage,
    download: (blob, extension) => download(blob, `flame-lab-${snapshotDocument().preset}`, extension) });
  const filming = clip.format !== null;
  // C232a: a clip films whatever is played with; only a photo or a sheet holds the scene still.
  const localExporting = capturing || sheetOpen;
  useEffect(() => { onExportingChange?.(localExporting); }, [localExporting, onExportingChange]);
  const canCapture = ready && !localExporting;
  const canExport = canCapture && !filming;
  const canPhoto = canExport && (!capabilities || capabilities['export-photo'].state !== 'unavailable');
  const canSheet = canExport && (!capabilities || capabilities['export-sheet'].state !== 'unavailable') && Boolean(coreRef.current?.exportFrames);
  const canClip = canExport && clip.available && (!capabilities || capabilities['export-clip'].state !== 'unavailable');
  const exportTrigger = useRef<HTMLDetailsElement>(null);
  const openClip = () => {
    if (exportTrigger.current) exportTrigger.current.open = false;
    clip.shape(window.innerWidth < window.innerHeight ? 'vertical' : 'large');
  };
  const closeClip = () => { clip.close(); exportTrigger.current?.querySelector('summary')?.focus({ preventScroll: true }); };
  const openSheet = () => {
    if (capabilities && capabilities['export-sheet'].state === 'unavailable') {
      setMessage(capabilities['export-sheet'].reason ?? 'La planche n’est pas disponible avec ce moteur.');
      return;
    }
    if (coreRef.current?.exportFrames) { setMessage(''); setSheetOpen(true); }
    else setMessage('La planche n’est pas disponible avec ce moteur.');
  };
  const photo = async () => {
    const canvas = canvasRef.current;
    const core = coreRef.current;
    if (!canvas || !core || !canPhoto) return;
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
      if (await download(blob, `flame-lab-${preset}`)) setMessage('Photo PNG téléchargée.');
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
  const statusMessage = [notice, runState, message].filter(Boolean).join(' ');
  const exportMenu = <details ref={exportTrigger} className="export-menu"><summary className="surface" aria-label="Exporter la scène" title="Exporter : partager, photo, clip, planche"><Icon name="export" size={18} /></summary><div className="export-items surface">
      <button ref={shareTrigger} type="button" disabled={!ready} onClick={() => { void share(); }}><Icon name="share" size={16} />Partager</button>
      <button type="button" disabled={!canPhoto} aria-busy={capturing} title={capabilities?.['export-photo'].reason} onClick={() => { void photo(); }}><Icon name="photo" size={16} />{capturing ? 'Photo…' : 'Photo'}</button>
      <button type="button" disabled={!canClip} title={clip.available ? 'Filmer la scène, avec le son' : 'Enregistrement impossible sur ce navigateur'} onClick={openClip}><Icon name="clip" size={16} />Clip</button>
      <button type="button" disabled={!canSheet} aria-haspopup="dialog" aria-expanded={sheetOpen} title={capabilities?.['export-sheet'].reason} onClick={openSheet}><SheetIcon />Planche</button>
      </div></details>;
  const play = (wanted: boolean) => { if (ready && paused === wanted) { onTogglePause(); setMessage(''); } };
  return <aside className="scene-actions" aria-label="Actions de la scène">
    <p ref={status} className={`action-notice${statusMessage === runState ? ' action-notice--routine' : ''}`} role="status" aria-live="polite" aria-atomic="true" tabIndex={-1}>{statusMessage}</p>
    <div className="action-bar" data-framing-anchor role="group" aria-label="Lecture et actions de scène">
      {/* C214: nothing to undo or redo, no buttons. */}
      {(history.canUndo || history.canRedo) && <>
        <HistoryButton kind="undo" ready={ready} enabled={history.canUndo} label={history.undoLabel} onClick={onUndo} />
        <HistoryButton kind="redo" ready={ready} enabled={history.canRedo} label={history.redoLabel} onClick={onRedo} />
      </>}
      <button type="button" className="icon-action" disabled={!ready} aria-label="Relancer la simulation" title="Relancer la simulation (garde les réglages)"
        onClick={() => { coreRef.current?.resetSimulation(); setMessage(''); }}><Icon name="replay" size={18} /></button>
      {/* C214: one key for play and pause; it keeps the focus. */}
      <button type="button" className="icon-action play-action" data-paused={paused || undefined} disabled={!ready} aria-label={paused ? 'Reprendre l’animation' : 'Mettre en pause'}
        title={paused ? 'Lecture (P)' : 'Pause (P)'} aria-keyshortcuts="P" onClick={() => play(paused)}><Icon name={paused ? 'play' : 'pause'} size={17} /></button>
      {paused && coreRef.current?.stepOnce && <button type="button" className="icon-action step-action" disabled={!ready} aria-label="Avancer d’un pas" title="Avancer d’un pas (en pause)"
        onClick={() => coreRef.current?.stepOnce?.()}><Icon name="step" size={17} /></button>}
      {canSpeed && <div className="speed-area" ref={speedArea}>
        <button type="button" className="icon-action speed-key" data-changed={speed !== 1 || undefined} aria-label={`Vitesse ×${formatSpeed(speed)}`} title="Vitesse de la simulation · figer et tourner"
          aria-expanded={speedOpen} aria-controls="speed-strip" onClick={() => setSpeedOpen(!speedOpen)}>×{formatSpeed(speed)}</button>
        <label id="speed-strip" className={`speed-strip surface${speedOpen ? ' is-open' : ''}`} title="Vitesse de la simulation (ralenti ou accéléré)">
          <Icon name="gauge" size={16} /><span className="sr-only">Vitesse de la simulation</span>
          <input type="range" min={0} max={SPEEDS.length - 1} step={1} disabled={!ready} value={Math.max(0, SPEEDS.indexOf(speed as typeof SPEEDS[number]))}
            aria-valuetext={`×${formatSpeed(speed)}`} onChange={event => { setBullet(null); setSpeed(SPEEDS[Number(event.currentTarget.value)] ?? 1); }} />
          <output>×{formatSpeed(speed)}</output>
          {coreRef.current?.setAutoOrbit && <button type="button" className={`bullet-time${bullet !== null ? ' is-on' : ''}`} disabled={!ready} aria-pressed={bullet !== null}
            title="Figer et tourner : temps ×0,02 et caméra qui tourne lentement autour du feu" onClick={toggleBullet}>
            <Icon name="orbit" size={15} /><span>Figer et tourner</span>
          </button>}
        </label>
      </div>}
      <SpectacleButton action={spectacle} disabled={!canCapture} className="icon-action action-spectacle surface" />
      <button type="button" className="icon-action surface" disabled={!canExport} aria-label="Réinitialiser" title="Réinitialiser : revenir aux réglages de départ de la recette"
        onClick={() => { setShareUrl(''); setMessage(''); void onReset(); }}><Icon name="reset" size={18} /></button>
    </div>
    {exportMount ? createPortal(exportMenu, exportMount) : exportMenu}
    {/* Outside the hidden interface: a take can always be stopped. */}
    {filming && createPortal(<ClipFinder clip={clip} muted={audio.muted} onClose={closeClip} />, canvasRef.current?.closest('.studio') ?? document.body)}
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

const BULLET_SPEED = 0.02;
const SPEEDS = [BULLET_SPEED, 0.1, 0.25, 0.5, 1, 1.5, 2] as const;
const formatSpeed = (value: number) => String(value).replace('.', ',');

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
