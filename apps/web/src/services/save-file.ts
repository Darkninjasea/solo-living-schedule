import { IS_CLAUDE } from './platform';

interface DownloadsApi {
  save(file: { filename: string; data: string }): Promise<unknown>;
}

/**
 * Hands a generated text file to the person. In a browser it downloads; in Claude it goes
 * through Claude's download prompt, which the person may decline.
 */
export async function saveTextFile(
  filename: string,
  text: string,
  type = 'text/csv',
): Promise<void> {
  // Inside Claude the frame can't start downloads itself; Claude's own prompt does it.
  if (IS_CLAUDE && __SLS_STORAGE__ === 'claude') {
    const { waitForClaude } = await import('../local/backend');
    const runtime = await waitForClaude(3_000);
    const downloads = (await runtime?.use('downloads')) as DownloadsApi | null;
    if (!downloads) throw new Error("Downloads aren't available in this view.");
    await downloads.save({ filename, data: text });
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** Saves a binary download (web and desktop; the Claude edition has no binary downloads). */
export function saveBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
