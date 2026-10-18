import { useTakeComparison, type TakeComparisonController } from './useTakeComparison';
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import {
  admitLookImageComparison,
  describeLookImageComparisonGate,
  isLookImageComparisonRefusal,
  type FrozenLookImagePairSidecar,
  type LookImageComparisonRequest,
} from '../diagnostics/lookImageComparison';
import { createLookFingerprint } from '../diagnostics/lookSnapshot';
import { createEnvironmentSnapshot } from '../diagnostics/environmentSnapshot';
import { LookComparisonCaptureError } from '../volume/lookComparisonCapture';
import type { VolumeFireViewportHandle } from '../components/VolumeFireViewport';
import type { VolumeOperationController } from './useVolumeOperationController';
import type { RuntimeStatus, VolumeControls, VolumeQuality } from '../types';
import { useVolumeMetrics, type RuntimeMetricsStore } from '../metrics/runtimeMetricsStore';
import { LOOK_SLOTS_CHANGE_EVENT, loadLookSlots } from '../workbench/lookSlots';
import {
  createLookImageObjectUrls,
  revokeLookImageObjectUrls,
  type LookImageObjectUrls,
} from '../workbench/lookImageObjectUrls';
import { downloadBlob, downloadJson } from '../utils/downloadBlob';
import type { LookImageComparisonDialogResult } from '../components/LookImageComparisonDialog';

export interface LookImageComparisonController {
  takes: TakeComparisonController;
  busy: boolean;
  disabledReason: string | null;
  error: string | null;
  open: boolean;
  result: LookImageComparisonDialogResult | null;
  run: () => void;
  close: () => void;
  downloadPngs: () => void;
  downloadSidecar: () => void;
}

function sidecarFileName(sidecar: FrozenLookImagePairSidecar): string {
  return `flame-lab-look-pair-${sidecar.pairId}.json`;
}

function pngFileName(sidecar: FrozenLookImagePairSidecar, side: 'a' | 'b'): string {
  return `flame-lab-look-${side}-${sidecar.pairId}.png`;
}

export function useLookImageComparison(input: {
  isVolume: boolean;
  status: RuntimeStatus;
  volumeControls: VolumeControls;
  volumeQuality: VolumeQuality;
  metricsStore: RuntimeMetricsStore;
  operations: VolumeOperationController;
  viewportRef: MutableRefObject<VolumeFireViewportHandle | null>;
}): LookImageComparisonController {
  const takes = useTakeComparison(input);
  const metrics = useVolumeMetrics(input.metricsStore);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LookImageComparisonDialogResult | null>(null);
  const urlsRef = useRef<LookImageObjectUrls | null>(null);
  const blobsRef = useRef<{ a: Blob; b: Blob; sidecar: FrozenLookImagePairSidecar } | null>(null);
  const generationRef = useRef(0);
  const [lookSlots, setLookSlots] = useState(loadLookSlots);

  useEffect(() => {
    const sync = () => setLookSlots(loadLookSlots());
    window.addEventListener(LOOK_SLOTS_CHANGE_EVENT, sync);
    return () => window.removeEventListener(LOOK_SLOTS_CHANGE_EVENT, sync);
  }, []);

  const replaceUrls = useCallback((next: LookImageObjectUrls | null) => {
    revokeLookImageObjectUrls(urlsRef.current);
    urlsRef.current = next;
  }, []);

  useEffect(() => () => {
    generationRef.current += 1;
    replaceUrls(null);
    blobsRef.current = null;
  }, [replaceUrls]);

  const buildRequest = useCallback((): LookImageComparisonRequest | { error: string } => {
    const slots = lookSlots;
    if (!slots.a || !slots.b) {
      return { error: describeLookImageComparisonGate({ slotA: slots.a, slotB: slots.b }) ?? 'slots manquants' };
    }
    const view = input.viewportRef.current?.getLookComparisonView?.() ?? null;
    if (!view) {
      return { error: 'Volume3D n’est pas prêt' };
    }
    return {
      backend: input.isVolume ? 'volume-3d' : 'planar-2d',
      runtimeReady: input.status.phase === 'ready' && Boolean(input.viewportRef.current?.isReady()),
      debugView: input.volumeControls.debugView,
      pointerActive: false,
      collisionStatus: view.collisionStatus,
      live: createLookFingerprint(input.volumeControls),
      slotA: slots.a,
      slotB: slots.b,
      qualityProfileRequested: input.volumeQuality,
      qualityProfileEffective: input.volumeQuality,
      seed: 0x464c,
      canvas: view.canvas,
      camera: view.camera,
    };
  }, [
    input.isVolume,
    input.status.phase,
    input.volumeControls,
    input.volumeQuality,
    input.viewportRef,
    lookSlots,
  ]);

  const disabledReason = useMemo(() => {
    if (!input.isVolume) return 'la comparaison d’images V1 exige Volume3D';
    if (busy || input.operations.busy.any) return 'une opération Volume3D est déjà en cours';
    const request = buildRequest();
    if ('error' in request) return request.error;
    const admitted = admitLookImageComparison(request);
    return describeLookImageComparisonGate({
      slotA: request.slotA,
      slotB: request.slotB,
      admitted,
    });
  }, [buildRequest, busy, input.isVolume, input.operations.busy.any]);

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  const run = useCallback(() => {
    if (busy) return;
    const request = buildRequest();
    if ('error' in request) {
      setError(request.error);
      setOpen(true);
      return;
    }
    const admitted = admitLookImageComparison(request);
    if (isLookImageComparisonRefusal(admitted)) {
      setError(admitted.message);
      setOpen(true);
      return;
    }
    const viewport = input.viewportRef.current;
    if (!viewport) {
      setError('Volume3D n’est pas prêt');
      setOpen(true);
      return;
    }
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    setBusy(true);
    setError(null);
    const environment = createEnvironmentSnapshot({
      quality: input.volumeQuality,
      backend: 'volume3d',
      metrics,
    });
    void viewport.captureLookComparisonBlobPair({
      coordinator: input.operations.coordinator,
      request,
      pairId: `look-pair-${Date.now().toString(36)}`,
      build: null,
      environment: {
        os: environment.osHint
          ? { available: true, value: environment.osHint }
          : { available: false, reason: 'os-unavailable' },
        gpu: environment.adapter?.description
          ? { available: true, value: environment.adapter.description }
          : { available: false, reason: 'gpu-unavailable' },
        driver: { available: false, reason: 'driver-unavailable' },
        browser: environment.userAgent
          ? { available: true, value: environment.userAgent }
          : { available: false, reason: 'browser-unavailable' },
      },
    }).then((captured) => {
      if (generation !== generationRef.current) {
        return;
      }
      const urls = createLookImageObjectUrls(captured.blobA, captured.blobB);
      replaceUrls(urls);
      blobsRef.current = {
        a: captured.blobA,
        b: captured.blobB,
        sidecar: captured.sidecar,
      };
      setResult({
        urlA: urls.a,
        urlB: urls.b,
        labelA: loadLookSlots().a?.label ?? 'A',
        labelB: loadLookSlots().b?.label ?? 'B',
        sidecar: captured.sidecar,
      });
      setError(null);
      setOpen(true);
    }).catch((caught) => {
      if (generation !== generationRef.current) return;
      replaceUrls(null);
      blobsRef.current = null;
      setResult(null);
      const message = caught instanceof LookComparisonCaptureError
        ? caught.message
        : caught instanceof Error
          ? caught.message
          : 'comparaison A/B impossible';
      setError(message);
      setOpen(true);
    }).finally(() => {
      if (generation === generationRef.current) setBusy(false);
    });
  }, [
    busy,
    buildRequest,
    input.operations.coordinator,
    input.viewportRef,
    input.volumeQuality,
    metrics,
    replaceUrls,
  ]);

  const downloadPngs = useCallback(() => {
    const blobs = blobsRef.current;
    if (!blobs) return;
    downloadBlob(blobs.a, pngFileName(blobs.sidecar, 'a'));
    downloadBlob(blobs.b, pngFileName(blobs.sidecar, 'b'));
  }, []);

  const downloadSidecar = useCallback(() => {
    const blobs = blobsRef.current;
    if (!blobs) return;
    downloadJson(sidecarFileName(blobs.sidecar), blobs.sidecar);
  }, []);

  return {
    takes,
    busy,
    disabledReason,
    error,
    open,
    result,
    run,
    close,
    downloadPngs,
    downloadSidecar,
  };
}
