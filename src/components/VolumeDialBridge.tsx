/**
 * DialKit bridge for Volume3D continuous parameters.
 * Config/sync live in `volumeDialConfig.ts` so this file stays a thin controller.
 * Pointer chrome only — keyboard/ARIA live on SliderPrimitive.
 * Host CSS: `src/styles/dialkit-host.css` (loaded once from main.tsx).
 */

import { useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { DialStore, useDialKitController } from 'dialkit';
import type { VolumeControls } from '../types';
import type { WorkbenchAudienceMode } from '../workbench/workbenchPreferences';
import {
  shouldHideAdvancedForAudience,
  VOLUME_PARAMETER_DESCRIPTORS,
} from './parameterDescriptors';
import {
  DialKitAccessibleSliderLayer,
  SliderPrimitive,
} from './ControlPrimitives';
import {
  applyVolumeDialValues,
  collectVolumeDialSnapshot,
  filterDialTree,
  VOLUME_DIAL_PANEL_IDS,
  VOLUME_DIAL_SLIDER_KEYS,
  volumeDialConfig,
  type VolumeDialFolder,
} from './volumeDialConfig';

export type { VolumeDialFolder } from './volumeDialConfig';
export { VOLUME_DIAL_SLIDER_KEYS } from './volumeDialConfig';
export { VolumeLookExtras } from './VolumeLookExtras';

interface VolumeDialBridgeProps {
  controls: VolumeControls;
  onChange: <Key extends keyof VolumeControls>(
    key: Key,
    value: VolumeControls[Key],
  ) => void;
  folder: VolumeDialFolder;
  audienceMode?: WorkbenchAudienceMode;
}

export function VolumeDialBridge({
  controls,
  onChange,
  folder,
  audienceMode = 'lab',
}: VolumeDialBridgeProps) {
  const config = useMemo(() => {
    const raw = volumeDialConfig(folder, controls);
    return filterDialTree(raw, audienceMode) as typeof raw;
    // Structure once per folder/audience mount; values pushed via setValues.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder, audienceMode]);

  const panelId = VOLUME_DIAL_PANEL_IDS[folder];
  const dial = useDialKitController(folder, config as never, { id: panelId });
  const applyingExternal = useRef(false);
  const lastSignature = useRef('');

  useEffect(() => {
    const { signature, values } = collectVolumeDialSnapshot(folder, controls);
    if (signature === lastSignature.current) return;
    lastSignature.current = signature;
    applyingExternal.current = true;
    dial.setValues(values as never);
    queueMicrotask(() => {
      applyingExternal.current = false;
    });
  }, [controls, dial, folder]);

  const propagateDialChange = useEffectEvent(() => {
    if (applyingExternal.current) return;
    applyVolumeDialValues(
      folder,
      dial.getValues() as Record<string, unknown>,
      controls,
      onChange,
    );
  });

  useEffect(
    () => DialStore.subscribe(panelId, propagateDialChange),
    [panelId],
  );

  return (
    <DialKitAccessibleSliderLayer label={`${folder} : réglages clavier`}>
      {VOLUME_DIAL_SLIDER_KEYS[folder]
        .filter((key) => !shouldHideAdvancedForAudience(
          VOLUME_PARAMETER_DESCRIPTORS[key],
          audienceMode,
        ))
        .map((key) => {
          const descriptor = VOLUME_PARAMETER_DESCRIPTORS[key];
          return (
            <SliderPrimitive
              key={descriptor.id}
              className="dialkit-accessible-slider"
              label={descriptor.label}
              value={controls[key]}
              min={descriptor.min}
              max={descriptor.max}
              step={descriptor.step}
              digits={descriptor.digits}
              unit={descriptor.unit}
              onChange={(value) => onChange(key, value)}
            />
          );
        })}
    </DialKitAccessibleSliderLayer>
  );
}
