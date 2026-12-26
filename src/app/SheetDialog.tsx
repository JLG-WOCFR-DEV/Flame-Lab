import { useEffect, useRef, useState, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { PresetId } from '../core/presets.ts';
import { planStudioSheet } from '../core/persistence/captureSheet.ts';
import { sheetOutcome } from './sheetMessages.ts';
import { Icon } from './Icon.tsx';
import { useStudioDialog } from './useStudioDialog.ts';
import './sheet.css';

const COUNTS = [16, 36, 64] as const;
const SECONDS = [1, 2, 4] as const;
const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
type Framing = 'fit' | 'view';
type Progress = { done: number; stage: 'capture' | 'png' | 'cancel' };

/**
 * C79 « Planche » box: plain choices, a progress bar, Cancel. The export
 * clock, the GPU target and their restoration belong to the core.
 */
export function SheetDialog({ open, coreRef, preset, firstPerson, onClose, onMessage, onDownload }: {
  open: boolean; coreRef: RefObject<FlameEngine | null>; preset: () => PresetId; firstPerson: boolean;
  onClose: () => void; onMessage: (message: string) => void; onDownload: (blob: Blob, name: string) => Promise<boolean>;
}) {
  const dialog = useStudioDialog(open);
  const [count, setCount] = useState<number>(16);
  const [seconds, setSeconds] = useState<number>(2);
  const [loop, setLoop] = useState(true);
  const [framing, setFraming] = useState<Framing>('fit');
  const [progress, setProgress] = useState<Progress | null>(null);
  const abort = useRef<AbortController | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const running = progress !== null;
  const plan = planStudioSheet(count, seconds, loop);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { if (running) cancelButton.current?.focus(); }, [running]);
  // Leaving the page (the studio then destroys the core) cancels: no late download.
  useEffect(() => {
    if (!running) return undefined;
    const leave = () => abort.current?.abort();
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [running]);

  const create = async () => {
    const core = coreRef.current;
    if (!core || abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    setProgress({ done: 0, stage: 'capture' });
    let steps = 0;
    const update = (next: Progress) => { if (!controller.signal.aborted) setProgress(next); };
    try {
      const { captureSheet } = await import('./sceneActions.ts');
      controller.signal.throwIfAborted();
      const name = preset();
      const { blob, plan: done } = await captureSheet(core, { count, seconds, loop, framing: firstPerson ? 'view' : framing, signal: controller.signal,
        onSteps: (value) => { steps = value; },
        onProgress: (captured, total) => update({ done: captured, stage: captured < total ? 'capture' : 'png' }) });
      controller.signal.throwIfAborted();
      const { columns, rows } = done.layout;
      if (await onDownload(blob, `flame-lab-planche-${name}-${columns}x${rows}`)) onMessage(sheetOutcome('done', steps, `Planche téléchargée : ${columns} × ${rows} images, ${number.format(done.seconds)} s de lecture.`));
    } catch (error) {
      if (controller.signal.aborted) onMessage(sheetOutcome('cancelled', steps));
      else onMessage(sheetOutcome('failed', steps, error instanceof Error ? error.message : 'Planche impossible. Réessayez.'));
    } finally {
      abort.current = null;
      setProgress(null);
      onClose();
    }
  };
  // While an export runs, closing means cancelling: the box says so until the GPU read ends.
  const close = () => {
    if (abort.current) {
      if (!abort.current.signal.aborted) { abort.current.abort(); setProgress((current) => current && { ...current, stage: 'cancel' }); }
    } else onClose();
  };
  const status = !progress ? '' : progress.stage === 'cancel' ? 'Annulation…'
    : progress.stage === 'png' ? 'Assemblage du PNG…'
    : progress.done === 0 ? 'Préparation…'
    : progress.done <= count ? `Image ${progress.done} sur ${count}`
    : `Fondu de boucle ${progress.done - count} sur ${plan.overlap}`;
  const realDuration = Math.abs(plan.seconds - seconds) > 1e-9 ? `Lecture : ${number.format(plan.seconds)} s` : '';

  return <dialog ref={dialog} className="sheet-dialog" aria-labelledby="sheet-title"
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className="expert-header"><h2 id="sheet-title">Planche d’images</h2>
      <button type="button" className="icon-button" aria-label={running ? 'Annuler la planche' : 'Fermer'} disabled={progress?.stage === 'cancel'} onClick={close}><Icon name="close" /></button>
    </header>
    <div className="sheet-body">
      {running ? <>
        <label className="sheet-progress"><span>{status}</span>
          <progress aria-label="Avancement de la planche" value={progress.done} max={plan.captures} /></label>
        <button ref={cancelButton} type="button" className="reset-button" disabled={progress.stage === 'cancel'} onClick={close}>{progress.stage === 'cancel' ? 'Annulation…' : 'Annuler'}</button>
      </> : <>
        <div className="sheet-choice" role="group" aria-labelledby="sheet-count"><span id="sheet-count">Images</span>
          <div>{COUNTS.map((value) => <button key={value} type="button" aria-pressed={count === value} onClick={() => setCount(value)}>{value}</button>)}</div></div>
        <div className="sheet-choice" role="group" aria-labelledby="sheet-seconds" aria-describedby={realDuration ? 'sheet-real' : undefined}>
          <span id="sheet-seconds">Durée{realDuration && <small id="sheet-real">{realDuration}</small>}</span>
          <div>{SECONDS.map((value) => <button key={value} type="button" aria-pressed={seconds === value} onClick={() => setSeconds(value)}>{value} s</button>)}</div></div>
        <div className="sheet-choice" role="group" aria-labelledby="sheet-loop"><span id="sheet-loop">Boucle</span>
          <div><button type="button" aria-pressed={loop} onClick={() => setLoop(true)}>Oui</button>
            <button type="button" aria-pressed={!loop} onClick={() => setLoop(false)}>Non</button></div></div>
        {!firstPerson && <div className="sheet-choice" role="group" aria-labelledby="sheet-framing"><span id="sheet-framing">Cadrage</span>
          <div><button type="button" aria-pressed={framing === 'fit'} onClick={() => setFraming('fit')}>Feu entier</button>
            <button type="button" aria-pressed={framing === 'view'} onClick={() => setFraming('view')}>Vue actuelle</button></div></div>}
        <p>Le feu seul, sur fond transparent. Il avance pendant la prise.</p>
        <button type="button" className="reset-button sheet-create" onClick={() => { void create(); }}>Créer la planche</button>
      </>}
    </div>
  </dialog>;
}
