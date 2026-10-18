/**
 * Tool buttons for the unified viewport overlay. No GPU, no capture I/O.
 */
import type { Ref,ReactNode } from 'react';
import type { CameraBookmarkId, CameraBookmarksState } from '../workbench/cameraBookmarks';
import { CAMERA_BOOKMARK_IDS } from '../workbench/cameraBookmarks';
import { isPlanarMacDensifyEnabled } from '../simulation/planarDisplayBlit';
import { PanelIcon } from './ControlPrimitives';

export interface ViewportToolbarToolsProps {
  audioControl?:ReactNode;
  isVolume: boolean;
  followEnabled: boolean;
  onFollowChange?: (enabled: boolean) => void;
  freeFly: boolean;
  wizardOpen: boolean;
  mac: number;
  bookmarks: CameraBookmarksState;
  onStoreBookmark: (id: CameraBookmarkId) => void;
  onApplyBookmark: (id: CameraBookmarkId) => void;
  onToggleFreeFly: () => void;
  onCapture: () => void;
  exportMenuOpen?: boolean;
  onExportMenu?: () => void;
  exportButtonRef?: Ref<HTMLButtonElement>;
}

export function ViewportToolbarTools({
  audioControl,
  isVolume,
  followEnabled,
  onFollowChange,
  freeFly,
  wizardOpen,
  mac,
  bookmarks,
  onStoreBookmark,
  onApplyBookmark,
  onToggleFreeFly,
  onCapture,
  exportMenuOpen = false,
  onExportMenu,
  exportButtonRef,
}: ViewportToolbarToolsProps) {
  return (
    <div className="viewport-camera-overlay__tools">
      <div className="viewport-camera-overlay__marks" role="group" aria-label="Vues A B C">
        {CAMERA_BOOKMARK_IDS.map((id) => {
          const filled = Boolean(isVolume ? bookmarks.volume[id] : bookmarks.planar[id]);
          return (
            <button
              key={id}
              type="button"
              className="viewport-camera-overlay__mark"
              data-active={filled ? 'true' : 'false'}
              data-tip={filled
                ? `Aller au bookmark ${id.toUpperCase()} (${CAMERA_BOOKMARK_IDS.indexOf(id) + 1}) · ⇧ pour écraser`
                : `Mémoriser la vue dans ${id.toUpperCase()} (${CAMERA_BOOKMARK_IDS.indexOf(id) + 1})`}
              aria-label={filled
                ? `Bookmark caméra ${id.toUpperCase()}`
                : `Enregistrer bookmark ${id.toUpperCase()}`}
              aria-keyshortcuts={String(CAMERA_BOOKMARK_IDS.indexOf(id) + 1)}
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
      </div>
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
          aria-keyshortcuts="V"
          aria-pressed={freeFly}
          data-active={freeFly ? 'true' : 'false'}
          onClick={onToggleFreeFly}
        >
          <PanelIcon name="cube" size={14} />
        </button>
      )}
      {!isVolume && (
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
      )}
      <button
        ref={exportButtonRef}
        type="button"
        className={isVolume ? 'viewport-camera-overlay__export' : undefined}
        data-tip={isVolume
          ? 'Choisir une sortie'
          : 'PNG du canvas affiché (pas de densify)'}
        aria-label={isVolume ? 'Exporter' : 'Exporter PNG'}
        aria-expanded={isVolume ? exportMenuOpen : undefined}
        aria-controls={isVolume ? 'viewport-export-menu' : undefined}
        data-active={wizardOpen || exportMenuOpen ? 'true' : 'false'}
        onClick={isVolume && onExportMenu ? onExportMenu : onCapture}
      >
        <PanelIcon name="camera" size={14} />
        {isVolume && <span>Exporter</span>}
      </button>
      {audioControl}
    </div>
  );
}
