/**
 * DialKit bridge for Volume3D continuous parameters.
 * One folder per active category so the inline panel stays focused.
 * Pointer chrome only — keyboard/ARIA live on SliderPrimitive.
 * Host overrides: `src/styles/dialkit-host.css` (loaded once from main.tsx).
 */

import { useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { DialStore, useDialKitController } from 'dialkit';
import type { VolumeControls, VolumeDebugView } from '../types';
import type { WorkbenchAudienceMode } from '../workbench/workbenchPreferences';
import {
  CREATION_HIDES_ADVANCED_PARAMETERS,
  descriptorDialKey,
  descriptorDialRange,
  descriptorEpsilon,
  shouldHideAdvancedForAudience,
  VOLUME_PARAMETER_DESCRIPTORS,
  type NumericParameterDescriptor,
} from './parameterDescriptors';
import {
  DialKitAccessibleSliderLayer,
  SliderPrimitive,
} from './ControlPrimitives';

/** See PlanarDialBridge: DialKit is pointer-only; native sliders carry the semantics. */

export type VolumeDialFolder = 'Fluide' | 'Rendu' | 'Solides';

interface VolumeDialBridgeProps {
  controls: VolumeControls;
  onChange: <Key extends keyof VolumeControls>(
    key: Key,
    value: VolumeControls[Key],
  ) => void;
  folder: VolumeDialFolder;
  audienceMode?: WorkbenchAudienceMode;
}

function nearlyEqual(a: number, b: number, eps = 1e-4): boolean {
  return Math.abs(a - b) <= eps;
}

const VOLUME_DIAL_PANEL_IDS: Record<VolumeDialFolder, string> = {
  Fluide: 'flame-lab-volume-fluid',
  Rendu: 'flame-lab-volume-render',
  Solides: 'flame-lab-volume-solids',
};

type VolumeDialSliderKey = keyof typeof VOLUME_PARAMETER_DESCRIPTORS;

const VOLUME_DIAL_SLIDER_KEYS = {
  Fluide: [
    // simulationSpeed lives only in the app-bar transport (A1).
    'buoyancy',
    'smokeWeight',
    'turbulence',
    'turbulenceDecay',
    'turbulenceFrequency',
    'vorticityConfinement',
    'velocityDamping',
    'smokeLifespan',
    'fireLifespan',
    'smokeDensity',
    'temperature',
    'surfaceEmissionRate',
  ],
  Rendu: [
    'raySteps',
    'renderScale',
    'denoiseStrength',
    'pressureIterations',
    'fireIntensity',
    'glowSpread',
    'exposure',
    'saturation',
    'fireHue',
    'blackbodyTemperatureK',
    'shadowAbsorption',
    'shadowAmbient',
    'multiScattering',
    'bloomStrength',
    'pointLightIntensity',
    'keyLightIntensity',
  ],
  Solides: [
    'collisionSlip',
    'collisionPushOut',
    'collisionMinimumFluidFraction',
    'collisionSmallCellRedistributionStrength',
    'collisionSmallCellMinimumOpenFace',
    'collisionWallCoupling',
  ],
} as const satisfies Record<VolumeDialFolder, readonly VolumeDialSliderKey[]>;

const ADVANCED_DIAL_KEYS = new Set(
  Object.values(VOLUME_PARAMETER_DESCRIPTORS)
    .filter((descriptor) => descriptor.advanced)
    .flatMap((descriptor) => [descriptorDialKey(descriptor), descriptor.dialKey]),
);

const CREATION_HIDDEN_DIAL_NODES = new Set([
  'budgetRendu',
  'projectionFluide',
  'fuméeEtOmbres',
  'lumières',
  'schémaAdvection',
  'adaptationSimulation',
  'politiqueQualité',
  'débruitage',
  'modeComposite',
]);

function filterDialTree(value: unknown, audience: WorkbenchAudienceMode): unknown {
  if (!CREATION_HIDES_ADVANCED_PARAMETERS || audience !== 'creation') return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (ADVANCED_DIAL_KEYS.has(key) || CREATION_HIDDEN_DIAL_NODES.has(key)) continue;
    const filtered = filterDialTree(child, audience);
    if (
      filtered
      && typeof filtered === 'object'
      && !Array.isArray(filtered)
      && Object.keys(filtered as object).length === 0
    ) {
      continue;
    }
    next[key] = filtered;
  }
  return next;
}

function fluidConfig(controls: VolumeControls) {
  const d = VOLUME_PARAMETER_DESCRIPTORS;
  return {
    [descriptorDialKey(d.buoyancy)]: descriptorDialRange(d.buoyancy, controls.buoyancy),
    [descriptorDialKey(d.smokeWeight)]: descriptorDialRange(d.smokeWeight, controls.smokeWeight),
    [descriptorDialKey(d.turbulence)]: descriptorDialRange(d.turbulence, controls.turbulence),
    [descriptorDialKey(d.turbulenceDecay)]: descriptorDialRange(d.turbulenceDecay, controls.turbulenceDecay),
    [descriptorDialKey(d.turbulenceFrequency)]: descriptorDialRange(d.turbulenceFrequency, controls.turbulenceFrequency),
    [descriptorDialKey(d.vorticityConfinement)]: descriptorDialRange(d.vorticityConfinement, controls.vorticityConfinement),
    [descriptorDialKey(d.velocityDamping)]: descriptorDialRange(d.velocityDamping, controls.velocityDamping),
    [descriptorDialKey(d.smokeLifespan)]: descriptorDialRange(d.smokeLifespan, controls.smokeLifespan),
    [descriptorDialKey(d.fireLifespan)]: descriptorDialRange(d.fireLifespan, controls.fireLifespan),
    [descriptorDialKey(d.smokeDensity)]: descriptorDialRange(d.smokeDensity, controls.smokeDensity),
    [descriptorDialKey(d.temperature)]: descriptorDialRange(d.temperature, controls.temperature),
    [descriptorDialKey(d.surfaceEmissionRate)]: descriptorDialRange(d.surfaceEmissionRate, controls.surfaceEmissionRate),
  };
}

function lookConfig(controls: VolumeControls) {
  const d = VOLUME_PARAMETER_DESCRIPTORS;
  return {
    budgetRendu: {
      politiqueQualité: {
        type: 'select' as const,
        options: [
          { value: 'auto', label: 'Auto · rendu adaptatif' },
          { value: 'fixed', label: 'Fixe · valeurs exactes' },
        ],
        default: controls.qualityPolicy,
      },
      [descriptorDialKey(d.raySteps)]: descriptorDialRange(d.raySteps, controls.raySteps),
      [descriptorDialKey(d.renderScale)]: descriptorDialRange(d.renderScale, controls.renderScale),
      débruitage: controls.denoise,
      [descriptorDialKey(d.denoiseStrength)]: descriptorDialRange(d.denoiseStrength, controls.denoiseStrength),
    },
    // All folders start expanded so the panel scrolls as one list — no
    // accordion hunting to reach fire / shadow / post / lights.
    projectionFluide: {
      [descriptorDialKey(d.simulationQuality)]: descriptorDialRange(
        d.simulationQuality,
        controls.simulationQuality,
      ),
      [descriptorDialKey(d.pressureIterations)]: descriptorDialRange(d.pressureIterations, controls.pressureIterations),
      adaptationSimulation: controls.adaptiveSimulationQuality,
      schémaAdvection: {
        type: 'select' as const,
        options: [
          { value: 'semi-lagrangian', label: 'Semi-lagrangien (stable)' },
          { value: 'maccormack', label: 'MacCormack (détaillé, expérimental)' },
        ],
        default: controls.advectionScheme,
      },
    },
    feuEtCouleur: {
      [descriptorDialKey(d.fireIntensity)]: descriptorDialRange(d.fireIntensity, controls.fireIntensity),
      [descriptorDialKey(d.glowSpread)]: descriptorDialRange(d.glowSpread, controls.glowSpread),
      [descriptorDialKey(d.exposure)]: descriptorDialRange(d.exposure, controls.exposure),
      [descriptorDialKey(d.saturation)]: descriptorDialRange(d.saturation, controls.saturation),
      [descriptorDialKey(d.fireHue)]: descriptorDialRange(d.fireHue, controls.fireHue),
      modeCouleurFeu: {
        type: 'select' as const,
        options: [
          { value: 'ramp', label: 'Palette artistique (3 couleurs)' },
          { value: 'blackbody', label: 'Corps noir (physique)' },
        ],
        default: controls.fireColorMode,
      },
      [descriptorDialKey(d.blackbodyTemperatureK)]: descriptorDialRange(d.blackbodyTemperatureK, controls.blackbodyTemperatureK),
      couleurDépart: controls.fireStartColor,
      couleurMilieu: controls.fireMidColor,
      couleurFin: controls.fireEndColor,
    },
    fuméeEtOmbres: {
      [descriptorDialKey(d.shadowAbsorption)]: descriptorDialRange(d.shadowAbsorption, controls.shadowAbsorption),
      [descriptorDialKey(d.shadowAmbient)]: descriptorDialRange(d.shadowAmbient, controls.shadowAmbient),
      [descriptorDialKey(d.multiScattering)]: descriptorDialRange(d.multiScattering, controls.multiScattering),
    },
    postProcess: {
      bloom: controls.bloom,
      [descriptorDialKey(d.bloomStrength)]: descriptorDialRange(d.bloomStrength, controls.bloomStrength),
      modeComposite: {
        type: 'select' as const,
        options: [
          { value: 'legacy', label: 'Classique (max + addition)' },
          { value: 'transmittance', label: 'Transmittance (physique)' },
        ],
        default: controls.compositeMode,
      },
    },
    lumières: {
      [descriptorDialKey(d.pointLightIntensity)]: descriptorDialRange(d.pointLightIntensity, controls.pointLightIntensity),
      [descriptorDialKey(d.keyLightIntensity)]: descriptorDialRange(d.keyLightIntensity, controls.keyLightIntensity),
    },
  };
}

function solidsConfig(controls: VolumeControls) {
  const d = VOLUME_PARAMETER_DESCRIPTORS;
  return {
    [descriptorDialKey(d.collisionSlip)]: descriptorDialRange(d.collisionSlip, controls.collisionSlip),
    [descriptorDialKey(d.collisionPushOut)]: descriptorDialRange(d.collisionPushOut, controls.collisionPushOut),
    [descriptorDialKey(d.collisionMinimumFluidFraction)]: descriptorDialRange(d.collisionMinimumFluidFraction, controls.collisionMinimumFluidFraction),
    [descriptorDialKey(d.collisionSmallCellRedistributionStrength)]: descriptorDialRange(d.collisionSmallCellRedistributionStrength, controls.collisionSmallCellRedistributionStrength),
    [descriptorDialKey(d.collisionSmallCellMinimumOpenFace)]: descriptorDialRange(d.collisionSmallCellMinimumOpenFace, controls.collisionSmallCellMinimumOpenFace),
    [descriptorDialKey(d.collisionWallCoupling)]: descriptorDialRange(d.collisionWallCoupling, controls.collisionWallCoupling),
  };
}

export function VolumeDialBridge({
  controls,
  onChange,
  folder,
  audienceMode = 'lab',
}: VolumeDialBridgeProps) {
  const config = useMemo(() => {
    const raw = folder === 'Fluide'
      ? fluidConfig(controls)
      : folder === 'Rendu'
        ? lookConfig(controls)
        : solidsConfig(controls);
    return filterDialTree(raw, audienceMode) as typeof raw;
    // Structure once per folder/audience mount; values pushed via setValues.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder, audienceMode]);

  const panelId = VOLUME_DIAL_PANEL_IDS[folder];
  const dial = useDialKitController(folder, config as never, { id: panelId });
  const applyingExternal = useRef(false);
  const lastSignature = useRef('');

  useEffect(() => {
    let signature = '';
    let values: Record<string, unknown> = {};

    if (folder === 'Fluide') {
      const d = VOLUME_PARAMETER_DESCRIPTORS;
      signature = [
        controls.buoyancy,
        controls.smokeWeight,
        controls.turbulence,
        controls.turbulenceDecay,
        controls.turbulenceFrequency,
        controls.vorticityConfinement,
        controls.velocityDamping,
        controls.smokeLifespan,
        controls.fireLifespan,
        controls.smokeDensity,
        controls.temperature,
        controls.surfaceEmissionRate,
      ].join('|');
      values = {
        [descriptorDialKey(d.buoyancy)]: controls.buoyancy,
        [descriptorDialKey(d.smokeWeight)]: controls.smokeWeight,
        [descriptorDialKey(d.turbulence)]: controls.turbulence,
        [descriptorDialKey(d.turbulenceDecay)]: controls.turbulenceDecay,
        [descriptorDialKey(d.turbulenceFrequency)]: controls.turbulenceFrequency,
        [descriptorDialKey(d.vorticityConfinement)]: controls.vorticityConfinement,
        [descriptorDialKey(d.velocityDamping)]: controls.velocityDamping,
        [descriptorDialKey(d.smokeLifespan)]: controls.smokeLifespan,
        [descriptorDialKey(d.fireLifespan)]: controls.fireLifespan,
        [descriptorDialKey(d.smokeDensity)]: controls.smokeDensity,
        [descriptorDialKey(d.temperature)]: controls.temperature,
        [descriptorDialKey(d.surfaceEmissionRate)]: controls.surfaceEmissionRate,
      };
    } else if (folder === 'Rendu') {
      const d = VOLUME_PARAMETER_DESCRIPTORS;
      signature = [
        controls.qualityPolicy,
        controls.adaptiveSimulationQuality ? 1 : 0,
        controls.simulationQuality,
        controls.raySteps,
        controls.renderScale,
        controls.pressureIterations,
        controls.fireIntensity,
        controls.glowSpread,
        controls.exposure,
        controls.shadowAbsorption,
        controls.shadowAmbient,
        controls.multiScattering,
        controls.saturation,
        controls.fireHue,
        controls.fireColorMode,
        controls.blackbodyTemperatureK,
        controls.bloomStrength,
        controls.denoiseStrength,
        controls.pointLightIntensity,
        controls.keyLightIntensity,
        controls.fireStartColor,
        controls.fireMidColor,
        controls.fireEndColor,
        controls.denoise ? 1 : 0,
        controls.bloom ? 1 : 0,
        controls.compositeMode,
        controls.advectionScheme,
      ].join('|');
      values = {
        budgetRendu: {
          politiqueQualité: controls.qualityPolicy,
          [descriptorDialKey(d.raySteps)]: controls.raySteps,
          [descriptorDialKey(d.renderScale)]: controls.renderScale,
          débruitage: controls.denoise,
          [descriptorDialKey(d.denoiseStrength)]: controls.denoiseStrength,
        },
        projectionFluide: {
          [descriptorDialKey(d.simulationQuality)]: controls.simulationQuality,
          [descriptorDialKey(d.pressureIterations)]: controls.pressureIterations,
          adaptationSimulation: controls.adaptiveSimulationQuality,
          schémaAdvection: controls.advectionScheme,
        },
        feuEtCouleur: {
          [descriptorDialKey(d.fireIntensity)]: controls.fireIntensity,
          [descriptorDialKey(d.glowSpread)]: controls.glowSpread,
          [descriptorDialKey(d.exposure)]: controls.exposure,
          [descriptorDialKey(d.saturation)]: controls.saturation,
          [descriptorDialKey(d.fireHue)]: controls.fireHue,
          modeCouleurFeu: controls.fireColorMode,
          [descriptorDialKey(d.blackbodyTemperatureK)]: controls.blackbodyTemperatureK,
          couleurDépart: controls.fireStartColor,
          couleurMilieu: controls.fireMidColor,
          couleurFin: controls.fireEndColor,
        },
        fuméeEtOmbres: {
          [descriptorDialKey(d.shadowAbsorption)]: controls.shadowAbsorption,
          [descriptorDialKey(d.shadowAmbient)]: controls.shadowAmbient,
          [descriptorDialKey(d.multiScattering)]: controls.multiScattering,
        },
        postProcess: {
          bloom: controls.bloom,
          [descriptorDialKey(d.bloomStrength)]: controls.bloomStrength,
          modeComposite: controls.compositeMode,
        },
        lumières: {
          [descriptorDialKey(d.pointLightIntensity)]: controls.pointLightIntensity,
          [descriptorDialKey(d.keyLightIntensity)]: controls.keyLightIntensity,
        },
      };
    } else {
      const d = VOLUME_PARAMETER_DESCRIPTORS;
      signature = [
        controls.collisionSlip,
        controls.collisionPushOut,
        controls.collisionMinimumFluidFraction,
        controls.collisionSmallCellRedistributionStrength,
        controls.collisionSmallCellMinimumOpenFace,
        controls.collisionWallCoupling,
      ].join('|');
      values = {
        [descriptorDialKey(d.collisionSlip)]: controls.collisionSlip,
        [descriptorDialKey(d.collisionPushOut)]: controls.collisionPushOut,
        [descriptorDialKey(d.collisionMinimumFluidFraction)]: controls.collisionMinimumFluidFraction,
        [descriptorDialKey(d.collisionSmallCellRedistributionStrength)]: controls.collisionSmallCellRedistributionStrength,
        [descriptorDialKey(d.collisionSmallCellMinimumOpenFace)]: controls.collisionSmallCellMinimumOpenFace,
        [descriptorDialKey(d.collisionWallCoupling)]: controls.collisionWallCoupling,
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
    const v = dial.getValues() as Record<string, unknown>;
    const pushNumber = (
      descriptor: NumericParameterDescriptor,
      key: keyof VolumeControls,
      value: unknown,
      current: number,
    ) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) return;
      if (!nearlyEqual(value, current, descriptorEpsilon(descriptor))) {
        onChange(key, value as never);
      }
    };

    if (folder === 'Fluide') {
      const d = VOLUME_PARAMETER_DESCRIPTORS;
      pushNumber(d.buoyancy, 'buoyancy', v[descriptorDialKey(d.buoyancy)], controls.buoyancy);
      pushNumber(d.smokeWeight, 'smokeWeight', v[descriptorDialKey(d.smokeWeight)], controls.smokeWeight);
      pushNumber(d.turbulence, 'turbulence', v[descriptorDialKey(d.turbulence)], controls.turbulence);
      pushNumber(d.turbulenceDecay, 'turbulenceDecay', v[descriptorDialKey(d.turbulenceDecay)], controls.turbulenceDecay);
      pushNumber(d.turbulenceFrequency, 'turbulenceFrequency', v[descriptorDialKey(d.turbulenceFrequency)], controls.turbulenceFrequency);
      pushNumber(d.vorticityConfinement, 'vorticityConfinement', v[descriptorDialKey(d.vorticityConfinement)], controls.vorticityConfinement);
      pushNumber(d.velocityDamping, 'velocityDamping', v[descriptorDialKey(d.velocityDamping)], controls.velocityDamping);
      pushNumber(d.smokeLifespan, 'smokeLifespan', v[descriptorDialKey(d.smokeLifespan)], controls.smokeLifespan);
      pushNumber(d.fireLifespan, 'fireLifespan', v[descriptorDialKey(d.fireLifespan)], controls.fireLifespan);
      pushNumber(d.smokeDensity, 'smokeDensity', v[descriptorDialKey(d.smokeDensity)], controls.smokeDensity);
      pushNumber(d.temperature, 'temperature', v[descriptorDialKey(d.temperature)], controls.temperature);
      pushNumber(d.surfaceEmissionRate, 'surfaceEmissionRate', v[descriptorDialKey(d.surfaceEmissionRate)], controls.surfaceEmissionRate);
    } else if (folder === 'Rendu') {
      const d = VOLUME_PARAMETER_DESCRIPTORS;
      const budgetRendu = (v.budgetRendu as Record<string, unknown> | undefined) ?? {};
      const projectionFluide = (v.projectionFluide as Record<string, unknown> | undefined) ?? {};
      const feuEtCouleur = (v.feuEtCouleur as Record<string, unknown> | undefined) ?? {};
      const fuméeEtOmbres = (v.fuméeEtOmbres as Record<string, unknown> | undefined) ?? {};
      const postProcess = (v.postProcess as Record<string, unknown> | undefined) ?? {};
      const lumières = (v.lumières as Record<string, unknown> | undefined) ?? {};

      pushNumber(d.raySteps, 'raySteps', budgetRendu[descriptorDialKey(d.raySteps)], controls.raySteps);
      pushNumber(d.renderScale, 'renderScale', budgetRendu[descriptorDialKey(d.renderScale)], controls.renderScale);
      pushNumber(
        d.simulationQuality,
        'simulationQuality',
        projectionFluide[descriptorDialKey(d.simulationQuality)],
        controls.simulationQuality,
      );
      pushNumber(
        d.pressureIterations,
        'pressureIterations',
        projectionFluide[descriptorDialKey(d.pressureIterations)],
        controls.pressureIterations,
      );
      pushNumber(d.fireIntensity, 'fireIntensity', feuEtCouleur[descriptorDialKey(d.fireIntensity)], controls.fireIntensity);
      pushNumber(d.glowSpread, 'glowSpread', feuEtCouleur[descriptorDialKey(d.glowSpread)], controls.glowSpread);
      pushNumber(d.exposure, 'exposure', feuEtCouleur[descriptorDialKey(d.exposure)], controls.exposure);
      pushNumber(d.shadowAbsorption, 'shadowAbsorption', fuméeEtOmbres[descriptorDialKey(d.shadowAbsorption)], controls.shadowAbsorption);
      pushNumber(d.shadowAmbient, 'shadowAmbient', fuméeEtOmbres[descriptorDialKey(d.shadowAmbient)], controls.shadowAmbient);
      pushNumber(d.multiScattering, 'multiScattering', fuméeEtOmbres[descriptorDialKey(d.multiScattering)], controls.multiScattering);
      pushNumber(d.saturation, 'saturation', feuEtCouleur[descriptorDialKey(d.saturation)], controls.saturation);
      pushNumber(d.fireHue, 'fireHue', feuEtCouleur[descriptorDialKey(d.fireHue)], controls.fireHue);
      pushNumber(
        d.blackbodyTemperatureK,
        'blackbodyTemperatureK',
        feuEtCouleur[descriptorDialKey(d.blackbodyTemperatureK)],
        controls.blackbodyTemperatureK,
      );
      if (
        (feuEtCouleur.modeCouleurFeu === 'ramp' || feuEtCouleur.modeCouleurFeu === 'blackbody')
        && feuEtCouleur.modeCouleurFeu !== controls.fireColorMode
      ) {
        onChange('fireColorMode', feuEtCouleur.modeCouleurFeu);
      }
      pushNumber(d.bloomStrength, 'bloomStrength', postProcess[descriptorDialKey(d.bloomStrength)], controls.bloomStrength);
      pushNumber(d.denoiseStrength, 'denoiseStrength', budgetRendu[descriptorDialKey(d.denoiseStrength)], controls.denoiseStrength);
      pushNumber(d.pointLightIntensity, 'pointLightIntensity', lumières[descriptorDialKey(d.pointLightIntensity)], controls.pointLightIntensity);
      pushNumber(d.keyLightIntensity, 'keyLightIntensity', lumières[descriptorDialKey(d.keyLightIntensity)], controls.keyLightIntensity);
      if (typeof feuEtCouleur.couleurDépart === 'string' && feuEtCouleur.couleurDépart !== controls.fireStartColor) {
        onChange('fireStartColor', feuEtCouleur.couleurDépart);
      }
      if (typeof feuEtCouleur.couleurMilieu === 'string' && feuEtCouleur.couleurMilieu !== controls.fireMidColor) {
        onChange('fireMidColor', feuEtCouleur.couleurMilieu);
      }
      if (typeof feuEtCouleur.couleurFin === 'string' && feuEtCouleur.couleurFin !== controls.fireEndColor) {
        onChange('fireEndColor', feuEtCouleur.couleurFin);
      }
      if (
        (budgetRendu.politiqueQualité === 'auto' || budgetRendu.politiqueQualité === 'fixed')
        && budgetRendu.politiqueQualité !== controls.qualityPolicy
      ) {
        onChange('qualityPolicy', budgetRendu.politiqueQualité);
      }
      if (
        typeof projectionFluide.adaptationSimulation === 'boolean'
        && projectionFluide.adaptationSimulation !== controls.adaptiveSimulationQuality
      ) {
        onChange('adaptiveSimulationQuality', projectionFluide.adaptationSimulation);
      }
      if (
        (projectionFluide.schémaAdvection === 'semi-lagrangian'
          || projectionFluide.schémaAdvection === 'maccormack')
        && projectionFluide.schémaAdvection !== controls.advectionScheme
      ) {
        onChange('advectionScheme', projectionFluide.schémaAdvection);
      }
      if (
        typeof budgetRendu.débruitage === 'boolean'
        && budgetRendu.débruitage !== controls.denoise
      ) {
        onChange('denoise', budgetRendu.débruitage);
      }
      if (typeof postProcess.bloom === 'boolean' && postProcess.bloom !== controls.bloom) {
        onChange('bloom', postProcess.bloom);
      }
      if (
        (postProcess.modeComposite === 'legacy' || postProcess.modeComposite === 'transmittance')
        && postProcess.modeComposite !== controls.compositeMode
      ) {
        onChange('compositeMode', postProcess.modeComposite);
      }
    } else {
      const d = VOLUME_PARAMETER_DESCRIPTORS;
      pushNumber(d.collisionSlip, 'collisionSlip', v[descriptorDialKey(d.collisionSlip)], controls.collisionSlip);
      pushNumber(d.collisionPushOut, 'collisionPushOut', v[descriptorDialKey(d.collisionPushOut)], controls.collisionPushOut);
      pushNumber(
        d.collisionMinimumFluidFraction,
        'collisionMinimumFluidFraction',
        v[descriptorDialKey(d.collisionMinimumFluidFraction)],
        controls.collisionMinimumFluidFraction,
      );
      pushNumber(
        d.collisionSmallCellRedistributionStrength,
        'collisionSmallCellRedistributionStrength',
        v[descriptorDialKey(d.collisionSmallCellRedistributionStrength)],
        controls.collisionSmallCellRedistributionStrength,
      );
      pushNumber(
        d.collisionSmallCellMinimumOpenFace,
        'collisionSmallCellMinimumOpenFace',
        v[descriptorDialKey(d.collisionSmallCellMinimumOpenFace)],
        controls.collisionSmallCellMinimumOpenFace,
      );
      pushNumber(d.collisionWallCoupling, 'collisionWallCoupling', v[descriptorDialKey(d.collisionWallCoupling)], controls.collisionWallCoupling);
    }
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

export function VolumeLookExtras({
  controls,
  onChange,
}: {
  controls: VolumeControls;
  onChange: <Key extends keyof VolumeControls>(
    key: Key,
    value: VolumeControls[Key],
  ) => void;
}) {
  return (
    <label className="select-row">
      <span>Vue de debug</span>
      <select
        value={controls.debugView}
        onChange={(event) =>
          onChange('debugView', event.currentTarget.value as VolumeDebugView)
        }
      >
        <option value="beauty">Rendu final</option>
        <option value="density">Densité de fumée</option>
        <option value="temperature">Température</option>
        <option value="velocity">Vitesse</option>
        <option value="pressure">Pression</option>
        <option value="solid">Occupation solide</option>
        <option value="solid-aperture">Ouverture des faces</option>
      </select>
    </label>
  );
}
