import { useEffect, useRef } from 'react';

/** Native modal semantics and focus restoration after the modal has closed. */
export function useStudioDialog(open: boolean) {
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      element.showModal();
    } else if (!open && element.open) {
      element.close();
      returnFocus.current?.focus({ preventScroll: true });
    }
  }, [open]);
  useEffect(() => {
    const element = dialog.current;
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented || !element?.open) return;
      const controls = [...element.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]')]
        .filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.checkVisibility());
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first?.focus();
      }
    };
    element?.addEventListener('keydown', trap);
    return () => {
      element?.removeEventListener('keydown', trap);
      if (element?.open) {
        element.close();
        returnFocus.current?.focus({ preventScroll: true });
      }
    };
  }, []);
  return dialog;
}
