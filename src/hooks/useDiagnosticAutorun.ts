import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { VolumeFireViewportHandle } from '../components/VolumeFireViewport';
import {
  downloadBrowserBaselineArtifact,
  downloadRigidMotionCampaignArtifact,
} from './useFlameLabTestApi';
import type { VolumeBrowserBaselineAutoRun } from '../diagnostics/browserBaseline';
import type { BackendMode, RuntimeStatus } from '../types';
import type { RigidMotionCampaignAutoRun } from '../volume/rigidMotionValidationCampaign';
import type { VolumeDiagnosticsController } from './useVolumeDiagnosticsController';

export interface DiagnosticAutorunOptions {
  browser: VolumeBrowserBaselineAutoRun | null;
  rigidMotion: RigidMotionCampaignAutoRun | null;
  backend: BackendMode;
  status: RuntimeStatus;
  operationBusy: boolean;
  runtimeGeneration: number;
  viewportRef: MutableRefObject<VolumeFireViewportHandle | null>;
  diagnostics: VolumeDiagnosticsController;
  setStatus: Dispatch<SetStateAction<RuntimeStatus>>;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** Runs query-string campaigns once the Volume3D viewport is actually idle. */
export function useDiagnosticAutorun({
  browser,
  rigidMotion,
  backend,
  status,
  operationBusy,
  runtimeGeneration,
  viewportRef,
  diagnostics,
  setStatus,
}: DiagnosticAutorunOptions): void {
  const browserStartedRef = useRef(false);
  const rigidMotionStartedRef = useRef(false);
  const { actions, runnersRef } = diagnostics;

  useEffect(() => {
    if (!browser || browserStartedRef.current) return;
    if (
      backend !== 'volume3d'
      || status.phase !== 'ready'
      || operationBusy
      || !viewportRef.current?.isReady()
    ) return;
    browserStartedRef.current = true;
    actions.setBrowserBaselineFixture(browser.options.fixture);
    void runnersRef.current.runBrowserBaseline(browser.options).then((artifact) => {
      if (browser.autoDownload) downloadBrowserBaselineArtifact(artifact);
    }).catch((error: unknown) => {
      window.__FLAME_LAB_BASELINE_ERROR__ = errorMessage(
        error,
        'Échec de la baseline automatique.',
      );
    });
  }, [
    actions,
    backend,
    browser,
    operationBusy,
    runnersRef,
    runtimeGeneration,
    status.phase,
    viewportRef,
  ]);

  useEffect(() => {
    if (!rigidMotion || rigidMotionStartedRef.current || browser) return;
    if (
      backend !== 'volume3d'
      || status.phase !== 'ready'
      || operationBusy
      || !viewportRef.current?.isReady()
    ) return;
    rigidMotionStartedRef.current = true;
    actions.setRigidMotionCampaignPreset(rigidMotion.options.preset);
    void runnersRef.current.runRigidMotionCampaign(rigidMotion.options).then((artifact) => {
      if (rigidMotion.autoDownload) downloadRigidMotionCampaignArtifact(artifact);
    }).catch((error: unknown) => {
      setStatus({
        phase: 'error',
        message: errorMessage(error, 'Échec de la campagne rigide automatique.'),
      });
    });
  }, [
    actions,
    backend,
    browser,
    operationBusy,
    rigidMotion,
    runnersRef,
    runtimeGeneration,
    setStatus,
    status.phase,
    viewportRef,
  ]);
}
