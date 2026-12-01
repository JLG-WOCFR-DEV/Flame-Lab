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

const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image']);

/**
 * C123: Cmd/Ctrl+Z undoes a studio setting, Cmd/Ctrl+Shift+Z or Ctrl+Y redoes it.
 * Text editing keeps the browser's own undo; a slider or a select does not edit text.
 * A modal dialog other than Expert (keyboard help, export sheet) disables it.
 */
export function studioHistoryShortcut(event: KeyboardEvent): 'undo' | 'redo' | null {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.metaKey === event.ctrlKey) return null;
  const key = event.key.toLowerCase();
  const action = key === 'z' ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' && event.ctrlKey && !event.shiftKey ? 'redo' : null;
  if (!action) return null;
  // Help and export dialogs hide the scene; Expert edits it, so its sliders keep undo.
  const modal = document.querySelector('dialog:modal');
  if (modal && modal.id !== 'expert-drawer') return null;
  const contexts = [event.target, document.activeElement, ...event.composedPath()];
  const editing = contexts.some((target) => target instanceof Element && (
    (target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type))
    || target.closest('textarea, [role="textbox"], [role="combobox"]')
    || target.closest('[contenteditable]:not([contenteditable="false"])')
  ));
  return editing ? null : action;
}

/** C123: a studio setting (slider, wind arrow, button, list, box), not the scene canvas. */
export function isSettingControl(target: EventTarget | null): boolean {
  const element = target as Element | null;
  if (typeof element?.closest !== 'function' || element.closest('canvas')) return false;
  return Boolean(element.closest('input, select, textarea, button, label, [role="slider"], [role="tab"], [role="checkbox"], [role="switch"]'));
}
