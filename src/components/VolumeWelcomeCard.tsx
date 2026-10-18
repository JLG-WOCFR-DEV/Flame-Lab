import { PanelIcon } from './ControlPrimitives';
import type { VolumeInteractionTool } from '../interactions/interactionStroke';

export function VolumeWelcomeCard({ tool, disabled, onToolChange, onExplore }: {
  tool: VolumeInteractionTool;
  disabled: boolean;
  onToolChange(tool: VolumeInteractionTool): void;
  onExplore(): void;
}) {
  return (
    <section className="volume-welcome" aria-labelledby="volume-welcome-title">
      <h2 id="volume-welcome-title">Foyer de bois</h2>
      <p>Choisissez un outil, puis maintenez le clic dans la scène. Ces effets sont visuels.</p>
      <div className="volume-welcome__tools">
        <button type="button" className="secondary-button" aria-pressed={tool === 'flamethrower'}
          disabled={disabled} onClick={() => onToolChange('flamethrower')}>
          <PanelIcon name="spray" /> Lance-flammes
        </button>
        <button type="button" className="secondary-button" aria-pressed={tool === 'water'}
          disabled={disabled} onClick={() => onToolChange('water')}>
          <PanelIcon name="droplet" /> Arroser
        </button>
      </div>
      <button type="button" className="text-button" disabled={disabled} onClick={onExplore}>Explorer les réglages</button>
    </section>
  );
}
