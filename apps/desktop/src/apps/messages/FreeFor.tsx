/**
 * A chat message that asks for your time: its words are underlined, and pressing them shows whether you are free, in the
 * day itself, with a reply ready. The reply goes in the box for you to send; nothing is sent from here.
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { isoDay } from '../../common/time/calendar-view';
import { daysSaid, taskSaid } from '../../common/time/days-said';
import { FreeTime } from '../../common/time/FreeTime';
import { saidAsks, type SaidAsk } from '../../common/time/said-asks';
import { AnchoredPopover } from '../../ui';
import '../mail/mail-times.css';

export interface PickedAsk { ask: SaidAsk; who: string; where: () => DOMRect }

/** A deadline picked in a message ("by Tuesday"): the task it makes, for TaskOffer to show at the words. */
export interface PickedTask { words: string; due: string; where: () => DOMRect }

/** The message a piece of text is in, for the times and deadlines in it: who wrote it, when, all its words, and what opens a picked one. */
export const Asked = createContext<{ who: string; sent: number; text: string; onPick: (p: PickedAsk) => void; onTask?: (p: PickedTask) => void } | null>(null);

/** How old a message may be and still be asking. */
const FRESH = 3 * 86_400_000;

/** The task `day` is the deadline of: the line of the message it stands in, without the day where that ends it. */
export function taskAt(whole: string, words: string, due: string, sent: Date): PickedTask['words'] {
  const line = whole.split(/\r?\n/).find((l) => l.includes(words)) ?? whole;
  const got = taskSaid(line, sent)[0];
  return got && (got.due === due || got.due === null) ? got.text : line.replace(/\s+/g, ' ').trim();
}

/** Words of a message, what they ask of your time and the deadlines still to come underlined. `draw` puts the rest on the page. */
export function AskedText({ text, draw }: { text: string; draw: (text: string) => ReactNode }) {
  const from = useContext(Asked);
  const asks = useMemo(() => (from && Date.now() - from.sent < FRESH ? saidAsks(text, new Date(from.sent)) : []), [text, from]);
  const days = useMemo(() => (from?.onTask ? daysSaid(text, new Date(from.sent)).filter((d) => d.due >= isoDay(new Date()) && !asks.some((a) => d.from < a.to && d.to > a.from)) : []), [text, from, asks]);
  if (!from || asks.length + days.length === 0) return <>{draw(text)}</>;
  const marks = [
    ...asks.map((ask) => ({ from: ask.from, to: ask.to, title: 'See if you are free', pick: (where: () => DOMRect) => from.onPick({ ask, who: from.who, where }) })),
    ...days.map((d) => ({ from: d.from, to: d.to, title: 'Make a task', pick: (where: () => DOMRect) => from.onTask!({ words: taskAt(from.text, text.slice(d.from, d.to), d.due, new Date(from.sent)), due: d.due, where }) })),
  ].sort((a, b) => a.from - b.from);
  let at = 0;
  return (
    <>
      {marks.map((mark) => {
        const before = text.slice(at, mark.from);
        at = mark.to;
        return <span key={mark.from}>{before && draw(before)}<button type="button" className="mail-time" title={mark.title} onClick={(e) => { const el = e.currentTarget; mark.pick(() => el.getBoundingClientRect()); }}>{text.slice(mark.from, mark.to)}</button></span>;
      })}
      {at < text.length && draw(text.slice(at))}
    </>
  );
}

export function FreeFor({ picked, onReply, onClose }: { picked: PickedAsk; onReply: (text: string) => void; onClose: () => void }) {
  const { ask, who, where } = picked;
  return (
    <AnchoredPopover label={`Time for ${who}`} where={where} onClose={onClose} className="mail-glance free-for">
      <FreeTime ask={ask} who={who} reply={{ verb: 'Reply', title: 'Puts this in the message box, for you to send', go: (text) => { onReply(text); onClose(); } }} />
    </AnchoredPopover>
  );
}
