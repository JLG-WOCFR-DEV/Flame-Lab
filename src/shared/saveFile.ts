/**
 * Gives a file to the person. A page shown inside claude.ai may not start a download by itself: the page around it
 * offers one, behind a confirmation. Everywhere else, a plain download link.
 */
interface HostDownloads { save: (request: { filename: string; data: Blob }) => Promise<unknown> }
type Host = { claude?: { use?: (name: 'downloads') => Promise<HostDownloads | null> } };
export type SaveOutcome = 'saved' | 'declined' | 'failed';

let host: Promise<HostDownloads | null> | undefined;
/** Asked early: the answer can take a while, and saving should follow the click. */
export function prepareSaving(): Promise<HostDownloads | null> {
  const use = (globalThis as Host).claude?.use;
  return typeof use === 'function' ? (host ??= use('downloads').catch(() => null)) : Promise.resolve(null);
}

export async function saveFile(blob: Blob, filename: string, link: (blob: Blob, filename: string) => void): Promise<SaveOutcome> {
  const downloads = await prepareSaving();
  if (!downloads) { link(blob, filename); return 'saved'; }
  try {
    await downloads.save({ filename, data: blob });
    return 'saved';
  } catch (error) {
    return (error as { code?: string } | null)?.code === 'declined' ? 'declined' : 'failed';
  }
}
