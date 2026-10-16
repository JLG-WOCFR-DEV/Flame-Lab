import { VolumeFlowForces } from './VolumeFlowForces';
import { DialRoot } from 'dialkit';
import type { VolumeControls } from '../../types';
import type { WorkbenchAudienceMode } from '../../workbench/workbenchPreferences';
import { VolumeDialBridge } from '../VolumeDialBridge';
import { type VolumeControlChange } from '../volumePanelShared';

export function VolumeSimulationCategory({
  controls,
  onChange,
  audienceMode = 'lab',
  disabled = false,
}: {
  disabled?: boolean;
  controls: VolumeControls;
  onChange: VolumeControlChange;
  audienceMode?: WorkbenchAudienceMode;
}) {
  const creation = audienceMode === 'creation';
  return (
    <div className="dialkit-control-card">
      <VolumeFlowForces controls={controls} onChange={onChange} disabled={disabled} />
      <label className="select-row">
        <span>Transport</span>
        <select
          aria-label="Transport du feu et de la fumée"
          aria-describedby="volume-advection-help"
          value={controls.advectionScheme}
          onChange={(event) => {
            const scheme = event.currentTarget.value;
            if (
              (scheme === 'semi-lagrangian' || scheme === 'maccormack')
              && scheme !== controls.advectionScheme
            ) {
              onChange('advectionScheme', scheme);
            }
          }}
        >
          <option value="semi-lagrangian">Stable · plus doux</option>
          <option value="maccormack">Détaillé · expérimental</option>
        </select>
      </label>
      <p id="volume-advection-help" className="control-note control-note--compact">
        {creation
          ? 'Détaillé préserve davantage les détails, avec un coût GPU plus élevé. Il peut accentuer le bruit.'
          : 'MacCormack corrige la densité et la température : +2 passes par sous-pas, donc un coût GPU plus élevé. Il peut accentuer le bruit.'}
      </p>
      {creation && (
        <p className="control-note control-note--compact">
          Débit, densité et chaleur : Source VFX.
        </p>
      )}
      <div className="dialkit-inline-host" data-folder="Fluide">
        <VolumeDialBridge
          key={audienceMode}
          controls={controls}
          onChange={onChange}
          folder="Fluide"
          audienceMode={audienceMode}
        />
        <DialRoot mode="inline" theme="dark" productionEnabled defaultOpen />
      </div>
    </div>
  );
}
