/** Keyboard ownership for the viewport's small gesture-settings popover. */
function editing(element: Element): boolean {
  if (['input', 'textarea', 'select'].includes(element.tagName.toLowerCase())) return true;
  if (element instanceof HTMLElement && element.isContentEditable) return true;
  // Protect an editor's domain even when a focused descendant disables editing.
  for (let current: Element | null = element; current; current = current.parentElement) {
    const value = current.getAttribute('contenteditable')?.toLowerCase();
    if (value === '' || value === 'true' || value === 'plaintext-only') return true;
  }
  return false;
}
export function interactionKeyboardBlocked(event: KeyboardEvent, settings: HTMLElement | null, settingsOpen: boolean): boolean {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return true;
  if (event.key === 'Escape' && (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)) return true;
  const contexts = [event.target, document.activeElement, ...event.composedPath()];
  return contexts.some(value => value instanceof Element && editing(value)
    && !(event.key === 'Escape' && settingsOpen && settings?.contains(value)));
}
