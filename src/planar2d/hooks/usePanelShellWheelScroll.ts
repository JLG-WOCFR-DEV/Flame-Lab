import { useEffect, type RefObject } from 'react';

function isScrollableOverflow(style: CSSStyleDeclaration): boolean {
  const oy = style.overflowY;
  return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
}

function canScrollVertically(element: HTMLElement, deltaY: number): boolean {
  if (element.scrollHeight <= element.clientHeight + 1) return false;
  if (deltaY < 0 && element.scrollTop > 0) return true;
  if (deltaY > 0 && element.scrollTop + element.clientHeight < element.scrollHeight - 1) {
    return true;
  }
  return false;
}

/**
 * Ensures the panel shell always receives wheel scrolling even when DialKit /
 * nested overflow traps sit under the cursor. Nested scrollers still get
 * priority when they can absorb the delta.
 */
export function usePanelShellWheelScroll(shellRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return; // browser zoom / planar zoom chords
      if (Math.abs(event.deltaY) < 0.5 && Math.abs(event.deltaX) < 0.5) return;

      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('input, textarea, select, [contenteditable="true"], [data-no-panel-scroll]')) {
        return;
      }

      // Prefer a nested scrollport that can still move.
      let node: HTMLElement | null = target instanceof HTMLElement
        ? target
        : target.parentElement;
      while (node && node !== shell) {
        const style = window.getComputedStyle(node);
        if (isScrollableOverflow(style) && canScrollVertically(node, event.deltaY)) {
          return;
        }
        node = node.parentElement;
      }

      if (!canScrollVertically(shell, event.deltaY) && shell.scrollHeight <= shell.clientHeight + 1) {
        return;
      }

      event.preventDefault();
      shell.scrollTop += event.deltaY;
    };

    shell.addEventListener('wheel', onWheel, { passive: false, capture: true });
    return () => shell.removeEventListener('wheel', onWheel, { capture: true } as EventListenerOptions);
  }, [shellRef]);
}
