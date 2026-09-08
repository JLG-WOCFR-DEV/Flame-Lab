/**
 * Center viewport capsule: history + 2D placement + home framing.
 * Camera bookmarks / follow / capture stay in the top-left overlay.
 */
import { isPlanarMacDensifyEnabled } from '../simulation/planarDisplayBlit';
import { PanelIcon } from './ControlPrimitives';

export interface ViewportSceneHistoryControls {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  busy: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

export interface ViewportNavCapsuleProps {
  isVolume: boolean;
  percent: number;
  history?: ViewportSceneHistoryControls;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onHome: () => void;
  showShortcuts?: boolean;
  onToggleShortcuts?: () => void;
}

export function ViewportNavCapsule({
  isVolume,
  percent,
  history,
  onZoomIn,
  onZoomOut,
  onHome,
  showShortcuts = false,
  onToggleShortcuts,
}: ViewportNavCapsuleProps) {
  const showHistory = Boolean(history);
  const showZoom = !isVolume;

  return (
    <div className="viewport-nav-capsule" role="toolbar" aria-label="Navigation viewport">
      {history && (
        <>
          <button
            type="button"
            disabled={history.busy || !history.canUndo}
            data-tip={history.undoLabel ? `Annuler : ${history.undoLabel}` : 'Annuler (⌘Z)'}
            aria-label={history.undoLabel ? `Annuler : ${history.undoLabel}` : 'Annuler (Commande Z)'}
            aria-keyshortcuts="Meta+Z Control+Z"
            onClick={history.onUndo}
          >
            <PanelIcon name="undo" size={14} />
          </button>
          <button
            type="button"
            disabled={history.busy || !history.canRedo}
            data-tip={history.redoLabel ? `Rétablir : ${history.redoLabel}` : 'Rétablir (⇧⌘Z)'}
            aria-label={history.redoLabel ? `Rétablir : ${history.redoLabel}` : 'Rétablir (Maj Commande Z)'}
            aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
            onClick={history.onRedo}
          >
            <PanelIcon name="redo" size={14} />
          </button>
        </>
      )}
      {showHistory && showZoom && <span className="viewport-nav-capsule__sep" aria-hidden="true" />}
      {showZoom && (
        <>
          <button
            type="button"
            data-tip="Élargir le placement"
            aria-label="Élargir"
            onClick={onZoomOut}
          >
            <span className="viewport-camera-overlay__glyph" aria-hidden="true">−</span>
          </button>
          <span
            className="viewport-nav-capsule__zoom tabular-nums"
            data-tip="Échelle de placement (100 % = domaine entier)"
            aria-live="polite"
            aria-label={`Échelle de placement ${percent} pour cent`}
          >
            {percent}%
          </span>
          <button
            type="button"
            data-tip={isPlanarMacDensifyEnabled()
              ? 'Rapprocher. Au focus, MAC 1024² et reset honnête des champs.'
              : 'Rapprocher le crop UV (grille MAC inchangée)'}
            aria-label="Rapprocher"
            onClick={onZoomIn}
          >
            <span className="viewport-camera-overlay__glyph" aria-hidden="true">+</span>
          </button>
        </>
      )}
      {(showHistory || showZoom) && <span className="viewport-nav-capsule__sep" aria-hidden="true" />}
      <button
        type="button"
        data-tip={isVolume
          ? 'Home : émetteur sélectionné + domaine (pas de rebuild)'
          : 'Domaine complet (double-clic)'}
        aria-label="Cadrage par défaut"
        onClick={onHome}
      >
        <PanelIcon name="home" size={14} />
      </button>
      {onToggleShortcuts && (
        <>
          <span className="viewport-nav-capsule__sep" aria-hidden="true" />
          <button
            type="button"
            data-tip="Raccourcis viewport"
            aria-label={showShortcuts ? 'Masquer les raccourcis' : 'Afficher les raccourcis'}
            aria-pressed={showShortcuts}
            data-active={showShortcuts ? 'true' : 'false'}
            onClick={onToggleShortcuts}
          >
            <span className="viewport-camera-overlay__glyph" aria-hidden="true">?</span>
          </button>
        </>
      )}
    </div>
  );
}
