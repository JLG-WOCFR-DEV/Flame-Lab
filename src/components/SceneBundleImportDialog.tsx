import { useEffect, useRef, useState } from 'react';
import { useNativeDialog } from '../hooks/useNativeDialog';
import type { SceneImportChoice, SceneImportPreview, SceneImportTransfer } from '../scene/sceneImport';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality';

export interface SceneBundleImportDialogProps {
  preview: SceneImportPreview;
  onConfirm(operationId: number, choice: SceneImportChoice, transfer: SceneImportTransfer): void;
  onCancel(operationId: number): void;
}

/** Wait for controls to re-enable, including a deferred engine mount. */
export function SceneImportFocusReturn({ preview, busy }: { preview: SceneImportPreview | null; busy: boolean }) {
  const wasOpen = useRef(false);
  const pending = useRef(false);
  useEffect(() => {
    if (preview) { wasOpen.current = true; return; }
    if (wasOpen.current) { wasOpen.current = false; pending.current = true; }
    if (!pending.current || busy) return;
    pending.current = false;
    const frame = window.requestAnimationFrame(() => {
      // Keep focus if the user already moved it while the scene was loading.
      if (document.activeElement !== document.body && document.activeElement !== document.documentElement) return;
      document.querySelector<HTMLButtonElement>('[data-scene-import-trigger]')?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [busy, preview]);
  return null;
}

export function SceneBundleImportDialog({ preview, onConfirm, onCancel }: SceneBundleImportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  useNativeDialog(dialogRef, 'modal');
  const [choice, setChoice] = useState<SceneImportChoice>(preview.hasFields ? 'resume' : 'reset');
  const [transfer, setTransfer] = useState<SceneImportTransfer>(
    preview.savedMigrationMode === 'conservative' ? 'conservative' : 'stretch',
  );
  const profile = VOLUME_QUALITY_PROFILES[preview.quality];
  const cancel = () => onCancel(preview.operationId);
  const time = preview.capturedAtSimulationTime?.toLocaleString('fr-FR', { maximumFractionDigits: 2 });

  return (
    <dialog
      ref={dialogRef}
      className="scene-import-dialog"
      aria-labelledby="scene-import-title"
      aria-describedby="scene-import-description"
      onCancel={(event) => { event.preventDefault(); cancel(); }}
    >
      <form onSubmit={(event) => {
        event.preventDefault();
        onConfirm(preview.operationId, choice, transfer);
      }}>
        <header>
          <h2 id="scene-import-title">Charger cette scène</h2>
          <p className="scene-import-dialog__file">{preview.fileName}</p>
          <p className="scene-import-dialog__summary">
            {preview.emitterCount} émetteur{preview.emitterCount === 1 ? '' : 's'} · {profile.label} · {profile.grid.join(' × ')}
          </p>
        </header>
        <p id="scene-import-description">
          {preview.hasFields
            ? 'Le fichier contient un état capturé. Choisissez comment le charger.'
            : 'Objets et réglages enregistrés, sans feu ni fumée capturés. Le volume sera vidé et le temps remis à zéro.'}
          {' '}La scène sera chargée en pause.
        </p>
        {preview.hasFields && (
          <fieldset className="scene-import-dialog__choices">
            <legend className="visually-hidden">État de la simulation à charger</legend>
            <label>
              <input type="radio" name="scene-import-state" value="resume" checked={choice === 'resume'} onChange={() => setChoice('resume')} />
              <span><strong>Reprendre l’état capturé</strong><small>Feu, fumée et vitesse enregistrés à {time} s.</small>
                {preview.capturedAtSimulationTime !== null && Math.abs(preview.resumeSimulationTime - preview.capturedAtSimulationTime) > 0.001 && (
                  <small>Le temps de la scène reprendra à {preview.resumeSimulationTime.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} s.</small>
                )}
              </span>
            </label>
            <label>
              <input type="radio" name="scene-import-state" value="reset" checked={choice === 'reset'} onChange={() => setChoice('reset')} />
              <span><strong>Réinitialiser le feu et la fumée</strong><small>Volume vidé, temps à zéro. Objets et réglages conservés.</small></span>
            </label>
          </fieldset>
        )}
        {preview.hasFields && choice === 'resume' && (
          <details className="scene-import-dialog__transfer">
            <summary>Si la grille change</summary>
            <label className="select-row">
              <span>Transfert de l’état</span>
              <select value={transfer} onChange={(event) => setTransfer(event.currentTarget.value as SceneImportTransfer)}>
                <option value="stretch">Voisin le plus proche</option>
                <option value="conservative">Conserver la masse globale de fumée</option>
              </select>
            </label>
            <small>À grille identique, les champs sont copiés. La conservation porte sur la masse globale de fumée, pas sur l’énergie ni la quantité de mouvement.</small>
          </details>
        )}
        <p className="scene-import-dialog__note">
          Remplace la scène actuelle. L’historique conserve les objets et réglages, pas le volume simulé.
        </p>
        <footer>
          <button type="button" className="secondary-button" onClick={cancel}>Annuler</button>
          <button type="submit" className="primary-button">Charger en pause</button>
        </footer>
      </form>
    </dialog>
  );
}
