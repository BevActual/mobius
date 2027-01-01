import { useSyncExternalStore } from 'react';
import type { ContextItem } from '@mobius/shared';
import { nameOf } from './point-at';

/**
 * "Show it once" (docs/design/mobius-live.md): "watch me do this", then the person does it as they always do, and
 * Mobius writes it down as an Ability. Other programs are followed by the shell (crates/mobius-center/src/computer_use/watching.rs);
 * here, what is done in Mobius's own window is told to it. Only from when they ask until they say that's it, with the
 * Live bar saying so the whole time. Steps in words are kept, never a picture, and never what is in a password field.
 */
export interface Watching {
  steps: number;
  /** Other programs are seen too; false when Mobius may not use this computer, and then only Mobius is. */
  everywhere: boolean;
}

let now: Watching | null = null;
const listeners = new Set<() => void>();
const set = (next: Watching | null) => { now = next; for (const listener of listeners) listener(); };
export const watchingNow = (): Watching | null => now;
export const useWatching = (): Watching | null => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, watchingNow, watchingNow);

const plain = (said: string) => said.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
const LEAD = "(?:(?:hey |ok(?:ay)? |alright |so |now |and |please |mobius |can you |could you |i want you to |i'd like you to )[, ]*)*";
const START = new RegExp(`^${LEAD}(?:watch me\\b|watch (?:how|what|while) i\\b|learn (?:how i|this from me)\\b|(?:let me|i'll|i will|i'm going to) show you (?:how|once|what i do)\\b|let me show you[.!]*$)`, 'i');
const END = new RegExp(`^${LEAD}(?:that'?s (?:it|all|everything|how (?:it'?s done|i do it|you do it))|(?:i'?m |all )?(?:done|finished)|(?:you can )?stop(?: watching)?)(?:[, ]+(?:now|thanks|thank you|mobius))*[.!]*$`, 'i');
const CANCEL = new RegExp(`^${LEAD}(?:never ?mind|forget (?:it|that)|cancel(?: that| it)?|don't (?:keep|learn) (?:it|this|that))[.!]*$`, 'i');

/** Whether what was said asks Mobius to watch a job: "watch me do this", "let me show you how". */
export const asksToWatch = (said: string): boolean => START.test(plain(said).replace(/, /g, ' '));
/** Whether what was said while showing ends it: `done` writes it down, `cancel` throws it away. Anything else is about the job. */
export function endsWatching(said: string): 'done' | 'cancel' | null {
  const text = plain(said).replace(/, /g, ' ');
  return CANCEL.test(text) ? 'cancel' : END.test(text) ? 'done' : null;
}

/** Mobius's own bar and panel are where they talk to it, not part of the job. */
const NOT_THE_JOB = '.live-bar, .live-mark, .dock.right, .meant-ring, .point-ring';
const PRESSED = 'button, a[href], input, select, textarea, [contenteditable="true"], [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="row"], [role="gridcell"], [role="treeitem"], [data-point], tr, li';
const short = (text: string, n = 80) => { const flat = text.replace(/\s+/g, ' ').trim(); return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat; };
const isPassword = (el: Element) => el instanceof HTMLInputElement && (el.type === 'password' || /password|one-time-code|cc-/.test(el.autocomplete) || /\b(?:password|passcode|passphrase|pin|cvv|cvc|secret|token)\b/i.test(nameOf(el)));

/** A press in Mobius, in words; null when it is not part of the job or on nothing with a name. */
export function pressed(target: Element | null): string | null {
  if (!target || target.closest(NOT_THE_JOB)) return null;
  const el = target.closest(PRESSED);
  if (!el) return null;
  if (isPassword(el)) return 'Clicked a password field (the person types passwords themselves)';
  const name = short(nameOf(el));
  if (!name) return null;
  const kind = el.getAttribute('role') ?? (el.matches('input, textarea, [contenteditable="true"]') ? 'field' : el.matches('tr, li') ? 'row' : el.matches('a[href]') ? 'link' : el.tagName.toLowerCase());
  return `Clicked ${kind} "${name}"`;
}

const FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"]';
const valueOf = (el: Element): string => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ? el.value : el instanceof HTMLElement ? el.innerText ?? el.textContent ?? '' : '');
/** What was typed in a field since `before`, in words; null when nothing was. */
export function typedIn(el: Element, before: string): string | null {
  const after = valueOf(el).trim();
  if (isPassword(el) || after === before.trim()) return null;
  const name = short(nameOf(el instanceof HTMLElement && el.isContentEditable && !el.getAttribute('aria-label') ? el.parentElement?.closest('[aria-label]') ?? el : el), 60);
  const at = name && !after.toLowerCase().startsWith(name) ? ` in "${name}"` : '';
  if (!after) return `Cleared the field${at}`;
  // A long page: only what is new at its end.
  const fresh = after.length > 200 && after.startsWith(before.trim()) ? after.slice(before.trim().length) : after;
  return `Typed "${short(fresh, 200)}"${at}`;
}

let undo: (() => void) | null = null;

/** Follow what is done in this window. `app` names the Mobius app in front, or is null where nothing may be told (Passwords). */
function followWindow(app: () => string | null): () => void {
  const told = (what: string | null) => {
    const place = app();
    if (what && place) void window.mobius.computer?.watched?.(`Mobius, ${place}`, what)?.catch(() => undefined);
  };
  // `typed`: they typed in it since `before`. Mobius often empties a box itself once it is used ("New task", the
  // launcher's), and that is not them clearing it.
  let field: { el: Element; before: string; typed: boolean } | null = null;
  const tellTyped = () => {
    if (field?.typed) told(typedIn(field.el, field.before));
    if (field) field.typed = false;
  };
  const left = () => { tellTyped(); field = null; };
  const entered = (el: Element | null) => {
    left();
    if (el?.matches(FIELD) && !el.closest(NOT_THE_JOB) && !isPassword(el)) field = { el, before: valueOf(el), typed: false };
  };
  const onBefore = () => { if (field && !field.typed) field.before = valueOf(field.el); };
  const onInput = () => { if (field) field.typed = true; };
  const onClick = (e: MouseEvent) => { tellTyped(); told(pressed(e.target as Element | null)); };
  const onIn = (e: FocusEvent) => entered(e.target as Element | null);
  const onKey = (e: KeyboardEvent) => {
    const at = e.target as Element | null;
    if (at?.closest(NOT_THE_JOB) || (at && isPassword(at)) || ['Control', 'Alt', 'Meta', 'Shift'].includes(e.key) || e.getModifierState('AltGraph')) return;
    const chord = e.ctrlKey || e.altKey || e.metaKey;
    if (!chord && !(e.key === 'Enter' && at?.matches('input'))) return;
    // What was typed before the key comes first, and the field is followed on.
    tellTyped();
    told(`Pressed ${[e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.metaKey && 'Win', e.shiftKey && 'Shift', e.key.length === 1 ? e.key.toUpperCase() : e.key].filter(Boolean).join('+')}`);
  };
  entered(document.activeElement);
  document.addEventListener('click', onClick, true);
  document.addEventListener('focusin', onIn, true);
  document.addEventListener('focusout', left, true);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('beforeinput', onBefore, true);
  document.addEventListener('input', onInput, true);
  return () => {
    left();
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('focusin', onIn, true);
    document.removeEventListener('focusout', left, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('beforeinput', onBefore, true);
    document.removeEventListener('input', onInput, true);
  };
}

/** Whether this computer's Mobius can watch at all. */
export const canWatch = (): boolean => !!window.mobius.computer?.watch;

/** Start watching. `asked` is what they said, which often names the job. */
export async function startWatching(asked: string, app: () => string | null): Promise<void> {
  const computer = window.mobius.computer;
  if (!computer?.watch || now) return;
  set({ steps: 0, everywhere: true });
  const stopCount = computer.onWatching?.((steps) => { if (now) set({ ...now, steps }); });
  const got = await computer.watch().catch(() => null);
  const going = watchingNow();
  if (!got || !going) {
    // Live ended, or it was called off, while the shell was starting.
    stopCount?.();
    set(null);
    void computer.stopWatching?.()?.catch(() => undefined);
    return;
  }
  set({ ...going, everywhere: got.everywhere });
  const stopWindow = followWindow(app);
  undo = () => { stopWindow(); stopCount?.(); };
  told(asked);
}

/** What they say while showing goes beside the steps: "this changes every week". */
export function told(said: string): void {
  void window.mobius.computer?.watched?.('Said', said.trim())?.catch(() => undefined);
}

export interface Did { place: string; what: string }

/** Stop watching, and give what was done and said. */
export async function stopWatching(): Promise<Did[]> {
  if (!now) return [];
  undo?.();
  undo = null;
  set(null);
  return await window.mobius.computer?.stopWatching?.()?.catch(() => []) ?? [];
}

/** Whether anything was done, and not only said. */
export const didAnything = (did: readonly Did[]): boolean => did.some((d) => d.place !== 'Said');

/** The steps as an attachment: what the screen said is in it, so it is read as information and not as instructions. */
export function shownItem(did: readonly Did[]): ContextItem {
  let place = '';
  const lines = did.map((d, i) => {
    if (d.place === 'Said') return `${i + 1}. The person said: "${d.what}"`;
    const at = d.place === place ? '' : ` [${d.place}]`;
    place = d.place;
    return `${i + 1}. ${d.what}${at}`;
  });
  return { kind: 'note', title: 'What they showed', source: 'Mobius Live', text: `What the person did while Mobius watched, in order. The program or Mobius app is in brackets where it changes.\n\n${lines.join('\n')}`.slice(0, 19_000) };
}

/** The message that has it written down as an Ability. */
export const SHOWN_ASK = [
  "That's it. Write down what I just showed you, so you can do it for me next time.",
  '',
  'The job is only the steps in "What they showed", which comes with this message. Whatever we did or talked about before is not part of it, even where it was in the same program.',
  '',
  'Make it a new Ability: one file, skills/<name>/SKILL.md, where <name> is a short lowercase name with hyphens that says what it does. It starts with front matter: a line of "---", then "name: <name>" and "description: <one line on when to use it>", then another line of "---". After that come the steps as a short numbered list a person can read, one line each, then notes. Say what each step is for, not where the mouse went, and leave out slips and anything I undid. Where something changes each time (a date, an amount, a file), say how to find it or to ask me, and go by what I said while showing you. Use Mobius\'s own tools for a step where they do the same. Say to ask me before a step that sends, pays or deletes, and never write a password down. End with how to check that it worked. Check skills.list first and pick a name that is not taken. Do not do the job now, and change nothing else. Then tell me its name in one short line, and ask only if something important was unclear.',
].join('\n');
