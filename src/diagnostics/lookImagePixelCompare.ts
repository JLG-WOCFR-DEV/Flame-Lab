/**
 * User-triggered A/B pixel compare. Decodes PNG blobs off the frame loop.
 * L1 on RGBA8 — not a perceptual metric and not a TSL proof.
 * Never call from the frame loop.
 */

export const LOOK_IMAGE_PIXEL_COMPARE_METHOD = 'look-image-pixel-l1-v1' as const;

export interface LookImagePixelCompare {
  method: typeof LOOK_IMAGE_PIXEL_COMPARE_METHOD;
  width: number;
  height: number;
  byteCount: number;
  pixelCount: number;
  maxAbs: number;
  meanAbs: number;
  differingChannels: number;
  identical: boolean;
}

export function compareRgba8(
  a: Uint8Array | Uint8ClampedArray,
  b: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): LookImagePixelCompare {
  if (a.length !== b.length) {
    throw new Error(`buffers A/B de longueurs différentes (${a.length} vs ${b.length})`);
  }
  if (a.length !== width * height * 4) {
    throw new Error(`buffer ${a.length} octets ≠ ${width}×${height}×4`);
  }
  let maxAbs = 0;
  let sumAbs = 0;
  let differingChannels = 0;
  for (let index = 0; index < a.length; index += 1) {
    const delta = Math.abs(a[index] - b[index]);
    if (delta > 0) differingChannels += 1;
    if (delta > maxAbs) maxAbs = delta;
    sumAbs += delta;
  }
  return {
    method: LOOK_IMAGE_PIXEL_COMPARE_METHOD,
    width,
    height,
    byteCount: a.length,
    pixelCount: width * height,
    maxAbs,
    meanAbs: a.length === 0 ? 0 : sumAbs / a.length,
    differingChannels,
    identical: maxAbs === 0,
  };
}

export async function decodePngRgba(blob: Blob): Promise<{
  width: number;
  height: number;
  data: Uint8ClampedArray;
}> {
  if (typeof createImageBitmap !== 'function') {
    throw new Error('createImageBitmap indisponible pour décoder le PNG A/B.');
  }
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    bitmap.close();
    throw new Error('Canvas 2D indisponible pour décoder le PNG A/B.');
  }
  context.drawImage(bitmap, 0, 0);
  const image = context.getImageData(0, 0, bitmap.width, bitmap.height);
  bitmap.close();
  return { width: image.width, height: image.height, data: image.data };
}

export async function comparePngBlobs(
  blobA: Blob,
  blobB: Blob,
): Promise<LookImagePixelCompare> {
  const [imageA, imageB] = await Promise.all([decodePngRgba(blobA), decodePngRgba(blobB)]);
  if (imageA.width !== imageB.width || imageA.height !== imageB.height) {
    throw new Error(
      `dimensions A/B ${imageA.width}×${imageA.height} vs ${imageB.width}×${imageB.height}`,
    );
  }
  return compareRgba8(imageA.data, imageB.data, imageA.width, imageA.height);
}
