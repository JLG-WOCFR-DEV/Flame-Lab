import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { VolumeFireViewportHandle } from './VolumeFireViewport';
import { PanelIcon } from './ControlPrimitives';
import { downloadBlob } from '../utils/downloadBlob';
import { startViewportClip, viewportClipMimeType, type ViewportClip } from '../viewport/viewportClip';

/** Session-only sharing. Unmounting presentation cancels media ownership. */
export function PresentationCaptureControls({ volumeRef, disabled }: {
  volumeRef: MutableRefObject<VolumeFireViewportHandle | null>;
  disabled: boolean;
}) {
  const [activity, setActivity] = useState<'idle' | 'photo' | 'clip'>('idle');
  const [remaining, setRemaining] = useState(5);
  const [message, setMessage] = useState('');
  const clipRef = useRef<ViewportClip | null>(null);
  const workingRef = useRef(false);
  const mountedRef = useRef(false);
  const clipAvailable = viewportClipMimeType() !== null
    && typeof HTMLCanvasElement !== 'undefined'
    && typeof HTMLCanvasElement.prototype.captureStream === 'function';

  useEffect(() => {
    mountedRef.current = true;
    const cancel = () => clipRef.current?.cancel();
    const onVisibility = () => { if (document.hidden) cancel(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', cancel);
    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', cancel);
      cancel();
    };
  }, []);
  useEffect(() => { if (disabled) clipRef.current?.cancel(); }, [disabled]);

  const capturePhoto = async () => {
    const viewport = volumeRef.current;
    if (disabled || workingRef.current || !viewport?.isReady()) return;
    workingRef.current = true;
    setActivity('photo');
    setMessage('Préparation de la photo…');
    try {
      const artifact = await viewport.captureHighQualityFrameBlob();
      if (!mountedRef.current) return;
      downloadBlob(artifact.blob, artifact.fileName);
      setMessage('Photo PNG téléchargée.');
    } catch (error) {
      if (mountedRef.current) setMessage(error instanceof Error ? error.message : 'La photo a échoué.');
    } finally {
      workingRef.current = false;
      if (mountedRef.current) setActivity('idle');
    }
  };
  const captureClip = async () => {
    if (clipRef.current) { clipRef.current.stop(); return; }
    const canvas = volumeRef.current?.getRecordingCanvas();
    if (disabled || workingRef.current || !canvas) return;
    workingRef.current = true;
    const clip = startViewportClip(canvas);
    clipRef.current = clip;
    setActivity('clip');
    setRemaining(5);
    setMessage('Enregistrement du clip…');
    const startedAt = performance.now();
    const countdown = window.setInterval(() => {
      setRemaining(Math.max(0, Math.ceil(5 - (performance.now() - startedAt) / 1_000)));
    }, 250);
    try {
      const { blob } = await clip.finished;
      if (!mountedRef.current) return;
      downloadBlob(blob, `flame-lab-clip-${new Date().toISOString().replace(/[:.]/g, '-')}.webm`);
      setMessage('Clip WebM téléchargé.');
    } catch (error) {
      if (!mountedRef.current) return;
      setMessage(error instanceof DOMException && error.name === 'AbortError'
        ? 'Enregistrement annulé.'
        : error instanceof Error ? error.message : 'Le clip a échoué.');
    } finally {
      window.clearInterval(countdown);
      clipRef.current = null;
      workingRef.current = false;
      if (mountedRef.current) setActivity('idle');
    }
  };
  return (
    <div className="presentation-share" data-recording={activity === 'clip' ? 'true' : 'false'}>
      <div className="presentation-share__actions" role="group" aria-label="Photo et clip">
        <button type="button" className="secondary-button" aria-label="Photo PNG"
          disabled={disabled || activity !== 'idle'} onClick={() => { void capturePhoto(); }}
          title="Télécharger une photo PNG haute qualité">
          <PanelIcon name="camera" size={14} /> {activity === 'photo' ? 'Photo…' : 'Photo'}
        </button>
        <button type="button" className="secondary-button"
          aria-label={activity === 'clip' ? 'Terminer le clip' : 'Clip de 5 secondes'}
          aria-pressed={activity === 'clip'} disabled={disabled || activity === 'photo' || !clipAvailable}
          onClick={() => { void captureClip(); }}
          title={clipAvailable ? 'Enregistrer la vue sans son pendant 5 secondes et télécharger un WebM' : 'Enregistrement WebM indisponible dans ce navigateur'}>
          <PanelIcon name={activity === 'clip' ? 'stop' : 'play'} size={14} />
          {activity === 'clip' ? `Arrêter · ${remaining} s` : 'Clip 5 s'}
        </button>
      </div>
      <p className="presentation-share__message" role="status">
        {message || (!clipAvailable ? 'Enregistrement WebM indisponible dans ce navigateur.' : 'Clip enregistré sans son.')}
      </p>
    </div>
  );
}
