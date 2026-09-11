/** User-triggered flipbook UI. Does not start a bake by itself. */
export const OPEN_FLIPBOOK_WIZARD_EVENT = 'flame-lab:open-flipbook-wizard' as const;

export function requestFlipbookWizard(): void {
  window.dispatchEvent(new Event(OPEN_FLIPBOOK_WIZARD_EVENT));
}
