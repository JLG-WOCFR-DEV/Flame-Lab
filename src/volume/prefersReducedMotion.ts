/**
 * OS/browser reduced-motion preference. Runtime UX only — never serialised.
 * Defaults to false when `matchMedia` is absent (Node tests, workers).
 */
export function prefersReducedMotion(
  queryMedia: ((query: string) => { matches: boolean }) | undefined = (
    typeof globalThis.matchMedia === 'function'
      ? globalThis.matchMedia.bind(globalThis)
      : undefined
  ),
): boolean {
  if (typeof queryMedia !== 'function') return false;
  try {
    return queryMedia('(prefers-reduced-motion: reduce)').matches === true;
  } catch {
    return false;
  }
}
