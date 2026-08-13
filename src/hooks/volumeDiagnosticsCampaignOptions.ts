import type { RigidMotionTrajectoryPreset } from '../volume/rigidMotionTrajectory';
import type {
  RigidMotionCampaignOptions,
  RigidMotionCampaignRuntimeProfile,
} from '../volume/rigidMotionValidationCampaign';

export interface ResolvedRigidMotionCampaignOptions {
  requestedPreset: RigidMotionTrajectoryPreset;
  resolvedRuntimeProfile: RigidMotionCampaignRuntimeProfile;
  options: Partial<RigidMotionCampaignOptions>;
}

export type RigidMotionTrajectoryOptionsFactory = (
  preset: RigidMotionTrajectoryPreset,
  overrides?: Pick<
    Partial<RigidMotionCampaignOptions>,
    | 'durationSeconds'
    | 'cycles'
    | 'translationAxis'
    | 'translationAmplitude'
    | 'rotationAxis'
    | 'rotationAmplitudeDegrees'
    | 'sampleCount'
  >,
) => Partial<RigidMotionCampaignOptions>;

const RIGID_MOTION_PRESET_NAMES: Readonly<Record<RigidMotionTrajectoryPreset, true>> = {
  'translation-slow': true,
  'translation-fast': true,
  'rotation-slow': true,
  'rotation-fast': true,
  combined: true,
};

/**
 * Resolve from the caller's requested preset before applying partial overrides.
 * This prevents a UI `combined` selection from leaking rotation into an API
 * request that only asks for `translation-slow`.
 */
export function resolveRigidMotionCampaignOptions(
  requestedOptions: Partial<RigidMotionCampaignOptions>,
  selectedPreset: RigidMotionTrajectoryPreset,
  selectedRuntimeProfile: RigidMotionCampaignRuntimeProfile,
  createTrajectoryOptions: RigidMotionTrajectoryOptionsFactory,
): ResolvedRigidMotionCampaignOptions {
  const requestedPreset = (
    requestedOptions.preset
    && Object.prototype.hasOwnProperty.call(RIGID_MOTION_PRESET_NAMES, requestedOptions.preset)
      ? requestedOptions.preset
      : selectedPreset
  ) as RigidMotionTrajectoryPreset;
  const presetOptions = createTrajectoryOptions(requestedPreset);
  const resolvedRuntimeProfile: RigidMotionCampaignRuntimeProfile =
    requestedOptions.runtimeProfile === 'gate' || requestedOptions.runtimeProfile === 'lite'
      ? requestedOptions.runtimeProfile
      : selectedRuntimeProfile;

  return {
    requestedPreset,
    resolvedRuntimeProfile,
    options: {
      ...presetOptions,
      warmupSeconds: 1.5,
      preserveSceneFields: true,
      resetFieldsBeforeRun: true,
      capturePeakFrame: true,
      ...requestedOptions,
      // Reapply resolved trajectory fields so a bare `{ preset }` cannot keep
      // amplitudes from the previously selected UI preset.
      ...createTrajectoryOptions(requestedPreset, {
        durationSeconds: requestedOptions.durationSeconds,
        cycles: requestedOptions.cycles,
        translationAxis: requestedOptions.translationAxis,
        translationAmplitude: requestedOptions.translationAmplitude,
        rotationAxis: requestedOptions.rotationAxis,
        rotationAmplitudeDegrees: requestedOptions.rotationAmplitudeDegrees,
        sampleCount: requestedOptions.sampleCount,
      }),
      runtimeProfile: resolvedRuntimeProfile,
    },
  };
}
