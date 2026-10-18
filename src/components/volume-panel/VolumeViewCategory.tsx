import type { VolumeControls } from '../../types';
import type { ViewportAppearance } from '../../viewport/viewportAppearance';
import { ViewportAppearanceControls } from '../ViewportAppearanceControls';
import { ControlSection, ResetButton } from '../ControlPrimitives';
import { VOLUME_CONTROL_GROUPS } from '../volumeControlConfig';
import { applyVolumeControlGroup, type VolumeControlChange } from '../volumePanelShared';

interface VolumeViewCategoryProps {
  controls: VolumeControls;
  onChange: VolumeControlChange;
  viewportAppearance: ViewportAppearance;
  onViewportAppearanceChange: (appearance: ViewportAppearance) => void;
}

/** Stage dressing only: backdrop + viewport helpers. Not volume look. */
export function VolumeViewCategory({
  controls,
  onChange,
  viewportAppearance,
  onViewportAppearanceChange,
}: VolumeViewCategoryProps) {
  return (
    <>
      <ViewportAppearanceControls
        appearance={viewportAppearance}
        onChange={onViewportAppearanceChange}
      />

      <ControlSection
        title="Aides de scène"
        hint="Affichage seulement : n’altère ni l’émission ni le solveur."
        action={<ResetButton label="Réinit." onClick={() => applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.view)} />}
      >
        <label className="toggle-row" data-tip="Boîte filaire du volume au sol du volume fluide">
          <span>Limites du volume</span>
          <input
            type="checkbox"
            checked={controls.showDomainBounds}
            onChange={(event) => onChange('showDomainBounds', event.currentTarget.checked)}
          />
        </label>
        <label className="toggle-row" data-tip="Quadrillage du sol, indépendant des limites du volume.">
          <span>Grille du sol</span>
          <input type="checkbox" checked={controls.showFloorGrid}
            onChange={(event) => onChange('showFloorGrid', event.currentTarget.checked)} />
        </label>
        <label className="toggle-row" data-tip="Axes monde au centre du plancher : X rouge, Y vert, Z bleu. Affichage seulement.">
          <span>Axes monde</span>
          <input
            type="checkbox"
            checked={Boolean(controls.showWorldAxes)}
            onChange={(event) => onChange('showWorldAxes', event.currentTarget.checked)}
          />
        </label>
        <label className="toggle-row" data-tip="Masque le mesh solide sans arrêter l’émission">
          <span>Meshes émetteurs</span>
          <input
            type="checkbox"
            checked={controls.showEmitterMeshes !== false}
            onChange={(event) => onChange('showEmitterMeshes', event.currentTarget.checked)}
          />
        </label>
        <label className="toggle-row" data-tip="Wireframe pour lire le contact au plancher">
          <span>Contours des sources</span>
          <input
            type="checkbox"
            checked={controls.showEmitterWireframe !== false}
            onChange={(event) => onChange('showEmitterWireframe', event.currentTarget.checked)}
          />
        </label>
        <label className="toggle-row" data-tip="Suivi doux du pivot (inactif en vol libre V) — aussi dans l’overlay caméra">
          <span>Caméra suit l’émetteur</span>
          <input
            type="checkbox"
            checked={controls.cameraFollowEmitter}
            onChange={(event) => onChange('cameraFollowEmitter', event.currentTarget.checked)}
          />
        </label>
        <label className="select-row" data-tip="Point visé pendant le suivi : pied de flamme ou sommet du panache">
          <span>Ancre de suivi</span>
          <select
            value={controls.cameraFollowAnchor === 'tip' ? 'tip' : 'base'}
            disabled={!controls.cameraFollowEmitter}
            onChange={(event) => onChange(
              'cameraFollowAnchor',
              event.currentTarget.value === 'tip' ? 'tip' : 'base',
            )}
          >
            <option value="base">Base de la flamme</option>
            <option value="tip">Sommet du panache</option>
          </select>
        </label>
      </ControlSection>
    </>
  );
}
