import { workspaceFile } from './file-out';

/**
 * A file copied in Files, pasted anywhere in Mobius: the paste arrives in the app as one with the file itself in
 * `clipboardData.files`, just as a picture copied from another program does, so an app that takes pasted files takes
 * these with nothing added. The system clipboard holds the paths as text meanwhile: that is what other programs get, and
 * how a paste knows nothing else was copied since.
 */
let copied: { paths: readonly string[]; text: string } | null = null;

export function copyForPaste(paths: readonly string[]): void {
  const text = paths.join('\n');
  copied = { paths, text };
  void navigator.clipboard?.writeText(text).catch(() => undefined);
}

const lines = (text: string) => text.replace(/\r\n/g, '\n');

/** Watches for a paste of what Files copied. `say` tells why a file could not go. Returns how to stop. */
export function takeFilePastes(say: (problem: string) => void): () => void {
  const on = (e: ClipboardEvent) => {
    const was = copied, target = e.target;
    if (!e.isTrusted || !was || !(target instanceof Element) || lines(e.clipboardData?.getData('text/plain') ?? '') !== was.text) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    void pasteFiles(target, was, say);
  };
  window.addEventListener('paste', on, true);
  return () => window.removeEventListener('paste', on, true);
}

/** Gives `target` the files as a paste. A place that takes no files gets the paths, as it would have. */
export async function pasteFiles(target: Element, what: { paths: readonly string[]; text: string }, say: (problem: string) => void): Promise<void> {
  const data = new DataTransfer();
  let problem: string | null = null;
  for (const path of what.paths) {
    try { data.items.add(await workspaceFile(path)); } catch (e) { problem = e instanceof Error ? e.message : 'That could not be pasted.'; }
  }
  if (!target.isConnected) return;
  if (data.files.length > 0 && !target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true, composed: true }))) {
    if (problem) say(problem);
    return;
  }
  const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable);
  if (typing) document.execCommand('insertText', false, what.text);
  else if (problem) say(problem);
}
