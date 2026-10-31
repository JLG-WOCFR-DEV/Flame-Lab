import { useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { DialStore, useDialKitController } from 'dialkit';
import type { FlameControls } from '../types';
import type { WorkbenchAudienceMode } from '../workbench/workbenchPreferences';
import {
  descriptorDialKey,
  descriptorDialRange,
  descriptorEpsilon,
  PLANAR_PARAMETER_DESCRIPTORS,
  shouldHideAdvancedForAudience,
  type NumericParameterDescriptor,
} from './parameterDescriptors';
import {
  DialKitAccessibleSliderLayer,
  SliderPrimitive,
} from './ControlPrimitives';

/**
 * DialKit 1.4.3 is an authoring/pointer surface only: its div slider does not
 * provide the native keyboard/ARIA contract. This bridge therefore renders a
 * native SliderPrimitive layer as the sole semantic slider surface.
 * Host CSS (scrollport, overlay, label/value lanes) lives in
 * `src/styles/dialkit-host.css` — do not re-import vendor CSS here.
 */

export type PlanarDialFolder = 'Fluide' | 'Rendu';

interface PlanarDialBridgeProps {
  controls: FlameControls;
  onChange: <Key extends keyof FlameControls>(
    key: Key,
    value: FlameControls[Key],
  ) => void;
  folder: PlanarDialFolder;
  audienceMode?: WorkbenchAudienceMode;
}

function nearlyEqual(a: number, b: number, eps = 1e-4): boolean {
  return Math.abs(a - b) <= eps;
}

const PLANAR_DIAL_PANEL_IDS: Record<PlanarDialFolder, string> = {
  Fluide: 'flame-lab-planar-fluid',
  Rendu: 'flame-lab-planar-render',
};

type PlanarDialSliderKey = keyof typeof PLANAR_PARAMETER_DESCRIPTORS;

const PLANAR_DIAL_SLIDER_KEYS = {
  Fluide: [
    'fuelRate',
    'fuelWidth',
    'sourceVelocity',
    'sourceTemperature',
    'buoyancy',
    'vorticity',
    'smokeTurbulence',
    'wind',
    'burnRate',
    'heatRelease',
    'cooling',
    'velocityDissipation',
    'scalarDissipation',
  ],
  Rendu: [
    'flameBrightness',
    'smokeAbsorption',
    'smokeShadow',
    'exposure',
  ],
} as const satisfies Record<PlanarDialFolder, readonly PlanarDialSliderKey[]>;

function filterPlanarDialConfig<T extends Record<string, unknown>>(
  config: T,
  audienceMode: WorkbenchAudienceMode,
): T {
  if (audienceMode !== 'creation') return config;
  const hidden = new Set(
    Object.values(PLANAR_PARAMETER_DESCRIPTORS)
      .filter((descriptor) => shouldHideAdvancedForAudience(descriptor, audienceMode))
      .flatMap((descriptor) => [descriptorDialKey(descriptor), descriptor.dialKey]),
  );
  return Object.fromEntries(
    Object.entries(config).filter(([key]) => !hidden.has(key)),
  ) as T;
}

export function PlanarDialBridge({
  controls,
  onChange,
  folder,
  audienceMode = 'lab',
}: PlanarDialBridgeProps) {
  const config = useMemo(() => {
    const d = PLANAR_PARAMETER_DESCRIPTORS;
    const raw = folder === 'Fluide'
      ? {
        [descriptorDialKey(d.fuelRate)]: descriptorDialRange(d.fuelRate, controls.fuelRate),
        [descriptorDialKey(d.fuelWidth)]: descriptorDialRange(d.fuelWidth, controls.fuelWidth),
        [descriptorDialKey(d.sourceVelocity)]: descriptorDialRange(d.sourceVelocity, controls.sourceVelocity),
        [descriptorDialKey(d.sourceTemperature)]: descriptorDialRange(d.sourceTemperature, controls.sourceTemperature),
        [descriptorDialKey(d.buoyancy)]: descriptorDialRange(d.buoyancy, controls.buoyancy),
        [descriptorDialKey(d.vorticity)]: descriptorDialRange(d.vorticity, controls.vorticity),
        [descriptorDialKey(d.smokeTurbulence)]: descriptorDialRange(d.smokeTurbulence, controls.smokeTurbulence),
        [descriptorDialKey(d.wind)]: descriptorDialRange(d.wind, controls.wind),
        [descriptorDialKey(d.burnRate)]: descriptorDialRange(d.burnRate, controls.burnRate),
        [descriptorDialKey(d.heatRelease)]: descriptorDialRange(d.heatRelease, controls.heatRelease),
        [descriptorDialKey(d.cooling)]: descriptorDialRange(d.cooling, controls.cooling),
        [descriptorDialKey(d.velocityDissipation)]: descriptorDialRange(d.velocityDissipation, controls.velocityDissipation),
        [descriptorDialKey(d.scalarDissipation)]: descriptorDialRange(d.scalarDissipation, controls.scalarDissipation),
      } as const
      : {
        [descriptorDialKey(d.flameBrightness)]: descriptorDialRange(d.flameBrightness, controls.flameBrightness),
        [descriptorDialKey(d.smokeAbsorption)]: descriptorDialRange(d.smokeAbsorption, controls.smokeAbsorption),
        [descriptorDialKey(d.smokeShadow)]: descriptorDialRange(d.smokeShadow, controls.smokeShadow),
        [descriptorDialKey(d.exposure)]: descriptorDialRange(d.exposure, controls.exposure),
      } as const;
    return filterPlanarDialConfig(raw, audienceMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder, audienceMode]);

  const panelId = PLANAR_DIAL_PANEL_IDS[folder];
  const dial = useDialKitController(folder, config as never, { id: panelId });
  const applyingExternal = useRef(false);
  const lastSignature = useRef('');

  useEffect(() => {
    let signature = '';
    let values: Record<string, number> = {};
    if (folder === 'Fluide') {
      const d = PLANAR_PARAMETER_DESCRIPTORS;
      signature = [
        controls.fuelRate,
        controls.fuelWidth,
        controls.sourceVelocity,
        controls.sourceTemperature,
        controls.buoyancy,
        controls.vorticity,
        controls.wind,
        controls.burnRate,
        controls.heatRelease,
        controls.cooling,
        controls.velocityDissipation,
        controls.scalarDissipation,
        controls.smokeTurbulence,
      ].join('|');
      values = {
        [descriptorDialKey(d.fuelRate)]: controls.fuelRate,
        [descriptorDialKey(d.fuelWidth)]: controls.fuelWidth,
        [descriptorDialKey(d.sourceVelocity)]: controls.sourceVelocity,
        [descriptorDialKey(d.sourceTemperature)]: controls.sourceTemperature,
        [descriptorDialKey(d.buoyancy)]: controls.buoyancy,
        [descriptorDialKey(d.vorticity)]: controls.vorticity,
        [descriptorDialKey(d.wind)]: controls.wind,
        [descriptorDialKey(d.burnRate)]: controls.burnRate,
        [descriptorDialKey(d.heatRelease)]: controls.heatRelease,
        [descriptorDialKey(d.cooling)]: controls.cooling,
        [descriptorDialKey(d.velocityDissipation)]: controls.velocityDissipation,
        [descriptorDialKey(d.scalarDissipation)]: controls.scalarDissipation,
        [descriptorDialKey(d.smokeTurbulence)]: controls.smokeTurbulence,
      };
    } else {
      const d = PLANAR_PARAMETER_DESCRIPTORS;
      signature = [
        controls.flameBrightness,
        controls.smokeAbsorption,
        controls.smokeShadow,
        controls.exposure,
      ].join('|');
      values = {
        [descriptorDialKey(d.flameBrightness)]: controls.flameBrightness,
        [descriptorDialKey(d.smokeAbsorption)]: controls.smokeAbsorption,
        [descriptorDialKey(d.smokeShadow)]: controls.smokeShadow,
        [descriptorDialKey(d.exposure)]: controls.exposure,
      };
    }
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
    const v = dial.getValues() as Record<string, number>;
    const push = (
      descriptor: NumericParameterDescriptor,
      key: keyof FlameControls,
      value: unknown,
      current: number,
    ) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) return;
      if (!nearlyEqual(value, current, descriptorEpsilon(descriptor))) {
        onChange(key, value as never);
      }
    };
    if (folder === 'Fluide') {
      const d = PLANAR_PARAMETER_DESCRIPTORS;
      push(d.fuelRate, 'fuelRate', v[descriptorDialKey(d.fuelRate)], controls.fuelRate);
      push(d.fuelWidth, 'fuelWidth', v[descriptorDialKey(d.fuelWidth)], controls.fuelWidth);
      push(d.sourceVelocity, 'sourceVelocity', v[descriptorDialKey(d.sourceVelocity)], controls.sourceVelocity);
      push(d.sourceTemperature, 'sourceTemperature', v[descriptorDialKey(d.sourceTemperature)], controls.sourceTemperature);
      push(d.buoyancy, 'buoyancy', v[descriptorDialKey(d.buoyancy)], controls.buoyancy);
      push(d.vorticity, 'vorticity', v[descriptorDialKey(d.vorticity)], controls.vorticity);
      push(d.wind, 'wind', v[descriptorDialKey(d.wind)], controls.wind);
      push(d.burnRate, 'burnRate', v[descriptorDialKey(d.burnRate)], controls.burnRate);
      push(d.heatRelease, 'heatRelease', v[descriptorDialKey(d.heatRelease)], controls.heatRelease);
      push(d.cooling, 'cooling', v[descriptorDialKey(d.cooling)], controls.cooling);
      push(d.velocityDissipation, 'velocityDissipation', v[descriptorDialKey(d.velocityDissipation)], controls.velocityDissipation);
      push(d.scalarDissipation, 'scalarDissipation', v[descriptorDialKey(d.scalarDissipation)], controls.scalarDissipation);
      push(d.smokeTurbulence, 'smokeTurbulence', v[descriptorDialKey(d.smokeTurbulence)], controls.smokeTurbulence);
    } else {
      const d = PLANAR_PARAMETER_DESCRIPTORS;
      push(d.flameBrightness, 'flameBrightness', v[descriptorDialKey(d.flameBrightness)], controls.flameBrightness);
      push(d.smokeAbsorption, 'smokeAbsorption', v[descriptorDialKey(d.smokeAbsorption)], controls.smokeAbsorption);
      push(d.smokeShadow, 'smokeShadow', v[descriptorDialKey(d.smokeShadow)], controls.smokeShadow);
      push(d.exposure, 'exposure', v[descriptorDialKey(d.exposure)], controls.exposure);
    }
  });

  useEffect(
    () => DialStore.subscribe(panelId, propagateDialChange),
    [panelId],
  );

  return (
    <DialKitAccessibleSliderLayer label={`${folder} : réglages clavier`}>
      {PLANAR_DIAL_SLIDER_KEYS[folder]
        .filter((key) => !shouldHideAdvancedForAudience(
          PLANAR_PARAMETER_DESCRIPTORS[key],
          audienceMode,
        ))
        .map((key) => {
        const descriptor = PLANAR_PARAMETER_DESCRIPTORS[key];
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
