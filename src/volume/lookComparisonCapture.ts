/**
 * Single-lock frozen A/B look capture. CPU orchestration only:
 * the host performs render/queue/encode. Never calls the public HQ API.
 */

import {
  assembleFrozenLookImagePair,
  admitLookImageComparison,
  isLookImageComparisonRefusal,
  type FrozenLookImagePairSidecar,
  type LookImageComparisonAdmission,
  type LookImageComparisonRequest,
  type OptionalDatum,
} from '../diagnostics/lookImageComparison.ts';
import type { VolumeOperationCoordinator, VolumeOperationToken } from '../operations/volumeOperationCoordinator.ts';

export const LOOK_COMPARISON_OPERATION = 'look-comparison' as const;

export class LookComparisonCaptureError extends Error {
  readonly code: string;
  readonly path?: string;

  constructor(code: string, message: string, path?: string) {
    super(message);
    this.name = 'LookComparisonCaptureError';
    this.code = code;
    this.path = path;
  }
}

export type LookComparisonRestorableState = object;

export type LookComparisonHost = {
  acquireEngineLock(): boolean;
  releaseEngineLock(): void | Promise<void>;
  isDisposed(): boolean;
  isDeviceLost(): boolean;
  generation(): number;
  snapshotRestorableState(): LookComparisonRestorableState;
  freeze(): void | Promise<void>;
  waitSubmittedCommands(): Promise<void>;
  applyLook(admission: LookImageComparisonAdmission, side: 'a' | 'b'): void;
  render(): void | Promise<void>;
  waitForQueue(): Promise<void>;
  encodePng(): Promise<Blob | null>;
  restore(state: LookComparisonRestorableState): void;
  suspendUntilRecovery(reason: string): void;
  markInvalid(reason: string): void;
  invalidReason(): string | null;
  clearPreviousFrameTime(): void;
  hashPng(blob: Blob): Promise<string>;
  simulationTimeSeconds(): number;
  engineGeneration(): number;
  sceneRevision(): number;
  collisionRevision(): OptionalDatum<number>;
  storeMutations(): number;
  simulationSteps(): number;
};

export type LookComparisonCaptureInput = {
  coordinator: VolumeOperationCoordinator;
  host: LookComparisonHost;
  request: LookImageComparisonRequest;
  pairId: string;
  generatedAt?: string;
  build: unknown;
  environment: {
    os: unknown;
    gpu: unknown;
    driver: unknown;
    browser: unknown;
  };
};

export type LookComparisonCaptureResult = {
  blobA: Blob;
  blobB: Blob;
  sidecar: FrozenLookImagePairSidecar;
};

function fail(code: string, message: string, path?: string): never {
  throw new LookComparisonCaptureError(code, message, path);
}

function assertStillValid(
  host: LookComparisonHost,
  coordinator: VolumeOperationCoordinator,
  token: VolumeOperationToken,
  generation: number,
): void {
  if (host.isDisposed() || host.isDeviceLost()) {
    fail('disposed', 'runtime détruit ou device lost pendant la comparaison A/B');
  }
  if (host.generation() !== generation) {
    fail('generation', 'la génération moteur a changé pendant la comparaison A/B');
  }
  if (!coordinator.isActive(token)) {
    fail('token', 'le jeton look-comparison n’est plus actif');
  }
  const invalid = host.invalidReason();
  if (invalid) {
    fail('invalidated', `comparaison invalidée (${invalid})`);
  }
}

async function encodeSide(
  host: LookComparisonHost,
  coordinator: VolumeOperationCoordinator,
  token: VolumeOperationToken,
  generation: number,
  admission: LookImageComparisonAdmission,
  side: 'a' | 'b',
): Promise<Blob> {
  assertStillValid(host, coordinator, token, generation);
  host.applyLook(admission, side);
  await host.render();
  assertStillValid(host, coordinator, token, generation);
  await host.waitForQueue();
  assertStillValid(host, coordinator, token, generation);
  const blob = await host.encodePng();
  assertStillValid(host, coordinator, token, generation);
  if (!blob) {
    fail('encode', `toBlob a renvoyé null pour l’image ${side.toUpperCase()}`);
  }
  return blob;
}

export async function captureLookComparisonBlobPair(
  input: LookComparisonCaptureInput,
): Promise<LookComparisonCaptureResult> {
  const admitted = admitLookImageComparison(input.request);
  if (isLookImageComparisonRefusal(admitted)) {
    fail(admitted.code, admitted.message, admitted.path);
  }

  const token = input.coordinator.tryBegin(LOOK_COMPARISON_OPERATION);
  if (!token) {
    fail('busy', 'une opération Volume3D est déjà en cours');
  }
  if (!input.host.acquireEngineLock()) {
    input.coordinator.finish(token);
    fail('busy', 'un verrou moteur de capture est déjà pris');
  }

  const generation = input.host.generation();
  let snapshot: LookComparisonRestorableState | null = null;
  let restoreAttempted = false;
  try {
    if (input.host.isDisposed() || input.host.isDeviceLost()) {
      fail('disposed', 'runtime indisponible à l’admission');
    }
    const revalidated = admitLookImageComparison(input.request);
    if (isLookImageComparisonRefusal(revalidated)) {
      fail(revalidated.code, revalidated.message, revalidated.path);
    }
    snapshot = input.host.snapshotRestorableState();
    await input.host.freeze();
    await input.host.waitSubmittedCommands();
    assertStillValid(input.host, input.coordinator, token, generation);

    const blobA = await encodeSide(
      input.host,
      input.coordinator,
      token,
      generation,
      revalidated,
      'a',
    );
    const blobB = await encodeSide(
      input.host,
      input.coordinator,
      token,
      generation,
      revalidated,
      'b',
    );

    restoreAttempted = true;
    try {
      if (input.host.isDisposed() || input.host.isDeviceLost()) {
        fail('disposed', 'runtime détruit avant la restauration A/B');
      }
      input.host.restore(snapshot);
    } catch (error) {
      input.host.suspendUntilRecovery(
        error instanceof Error ? error.message : 'restauration A/B impossible',
      );
      throw error;
    }

    const [hashA, hashB] = await Promise.all([
      input.host.hashPng(blobA),
      input.host.hashPng(blobB),
    ]);
    const sidecar = assembleFrozenLookImagePair({
      admission: revalidated,
      pairId: input.pairId,
      generatedAt: input.generatedAt,
      simulationTimeSeconds: input.host.simulationTimeSeconds(),
      engineGeneration: input.host.engineGeneration(),
      sceneRevision: input.host.sceneRevision(),
      collisionRevision: input.host.collisionRevision(),
      pngA: { sha256: hashA, byteLength: blobA.size },
      pngB: { sha256: hashB, byteLength: blobB.size },
      build: input.build,
      environment: input.environment,
    });
    if (isLookImageComparisonRefusal(sidecar)) {
      fail(sidecar.code, sidecar.message, sidecar.path);
    }
    return { blobA, blobB, sidecar };
  } catch (error) {
    if (!restoreAttempted && snapshot && !input.host.isDisposed() && !input.host.isDeviceLost()) {
      restoreAttempted = true;
      try {
        input.host.restore(snapshot);
      } catch (restoreError) {
        input.host.suspendUntilRecovery(
          restoreError instanceof Error ? restoreError.message : 'restauration A/B impossible',
        );
      }
    }
    throw error;
  } finally {
    try {
      input.host.clearPreviousFrameTime();
      await input.host.releaseEngineLock();
    } finally {
      input.coordinator.finish(token);
    }
  }
}
