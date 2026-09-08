export const VOLUME_OPERATION_KINDS = [
  'scene',
  'collision-validation',
  'small-cell-study',
  'small-cell-gpu-rhs',
  'ownership-csr',
  'pressure-convergence',
  'rigid-motion-diagnostic',
  'rigid-motion-campaign',
  'look-comparison',
  'geometric-aperture',
  'aperture-calibration',
  'browser-baseline',
] as const;

export type VolumeOperationKind = typeof VOLUME_OPERATION_KINDS[number];

export interface VolumeOperationToken {
  readonly kind: VolumeOperationKind;
  readonly revision: number;
}

export interface VolumeOperationCoordinator {
  tryBegin(kind: VolumeOperationKind): VolumeOperationToken | null;
  finish(token: VolumeOperationToken): boolean;
  isActive(token: VolumeOperationToken): boolean;
  getActive(): VolumeOperationToken | null;
}

export type VolumeOperationUiAction =
  | { type: 'begin'; token: VolumeOperationToken }
  | { type: 'finish'; token: VolumeOperationToken };

export function reduceVolumeOperationUi(
  active: VolumeOperationToken | null,
  action: VolumeOperationUiAction,
): VolumeOperationToken | null {
  if (action.type === 'begin') return action.token;
  if (!sameToken(active, action.token)) return active;
  return null;
}

function sameToken(
  active: VolumeOperationToken | null,
  candidate: VolumeOperationToken,
): boolean {
  return active?.kind === candidate.kind && active.revision === candidate.revision;
}

/**
 * Synchronous admission lock for mutually exclusive Volume3D operations.
 *
 * React state remains the presentation layer. Admission and release live in a
 * ref-owned coordinator so two handlers fired before the next React commit
 * cannot both start. Tokens also prevent an older `finally` from clearing a
 * later operation.
 */
export function createVolumeOperationCoordinator(): VolumeOperationCoordinator {
  let active: VolumeOperationToken | null = null;
  let nextRevision = 1;

  return {
    tryBegin(kind) {
      if (active !== null) return null;
      const token = Object.freeze({ kind, revision: nextRevision });
      nextRevision += 1;
      active = token;
      return token;
    },

    finish(token) {
      if (!sameToken(active, token)) return false;
      active = null;
      return true;
    },

    isActive(token) {
      return sameToken(active, token);
    },

    getActive() {
      return active;
    },
  };
}
