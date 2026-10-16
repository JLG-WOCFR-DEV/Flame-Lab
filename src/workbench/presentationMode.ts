/**
 * Session-only Présentation V1 helpers.
 * No scene schema, no preference slot, no GPU resources.
 */

export const PRESENTATION_GUIDE_OVERRIDES = {
  showDomainBounds: false,
  showFloorGrid: false,
  showWorldAxes: false,
  showEmitterWireframe: false,
} as const;

export type PresentationGuideControls = {
  showDomainBounds: boolean;
  showFloorGrid?: boolean;
  showWorldAxes: boolean;
  showEmitterMeshes?: boolean;
  showEmitterWireframe?: boolean;
};

export type PresentationToggleBlockReason = 'busy' | 'pointer' | 'capture';
export const PRESENTATION_EXIT_EVENT = 'flame-lab-presentation-exit-v1';

/** Normal presentation stays passive; the welcome explicitly offers two toys. */
export function presentationAllowsInteraction(presentationActive: boolean, welcomeActive = false): boolean {
  return !presentationActive || welcomeActive;
}

export function applyPresentationViewportControls<T extends PresentationGuideControls>(
  controls: T,
): T {
  return {
    ...controls,
    ...PRESENTATION_GUIDE_OVERRIDES,
  };
}

export function presentationToggleBlocked(input: {
  busyAny: boolean;
  pointerActive: boolean;
  captureActive: boolean;
}): PresentationToggleBlockReason | null {
  if (input.busyAny) return 'busy';
  if (input.pointerActive) return 'pointer';
  if (input.captureActive) return 'capture';
  return null;
}

export function isCaptureChromeBlocking(
  root: { querySelector: (selector: string) => Element | null } | null = typeof document === 'undefined'
    ? null
    : document,
): boolean {
  if (!root) return false;
  return Boolean(root.querySelector('.viewport-camera-overlay[data-expanded="true"]'));
}

export function hasPriorityEscapeConsumer(
  root: { querySelectorAll: (selector: string) => ArrayLike<Element> } | null = typeof document === 'undefined'
    ? null
    : document,
): boolean {
  if (!root) return false;
  const dialogs = root.querySelectorAll('dialog[open]');
  for (let index = 0; index < dialogs.length; index += 1) {
    const dialog = dialogs[index];
    if (dialog && typeof (dialog as HTMLElement).matches === 'function'
      && (dialog as HTMLElement).matches(':modal')) {
      return true;
    }
  }
  return false;
}

export function shouldExitPresentationOnEscape(input: {
  presentationActive: boolean;
  helpOpen: boolean;
  commandPaletteOpen: boolean;
  modalDialogOpen: boolean;
  defaultPrevented: boolean;
}): boolean {
  if (!input.presentationActive) return false;
  if (input.defaultPrevented) return false;
  if (input.helpOpen || input.commandPaletteOpen || input.modalDialogOpen) return false;
  return true;
}
