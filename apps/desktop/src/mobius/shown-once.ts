import { useEffect, useRef, useState } from 'react';
import type { LiveAsk } from '@mobius/shared';
import type { LiveAskHandle } from '../live/LiveBar';
import { KEPT_EVENT, fileKept, keepTurn, turnId } from '../review/ReviewStrip';
import { parseSkill } from '../apps/store/skill-format';

/**
 * The card at the end of "Show it once" (live-watch.ts): the Ability Mobius wrote from what it was shown, with its steps,
 * to Keep or Discard on the Live bar. It is the same change the review strip under the conversation holds, so an
 * answer in either place settles both. Asked to change something ("the last step is wrong"), the card comes back with it.
 */
interface Shown { conversation: string; name: string; steps: string[]; files: string[]; /** The turns that wrote it: the first, then each that changed it. */ turns: string[] }

/** Far from the numbers of steps waiting for an OK, so an answer to one is never taken for the other. */
const FIRST_ID = 1_000_000_000;
/** The most steps the card lists. */
export const MOST_STEPS = 12;

let expected: string | null = null;
/** The next turn in this conversation writes an Ability from what was shown. */
export function expectShown(conversation: string): void { expected = conversation; }

let answerNow: ((keep: boolean) => void) | null = null;
const KEEP = /^(?:yes|yeah|yep|sure|perfect|great)?[, ]*(?:keep (?:it|this|that)|save (?:it|this|that)|keep|yes|yeah|yep|yes please)[.!]*$/i;
const DISCARD = /^(?:no|nah)?[, ]*(?:discard(?: it| this| that)?|don['’]?t (?:keep|save) (?:it|this|that)|throw it away|no|no thanks)[.!]*$/i;
/** What was said, when it answers the card: "keep it", "discard it". False when there is no card, or it says something else. */
export function answersShown(said: string): boolean {
  const text = said.trim();
  const keep = KEEP.test(text);
  if (!answerNow || !(keep || DISCARD.test(text))) return false;
  answerNow(keep);
  return true;
}

/** "friday-report" as a person writes it: "Friday report". */
const titled = (name: string) => { const words = name.replace(/-/g, ' ').trim(); return words.charAt(0).toUpperCase() + words.slice(1); };

export async function readShown(conversation: string, was: Shown | null): Promise<Shown | null> {
  const got = await window.mobius.changes?.lastTurn(conversation).catch(() => null);
  // Not answered for now: the card stays until it is.
  if (!got || !('files' in got)) return was;
  const turn = turnId(conversation, got.checkpoint);
  const files = got.files.filter((f) => /^skills\/[^/]+\//.test(f.replace(/\\/g, '/')) && !(turn && fileKept(turn, f)));
  const name = files.map((f) => f.replace(/\\/g, '/').split('/')[1]!)[0];
  // A turn that changed no Ability (a question answered) leaves the card as it was.
  if (!name || !turn) return was;
  const skill = await window.mobius.skills?.read(name).catch(() => null);
  if (!skill || !('text' in skill)) return null;
  const same = was?.name === name ? was : null;
  return { conversation, name, steps: parseSkill(skill.text).steps, files: [...new Set([...(same?.files ?? []), ...files])], turns: [...new Set([...(same?.turns ?? []), turn])] };
}

/**
 * Puts the Ability's files back as they were before the first of the turns that wrote it: gone, or the one they had
 * before. By those turns themselves, never "the last turn": once something else was asked, that is another turn, and
 * the Ability stayed on disk while its card said it was discarded. False when something was not put back.
 */
export async function discardShown(shown: Pick<Shown, 'conversation' | 'files' | 'turns'>): Promise<boolean> {
  for (const [i, turn] of [...shown.turns].reverse().entries()) {
    const start = turn.slice(shown.conversation.length + 1);
    // Only what the person changed after the last of them stops it; between two of them it is the turns' own.
    for (const file of shown.files) {
      const back = await window.mobius.changes.undoTurnFile(shown.conversation, start, file, i > 0).catch(() => null);
      if (!back?.ok) return false;
    }
  }
  return true;
}

export function useShownOnce(conversation: string, busy: boolean): LiveAskHandle | null {
  const [shown, setShown] = useState<Shown | null>(null);
  const id = useRef(FIRST_ID);
  const latest = useRef(shown);
  latest.current = shown;
  const ran = useRef(false);
  useEffect(() => {
    if (busy) { ran.current = true; return; }
    if (!ran.current) return;
    ran.current = false;
    const was = latest.current?.conversation === conversation ? latest.current : null;
    if (expected !== conversation && !was) return;
    expected = null;
    let stale = false;
    void readShown(conversation, was).then((next) => { if (!stale) { id.current += 1; setShown(next); } });
    return () => { stale = true; };
  }, [busy, conversation]);
  // Kept or discarded under the conversation: the card goes too.
  useEffect(() => {
    const kept = (event: Event) => { const turn: unknown = (event as CustomEvent).detail; if (latest.current?.turns.some((t) => t === turn)) setShown(null); };
    window.addEventListener(KEPT_EVENT, kept);
    return () => window.removeEventListener(KEPT_EVENT, kept);
  }, []);
  const up = !busy && shown?.conversation === conversation ? shown : null;
  const answer = (keep: boolean) => {
    if (!up) return;
    setShown(null);
    void (async () => {
      if (!keep && !(await discardShown(up))) { setShown(up); return; }
      for (const turn of up.turns) keepTurn(turn, 'skills');
    })();
  };
  const answerRef = useRef(answer);
  answerRef.current = answer;
  const on = !!up;
  useEffect(() => {
    if (!on) return;
    answerNow = (keep) => answerRef.current(keep);
    return () => { answerNow = null; };
  }, [on]);
  if (!up) return null;
  const more = up.steps.length - MOST_STEPS;
  const view: LiveAsk = {
    id: id.current, kind: 'approval', text: `Keep “${titled(up.name)}”?`, go: 'Keep', refuse: 'Discard', canAlways: false,
    note: 'Next time, just ask for it.', preview: null,
    steps: [...up.steps.slice(0, MOST_STEPS).map((s) => (s.length > 160 ? `${s.slice(0, 159)}…` : s)), ...(more > 0 ? [`And ${more} more`] : [])],
  };
  return { view, answer };
}
