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

  return new Promise<Blob>((resolve, reject) => {
    const encode = () => {
      try {
        // Request the snapshot immediately after render (also for a sync draw).
        canvas.toBlob((blob) => {
          if (!blob || blob.size === 0) reject(new Error('Photo impossible : encodage de l’image échoué.'));
          else resolve(blob);
        }, type, quality);
      } catch {
        reject(new Error('Photo impossible : accès au canevas ou encodage refusé.'));
      }
    };
    try {
      const frame = target.renderFrame();
      if (frame) void frame.then(encode, () => reject(new Error('Photo impossible : rendu de la scène échoué.')));
      else encode();
    } catch {
      reject(new Error('Photo impossible : rendu de la scène échoué.'));
    }
  });
}
