/**
 * User-triggered still HQ and flipbook downloads. Never called per frame.
 */
import type { MutableRefObject } from 'react';
import type { RuntimeStatus } from '../types';
import { sanitizeHighQualityCaptureOptions, type HighQualityCaptureOptions } from '../volume/highQualityCapture';
import { DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS } from '../volume/renderQualityLimits';
import { sanitizeDeterministicBakeOptions, type DeterministicBakeOptions } from '../volume/deterministicBake';
import type { VolumeFireViewportHandle } from './VolumeFireViewport';

export function useViewportCaptureExport(input: {
  volumeRef: MutableRefObject<VolumeFireViewportHandle | null>;
  seed: number;
  raySteps: number;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onStatus: (status: RuntimeStatus) => void;
  onClose: () => void;
}) {
  const exportHq = async (still?: HighQualityCaptureOptions['still']) => {
    const api = input.volumeRef.current;
    if (!api?.isReady?.() || input.busy) return;
    input.setBusy(true);
    try {
      const options = sanitizeHighQualityCaptureOptions(
        { seed: input.seed, raySteps: input.raySteps, still },
        {
          raySteps: DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS,
          renderScale: 1,
          denoise: true,
          denoiseStrength: 0.4,
        },
      );
      const fileName = await api.captureHighQualityFrame(options);
      input.onStatus({ phase: 'ready', message: `Capture HQ exportée : ${fileName}` });
      input.onClose();
    } catch (error: unknown) {
      input.onStatus({
        phase: 'error',
        message: error instanceof Error ? error.message : 'Échec de la capture HQ.',
      });
    } finally {
      input.setBusy(false);
    }
  };

  const exportFlipbook = async (requested: DeterministicBakeOptions) => {
    const api = input.volumeRef.current;
    if (!api?.isReady?.() || input.busy) return;
    input.setBusy(true);
    try {
      const options = sanitizeDeterministicBakeOptions({
        ...requested,
        seed: requested.seed ?? input.seed,
      });
      const result = await api.downloadDeterministicFlipbook(options);
      input.onStatus({
        phase: 'ready',
        message: `Flipbook exporté : ${result.fileName}`,
      });
      input.onClose();
    } catch (error: unknown) {
      input.onStatus({
        phase: 'error',
        message: error instanceof Error ? error.message : 'Échec du flipbook.',
      });
    } finally {
      input.setBusy(false);
    }
  };

  return { exportHq, exportFlipbook };
}
