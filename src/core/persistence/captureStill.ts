/**
 * One explicitly requested visual photo. The caller supplies a composed-frame
 * render using its EXISTING renderer; no device, field readback, loop or download
 * is created here. Invoke from a user action, after warmup, never per frame.
 */
export interface StillCaptureTarget {
  canvas: Pick<HTMLCanvasElement, 'width' | 'height' | 'toBlob'>;
  /** Render the complete scene, including the volume, before encoding. */
  renderFrame: () => void | Promise<void>;
}

export interface StillCaptureOptions {
  type?: 'image/png' | 'image/jpeg' | 'image/webp';
  quality?: number;
  /** Cancels preparation/encoding; an in-flight render is drained before rejection. */
  signal?: AbortSignal;
}

export async function captureStill(target: StillCaptureTarget, options: StillCaptureOptions = {}): Promise<Blob> {
  const type = options.type ?? 'image/png';
  const quality = options.quality;
  const canvas = target.canvas;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) throw new Error('Photo impossible : format d’image inconnu.');
  if (quality !== undefined && (!Number.isFinite(quality) || quality < 0 || quality > 1)) {
    throw new Error('Photo impossible : qualité hors bornes [0, 1].');
  }
  if (!(canvas.width > 0 && canvas.height > 0)) throw new Error('Photo impossible : canevas vide.');

  const signal = options.signal;
  signal?.throwIfAborted();
  // This entry also belongs to the initial persistence graph. Load the scope
  // only on an explicit photo request, before drawing or taking a snapshot.
  const { captureStillEffect } = await import('./captureStillEffect.ts');
  signal?.throwIfAborted();
  return captureStillEffect({ canvas, renderFrame: () => target.renderFrame() }, { type, quality, signal });
}
