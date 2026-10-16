import type { FlameControls, VolumeControls } from '../types';
import {
  MAX_VOLUME_RAY_STEPS,
  MIN_VOLUME_RAY_STEPS,
} from '../volume/renderQualityLimits.ts';

export type ParameterBackend = 'common' | 'planar-2d' | 'volume-3d';
export type ParameterChangeCost = 'uniform' | 'pipeline' | 'resource' | 'restart';
export type ParameterValueKind = 'number' | 'boolean' | 'select' | 'color';

/**
 * UI metadata only. Descriptors are deliberately not part of scene or preset
 * serialization; they describe the controls that edit those values.
 */
export interface ParameterDescriptor<TKey extends string = string> {
  id: TKey;
  label: string;
  group: string;
  backend: ParameterBackend;
  valueKind: ParameterValueKind;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  digits?: number;
  /** Explicit: missing is a contract failure. Creation hides `true`. */
  advanced: boolean;
  changeCost: ParameterChangeCost;
  description: string;
  /** Existing DialKit key, retained so bridge/store paths do not change. */
  dialKey: string;
}

export type NumericParameterDescriptor<TKey extends string = string> =
  ParameterDescriptor<TKey> & {
    valueKind: 'number';
    min: number;
    max: number;
    step: number;
    digits: number;
  };

const planarNumber = <TKey extends keyof FlameControls>(
  descriptor: Omit<NumericParameterDescriptor<TKey>, 'advanced'> & { advanced?: boolean },
): NumericParameterDescriptor<TKey> => ({
  ...descriptor,
  advanced: descriptor.advanced ?? false,
});

const volumeNumber = <TKey extends keyof VolumeControls>(
  descriptor: NumericParameterDescriptor<TKey>,
): NumericParameterDescriptor<TKey> => descriptor;

const commonDescriptor = <TKey extends string>(
  descriptor: ParameterDescriptor<TKey>,
): ParameterDescriptor<TKey> => descriptor;

export const COMMON_PARAMETER_DESCRIPTORS = {
  paused: commonDescriptor({
    id: 'paused',
    label: 'Pause',
    group: 'common',
    backend: 'common',
    valueKind: 'boolean',
    changeCost: 'uniform',
    description: 'Suspend ou reprend le temps simulé.',
    advanced: false,
    dialKey: 'paused',
  }),
  simulationSpeed: commonDescriptor({
    id: 'simulationSpeed',
    label: 'Vitesse de simulation',
    group: 'common',
    backend: 'common',
    valueKind: 'number',
    unit: '×',
    changeCost: 'uniform',
    description: 'Facteur de vitesse du temps simulé.',
    advanced: false,
    dialKey: 'simulationSpeed',
  }),
} as const;

export const PLANAR_PARAMETER_DESCRIPTORS = {
  fuelRate: planarNumber({
    id: 'fuelRate', label: 'Débit', dialKey: 'débit', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 2, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Débit de combustible injecté.',
  }),
  fuelWidth: planarNumber({
    id: 'fuelWidth', label: 'Largeur source', dialKey: 'largeurSource', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0.01, max: 0.3, step: 0.005, digits: 3, changeCost: 'uniform',
    description: 'Largeur de la source de combustible.',
  }),
  sourceVelocity: planarNumber({
    id: 'sourceVelocity', label: 'Vitesse source', dialKey: 'vitesseSource', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 120, step: 1, digits: 0, changeCost: 'uniform',
    description: 'Vitesse verticale initiale de la source.',
  }),
  sourceTemperature: planarNumber({
    id: 'sourceTemperature', label: 'Température source', dialKey: 'températureSource', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 2, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Température injectée par la source.',
  }),
  buoyancy: planarNumber({
    id: 'buoyancy', label: 'Flottabilité', dialKey: 'flottabilité', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 60, step: 0.5, digits: 1, changeCost: 'uniform',
    description: 'Force de flottabilité thermique.',
  }),
  vorticity: planarNumber({
    id: 'vorticity', label: 'Vorticité', dialKey: 'vorticité', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 40, step: 0.5, digits: 1, changeCost: 'uniform',
    description: 'Confinement de vorticité.',
  }),
  smokeTurbulence: planarNumber({
    id: 'smokeTurbulence', label: 'Turbulence fumée', dialKey: 'turbulenceFumée', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 24, step: 0.25, digits: 2, changeCost: 'uniform',
    description: 'Stirring multi-échelle de la fumée.',
  }),
  wind: planarNumber({
    id: 'wind', label: 'Vent', dialKey: 'vent', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: -20, max: 20, step: 0.5, digits: 1, changeCost: 'uniform',
    description: 'Vitesse horizontale imposée.',
  }),
  burnRate: planarNumber({
    id: 'burnRate', label: 'Combustion', dialKey: 'combustion', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 40, step: 0.5, digits: 1, changeCost: 'uniform',
    description: 'Vitesse de réaction de combustion.',
    advanced: true,
  }),
  heatRelease: planarNumber({
    id: 'heatRelease', label: 'Chaleur', dialKey: 'chaleur', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 10, step: 0.1, digits: 1, changeCost: 'uniform',
    description: 'Chaleur libérée par la réaction.',
    advanced: true,
  }),
  cooling: planarNumber({
    id: 'cooling', label: 'Refroidissement', dialKey: 'refroidissement', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 2, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Dissipation de la température.',
    advanced: true,
  }),
  velocityDissipation: planarNumber({
    id: 'velocityDissipation', label: 'Dissipation vitesse', dialKey: 'dissipationVitesse', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 1, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Dissipation du champ de vitesse.',
    advanced: true,
  }),
  scalarDissipation: planarNumber({
    id: 'scalarDissipation', label: 'Dissipation scalaire', dialKey: 'dissipationScalaire', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 1, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Dissipation des champs scalaires.',
    advanced: true,
  }),
  simulationSpeed: planarNumber({
    id: 'simulationSpeed', label: 'Vitesse simulation', dialKey: 'vitesseSim', group: 'fluid', backend: 'planar-2d',
    valueKind: 'number', min: 0.1, max: 2, step: 0.05, digits: 2, unit: '×', changeCost: 'uniform',
    description: 'Facteur de vitesse du temps Planar2D.',
  }),
  flameBrightness: planarNumber({
    id: 'flameBrightness', label: 'Luminosité', dialKey: 'luminosité', group: 'render', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 3, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Luminosité de la flamme.',
  }),
  smokeAbsorption: planarNumber({
    id: 'smokeAbsorption', label: 'Absorption fumée', dialKey: 'absorptionFumée', group: 'render', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 3, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Absorption volumétrique de la fumée.',
  }),
  smokeShadow: planarNumber({
    id: 'smokeShadow', label: 'Ombre fumée', dialKey: 'ombreFumée', group: 'render', backend: 'planar-2d',
    valueKind: 'number', min: 0, max: 3, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Auto-ombre directionnelle de la fumée.',
  }),
  exposure: planarNumber({
    id: 'exposure', label: 'Exposition', dialKey: 'exposition', group: 'render', backend: 'planar-2d',
    valueKind: 'number', min: 0.2, max: 2, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Exposition finale du rendu Planar2D.',
  }),
} as const;

export const VOLUME_PARAMETER_DESCRIPTORS = {
  simulationSpeed: volumeNumber({
    id: 'simulationSpeed', label: 'Vitesse', dialKey: 'vitesse', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 2, step: 0.01, digits: 2, unit: '×', changeCost: 'uniform',
    description: 'Facteur de vitesse du temps Volume3D.',
    advanced: false,
  }),
  buoyancy: volumeNumber({
    id: 'buoyancy', label: 'Flottabilité', dialKey: 'flottabilité', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 12, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Force de flottabilité du volume.',
    advanced: false,
  }),
  smokeWeight: volumeNumber({
    id: 'smokeWeight', label: 'Poids fumée', dialKey: 'poidsFumée', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 2, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Poids relatif de la fumée.',
    advanced: true,
  }),
  turbulence: volumeNumber({
    id: 'turbulence', label: 'Turbulence', dialKey: 'turbulence', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 6, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Amplitude de turbulence volumétrique.',
    advanced: false,
  }),
  turbulenceDecay: volumeNumber({
    id: 'turbulenceDecay', label: 'Décroissance turbulence', dialKey: 'décroissanceTurbulence', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Décroissance temporelle de la turbulence.',
    advanced: true,
  }),
  turbulenceFrequency: volumeNumber({
    id: 'turbulenceFrequency', label: 'Fréquence turbulence', dialKey: 'fréquenceTurbulence', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 1, max: 10, step: 0.1, digits: 1, changeCost: 'uniform',
    description: 'Fréquence du champ turbulent.',
    advanced: true,
  }),
  vorticityConfinement: volumeNumber({
    id: 'vorticityConfinement', label: 'Confinement de vorticité', dialKey: 'confinementVorticité', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.01, digits: 2, changeCost: 'uniform',
    advanced: true,
    description: 'Détail vif du tourbillon (Fedkiw). 0 = inactif. Coexiste avec la turbulence (grand mouvement lent).',
  }),
  velocityDamping: volumeNumber({
    id: 'velocityDamping', label: 'Amortissement', dialKey: 'amortissement', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 2, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Amortissement de la vitesse.',
    advanced: true,
  }),
  smokeLifespan: volumeNumber({
    id: 'smokeLifespan', label: 'Durée fumée', dialKey: 'duréeFumée', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 1, max: 100, step: 0.5, digits: 1, unit: 's', changeCost: 'uniform',
    description: 'Durée de vie de la fumée.',
    advanced: true,
  }),
  fireLifespan: volumeNumber({
    id: 'fireLifespan', label: 'Durée flamme', dialKey: 'duréeFlamme', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 0.2, max: 10, step: 0.05, digits: 2, unit: 's', changeCost: 'uniform',
    description: 'Durée de vie de la flamme.',
    advanced: true,
  }),
  smokeDensity: volumeNumber({
    id: 'smokeDensity', label: 'Densité fumée', dialKey: 'densitéFumée', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 20, step: 0.1, digits: 1, changeCost: 'uniform',
    description: 'Densité de fumée injectée.',
    advanced: false,
  }),
  temperature: volumeNumber({
    id: 'temperature', label: 'Température', dialKey: 'température', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 12, step: 0.1, digits: 1, changeCost: 'uniform',
    description: 'Température injectée.',
    advanced: false,
  }),
  surfaceEmissionRate: volumeNumber({
    id: 'surfaceEmissionRate', label: 'Débit surface', dialKey: 'débitSurface', group: 'fluid', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 2, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Débit de l’émission de surface.',
    advanced: false,
  }),
  raySteps: volumeNumber({
    id: 'raySteps', label: 'Pas de rendu (raymarch)', dialKey: 'pasRaymarch', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: MIN_VOLUME_RAY_STEPS, max: MAX_VOLUME_RAY_STEPS, step: 1, digits: 0, changeCost: 'uniform',
    advanced: false,
    description: 'Nombre de pas du raymarch. Au-delà de 128, usage manuel très coûteux.',
  }),
  renderScale: volumeNumber({
    id: 'renderScale', label: 'Échelle de rendu', dialKey: 'échelleVolume', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0.25, max: 1, step: 0.025, digits: 3, changeCost: 'resource',
    description: 'Échelle de rendu du volume (résolution interne, distincte de la grille).',
    advanced: false,
  }),
  denoiseStrength: volumeNumber({
    id: 'denoiseStrength', label: 'Force débruitage spatial', dialKey: 'forceDébruitage', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Force du débruitage Gaussian spatial.',
    advanced: false,
  }),
  temporalDenoiseDamp: volumeNumber({
    id: 'temporalDenoiseDamp', label: 'Persistance temporelle', dialKey: 'persistanceTemporelle', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0.5, max: 0.95, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Poids de la moyenne du volume (plus haut = plus lisse, mouvement des flammes plus amorti). La caméra réinitialise l’historique.',
    advanced: true,
  }),
  sharpenAmount: volumeNumber({
    id: 'sharpenAmount', label: 'Force accentuation', dialKey: 'forceAccentuation', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.01, digits: 2, changeCost: 'resource',
    description: 'RCAS post-composite (0 = absent, 1 = fort).',
    advanced: true,
  }),
  toneLut: volumeNumber({
    id: 'toneLut', label: 'Courbe tonale', dialKey: 'courbeTonale', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Contraste filmique sur ACES (0 = doux, 0,5 = identité, 1 = contrasté). N’altère pas Beer–Lambert.',
    advanced: false,
  }),
  simulationQuality: volumeNumber({
    id: 'simulationQuality',
    label: 'Fidélité simulation',
    dialKey: 'fidélitéSimulation',
    group: 'render',
    backend: 'volume-3d',
    valueKind: 'number',
    min: 0.25,
    max: 1,
    step: 0.05,
    digits: 2,
    changeCost: 'uniform',
    description:
      'Approximation du solveur fluide (pression / sous-pas). Baisser libère du GPU pour le raymarch et le look ; ce n’est pas de la physique exacte.',
    advanced: true,
  }),
  pressureIterations: volumeNumber({
    id: 'pressureIterations', label: 'Itérations pression', dialKey: 'itérationsPression', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 2, max: 32, step: 2, digits: 0, changeCost: 'uniform',
    description: 'Budget d’itérations de pression.',
    advanced: true,
  }),
  fireIntensity: volumeNumber({
    id: 'fireIntensity', label: 'Intensité feu', dialKey: 'intensitéFeu', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 80, step: 0.5, digits: 1, changeCost: 'uniform',
    description: 'Intensité radiométrique du feu.',
    advanced: false,
  }),
  volumeEmissionGain: volumeNumber({
    id: 'volumeEmissionGain', label: 'Éclat VFX', dialKey: 'éclatVfx', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 1, max: 64, step: .5, digits: 1, changeCost: 'uniform',
    description: 'Multiplie la lumière émise par le volume. 1 conserve le rendu historique ; aucun apport de chaleur.', advanced: true,
  }),
  studioAmbient: volumeNumber({
    id: 'studioAmbient', label: 'Ambiance du studio', dialKey: 'ambianceStudio', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 2, step: .01, digits: 2, changeCost: 'uniform',
    description: 'Éclairage indirect du décor. Les lampes locales gardent leur propre lueur ; 1 conserve le studio historique.', advanced: true,
  }),
  embers: volumeNumber({
    id: 'embers', label: 'Braises visuelles', dialKey: 'braisesVisuelles', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: .01, digits: 2, changeCost: 'resource',
    description: 'Quantité de braises décoratives. Aucun transport thermique ; coupées en Économe et avec les animations réduites.', advanced: true,
  }),
  flameDetail: volumeNumber({
    id: 'flameDetail', label: 'Détail visuel', dialKey: 'détailVisuel', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: .01, digits: 2, changeCost: 'resource',
    description: 'Découpe visuelle des pointes chaudes ; zéro conserve le rendu historique. Coupée si les animations réduites sont demandées.', advanced: true,
  }),
  emissionGamma: volumeNumber({
    id: 'emissionGamma', label: 'Contraste de flamme', dialKey: 'contrasteFlamme', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 1, max: 4, step: 0.05, digits: 2, changeCost: 'resource',
    description: 'Réponse visuelle de la chaleur ; 1 conserve le rendu historique.', advanced: true,
  }),
  flameBlueStrength: volumeNumber({
    id: 'flameBlueStrength', label: 'Base bleue', dialKey: 'baseBleue', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.01, digits: 2, changeCost: 'resource',
    description: 'Bleu du gaz jeune, piloté par son âge simulé ; effet visuel.', advanced: true,
  }),
  sootStrength: volumeNumber({
    id: 'sootStrength', label: 'Suie visuelle', dialKey: 'suieVisuelle', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.01, digits: 2, changeCost: 'resource',
    description: 'Assombrit le gaz vieillissant et augmente son absorption ; aucune chimie simulée.', advanced: true,
  }),
  glowSpread: volumeNumber({
    id: 'glowSpread', label: 'Étendue lumineuse', dialKey: 'étendueLumineuse', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 1, max: 5, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Étendue de la lueur du feu.',
    advanced: true,
  }),
  exposure: volumeNumber({
    id: 'exposure', label: 'Exposition', dialKey: 'exposition', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0.1, max: 3, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Exposition du rendu volumétrique.',
    advanced: false,
  }),
  saturation: volumeNumber({
    id: 'saturation', label: 'Saturation', dialKey: 'saturation', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 2, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Saturation des couleurs du feu.',
    advanced: false,
  }),
  fireHue: volumeNumber({
    id: 'fireHue', label: 'Teinte feu', dialKey: 'teinteFeu', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: -180, max: 180, step: 1, digits: 0, unit: '°', changeCost: 'uniform',
    description: 'Décalage de teinte de la flamme.',
    advanced: false,
  }),
  blackbodyTemperatureK: volumeNumber({
    id: 'blackbodyTemperatureK', label: 'Température corps noir', dialKey: 'températureCorpsNoir', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 1_200, max: 4_500, step: 50, digits: 0, unit: 'K', changeCost: 'uniform',
    description: 'Température de pointe de la flamme (kelvin) en mode couleur corps noir.',
    advanced: false,
  }),
  shadowAbsorption: volumeNumber({
    id: 'shadowAbsorption', label: 'Absorption ombres', dialKey: 'absorptionOmbres', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 10, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Absorption utilisée pour les ombres.',
    advanced: true,
  }),
  shadowAmbient: volumeNumber({
    id: 'shadowAmbient', label: 'Ambiance fumée', dialKey: 'ambianceFumée', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Lumière ambiante de la fumée.',
    advanced: true,
  }),
  multiScattering: volumeNumber({
    id: 'multiScattering', label: 'Multi-diffusion', dialKey: 'multiDiffusion', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Contribution de la multi-diffusion.',
    advanced: true,
  }),
  bloomStrength: volumeNumber({
    id: 'bloomStrength', label: 'Force bloom', dialKey: 'forceBloom', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 3, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Intensité du bloom.',
    advanced: false,
  }),
  flickerAmount: volumeNumber({
    id: 'flickerAmount', label: 'Vacillement du feu', dialKey: 'vacillementFeu', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Variation VFX de la lampe au temps simulé ; figée en pause et reproductible au bake. Zéro conserve la lampe historique.', advanced: true,
  }),
  pointLightIntensity: volumeNumber({
    id: 'pointLightIntensity', label: 'Lumière flamme', dialKey: 'lumièreFlamme', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 20, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Intensité de la lumière locale de flamme.',
    advanced: true,
  }),
  keyLightIntensity: volumeNumber({
    id: 'keyLightIntensity', label: 'Lumière principale', dialKey: 'lumièrePrincipale', group: 'render', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1500, step: 10, digits: 0, changeCost: 'uniform',
    description: 'Intensité de la lumière principale.',
    advanced: true,
  }),
  collisionSlip: volumeNumber({
    id: 'collisionSlip', label: 'Glissement', dialKey: 'glissement', group: 'solids', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Conservation tangentielle à la paroi.',
    advanced: true,
  }),
  collisionPushOut: volumeNumber({
    id: 'collisionPushOut', label: 'Répulsion solide', dialKey: 'pushOut', group: 'solids', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 2, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Correction de pénétration SDF.',
    advanced: true,
  }),
  collisionMinimumFluidFraction: volumeNumber({
    id: 'collisionMinimumFluidFraction', label: 'Fraction min', dialKey: 'fractionMin', group: 'solids', backend: 'volume-3d',
    valueKind: 'number', min: 0.02, max: 0.5, step: 0.01, digits: 2, changeCost: 'uniform',
    description: 'Fraction fluide minimale des cellules.',
    advanced: true,
  }),
  collisionSmallCellRedistributionStrength: volumeNumber({
    id: 'collisionSmallCellRedistributionStrength', label: 'Force redistrib', dialKey: 'forceRedistrib', group: 'solids', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Force de redistribution RHS expérimentale.',
    advanced: true,
  }),
  collisionSmallCellMinimumOpenFace: volumeNumber({
    id: 'collisionSmallCellMinimumOpenFace', label: 'Ouverture min', dialKey: 'ouvertureMin', group: 'solids', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 0.25, step: 0.005, digits: 3, changeCost: 'uniform',
    description: 'Ouverture minimale de transfert RHS.',
    advanced: true,
  }),
  collisionWallCoupling: volumeNumber({
    id: 'collisionWallCoupling', label: 'Couplage paroi', dialKey: 'couplageParoi', group: 'solids', backend: 'volume-3d',
    valueKind: 'number', min: 0, max: 1, step: 0.05, digits: 2, changeCost: 'uniform',
    description: 'Couplage de la vitesse relative à la paroi.',
    advanced: true,
  }),
} as const;

export const PARAMETER_DESCRIPTORS = {
  common: COMMON_PARAMETER_DESCRIPTORS,
  'planar-2d': PLANAR_PARAMETER_DESCRIPTORS,
  'volume-3d': VOLUME_PARAMETER_DESCRIPTORS,
} as const;

export function roundParameterValue(value: number, digits: number): number {
  const scale = 10 ** Math.max(0, Math.floor(digits));
  return Math.round((value + Number.EPSILON) * scale) / scale;
}

export function formatParameterValue(
  value: number,
  descriptor: Pick<ParameterDescriptor, 'digits' | 'unit'>,
): string {
  const digits = descriptor.digits ?? 2;
  const numeric = Number.isFinite(value) ? value : 0;
  const formatted = numeric.toFixed(digits);
  return descriptor.unit ? `${formatted} ${descriptor.unit}` : formatted;
}

export function formatParameterAriaValue(
  value: number,
  descriptor: Pick<ParameterDescriptor, 'digits' | 'unit' | 'label'>,
): string {
  return `${descriptor.label} : ${formatParameterValue(value, descriptor)}`;
}

export function descriptorDialKey(
  descriptor: Pick<ParameterDescriptor, 'dialKey' | 'unit'>,
): string {
  return descriptor.unit ? `${descriptor.dialKey} (${descriptor.unit})` : descriptor.dialKey;
}

export function descriptorDialRange(
  descriptor: NumericParameterDescriptor,
  value: number,
): [number, number, number, number] {
  return [
    roundParameterValue(value, descriptor.digits),
    descriptor.min,
    descriptor.max,
    descriptor.step,
  ];
}

export function descriptorEpsilon(
  descriptor: Pick<NumericParameterDescriptor, 'digits' | 'step'>,
): number {
  return Math.max(1e-4, Math.min(descriptor.step / 2, 10 ** -descriptor.digits));
}

/** Rollback T4.1 : `false` ignore le flag et réaffiche tout en Création. */
export const CREATION_HIDES_ADVANCED_PARAMETERS = true;

export function shouldHideAdvancedForAudience(
  descriptor: Pick<ParameterDescriptor, 'advanced'>,
  audience: 'creation' | 'lab',
): boolean {
  return CREATION_HIDES_ADVANCED_PARAMETERS && audience === 'creation' && descriptor.advanced;
}
