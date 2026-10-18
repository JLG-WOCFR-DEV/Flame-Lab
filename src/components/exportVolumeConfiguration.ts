import type { RuntimeStatus } from '../types';
import type { VolumeFireViewportHandle } from './VolumeFireViewport';

/** Explicit export action; GPU resources remain behind the viewport handle. */
export function exportVolumeConfiguration(input: {
  api: VolumeFireViewportHandle | null;
  busy: boolean;
  historyBusy: boolean;
  setBusy: (busy: boolean) => void;
  onStatus: (status: RuntimeStatus) => void;
}): void {
  const { api, busy, historyBusy, setBusy, onStatus } = input;
  if (busy || historyBusy) return;
  if (!api?.isReady()) {
    onStatus({ phase: 'error', message: 'La scène n’est pas prête.' });
    return;
  }
  setBusy(true);
  void api.downloadSceneConfiguration().then(() => {
    onStatus({ phase: 'ready', message: 'Configuration préparée · conserver le JSON et le fichier .flame-scene ensemble.' });
  }).catch((error: unknown) => {
    onStatus({ phase: 'error', message: error instanceof Error ? error.message : 'Échec de la configuration.' });
  }).finally(() => setBusy(false));
}
