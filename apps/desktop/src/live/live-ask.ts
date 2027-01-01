import type { AnswerFor, LiveAsk } from '@mobius/shared';
import { finalNote, finalVerb, plainUse, previewArguments, siteAsk } from '../common/work/actions';
import { asksToSignIn } from '../mobius/activity';
import type { Item } from '../mobius/conversation';
import type { LiveAskHandle } from './LiveBar';

/** A step as a question you answer: "send an email to Priya" is "Send an email to Priya?". */
const question = (step: string): string => `${step.charAt(0).toUpperCase()}${step.slice(1).replace(/[.?]$/, '')}?`;

/** A question's own number, from its call: a press on one drawn a moment ago never answers the next. */
const idOf = (callId: string): number => { let n = 7; for (const c of callId) n = (Math.imul(n, 31) + c.codePointAt(0)!) >>> 0; return n; };

/** What the Live bar says while Mobius waits on you, and how its buttons answer: the newest step waiting for an OK, else an open question. */
export function askOf(items: readonly Item[], onAnswer: (requestId: number, approve: boolean, duration: AnswerFor) => unknown, onReply?: (callId: string, text: string) => unknown): LiveAskHandle | null {
  const waiting = items.findLast((i) => i.kind === 'tool' && i.status === 'waiting' && i.countdownUntil === undefined && i.requestId !== undefined);
  if (waiting?.kind === 'tool' && waiting.requestId !== undefined) {
    const id = waiting.requestId;
    const verb = finalVerb(waiting.name);
    const agentStep = /\s/.test(waiting.name.trim());
    const site = siteAsk(waiting.name, waiting.args, waiting.forJob === true);
    const preview = previewArguments(waiting.name, waiting.args);
    const origin = waiting.origin ? (waiting.earlier ? `Mobius read ${waiting.origin} in this thread.` : `Asked by text in ${waiting.origin}, not by you.`) : null;
    const view: LiveAsk = {
      id,
      kind: 'approval',
      text: agentStep ? `Let Antigravity take this step: ${waiting.name.trim()}?` : site?.title ?? question(plainUse(waiting.name, waiting.args)),
      go: site?.go ?? verb ?? 'Allow once',
      refuse: site?.refuse ?? (verb ? `Don’t ${verb.toLowerCase()}` : 'Don’t allow'),
      canAlways: !waiting.onceOnly && !verb,
      note: origin ?? finalNote(waiting.name),
      preview: preview ? preview.text.replace(/\s+/g, ' ').trim().slice(0, 240) || null : null,
    };
    return { view, answer: (approve, duration) => void onAnswer(id, approve, duration) };
  }
  const asked = items.findLast((i) => i.kind === 'question' && i.status === 'open');
  if (asked?.kind === 'question') {
    const view: LiveAsk = { id: idOf(asked.callId), kind: 'question', text: asked.question, go: 'Answer', canAlways: false, note: null, preview: null };
    // Signing in is done on the page, with what goes with it in the conversation.
    if (!onReply || asked.choices.length === 0 || asksToSignIn(asked)) return { view };
    return { view: { ...view, choices: asked.choices }, choose: (pick) => { const said = asked.choices[pick]; if (said) void onReply(asked.callId, said); } };
  }
  return null;
}
