import type { DeviceVoiceStatus } from '@mobius/shared';

/** One line on whether the speech server on this computer answers at the saved address, and how to start one if not. */
export function localStatusText(job: 'listen' | 'speak', ready: boolean, url: string): string {
  if (ready) return `Ready: the speech server at ${url} answers.`;
  const which = job === 'listen'
    ? 'a speech-to-text server such as faster-whisper (Speaches)'
    : 'a text-to-speech server such as Kokoro-FastAPI';
  return `Not running at ${url}. Start ${which} on this computer at that address, then check again.`;
}

/** A download's size: whole megabytes, or gigabytes to one place. */
export const megabytes = (bytes: number) => (bytes >= 1_000_000_000 ? `${(bytes / 1_000_000_000).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1_000_000))} MB`);

/** What listening on this computer is doing, in a few words beside its button: the row's description already says it is
 *  free, private and a one-time download, so this line does not say it again (docs/design/guide.md, no help text). */
export function deviceText(status: DeviceVoiceStatus): string {
  if (!status.available) return 'Not available on this computer yet';
  switch (status.state) {
    case 'ready': return 'Ready';
    case 'downloading': return status.total ? `${megabytes(status.done ?? 0)} of ${megabytes(status.total)}` : 'Downloading…';
    case 'failed': return status.message ?? 'Setting up failed.';
    default: return 'Not set up';
  }
}

/** Servers the chat model can run on that do not turn speech into text, so dictation through them cannot work. */
export function chatCannotListen(baseUrl: string): string | null {
  const url = baseUrl.trim().toLowerCase();
  if (!url) return 'No chat model is set up yet.';
  if (url.includes('anthropic.com')) return 'Anthropic does not turn speech into text.';
  if (url.startsWith('claude-code://') || url.startsWith('chatgpt://')) return 'A plan you sign in to does not turn speech into text here.';
  if (/^https?:\/\/(127\.0\.0\.1|localhost):8080\b/.test(url)) return 'A llama.cpp server does not turn speech into text.';
  return null;
}
