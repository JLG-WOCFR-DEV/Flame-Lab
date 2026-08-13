import { DialRoot } from 'dialkit';
import type { VolumeControls } from '../../types';
import { ControlHelp, ResetButton } from '../ControlPrimitives';
import { VolumeDialBridge } from '../VolumeDialBridge';
import { VOLUME_CONTROL_GROUPS } from '../volumeControlConfig';
import {
  applyVolumeControlGroup,
  type VolumeControlChange,
} from '../volumePanelShared';

export function VolumeSimulationCategory({
  controls,
  onChange,
}: {
  controls: VolumeControls;
  onChange: VolumeControlChange;
}) {
  return (
    <div className="dialkit-control-card">
      <div className="dialkit-control-card__header">
        <div className="dialkit-control-card__heading">
          <div className="dialkit-control-card__heading-row">
            <h3>Fluide et émission</h3>
            <ControlHelp
              label="Aide · fluide"
              tip="Dynamique, durées de vie et valeurs par défaut des nouveaux émetteurs. Vitesse de simulation = barre app. Couper l’injection ≠ extinction physique."
            />
          </div>
        </div>
      </div>
      <div className="dialkit-inline-host" data-folder="Fluide">
        <VolumeDialBridge controls={controls} onChange={onChange} folder="Fluide" />
        <DialRoot mode="inline" theme="dark" productionEnabled defaultOpen />
      </div>
      <div className="dialkit-reset-row" aria-label="Réinitialiser un groupe fluide">
        <span>Réinitialiser</span>
        <ResetButton label="Dynamique" onClick={() => applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.fluidDynamics)} />
        <ResetButton label="Durées" onClick={() => applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.fluidLifespan)} />
        <ResetButton label="Émission" onClick={() => applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.fluidEmission)} />
      </div>
    </div>
  );
}
