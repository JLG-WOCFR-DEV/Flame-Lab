/** Explicit bake controls only; no per-frame readback or persistent state. */
export function throwIfBakeCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Export annulé.', 'AbortError');
}
interface BakeTickRenderer {
  setAnimationLoop(callback: (() => void) | null): void;
}
export function runCancellableBakeTick(
  renderer: BakeTickRenderer,
  signal: AbortSignal | undefined,
  action: () => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Export annulé.', 'AbortError')); return; }
    let settled = false;
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
      renderer.setAnimationLoop(null);
      if (error) reject(error); else resolve();
    };
    const abort = () => finish(new DOMException('Export annulé.', 'AbortError'));
    const timeout = setTimeout(() => finish(new Error('Le tick d’export n’a pas répondu.')), 10_000);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      renderer.setAnimationLoop(() => {
        try { throwIfBakeCancelled(signal); action(); finish(); }
        catch (error) { finish(error); }
      });
    } catch (error) { finish(error); }
  });
}
export function encodeCancellableBakePng(
  canvas: HTMLCanvasElement,
  signal: AbortSignal | undefined,
  failureMessage: string,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Export annulé.', 'AbortError')); return; }
    let settled = false;
    const finish = (blob: Blob | null, error?: unknown) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', abort);
      if (error) reject(error);
      else if (blob) resolve(blob);
      else reject(new Error(failureMessage));
    };
    const abort = () => finish(null, new DOMException('Export annulé.', 'AbortError'));
    signal?.addEventListener('abort', abort, { once: true });
    try { canvas.toBlob(blob => finish(blob), 'image/png'); }
    catch (error) { finish(null, error); }
  });
}
