/**
 * Tool buttons for the unified viewport overlay. No GPU, no capture I/O.
 */
import type { CameraBookmarkId, CameraBookmarksState } from '../workbench/cameraBookmarks';
import { CAMERA_BOOKMARK_IDS } from '../workbench/cameraBookmarks';
import { isPlanarMacDensifyEnabled } from '../simulation/planarDisplayBlit';
import { PanelIcon } from './ControlPrimitives';

export interface ViewportToolbarToolsProps {
  isVolume: boolean;
  followEnabled: boolean;
  onFollowChange?: (enabled: boolean) => void;
  freeFly: boolean;
  wizardOpen: boolean;
  showShortcuts: boolean;
  percent: number;
  mac: number;
  bookmarks: CameraBookmarksState;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onHome: () => void;
  onStoreBookmark: (id: CameraBookmarkId) => void;
  onApplyBookmark: (id: CameraBookmarkId) => void;
  onToggleFreeFly: () => void;
  onCapture: () => void;
  onToggleShortcuts: () => void;
}

export function ViewportToolbarTools({
  isVolume,
  followEnabled,
  onFollowChange,
  freeFly,
  wizardOpen,
  showShortcuts,
  percent,
  mac,
  bookmarks,
  onZoomIn,
  onZoomOut,
  onHome,
  onStoreBookmark,
  onApplyBookmark,
  onToggleFreeFly,
  onCapture,
  onToggleShortcuts,
}: ViewportToolbarToolsProps) {
  return (
    <div className="viewport-camera-overlay__tools">
      {!isVolume && (
        <>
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
          <button
            type="button"
            data-tip="Élargir le placement"
            aria-label="Élargir"
            onClick={onZoomOut}
          >
            <span className="viewport-camera-overlay__glyph" aria-hidden="true">−</span>
          </button>
        </>
      )}
      <button
        type="button"
        data-tip={isVolume
          ? 'Home : émetteur sélectionné + domaine (pas de rebuild)'
          : 'Domaine complet (double-clic)'}
        aria-label="Cadrage par défaut"
        onClick={onHome}
      >
        <PanelIcon name="refresh" size={14} />
      </button>
      {CAMERA_BOOKMARK_IDS.map((id) => {
        const filled = Boolean(isVolume ? bookmarks.volume[id] : bookmarks.planar[id]);
        return (
          <button
            key={id}
            type="button"
            className="viewport-camera-overlay__mark"
            data-active={filled ? 'true' : 'false'}
            data-tip={filled
              ? `Aller au bookmark ${id.toUpperCase()} · ↻ pour écraser`
              : `Mémoriser la vue dans ${id.toUpperCase()}`}
            aria-label={filled
              ? `Bookmark caméra ${id.toUpperCase()}`
              : `Enregistrer bookmark ${id.toUpperCase()}`}
            onClick={(event) => {
              if (!filled || event.shiftKey || event.altKey) onStoreBookmark(id);
              else onApplyBookmark(id);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              onStoreBookmark(id);
            }}
          >
            {id.toUpperCase()}
          </button>
        );
      })}
      {isVolume && onFollowChange && (
        <button
          type="button"
          data-tip="Suivre l’émetteur sélectionné"
          aria-label="Suivre l’émetteur"
          aria-pressed={followEnabled}
          data-active={followEnabled ? 'true' : 'false'}
          onClick={() => onFollowChange(!followEnabled)}
        >
          <PanelIcon name="eye" size={14} />
        </button>
      )}
      {isVolume && (
        <button
          type="button"
          data-tip="Vol libre (V) — Z/W S Q/A · flèches · R/F hauteur"
          aria-label="Vol libre"
          aria-pressed={freeFly}
          data-active={freeFly ? 'true' : 'false'}
          onClick={onToggleFreeFly}
        >
          <PanelIcon name="cube" size={14} />
        </button>
      )}
      {!isVolume && (
        <>
          <span
            className="viewport-camera-overlay__zoom tabular-nums"
            data-tip="Échelle de placement (100 % = domaine entier)"
            aria-live="polite"
            aria-label={`Échelle de placement ${percent} pour cent`}
          >
            {percent}%
          </span>
          <span
            className="viewport-camera-overlay__zoom tabular-nums"
            data-tip={isPlanarMacDensifyEnabled()
              ? 'Grille MAC réelle (après rebuild). Densify proto : les champs sont réinitialisés, pas remappés.'
              : 'Grille MAC réelle. Le zoom recadre en UV ; la densify est désactivée.'}
            aria-live="polite"
            aria-label={`Résolution MAC ${mac} par ${mac}`}
          >
            MAC {mac}²
          </span>
        </>
      )}
      <button
        type="button"
        data-tip={isVolume
          ? 'Capture HQ : seed, pas, PNG'
          : 'PNG du canvas affiché (pas de densify)'}
        aria-label={isVolume ? 'Capture haute qualité' : 'Exporter PNG'}
        data-active={wizardOpen ? 'true' : 'false'}
        onClick={onCapture}
      >
        <PanelIcon name="camera" size={14} />
      </button>
      <button
        type="button"
        data-tip="Afficher / masquer les raccourcis"
        aria-label={showShortcuts ? 'Masquer les raccourcis' : 'Afficher les raccourcis'}
        aria-pressed={showShortcuts}
        data-active={showShortcuts ? 'true' : 'false'}
        onClick={onToggleShortcuts}
      >
        <span className="viewport-camera-overlay__glyph" aria-hidden="true">?</span>
      </button>
    </div>
  );
}
