import {DEFAULT_VOLUME_INTERACTION_SETTINGS, type VolumeInteractionSettings, type VolumeInteractionTool} from '../interactions/interactionStroke';
import {DEFAULT_BREATH_SETTINGS} from '../interactions/breathGesture';

export function ViewportInteractionSettings({tool,settings,onSettingsChange,settingsId,radiusLabelId,intensityLabelId,
  matchHeight,matchMinimum,matchMaximum,onMatchHeightChange}: {
  tool:VolumeInteractionTool; settings:VolumeInteractionSettings; onSettingsChange(value:VolumeInteractionSettings):void;
  settingsId:string; radiusLabelId:string; intensityLabelId:string;
  matchHeight:number; matchMinimum:number; matchMaximum:number; onMatchHeightChange?:(value:number)=>void;
}) {
  return <>
          {tool==='match' && onMatchHeightChange && <label>
            <span>Hauteur <span aria-hidden="true">{matchHeight.toFixed(2)} u</span></span>
            <input type="range" aria-label="Hauteur de l’allumette" min={matchMinimum} max={matchMaximum} step="0.05"
              value={matchHeight} aria-valuetext={`${matchHeight.toFixed(2)} unités monde`}
              onChange={event=>onMatchHeightChange(Number(event.currentTarget.value))} />
          </label>}
          <label>
            <span id={radiusLabelId}>
              {tool==='match'?'Rayon visuel':'Rayon'} <span aria-hidden="true">{settings.radius.toFixed(2)} {tool==='match'?'u':'m'}</span>
            </span>
            <input
              type="range"
              min={tool==='breath'?'0.1':'0.05'}
              max="3"
              step="0.05"
              value={settings.radius}
              aria-labelledby={radiusLabelId}
              aria-valuetext={`${settings.radius.toFixed(2)} ${tool==='match'?'unités monde':'mètres'}`}
              onChange={(event) => onSettingsChange({
                ...settings,
                radius: Number(event.currentTarget.value),
              })}
            />
          </label>
          {tool!=='match' && <label>
            <span id={intensityLabelId}>
              Intensité <span aria-hidden="true">{settings.amountPerSecond.toFixed(2)}</span>
            </span>
            <input
              type="range"
              min="0.05"
              max="4"
              step="0.05"
              value={settings.amountPerSecond}
              aria-labelledby={intensityLabelId}
              aria-valuetext={settings.amountPerSecond.toFixed(2)}
              onChange={(event) => onSettingsChange({
                ...settings,
                amountPerSecond: Number(event.currentTarget.value),
              })}
            />
          </label>}
          {tool === 'flamethrower' && <label className="viewport-interaction-palette__shake">
            <input type="checkbox" checked={settings.cameraShake === true}
              onChange={event => onSettingsChange({ ...settings, cameraShake: event.currentTarget.checked })}
              aria-describedby={`${settingsId}-shake-help`} />
            <span>Tremblement de caméra</span>
          </label>}
          {tool === 'flamethrower' && <p id={`${settingsId}-shake-help`}>Désactivé si vous réduisez les animations.</p>}
          <button
            type="button"
            className="viewport-interaction-palette__reset"
            data-tip="Réinitialiser rayon et intensité"
            onClick={() => onSettingsChange(tool==='breath'?DEFAULT_BREATH_SETTINGS:DEFAULT_VOLUME_INTERACTION_SETTINGS)}
          >
            Valeurs par défaut
          </button>
          <p>{tool==='breath'
            ? 'Glissez dans la profondeur de la sélection, puis relâchez. Le souffle dévie visuellement le fluide pendant 0,4 s de simulation. Au clavier, le bouton souffle vers la droite de la vue.'
            :tool==='match'
            ? 'Allumage visuel par proximité — pas un transfert de chaleur simulé. Molette : hauteur ; Alt ou clic droit : caméra.'
            : 'Le rayon règle le geste local. Le carburant reste au sol jusqu’à ce qu’une flamme le touche. Réaction visuelle, pas une chimie C1.'}</p>
  </>;
}
