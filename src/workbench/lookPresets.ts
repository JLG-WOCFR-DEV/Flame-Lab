import {
  VOLUME_LOOK_PRESETS as BASE_LOOK_PRESETS,
  type VolumeLookPreset,
  type VolumeLookPresetId as BaseLookPresetId,
} from '../components/volumeControlConfig';

export type VolumeLookPresetId = BaseLookPresetId | 'grain';
type WorkbenchLookPreset = Omit<VolumeLookPreset, 'id'> & { id: VolumeLookPresetId };

/** Manual looks. Keep the library's attested base configuration untouched. */
export const VOLUME_LOOK_PRESETS: readonly WorkbenchLookPreset[] = [
  ...BASE_LOOK_PRESETS,
  {
    id: 'grain',
    label: 'Filtre léger',
    hint: 'Gaussien léger · pas et résolution demandés conservés',
    patch: {
      denoise: true,
      denoiseMode: 'gaussian',
      denoiseStrength: 0.18,
      temporalDenoise: false,
      sharpen: false,
    },
  },
];
