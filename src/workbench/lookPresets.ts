import {
  VOLUME_LOOK_PRESETS as BASE_LOOK_PRESETS,
  type VolumeLookPreset,
  type VolumeLookPresetId as BaseLookPresetId,
} from '../components/volumeControlConfig';
import { FLAME_COLOR_PRESETS } from './flameColorPresets';

export type VolumeLookPresetId = BaseLookPresetId | 'grain' | typeof FLAME_COLOR_PRESETS[number]['id'];
type WorkbenchLookPreset = Omit<VolumeLookPreset, 'id'> & { id: VolumeLookPresetId };

/** Manual looks. Keep the library's attested base configuration untouched. */
export const VOLUME_LOOK_PRESETS: readonly WorkbenchLookPreset[] = [
  ...BASE_LOOK_PRESETS.map(preset => ({ ...preset, patch: { ...preset.patch, flickerAmount: 1 } })),
  ...FLAME_COLOR_PRESETS.map(preset => ({ ...preset, hint: 'Couleur VFX · intensité et qualité conservées' })),
  {
    id: 'grain',
    label: 'Filtre léger',
    hint: 'Gaussien léger · pas et résolution demandés conservés',
    patch: {
      flickerAmount: 1,
      denoise: true,
      denoiseMode: 'gaussian',
      denoiseStrength: 0.18,
      temporalDenoise: false,
      sharpen: false,
    },
  },
];
