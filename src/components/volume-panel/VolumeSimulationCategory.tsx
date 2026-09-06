import { DialRoot } from 'dialkit';
import type { VolumeControls } from '../../types';
import type { WorkbenchAudienceMode } from '../../workbench/workbenchPreferences';
import { VolumeDialBridge } from '../VolumeDialBridge';
import { type VolumeControlChange } from '../volumePanelShared';

export function VolumeSimulationCategory({
  controls,
  onChange,
  audienceMode = 'lab',
}: {
  controls: VolumeControls;
  onChange: VolumeControlChange;
  audienceMode?: WorkbenchAudienceMode;
}) {
  return (
    <div className="dialkit-control-card">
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
