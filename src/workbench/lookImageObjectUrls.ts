/**
 * Session Object URLs for frozen A/B PNG blobs.
 * Never holds simulation textures — only image blobs already copied out of the GPU.
 */

export type LookImageObjectUrls = {
  a: string;
  b: string;
};

export function createLookImageObjectUrls(blobA: Blob, blobB: Blob): LookImageObjectUrls {
  return {
    a: URL.createObjectURL(blobA),
    b: URL.createObjectURL(blobB),
  };
}

export function revokeLookImageObjectUrls(urls: LookImageObjectUrls | null | undefined): void {
  if (!urls) return;
  URL.revokeObjectURL(urls.a);
  URL.revokeObjectURL(urls.b);
}
