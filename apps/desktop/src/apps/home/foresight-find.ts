/**
 * What may be worth doing, found on this computer in plain code before any model is asked (docs/design/foresight.md):
 * most mail, events and charges stop here, so a look with nothing in it costs nothing.
 */
import type { CalendarEvent, MailContent, MailMessage } from '@mobius/shared';
import { formatWith, nearDayLabel, timeLabel } from '../../common/time/dates';
import { money, type Book, type Txn } from '../money/money-format';
import { oddCharges } from '../money/money-logic';
import type { Found } from './foresight';

const DAY = 86_400_000;
const one = (s: string) => s.replace(/\s+/g, ' ').trim();
export const firstName = (p: { name: string; email: string }): string => (p.name && !p.name.includes('@') ? p.name.split(/[\s,]+/)[0]! : p.email.split('@')[0]!) || 'them';

/** The words someone wrote in an email, without what they quote or forward under it. */
export function ownWords(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const end = lines.findIndex((l, i) => /^\s*-{2,}\s*(original|forwarded) message/i.test(l) || /^\s*_{10,}\s*$/.test(l) || /^\s*-- ?$/.test(l)
    || /^\s*On\b.{5,200}\bwrote:\s*$/i.test(l) || (/^\s*On\b.{5,200}$/i.test(l) && /\bwrote:\s*$/i.test(lines[i + 1] ?? '') && !/^\s*$/.test(lines[i + 1] ?? ''))
    || (/^\s*From:\s/.test(l) && /^\s*(Sent|Date|To):\s/.test(lines[i + 1] ?? '')));
  return (end < 0 ? lines : lines.slice(0, end)).filter((l) => !/^\s*>/.test(l)).join('\n').trim();
}

const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map(one).filter(Boolean);
const PROMISE = /\b(?:(?:I|we)(?:['’]ll| will|['’]m going to| am going to|['’]re going to| are going to)\s+(?:\w+\s+){0,2}?(?:send|share|get|forward|write|check|let|look|follow|reply|respond|confirm|call|have|put|draft|prepare|find|email|review|update|come back|pass|make|finish|ask)\b|let me (?:check|find out|look into|get back)\b)/i;
/** The first thing promised in someone's own words, or null. */
export const promiseIn = (text: string): string | null => sentences(ownWords(text)).find((s) => PROMISE.test(s) && !s.endsWith('?') && s.length <= 300) ?? null;
const ASKS = /\?(?=\s|$|["”)])|\b(?:could|can|would|will) you\b|\bplease (?:send|confirm|let|share|reply|advise|review|check|provide)\b|\blet me know\b/i;
/** Whether someone asks for something in their own words. */
export const asksIn = (text: string): string | null => sentences(ownWords(text)).find((s) => ASKS.test(s) && s.length <= 400) ?? null;

const ROBOT = /(?:^|[._+-])(?:no-?reply|do-?not-?reply|notifications?|newsletters?|news|mailer|updates?|marketing|billing|receipts?|alerts?|automated|bounces?|mailer-daemon|postmaster)(?:[._+@-]|$)/i;
export const fromPerson = (email: string): boolean => !ROBOT.test(email.split('@')[0] ?? '');
const subjectKey = (s: string) => one(s.replace(/^(?:\s*(?:re|fwd?|aw|sv)\s*:)+/i, '')).toLowerCase();

/** The person has written on this since: a later message of theirs in the same conversation, to the same person. */
export function answered(m: MailMessage, sent: readonly MailMessage[]): boolean {
  const who = new Set((m.box === 'sent' ? m.to : [m.from]).map((p) => p.email.toLowerCase()));
  return sent.some((s) => s.id !== m.id && s.dateMs > m.dateMs && ((m.messageId && s.references?.includes(m.messageId)) || (subjectKey(s.subject) === subjectKey(m.subject) && s.to.some((p) => who.has(p.email.toLowerCase())))));
}

export interface MailSources { inbox: readonly MailMessage[]; sent: readonly MailMessage[]; /** The messages a draft already answers. */ drafted: ReadonlySet<string>; me: ReadonlySet<string> }
/** The emails worth reading in full: newest first, from people, not answered yet. */
export function mailToRead(s: MailSources, now: number, looked: ReadonlySet<string>): MailMessage[] {
  const fresh = (m: MailMessage, days: number) => now - m.dateMs < days * DAY && m.dateMs <= now + DAY && !m.trashed && !m.archived && !looked.has(`mail:${m.id}`) && !s.drafted.has(m.id);
  const asked = s.inbox.filter((m) => fresh(m, 5) && m.category === 'primary' && !m.laterMs && !s.me.has(m.from.email.toLowerCase()) && fromPerson(m.from.email) && !answered(m, s.sent)
    // The latest in its conversation speaks for it.
    && !s.inbox.some((o) => o.dateMs > m.dateMs && o.from.email === m.from.email && subjectKey(o.subject) === subjectKey(m.subject)));
  const promised = s.sent.filter((m) => fresh(m, 7) && m.to.length > 0 && m.to.some((p) => fromPerson(p.email) && !s.me.has(p.email.toLowerCase())) && !answered(m, s.sent));
  return [...asked, ...promised].sort((a, b) => b.dateMs - a.dateMs).slice(0, 40);
}

/** "Monday", "today", "December 3": when something was said, as the end of a sentence. */
export function whenSaid(ms: number, now: number): string {
  const near = nearDayLabel(ms, now);
  if (near) return near.toLowerCase();
  return now - ms < 6 * DAY ? `on ${formatWith(ms, { weekday: 'long' })}` : `on ${formatWith(ms, { month: 'long', day: 'numeric' })}`;
}
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const dueScore = (due: string, today: string, tomorrow: string, plain: number) => (!due ? plain : due <= today ? 100 : due <= tomorrow ? 90 : plain);

/** An email the small model found worth it: `quote` is a sentence in the email, `what` names the reply. */
export function mailFound(m: MailMessage, content: MailContent, said: { what: string; quote: string; due: string; search: string[] }, now: Date): Found {
  const promise = m.box === 'sent', other = promise ? m.to.find((p) => p.email) ?? m.from : m.from;
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = iso(now), tomorrow = iso(new Date(now.getTime() + DAY)), when = whenSaid(m.dateMs, now.getTime()), name = firstName(other);
  const quote = short(one(said.quote), 140).replace(/[.…]?$/, (e) => (e === '.' ? '' : e));
  return {
    key: `mail:${m.id}`, kind: promise ? 'promise' : 'question', about: other.email.toLowerCase(), aboutLabel: other.name || other.email,
    title: said.what, why: promise ? `${upper(when)} you said “${quote}”` : `${name} asked ${when}: “${quote}”`,
    score: dueScore(said.due, today, tomorrow, promise ? 60 : 55), until: m.dateMs + (promise ? 14 : 10) * DAY,
    ref: { mail: m.id, subject: /^\s*re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}` }, search: said.search, source: promise ? `your email to ${name} ${when}` : `${name}’s email ${when}`,
    material: [`${promise ? 'The person wrote this email' : 'This email came to the person'} ${when}.`, `From: ${m.from.name} <${m.from.email}>`, `To: ${m.to.map((p) => p.name || p.email).join(', ')}`, `Subject: ${m.subject}`, '', ownWords(content.text).slice(0, 2600)].join('\n'),
  };
}

const NOT_WORK = /\b(?:stand-?up|daily|lunch|focus|break|gym|holiday|birthday|commute|out of office|busy|hold|blocked)\b/i;
/** Meetings coming up with other people and nothing prepared: today's, and from the afternoon tomorrow's too. */
export function meetingsFound(events: readonly CalendarEvent[], me: ReadonlySet<string>, now: Date, looked: ReadonlySet<string>): Found[] {
  const from = now.getTime() + 30 * 60_000, to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() >= 15 ? 2 : 1)).getTime();
  return events.flatMap((e): Found[] => {
    const start = new Date(e.start).getTime(), key = `event:${e.id}:${e.start}`;
    const others = [...(e.attendees ?? []), ...(e.organizer ? [e.organizer] : [])].filter((p, i, all) => p.email && !me.has(p.email.toLowerCase()) && all.findIndex((q) => q.email === p.email) === i);
    const mine = e.attendees?.find((p) => me.has(p.email.toLowerCase()));
    if (e.allDay || !e.title.trim() || !(start >= from && start < to) || looked.has(key) || others.length === 0 || mine?.status === 'declined' || NOT_WORK.test(e.title)) return [];
    // Something prepared: a document or a note with it, or notes of its own.
    if (e.with?.some((w) => w.kind === 'doc' || w.kind === 'note') || one(e.notes.replace(/https?:\S+/g, '')).length > 200) return [];
    const at = timeLabel(start), soon = start - now.getTime() < 4 * 3_600_000;
    return [{
      key, kind: 'brief', about: e.title.trim().toLowerCase(), aboutLabel: e.title.trim(), title: `One-page brief for the ${at} ${short(e.title.trim(), 50)}`, why: 'Nothing was prepared for it yet',
      score: soon ? 85 : 70, until: start, ref: { event: { id: e.id, calendar: e.calendar, start: e.start } }, source: 'the event in your calendar',
      search: [e.title.trim()],
      material: [`Meeting: ${e.title}`, `When: ${nearDayLabel(start, now) ?? formatWith(start, { weekday: 'long' })} at ${at}`, e.location ? `Where: ${e.location}` : '', `With: ${others.map((p) => (p.name ? `${p.name} <${p.email}>` : p.email)).join(', ')}`, e.notes ? `Its notes: ${e.notes.slice(0, 800)}` : ''].filter(Boolean).join('\n'),
    }];
  });
}
/** Who a meeting is with, from its material: their mail is read for the brief. */
export const peopleOf = (f: Found): string[] => [...(f.material.match(/^With: (.*)$/m)?.[1] ?? '').matchAll(/[^\s<>,]+@[^\s<>,]+/g)].map((m) => m[0]).slice(0, 4);

/** Charges of the last ten days worth asking about, from Finance's own Worth a look. */
export function chargesFound(book: Pick<Book, 'categories' | 'fine' | 'currency'>, txns: readonly Txn[], now: Date, looked: ReadonlySet<string>): Found[] {
  const day = (iso: string) => new Date(`${iso}T12:00:00`).getTime(), said = (iso: string) => formatWith(day(iso), { month: 'long', day: 'numeric' });
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return oddCharges(book, txns, today).flatMap(({ txn, kind, why }): Found[] => {
    const key = `charge:${txn.id}`;
    if (looked.has(key) || now.getTime() - day(txn.date) > 10 * DAY || day(txn.date) > now.getTime() + DAY) return [];
    const before = txns.filter((t) => t.payee === txn.payee && t.amount < 0 && t.id !== txn.id && t.date <= txn.date).sort((a, b) => a.date.localeCompare(b.date));
    const last = before.at(-1), amount = money(-txn.amount, book.currency), was = last ? money(-last.amount, book.currency) : '';
    // A rise of less than a dollar is not worth a letter.
    if (kind === 'rose' && (!last || -txn.amount + last.amount < 100)) return [];
    const title = kind === 'rose' ? `Note asking ${txn.payee} for the old price` : kind === 'twice' ? `Note asking ${txn.payee} about a double charge` : `Note asking ${txn.payee} about a large charge`;
    const reason = kind === 'rose' ? `It went from ${was} to ${amount} on ${said(txn.date)}` : kind === 'twice' ? `${amount} went out twice, on ${said(last?.date ?? txn.date)} and ${said(txn.date)}` : `${amount} on ${said(txn.date)}, ${why}`;
    return [{
      key, kind, about: txn.payee.toLowerCase(), aboutLabel: txn.payee, title, why: reason, score: kind === 'twice' ? 75 : kind === 'rose' ? 50 : 45, until: day(txn.date) + 21 * DAY, ref: {}, search: [], source: 'your payments in Finance',
      material: [`A charge from ${txn.payee}. ${reason}.`, 'Its charges so far:', ...[...before.slice(-5), txn].map((t) => `${said(t.date)}: ${money(-t.amount, book.currency)}`)].join('\n'),
    }];
  });
}
