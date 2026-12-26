import { saveFile } from '../../shared/saveFile.ts';

/** Inside claude.ai, the page around this one saves the file (C232a). */
export function downloadBlob(blob: Blob, fileName: string): void {
  void saveFile(blob, fileName, downloadLink);
}

/**
 * Trigger one browser download and release the object URL on the next task.
 * Keeping this lifecycle in one place prevents export helpers from drifting.
 */
function downloadLink(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

export function downloadJson(fileName: string, payload: unknown): void {
  downloadBlob(
    new Blob([`${JSON.stringify(payload, null, 2)}\n`], {
      type: 'application/json;charset=utf-8',
    }),
    fileName,
  );
}
