import { dayLabel } from '../../dates';

/**
 * A custom repeat for an event, as the iCalendar rule the host keeps (`FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270301`):
 * every N days, weeks, months or years, on chosen days of the week (weekly only), ending never, on a day, or after a
 * number of times. Only the parts `custom_rule` in calendar.rs takes.
 */
export type RuleFreq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export interface RuleParts { freq: RuleFreq; interval: number; /** Monday = 0; empty for the start's own day. */ days: number[]; until: string | null; count: number | null }

const ICAL_DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const UNIT: Record<RuleFreq, string> = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' };

export const isRule = (text: string | null | undefined): text is string => !!text && /^FREQ=/i.test(text);

export function readRule(text: string): RuleParts | null {
  const parts: RuleParts = { freq: 'WEEKLY', interval: 1, days: [], until: null, count: null };
  let freq = '';
  for (const part of text.split(';')) {
    const [k, v = ''] = part.split('=');
    const key = (k ?? '').toUpperCase();
    if (key === 'FREQ') freq = v.toUpperCase();
    else if (key === 'INTERVAL') parts.interval = Number(v);
    else if (key === 'COUNT') parts.count = Number(v);
    else if (key === 'UNTIL' && /^\d{8}/.test(v)) parts.until = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
    else if (key === 'BYDAY') parts.days = v.toUpperCase().split(',').map((d) => (ICAL_DAYS as readonly string[]).indexOf(d)).filter((d) => d >= 0).sort((a, b) => a - b);
    else return null;
  }
  if (!(freq in UNIT) || !Number.isInteger(parts.interval) || parts.interval < 1) return null;
  parts.freq = freq as RuleFreq;
  return parts;
}

export function writeRule(p: RuleParts): string {
  const out = [`FREQ=${p.freq}`];
  if (p.interval > 1) out.push(`INTERVAL=${Math.min(99, Math.round(p.interval))}`);
  if (p.count) out.push(`COUNT=${Math.min(999, Math.round(p.count))}`);
  else if (p.until) out.push(`UNTIL=${p.until.replaceAll('-', '')}`);
  const days = [...new Set(p.days)].sort((a, b) => a - b);
  if (p.freq === 'WEEKLY' && days.length) out.push(`BYDAY=${days.map((d) => ICAL_DAYS[d]).join(',')}`);
  return out.join(';');
}

/** In words: "Every 2 weeks on Mon, Wed, until 1 Mar 2027", "Every month, 6 times". */
export function ruleWords(text: string): string {
  const p = readRule(text);
  if (!p) return 'Custom';
  const unit = UNIT[p.freq];
  let said = p.interval === 1 ? `Every ${unit}` : `Every ${p.interval} ${unit}s`;
  if (p.freq === 'WEEKLY' && p.days.length) said += ` on ${p.days.map((d) => DAY_NAMES[d]).join(', ')}`;
  if (p.count) said += `, ${p.count} ${p.count === 1 ? 'time' : 'times'}`;
  else if (p.until) { const [y, m, d] = p.until.split('-').map(Number); said += `, until ${dayLabel(new Date(y!, m! - 1, d!), { year: true })}`; }
  return said;
}
