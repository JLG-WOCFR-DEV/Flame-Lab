import { useLayoutEffect, type RefObject } from 'react';

/**
 * Open a native <dialog> after mount.
 * - modal: showModal() — focus trap + Escape + ::backdrop (command palette).
 * - modeless: show() — no trap, so Espace/pause and the viewport stay live
 *   (onboarding coach marks).
 * Rollback: restore role="dialog" markup and the old backdrop button.
 */
export function useNativeDialog(
  ref: RefObject<HTMLDialogElement | null>,
  mode: 'modal' | 'modeless',
): void {
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (!node.open) {
      if (mode === 'modal') node.showModal();
      else node.show();
    }
    return () => {
      if (node.open) node.close();
    };
  }, [mode]);
}
