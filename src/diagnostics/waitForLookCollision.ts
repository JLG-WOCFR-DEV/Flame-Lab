/** Explicit capture admission only. Reads CPU view metadata, never a GPU field. */
export async function waitForLookCollision<View extends { collisionStatus: string }>(
  getView: () => View | null | undefined,
  isCurrent: () => boolean,
  options: { timeoutMs?: number; now?: () => number; wait?: (ms: number) => Promise<void> } = {},
): Promise<View | null | undefined> {
  const now = options.now ?? (() => performance.now());
  const wait = options.wait ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const deadline = now() + (options.timeoutMs ?? 8_000);
  while (true) {
    if (!isCurrent()) throw new Error('Le viewport a changé pendant l’admission de la comparaison A/B.');
    const view = getView();
    // Error/unknown statuses are returned unchanged for the existing admission
    // validator to refuse; they must never be rewritten to ready.
    if (!view || (view.collisionStatus !== 'dirty' && view.collisionStatus !== 'building')) return view;
    if (now() >= deadline) throw new Error('La collision ne s’est pas stabilisée pour la comparaison A/B.');
    await wait(Math.min(50, deadline - now()));
  }
}
