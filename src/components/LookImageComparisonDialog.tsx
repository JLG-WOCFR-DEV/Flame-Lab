import {
  useEffect,
  useRef,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useNativeDialog } from '../hooks/useNativeDialog';
import type { FrozenLookImagePairSidecar } from '../diagnostics/lookImageComparison';

export type LookImageComparisonDialogResult = {
  urlA: string;
  urlB: string;
  labelA: string;
  labelB: string;
  sidecar: FrozenLookImagePairSidecar;
};

export interface LookImageComparisonDialogProps {
  open: boolean;
  error: string | null;
  result: LookImageComparisonDialogResult | null;
  onClose: () => void;
  onDownloadPngs: () => void;
  onDownloadSidecar: () => void;
}

export function LookImageComparisonDialog({
  open,
  error,
  result,
  onClose,
  onDownloadPngs,
  onDownloadSidecar,
}: LookImageComparisonDialogProps) {
  if (!open) return null;
  return (
    <LookImageComparisonDialogContent
      error={error}
      result={result}
      onClose={onClose}
      onDownloadPngs={onDownloadPngs}
      onDownloadSidecar={onDownloadSidecar}
    />
  );
}

function LookImageComparisonDialogContent({
  error,
  result,
  onClose,
  onDownloadPngs,
  onDownloadSidecar,
}: Omit<LookImageComparisonDialogProps, 'open'>) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  useNativeDialog(dialogRef, 'modal');

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const onDialogClick = (event: ReactMouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) onClose();
  };
  const quality = result?.sidecar.quality;
  const width = result?.sidecar.canvas.width;
  const height = result?.sidecar.canvas.height;

  return (
    <dialog
      id="look-image-comparison-dialog"
      ref={dialogRef}
      className="look-image-comparison"
      aria-labelledby="look-image-comparison-title"
      aria-describedby="look-image-comparison-intro"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={onDialogClick}
    >
      <article className="look-image-comparison__dialog">
        <header className="look-image-comparison__header">
          <div>
            <h2 id="look-image-comparison-title">Comparer les images A/B</h2>
            <p id="look-image-comparison-intro">
              {error
                ? error
                : quality
                  ? `Protocole commun · seed ${quality.seed} · ${quality.rayStepsEffective} pas · échelle ${quality.renderScaleEffective.toFixed(2)} · ${quality.denoiseEffective ? 'débruitage spatial' : 'sans débruitage'} · ${width}×${height}`
                  : 'Couple d’images figé, sans avance de simulation.'}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="look-image-comparison__close"
            onClick={onClose}
          >
            Fermer
          </button>
        </header>
        {result && !error && (
          <div className="look-image-comparison__pair" data-look-compare-pair="true">
            <figure>
              <img
                src={result.urlA}
                alt={`Look ${result.labelA}`}
                width={width}
                height={height}
              />
              <figcaption>{result.labelA}</figcaption>
            </figure>
            <figure>
              <img
                src={result.urlB}
                alt={`Look ${result.labelB}`}
                width={width}
                height={height}
              />
              <figcaption>{result.labelB}</figcaption>
            </figure>
          </div>
        )}
        <footer className="look-image-comparison__footer">
          <button
            type="button"
            className="secondary-button"
            disabled={!result}
            onClick={onDownloadPngs}
          >
            Télécharger les PNG
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={!result}
            onClick={onDownloadSidecar}
          >
            Télécharger le sidecar
          </button>
        </footer>
      </article>
    </dialog>
  );
}
