/**
 * Pure DialKit config + value sync for Volume3D.
 * The React bridge (`VolumeDialBridge`) stays a thin controller.
 * Host CSS: `src/styles/dialkit-host.css`. Semantics: native SliderPrimitive.
 */
import type { VolumeControls } from '../types';
import type { WorkbenchAudienceMode } from '../workbench/workbenchPreferences';
import {
  CREATION_HIDES_ADVANCED_PARAMETERS,
  descriptorDialKey,
  descriptorDialRange,
  descriptorEpsilon,
  VOLUME_PARAMETER_DESCRIPTORS,
  type NumericParameterDescriptor,
} from './parameterDescriptors';
import { VOLUME_CONTROL_GROUPS } from './volumeControlConfig';
import { applyVolumeControlGroup } from './volumePanelShared';

export type VolumeDialFolder = 'Fluide' | 'Rendu' | 'Solides';

export const VOLUME_DIAL_PANEL_IDS: Record<VolumeDialFolder, string> = {
  Fluide: 'flame-lab-volume-fluid',
  Rendu: 'flame-lab-volume-render',
  Solides: 'flame-lab-volume-solids',
};

type VolumeDialSliderKey = keyof typeof VOLUME_PARAMETER_DESCRIPTORS;

export const VOLUME_DIAL_SLIDER_KEYS = {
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
    'volumeEmissionGain',
    'studioAmbient',
    'embers',
    'flameDetail',
    'emissionGamma',
    'flameBlueStrength',
    'sootStrength',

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
    'flickerAmount',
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
  // Budget (ray / scale / pression) : curseur Fichier + paliers manuels, pas DialKit.
  'budgetRendu',
  'projectionFluide',
  'fuméeEtOmbres',
  'lumières',
  'adaptationSimulation',
  'politiqueQualité',
  'modeComposite',
  // Live source is Source VFX. These keys remain the template for + Flamme (Lab).
  'émission',
]);

/** Native ranges that must not overlay DialKit once Création hides budget or live-source folders. */
export const CREATION_HIDDEN_DIAL_SLIDER_KEYS = new Set<VolumeDialSliderKey>([
  'raySteps',
  'renderScale',
  'denoiseStrength',
  'pressureIterations',
  'smokeDensity',
  'temperature',
  'surfaceEmissionRate',
]);

export function filterDialTree(value: unknown, audience: WorkbenchAudienceMode): unknown {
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
      && Object.keys(filtered as object).every((key) => key === '_collapsed' || key === 'réinit')
    ) {
      continue;
    }
    next[key] = filtered;
  }
  if (next.dynamique && typeof next.dynamique === 'object' && !Array.isArray(next.dynamique)) {
    const dynamique = { ...(next.dynamique as Record<string, unknown>) };
    delete dynamique._collapsed;
    next.dynamique = dynamique;
  }
  return next;
}

const DIAL_RESET_ACTION = { type: 'action' as const, label: 'Réinit.' };

function dialFolder(open: boolean, body: Record<string, unknown>) {
  return open
    ? { réinit: DIAL_RESET_ACTION, ...body }
    : { _collapsed: true, réinit: DIAL_RESET_ACTION, ...body };
}

type VolumeChange = <Key extends keyof VolumeControls>(
  key: Key,
  value: VolumeControls[Key],
) => void;

export const VOLUME_DIAL_FOLDER_RESETS: Record<VolumeDialFolder, Record<string, Partial<VolumeControls>>> = {
  Fluide: {
    'dynamique.réinit': VOLUME_CONTROL_GROUPS.fluidDynamics,
    'durées.réinit': VOLUME_CONTROL_GROUPS.fluidLifespan,
    'émission.réinit': VOLUME_CONTROL_GROUPS.fluidEmission,
  },
  Rendu: {
    'budgetRendu.réinit': {
      ...VOLUME_CONTROL_GROUPS.lookRay,
      denoise: VOLUME_CONTROL_GROUPS.quality.denoise,
      denoiseStrength: VOLUME_CONTROL_GROUPS.quality.denoiseStrength,
    },
    'projectionFluide.réinit': {
      simulationQuality: VOLUME_CONTROL_GROUPS.quality.simulationQuality,
      pressureIterations: VOLUME_CONTROL_GROUPS.quality.pressureIterations,
      adaptiveSimulationQuality: VOLUME_CONTROL_GROUPS.quality.adaptiveSimulationQuality,
    },
    'feuEtCouleur.réinit': VOLUME_CONTROL_GROUPS.lookFire,
    'fuméeEtOmbres.réinit': VOLUME_CONTROL_GROUPS.lookShadow,
    'postProcess.réinit': VOLUME_CONTROL_GROUPS.lookPost,
    'lumières.réinit': VOLUME_CONTROL_GROUPS.lookLights,
  },
  Solides: {
    'réinit': VOLUME_CONTROL_GROUPS.collisionsResponse,
  },
};

export function applyVolumeDialAction(
  folder: VolumeDialFolder,
  path: string,
  onChange: VolumeChange,
): void {
  const patch = VOLUME_DIAL_FOLDER_RESETS[folder][path];
  if (patch && Object.keys(patch).length > 0) {
    applyVolumeControlGroup(onChange, patch);
  }
}

export function fluidConfig(controls: VolumeControls) {
  const d = VOLUME_PARAMETER_DESCRIPTORS;
  return {
    dynamique: dialFolder(false, {
      [descriptorDialKey(d.buoyancy)]: descriptorDialRange(d.buoyancy, controls.buoyancy),
      [descriptorDialKey(d.smokeWeight)]: descriptorDialRange(d.smokeWeight, controls.smokeWeight),
      [descriptorDialKey(d.turbulence)]: descriptorDialRange(d.turbulence, controls.turbulence),
      [descriptorDialKey(d.turbulenceDecay)]: descriptorDialRange(d.turbulenceDecay, controls.turbulenceDecay),
      [descriptorDialKey(d.turbulenceFrequency)]: descriptorDialRange(d.turbulenceFrequency, controls.turbulenceFrequency),
      [descriptorDialKey(d.vorticityConfinement)]: descriptorDialRange(d.vorticityConfinement, controls.vorticityConfinement),
      [descriptorDialKey(d.velocityDamping)]: descriptorDialRange(d.velocityDamping, controls.velocityDamping),
    }),
    durées: dialFolder(false, {
      [descriptorDialKey(d.smokeLifespan)]: descriptorDialRange(d.smokeLifespan, controls.smokeLifespan),
      [descriptorDialKey(d.fireLifespan)]: descriptorDialRange(d.fireLifespan, controls.fireLifespan),
    }),
    émission: dialFolder(true, {
      [descriptorDialKey(d.smokeDensity)]: descriptorDialRange(d.smokeDensity, controls.smokeDensity),
      [descriptorDialKey(d.temperature)]: descriptorDialRange(d.temperature, controls.temperature),
      [descriptorDialKey(d.surfaceEmissionRate)]: descriptorDialRange(d.surfaceEmissionRate, controls.surfaceEmissionRate),
    }),
  };
}

export function lookConfig(controls: VolumeControls) {
  const d = VOLUME_PARAMETER_DESCRIPTORS;
  return {
    budgetRendu: dialFolder(false, {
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
    }),
    projectionFluide: dialFolder(false, {
      [descriptorDialKey(d.simulationQuality)]: descriptorDialRange(
        d.simulationQuality,
        controls.simulationQuality,
      ),
      [descriptorDialKey(d.pressureIterations)]: descriptorDialRange(d.pressureIterations, controls.pressureIterations),
      adaptationSimulation: controls.adaptiveSimulationQuality,
    }),
    feuEtCouleur: dialFolder(true, {
      [descriptorDialKey(d.fireIntensity)]: descriptorDialRange(d.fireIntensity, controls.fireIntensity),
      [descriptorDialKey(d.volumeEmissionGain)]: descriptorDialRange(d.volumeEmissionGain, controls.volumeEmissionGain),
      [descriptorDialKey(d.studioAmbient)]: descriptorDialRange(d.studioAmbient, controls.studioAmbient),
      [descriptorDialKey(d.embers)]: descriptorDialRange(d.embers, controls.embers),
      [descriptorDialKey(d.flameDetail)]: descriptorDialRange(d.flameDetail, controls.flameDetail),
      [descriptorDialKey(d.emissionGamma)]: descriptorDialRange(d.emissionGamma, controls.emissionGamma),
      [descriptorDialKey(d.flameBlueStrength)]: descriptorDialRange(d.flameBlueStrength, controls.flameBlueStrength),
      [descriptorDialKey(d.sootStrength)]: descriptorDialRange(d.sootStrength, controls.sootStrength),

      [descriptorDialKey(d.glowSpread)]: descriptorDialRange(d.glowSpread, controls.glowSpread),
      [descriptorDialKey(d.exposure)]: descriptorDialRange(d.exposure, controls.exposure),
      [descriptorDialKey(d.saturation)]: descriptorDialRange(d.saturation, controls.saturation),
      [descriptorDialKey(d.fireHue)]: descriptorDialRange(d.fireHue, controls.fireHue),
      modeCouleurFeu: {
        type: 'select' as const,
        options: [
          { value: 'ramp', label: 'Palette artistique (3 couleurs)' },
          { value: 'blackbody', label: 'Corps noir (couleur)' },
        ],
        default: controls.fireColorMode,
      },
      [descriptorDialKey(d.blackbodyTemperatureK)]: descriptorDialRange(d.blackbodyTemperatureK, controls.blackbodyTemperatureK),
      couleurDépart: controls.fireStartColor,
      couleurMilieu: controls.fireMidColor,
      couleurFin: controls.fireEndColor,
    }),
    fuméeEtOmbres: dialFolder(false, {
      [descriptorDialKey(d.shadowAbsorption)]: descriptorDialRange(d.shadowAbsorption, controls.shadowAbsorption),
      [descriptorDialKey(d.shadowAmbient)]: descriptorDialRange(d.shadowAmbient, controls.shadowAmbient),
      [descriptorDialKey(d.multiScattering)]: descriptorDialRange(d.multiScattering, controls.multiScattering),
    }),
    postProcess: dialFolder(false, {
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
    }),
    lumières: dialFolder(false, {
      [descriptorDialKey(d.pointLightIntensity)]: descriptorDialRange(d.pointLightIntensity, controls.pointLightIntensity),
      [descriptorDialKey(d.flickerAmount)]: descriptorDialRange(d.flickerAmount, controls.flickerAmount),
      [descriptorDialKey(d.keyLightIntensity)]: descriptorDialRange(d.keyLightIntensity, controls.keyLightIntensity),
    }),
  };
}

export function solidsConfig(controls: VolumeControls) {
  const d = VOLUME_PARAMETER_DESCRIPTORS;
  return {
    réinit: DIAL_RESET_ACTION,
    [descriptorDialKey(d.collisionSlip)]: descriptorDialRange(d.collisionSlip, controls.collisionSlip),
    [descriptorDialKey(d.collisionPushOut)]: descriptorDialRange(d.collisionPushOut, controls.collisionPushOut),
    [descriptorDialKey(d.collisionMinimumFluidFraction)]: descriptorDialRange(d.collisionMinimumFluidFraction, controls.collisionMinimumFluidFraction),
    [descriptorDialKey(d.collisionSmallCellRedistributionStrength)]: descriptorDialRange(d.collisionSmallCellRedistributionStrength, controls.collisionSmallCellRedistributionStrength),
    [descriptorDialKey(d.collisionSmallCellMinimumOpenFace)]: descriptorDialRange(d.collisionSmallCellMinimumOpenFace, controls.collisionSmallCellMinimumOpenFace),
    [descriptorDialKey(d.collisionWallCoupling)]: descriptorDialRange(d.collisionWallCoupling, controls.collisionWallCoupling),
  };
}

export function volumeDialConfig(folder: VolumeDialFolder, controls: VolumeControls) {
  return folder === 'Fluide'
    ? fluidConfig(controls)
    : folder === 'Rendu'
      ? lookConfig(controls)
      : solidsConfig(controls);
}

function nearlyEqual(a: number, b: number, eps = 1e-4): boolean {
  return Math.abs(a - b) <= eps;
}

export function collectVolumeDialSnapshot(
  folder: VolumeDialFolder,
  controls: VolumeControls,
): { signature: string; values: Record<string, unknown> } {
  const d = VOLUME_PARAMETER_DESCRIPTORS;
  if (folder === 'Fluide') {
    return {
      signature: [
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
      ].join('|'),
      values: {
        dynamique: {
          [descriptorDialKey(d.buoyancy)]: controls.buoyancy,
          [descriptorDialKey(d.smokeWeight)]: controls.smokeWeight,
          [descriptorDialKey(d.turbulence)]: controls.turbulence,
          [descriptorDialKey(d.turbulenceDecay)]: controls.turbulenceDecay,
          [descriptorDialKey(d.turbulenceFrequency)]: controls.turbulenceFrequency,
          [descriptorDialKey(d.vorticityConfinement)]: controls.vorticityConfinement,
          [descriptorDialKey(d.velocityDamping)]: controls.velocityDamping,
        },
        durées: {
          [descriptorDialKey(d.smokeLifespan)]: controls.smokeLifespan,
          [descriptorDialKey(d.fireLifespan)]: controls.fireLifespan,
        },
        émission: {
          [descriptorDialKey(d.smokeDensity)]: controls.smokeDensity,
          [descriptorDialKey(d.temperature)]: controls.temperature,
          [descriptorDialKey(d.surfaceEmissionRate)]: controls.surfaceEmissionRate,
        },
      },
    };
  }
  if (folder === 'Rendu') {
    return {
      signature: [
        controls.qualityPolicy,
        controls.adaptiveSimulationQuality ? 1 : 0,
        controls.simulationQuality,
        controls.raySteps,
        controls.renderScale,
        controls.pressureIterations,
        controls.fireIntensity,
        controls.volumeEmissionGain,
        controls.studioAmbient,
        controls.embers,
        controls.flameDetail,
        controls.emissionGamma,
        controls.flameBlueStrength,
        controls.sootStrength,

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
        controls.flickerAmount,
        controls.keyLightIntensity,
        controls.fireStartColor,
        controls.fireMidColor,
        controls.fireEndColor,
        controls.denoise ? 1 : 0,
        controls.bloom ? 1 : 0,
        controls.compositeMode,
      ].join('|'),
      values: {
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
        },
        feuEtCouleur: {
          [descriptorDialKey(d.fireIntensity)]: controls.fireIntensity,
          [descriptorDialKey(d.volumeEmissionGain)]: controls.volumeEmissionGain,
          [descriptorDialKey(d.studioAmbient)]: controls.studioAmbient,
          [descriptorDialKey(d.embers)]: controls.embers,
          [descriptorDialKey(d.flameDetail)]: controls.flameDetail,
          [descriptorDialKey(d.emissionGamma)]: controls.emissionGamma,
          [descriptorDialKey(d.flameBlueStrength)]: controls.flameBlueStrength,
          [descriptorDialKey(d.sootStrength)]: controls.sootStrength,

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
          [descriptorDialKey(d.flickerAmount)]: controls.flickerAmount,
          [descriptorDialKey(d.keyLightIntensity)]: controls.keyLightIntensity,
        },
      },
    };
  }
  return {
    signature: [
      controls.collisionSlip,
      controls.collisionPushOut,
      controls.collisionMinimumFluidFraction,
      controls.collisionSmallCellRedistributionStrength,
      controls.collisionSmallCellMinimumOpenFace,
      controls.collisionWallCoupling,
    ].join('|'),
    values: {
      [descriptorDialKey(d.collisionSlip)]: controls.collisionSlip,
      [descriptorDialKey(d.collisionPushOut)]: controls.collisionPushOut,
      [descriptorDialKey(d.collisionMinimumFluidFraction)]: controls.collisionMinimumFluidFraction,
      [descriptorDialKey(d.collisionSmallCellRedistributionStrength)]: controls.collisionSmallCellRedistributionStrength,
      [descriptorDialKey(d.collisionSmallCellMinimumOpenFace)]: controls.collisionSmallCellMinimumOpenFace,
      [descriptorDialKey(d.collisionWallCoupling)]: controls.collisionWallCoupling,
    },
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function pushNumber(
  onChange: VolumeChange,
  descriptor: NumericParameterDescriptor,
  key: keyof VolumeControls,
  value: unknown,
  current: number,
): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) return;
  if (!nearlyEqual(value, current, descriptorEpsilon(descriptor))) {
    onChange(key, value as never);
  }
}

export function applyVolumeDialValues(
  folder: VolumeDialFolder,
  values: Record<string, unknown>,
  controls: VolumeControls,
  onChange: VolumeChange,
): void {
  const d = VOLUME_PARAMETER_DESCRIPTORS;
  if (folder === 'Fluide') {
    const dynamique = asRecord(values.dynamique);
    const durées = asRecord(values.durées);
    const émission = asRecord(values.émission);
    pushNumber(onChange, d.buoyancy, 'buoyancy', dynamique[descriptorDialKey(d.buoyancy)], controls.buoyancy);
    pushNumber(onChange, d.smokeWeight, 'smokeWeight', dynamique[descriptorDialKey(d.smokeWeight)], controls.smokeWeight);
    pushNumber(onChange, d.turbulence, 'turbulence', dynamique[descriptorDialKey(d.turbulence)], controls.turbulence);
    pushNumber(onChange, d.turbulenceDecay, 'turbulenceDecay', dynamique[descriptorDialKey(d.turbulenceDecay)], controls.turbulenceDecay);
    pushNumber(onChange, d.turbulenceFrequency, 'turbulenceFrequency', dynamique[descriptorDialKey(d.turbulenceFrequency)], controls.turbulenceFrequency);
    pushNumber(onChange, d.vorticityConfinement, 'vorticityConfinement', dynamique[descriptorDialKey(d.vorticityConfinement)], controls.vorticityConfinement);
    pushNumber(onChange, d.velocityDamping, 'velocityDamping', dynamique[descriptorDialKey(d.velocityDamping)], controls.velocityDamping);
    pushNumber(onChange, d.smokeLifespan, 'smokeLifespan', durées[descriptorDialKey(d.smokeLifespan)], controls.smokeLifespan);
    pushNumber(onChange, d.fireLifespan, 'fireLifespan', durées[descriptorDialKey(d.fireLifespan)], controls.fireLifespan);
    pushNumber(onChange, d.smokeDensity, 'smokeDensity', émission[descriptorDialKey(d.smokeDensity)], controls.smokeDensity);
    pushNumber(onChange, d.temperature, 'temperature', émission[descriptorDialKey(d.temperature)], controls.temperature);
    pushNumber(onChange, d.surfaceEmissionRate, 'surfaceEmissionRate', émission[descriptorDialKey(d.surfaceEmissionRate)], controls.surfaceEmissionRate);
    return;
  }
  if (folder === 'Solides') {
    pushNumber(onChange, d.collisionSlip, 'collisionSlip', values[descriptorDialKey(d.collisionSlip)], controls.collisionSlip);
    pushNumber(onChange, d.collisionPushOut, 'collisionPushOut', values[descriptorDialKey(d.collisionPushOut)], controls.collisionPushOut);
    pushNumber(
      onChange,
      d.collisionMinimumFluidFraction,
      'collisionMinimumFluidFraction',
      values[descriptorDialKey(d.collisionMinimumFluidFraction)],
      controls.collisionMinimumFluidFraction,
    );
    pushNumber(
      onChange,
      d.collisionSmallCellRedistributionStrength,
      'collisionSmallCellRedistributionStrength',
      values[descriptorDialKey(d.collisionSmallCellRedistributionStrength)],
      controls.collisionSmallCellRedistributionStrength,
    );
    pushNumber(
      onChange,
      d.collisionSmallCellMinimumOpenFace,
      'collisionSmallCellMinimumOpenFace',
      values[descriptorDialKey(d.collisionSmallCellMinimumOpenFace)],
      controls.collisionSmallCellMinimumOpenFace,
    );
    pushNumber(onChange, d.collisionWallCoupling, 'collisionWallCoupling', values[descriptorDialKey(d.collisionWallCoupling)], controls.collisionWallCoupling);
    return;
  }

  const budgetRendu = (values.budgetRendu as Record<string, unknown> | undefined) ?? {};
  const projectionFluide = (values.projectionFluide as Record<string, unknown> | undefined) ?? {};
  const feuEtCouleur = (values.feuEtCouleur as Record<string, unknown> | undefined) ?? {};
  const fuméeEtOmbres = (values.fuméeEtOmbres as Record<string, unknown> | undefined) ?? {};
  const postProcess = (values.postProcess as Record<string, unknown> | undefined) ?? {};
  const lumières = (values.lumières as Record<string, unknown> | undefined) ?? {};

  pushNumber(onChange, d.raySteps, 'raySteps', budgetRendu[descriptorDialKey(d.raySteps)], controls.raySteps);
  pushNumber(onChange, d.renderScale, 'renderScale', budgetRendu[descriptorDialKey(d.renderScale)], controls.renderScale);
  pushNumber(
    onChange,
    d.simulationQuality,
    'simulationQuality',
    projectionFluide[descriptorDialKey(d.simulationQuality)],
    controls.simulationQuality,
  );
  pushNumber(
    onChange,
    d.pressureIterations,
    'pressureIterations',
    projectionFluide[descriptorDialKey(d.pressureIterations)],
    controls.pressureIterations,
  );
  pushNumber(onChange, d.fireIntensity, 'fireIntensity', feuEtCouleur[descriptorDialKey(d.fireIntensity)], controls.fireIntensity);
  pushNumber(onChange, d.volumeEmissionGain, 'volumeEmissionGain', feuEtCouleur[descriptorDialKey(d.volumeEmissionGain)], controls.volumeEmissionGain);
  pushNumber(onChange, d.studioAmbient, 'studioAmbient', feuEtCouleur[descriptorDialKey(d.studioAmbient)], controls.studioAmbient);
  pushNumber(onChange, d.embers, 'embers', feuEtCouleur[descriptorDialKey(d.embers)], controls.embers);
  pushNumber(onChange, d.flameDetail, 'flameDetail', feuEtCouleur[descriptorDialKey(d.flameDetail)], controls.flameDetail);
  pushNumber(onChange, d.emissionGamma, 'emissionGamma', feuEtCouleur[descriptorDialKey(d.emissionGamma)], controls.emissionGamma);
  pushNumber(onChange, d.flameBlueStrength, 'flameBlueStrength', feuEtCouleur[descriptorDialKey(d.flameBlueStrength)], controls.flameBlueStrength);
  pushNumber(onChange, d.sootStrength, 'sootStrength', feuEtCouleur[descriptorDialKey(d.sootStrength)], controls.sootStrength);

  pushNumber(onChange, d.glowSpread, 'glowSpread', feuEtCouleur[descriptorDialKey(d.glowSpread)], controls.glowSpread);
  pushNumber(onChange, d.exposure, 'exposure', feuEtCouleur[descriptorDialKey(d.exposure)], controls.exposure);
  pushNumber(onChange, d.shadowAbsorption, 'shadowAbsorption', fuméeEtOmbres[descriptorDialKey(d.shadowAbsorption)], controls.shadowAbsorption);
  pushNumber(onChange, d.shadowAmbient, 'shadowAmbient', fuméeEtOmbres[descriptorDialKey(d.shadowAmbient)], controls.shadowAmbient);
  pushNumber(onChange, d.multiScattering, 'multiScattering', fuméeEtOmbres[descriptorDialKey(d.multiScattering)], controls.multiScattering);
  pushNumber(onChange, d.saturation, 'saturation', feuEtCouleur[descriptorDialKey(d.saturation)], controls.saturation);
  pushNumber(onChange, d.fireHue, 'fireHue', feuEtCouleur[descriptorDialKey(d.fireHue)], controls.fireHue);
  pushNumber(
    onChange,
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
  pushNumber(onChange, d.bloomStrength, 'bloomStrength', postProcess[descriptorDialKey(d.bloomStrength)], controls.bloomStrength);
  pushNumber(onChange, d.denoiseStrength, 'denoiseStrength', budgetRendu[descriptorDialKey(d.denoiseStrength)], controls.denoiseStrength);
  pushNumber(onChange, d.pointLightIntensity, 'pointLightIntensity', lumières[descriptorDialKey(d.pointLightIntensity)], controls.pointLightIntensity);
  pushNumber(onChange, d.flickerAmount, 'flickerAmount', lumières[descriptorDialKey(d.flickerAmount)], controls.flickerAmount);
  pushNumber(onChange, d.keyLightIntensity, 'keyLightIntensity', lumières[descriptorDialKey(d.keyLightIntensity)], controls.keyLightIntensity);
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
}
