import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type MutableRefObject,
} from 'react';
import {
  createVolumeOperationCoordinator,
  reduceVolumeOperationUi,
  type VolumeOperationCoordinator,
  type VolumeOperationKind,
  type VolumeOperationToken,
} from '../operations/volumeOperationCoordinator';

export interface VolumeOperationBusyState {
  any: boolean;
  scene: boolean;
  collisionValidation: boolean;
  browserBaseline: boolean;
  apertureCalibration: boolean;
  geometricAperture: boolean;
  smallCellStudy: boolean;
  smallCellGpuRhs: boolean;
  ownershipCsr: boolean;
  pressureConvergence: boolean;
  rigidMotionDiagnostic: boolean;
  rigidMotionCampaign: boolean;
  lookComparison: boolean;
}

export interface VolumeOperationController {
  coordinator: VolumeOperationCoordinator;
  activeOperation: VolumeOperationToken | null;
  busy: VolumeOperationBusyState;
  tryBegin(kind: VolumeOperationKind): VolumeOperationToken | null;
  require(kind: VolumeOperationKind): VolumeOperationToken;
  finish(token: VolumeOperationToken): boolean;
  isBusy(): boolean;
  waitForIdle(timeoutMs?: number): Promise<void>;
  waitForIdleRef: MutableRefObject<((timeoutMs?: number) => Promise<void>) | null>;
}

/**
 * Owns the single Volume3D operation coordinator and exposes both its exact
 * admission state and the UI flags derived from the active token.
 */
export function useVolumeOperationController(): VolumeOperationController {
  const coordinatorRef = useRef<VolumeOperationCoordinator | null>(null);
  if (coordinatorRef.current === null) {
    coordinatorRef.current = createVolumeOperationCoordinator();
  }
  const coordinator = coordinatorRef.current;
  const [activeOperation, dispatchUi] = useReducer(reduceVolumeOperationUi, null);

  const tryBegin = useCallback((kind: VolumeOperationKind): VolumeOperationToken | null => {
    const token = coordinator.tryBegin(kind);
    if (token) dispatchUi({ type: 'begin', token });
    return token;
  }, [coordinator]);

  const require = useCallback((kind: VolumeOperationKind): VolumeOperationToken => {
    const token = tryBegin(kind);
    if (token) return token;
    const active = coordinator.getActive();
    throw new Error(
      `Une opération Volume3D est déjà en cours (${active ? `${active.kind}#${active.revision}` : 'none'}).`,
    );
  }, [coordinator, tryBegin]);

  const finish = useCallback((token: VolumeOperationToken): boolean => {
    if (!coordinator.finish(token)) return false;
    dispatchUi({ type: 'finish', token });
    return true;
  }, [coordinator]);

  const isBusy = useCallback((): boolean => coordinator.getActive() !== null, [coordinator]);

  const waitForIdle = useCallback(async (timeoutMs = 60_000): Promise<void> => {
    const started = performance.now();
    while (performance.now() - started < timeoutMs) {
      if (!isBusy()) return;
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    }
    const active = coordinator.getActive();
    throw new Error(
      `Volume3D toujours occupé après ${timeoutMs} ms (${active ? `${active.kind}#${active.revision}` : 'none'}).`,
    );
  }, [coordinator, isBusy]);

  const waitForIdleRef = useRef<((timeoutMs?: number) => Promise<void>) | null>(waitForIdle);
  useEffect(() => {
    waitForIdleRef.current = waitForIdle;
  }, [waitForIdle]);

  const busy = useMemo<VolumeOperationBusyState>(() => ({
    any: activeOperation !== null,
    scene: activeOperation?.kind === 'scene'
      || activeOperation?.kind === 'aperture-calibration'
      || activeOperation?.kind === 'browser-baseline',
    collisionValidation: activeOperation?.kind === 'collision-validation',
    browserBaseline: activeOperation?.kind === 'browser-baseline',
    apertureCalibration: activeOperation?.kind === 'aperture-calibration',
    geometricAperture: activeOperation?.kind === 'geometric-aperture',
    smallCellStudy: activeOperation?.kind === 'small-cell-study',
    smallCellGpuRhs: activeOperation?.kind === 'small-cell-gpu-rhs',
    ownershipCsr: activeOperation?.kind === 'ownership-csr',
    pressureConvergence: activeOperation?.kind === 'pressure-convergence',
    rigidMotionDiagnostic: activeOperation?.kind === 'rigid-motion-diagnostic',
    rigidMotionCampaign: activeOperation?.kind === 'rigid-motion-campaign',
    lookComparison: activeOperation?.kind === 'look-comparison',
  }), [activeOperation]);

  return {
    coordinator,
    activeOperation,
    busy,
    tryBegin,
    require,
    finish,
    isBusy,
    waitForIdle,
    waitForIdleRef,
  };
}
