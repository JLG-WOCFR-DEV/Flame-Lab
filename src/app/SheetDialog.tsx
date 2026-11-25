import { useEffect, useRef, useState, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { PresetId } from '../core/presets.ts';
import { Icon } from './Icon.tsx';
import { useStudioDialog } from './useStudioDialog.ts';
import './sheet.css';

const COUNTS = [16, 36, 64] as const;
const SECONDS = [1, 2, 4] as const;
const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

/**
 * C79 « Planche » box: three plain choices, a progress bar, Cancel. The export
 * clock, the GPU target and their restoration belong to the core.
 */
export function SheetDialog({ open, coreRef, preset, onClose, onMessage, onDownload }: {
  open: boolean; coreRef: RefObject<FlameEngine | null>; preset: () => PresetId;
  onClose: () => void; onMessage: (message: string) => void; onDownload: (blob: Blob, name: string) => void;
}) {
  const dialog = useStudioDialog(open);
  const [count, setCount] = useState<number>(16);
  const [seconds, setSeconds] = useState<number>(2);
  const [loop, setLoop] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const running = progress !== null;
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { if (running) cancelButton.current?.focus(); }, [running]);

  const create = async () => {
    const core = coreRef.current;
    if (!core || abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    setProgress({ done: 0, total: 1 });
    let captured = 0;
    try {
      const { captureSheet } = await import('./sceneActions.ts');
      controller.signal.throwIfAborted();
      const name = preset();
      const { blob, plan } = await captureSheet(core, { count, seconds, loop, signal: controller.signal,
        onProgress: (done, total) => { captured = done; setProgress({ done, total }); } });
      const { columns, rows } = plan.layout;
      onDownload(blob, `flame-lab-planche-${name}-${columns}x${rows}`);
      onMessage(`Planche téléchargée : ${columns} × ${rows} images, ${number.format(plan.imagesPerSecond)} par seconde. Le feu a avancé de ${number.format(plan.advancedSeconds)} s.`);
    } catch (error) {
      const moved = captured > 0 ? ' Le feu a avancé.' : '';
      if (controller.signal.aborted) onMessage(`Planche annulée.${moved}`);
      else onMessage(`${error instanceof Error ? error.message : 'Planche impossible. Réessayez.'}${moved}`);
    } finally {
      abort.current = null;
      setProgress(null);
      onClose();
    }
  };
  // While an export runs, closing means cancelling: the box closes once the studio is restored.
  const close = () => { if (abort.current) abort.current.abort(); else onClose(); };

  return <dialog ref={dialog} className="sheet-dialog" aria-labelledby="sheet-title"
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className="expert-header"><h2 id="sheet-title">Planche d’images</h2>
      <button type="button" className="icon-button" aria-label={running ? 'Annuler la planche' : 'Fermer'} onClick={close}><Icon name="close" /></button>
    </header>
    <div className="sheet-body">
      {running ? <>
        <label className="sheet-progress"><span>{progress.done > 0 ? `Image ${progress.done} sur ${progress.total}` : 'Préparation…'}</span>
          <progress aria-label="Avancement de la planche" value={progress.done} max={progress.total} /></label>
        <button ref={cancelButton} type="button" className="reset-button" onClick={close}>Annuler</button>
      </> : <>
        <div className="sheet-choice" role="group" aria-labelledby="sheet-count"><span id="sheet-count">Images</span>
          <div>{COUNTS.map((value) => <button key={value} type="button" aria-pressed={count === value} onClick={() => setCount(value)}>{value}</button>)}</div></div>
        <div className="sheet-choice" role="group" aria-labelledby="sheet-seconds"><span id="sheet-seconds">Durée</span>
          <div>{SECONDS.map((value) => <button key={value} type="button" aria-pressed={seconds === value} onClick={() => setSeconds(value)}>{value} s</button>)}</div></div>
        <div className="sheet-choice" role="group" aria-labelledby="sheet-loop"><span id="sheet-loop">Boucle</span>
          <div><button type="button" aria-pressed={loop} onClick={() => setLoop(true)}>Oui</button>
            <button type="button" aria-pressed={!loop} onClick={() => setLoop(false)}>Non</button></div></div>
        <p>Le feu seul, sur fond transparent. Il avance pendant la prise.</p>
        <button type="button" className="reset-button sheet-create" onClick={() => { void create(); }}>Créer la planche</button>
      </>}
    </div>
  </dialog>;
}
