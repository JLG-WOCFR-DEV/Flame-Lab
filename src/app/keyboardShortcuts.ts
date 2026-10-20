/** Global commands belong to the studio only outside editing and modal contexts. */
export function acceptsStudioShortcut(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return false;
  if (document.querySelector('dialog:modal')) return false;
  const contexts = [event.target, document.activeElement, ...event.composedPath()];
  return !contexts.some((target) => target instanceof Element && (
    target.closest('input, textarea, select, [role="textbox"], [role="combobox"]')
    // Include contenteditable=false descendants of an editing host as well.
    || target.closest('[contenteditable]:not([contenteditable="false"])')
  ));
}
