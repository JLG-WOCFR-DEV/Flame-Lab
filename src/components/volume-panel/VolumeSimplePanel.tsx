import { useRef } from 'react';
import { usePanelShellWheelScroll } from '../../hooks/usePanelShellWheelScroll';
import { VOLUME_LOOK_PRESETS } from '../../workbench/lookPresets';
import { patchSimpleWind, readSimpleWind } from '../../workbench/simpleWind';
import { Slider } from '../ControlPrimitives';
import { VOLUME_QUALITY_OPTIONS } from '../volumeQualityOptions';
import type { VolumeControls } from '../../types';
import type { VolumeControlPanelFlatProps } from './volumePanelProps';
import { VolumeRealismNotice } from './VolumeRealismNotice';

/** Seven native controls; the full inspector lives behind Expert. */
export function VolumeSimplePanel(props: VolumeControlPanelFlatProps) {
  const shell = useRef<HTMLDivElement | null>(null);
  usePanelShellWheelScroll(shell);
  const emitter = props.emitterScene.emitters.find(item => item.id === props.emitterScene.selectedEmitterId)
    ?? props.emitterScene.emitters[0];
  const wind = readSimpleWind(props.controls);
  const source = emitter?.settings;
  const updateSource = (patch: Parameters<typeof props.onEmitterSettingsChange>[1]) => {
    if (emitter && !props.sceneBusy) props.onEmitterSettingsChange(emitter.id, patch);
  };
  const updateWind = (patch: { strength?: number; direction?: number }) => {
    if (props.sceneBusy) return;
    const forces = patchSimpleWind(props.controls, patch);
    if (forces) props.onChange('flowForces', forces);
  };
  const look = VOLUME_LOOK_PRESETS.find(preset => Object.entries(preset.patch)
    .every(([key, value]) => props.controls[key as keyof VolumeControls] === value));
  const finishGesture = (target: EventTarget | null) => {
    if (target instanceof HTMLInputElement && target.type === 'range') props.onHistoryGestureEnd?.();
  };
  return (
    <div ref={shell} className="panel-shell panel-shell--simple" data-audience="creation"
      aria-busy={props.sceneBusy}
      onPointerDownCapture={event => {
        if (event.target instanceof HTMLInputElement && event.target.type === 'range') props.onHistoryGestureStart?.();
      }}
      onPointerUpCapture={event => finishGesture(event.target)}
      onPointerCancelCapture={event => finishGesture(event.target)}
      onBlurCapture={event => finishGesture(event.target)}
      onKeyDownCapture={event => {
        if (event.target instanceof HTMLInputElement && event.target.type === 'range') props.onHistoryGestureStart?.();
      }}
      onKeyUpCapture={event => finishGesture(event.target)}>
      <div className="panel-shell__main">
        <div className="panel-shell__chrome panel-shell__chrome--compact">
          <h2 className="panel-shell__title">Réglages simples</h2>
          <VolumeRealismNotice realism={props.realism} />
          <p className="control-note">Feu visuel · {emitter?.model.name ?? 'aucune source sélectionnée'}</p>
        </div>
        <div className="panel-shell__scroll volume-simple-panel">
          <fieldset disabled={props.sceneBusy}>
            <legend>Feu</legend>
            <Slider label="Intensité" value={props.controls.fireIntensity} min={0} max={80} step={0.5} digits={1}
              onChange={value => props.onChange('fireIntensity', value)} />
            <Slider label="Taille · débit" value={source?.surfaceEmissionRate ?? 0} min={0} max={2} step={0.01}
              disabled={!source} onChange={value => updateSource({ surfaceEmissionRate: value })} />
            <label className="select-row"><span>Couleur et rendu</span>
              <select value={look?.id ?? ''} aria-label="Couleur et rendu" onChange={event => {
                const preset = VOLUME_LOOK_PRESETS.find(item => item.id === event.currentTarget.value);
                if (preset) for (const [key, value] of Object.entries(preset.patch)) {
                  props.onChange(key as keyof VolumeControls, value as never);
                }
              }}>
                <option value="" disabled>Look de la scène</option>
                {VOLUME_LOOK_PRESETS.map(preset => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
              </select>
            </label>
            <Slider label="Fumée" value={source?.smokeDensity ?? 0} min={0} max={20} step={0.05}
              disabled={!source} onChange={value => updateSource({ smokeDensity: value })} />
          </fieldset>
          <fieldset disabled={props.sceneBusy || !wind.available}>
            <legend>Vent</legend>
            <Slider label="Force du vent" value={wind.strength} min={-20} max={20} step={0.1} digits={1}
              onChange={strength => updateWind({ strength })} />
            <Slider label="Direction du vent" value={wind.direction} min={0} max={360} step={5} digits={0} unit="°"
              valueText={value => `${value.toFixed(0)} degrés, 0 vers la droite, 90 vers l’avant`}
              onChange={direction => updateWind({ direction })} />
          </fieldset>
          <p className="control-note control-note--compact">{wind.available
            ? 'Vent visuel horizontal, pendant une heure simulée. Les autres forces se règlent en Expert.'
            : 'Les huit forces sont déjà utilisées. Libérez une place en Expert pour ajouter ce vent.'}</p>
          <fieldset disabled={props.sceneBusy}>
            <legend>Qualité</legend>
            <label className="select-row"><span>Profil</span>
              <select value={props.quality} aria-label="Profil de qualité" onChange={event => {
                const option = VOLUME_QUALITY_OPTIONS.find(item => item.id === event.currentTarget.value);
                if (option) props.onQualityChange(option.id);
              }}>
                {VOLUME_QUALITY_OPTIONS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
            </label>
          </fieldset>
        </div>
      </div>
    </div>
  );
}
