import type { ContextItem } from '@mobius/shared';

/**
 * Reflexes (docs/design/instant.md): a plain command said to Mobius Live, such as "click Save" or "scroll down", is done
 * at once on this computer (computer.reflex in the host) instead of waiting about two seconds for the model. The host
 * decides what is certain enough; this side only skips asking it for what can't be a command, and keeps what was done
 * so the next message tells the model.
 */

/** The words a reflex can start with, after "please" or "Mobius". The host checks the rest. */
const STARTS = /^(?:(?:hey |ok )?mobius,? |please |can you |could you |now )*(?:click|press|tap|hit|select|choose|pick|scroll|type|undo|find|look for|open|start|launch|switch|go to|bring up|show|hide|snap|minimi[sz]e|maximi[sz]e|make it|full window|next|previous|other|last)\b/i;

/** Whether what was said could be a reflex: short, and starting with one of its command words. */
export function mayBeReflex(said: string): boolean {
  const text = said.trim();
  if (!text || text.length > 4000) return false;
  return STARTS.test(text) && (/^type\b/i.test(text) || text.split(/\s+/).length <= (/^(?:find|look for|scroll (?:down )?to)\b/i.test(text) ? 14 : 10));
}

interface Done { said: string; what: string; at: number }
let done: Done[] = [];
/** The most reflexes remembered for the next message. */
const MOST = 20;

/** A reflex was done: remembered until the next message goes to the model. */
export function noteReflex(said: string, what: string, at = Date.now()): void {
  done = [...done, { said: said.trim(), what: what.trim(), at }].slice(-MOST);
}

/** What reflexes did since the last message, as an attachment for the next one (and forgotten here), or null. */
export function takeReflexes(): ContextItem | null {
  if (done.length === 0) return null;
  const lines = done.map((d) => `- The person said "${d.said}": ${d.what.split('\n')[0] ?? ''}`);
  done = [];
  return { kind: 'note', title: 'Done at once by Mobius Live', source: 'Mobius Live', text: `Before this message, Mobius Live did these at once, as the person asked, without you:\n${lines.join('\n')}` };
}

/** The Live bar's line for a reflex: its first sentence ("Clicked button "Save" in notepad."). */
export function reflexLine(what: string): string {
  const first = (what.split('\n')[0] ?? '').trim();
  return first.length > 90 ? `${first.slice(0, 89)}…` : first;
}

/** For tests: forget what was done. */
export function resetReflexes(): void { done = []; }
