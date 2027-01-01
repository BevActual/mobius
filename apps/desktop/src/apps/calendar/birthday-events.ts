/**
 * Birthdays in Calendar (docs/design/contacts-app.md, Later): every contact's birthday as a read-only all-day event in
 * a "Birthdays" calendar made on the fly, never written to a file, with an alert at 9:00 on the day unless turned off.
 */
import type { CalendarEvent, Contact } from '@mobius/shared';

/** The calendar birthdays show in. */
export const BIRTHDAYS = 'Birthdays';
const ALERT_KEY = 'mobius.calendar.birthdayAlert';

/** The alert birthdays get (minutes as an all-day event's alert: -540 = 9:00 on the day), or null for none. */
export function birthdayAlert(): number | null {
  try {
    const v = window.localStorage.getItem(ALERT_KEY);
    if (v === 'none') return null;
    if (v !== null && Number.isFinite(Number(v))) return Number(v);
  } catch { /* Nothing kept. */ }
  return -540;
}
export function setBirthdayAlert(minutes: number | null): void {
  try { window.localStorage.setItem(ALERT_KEY, minutes === null ? 'none' : String(minutes)); } catch { /* Not kept. */ }
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const pad = (n: number) => String(n).padStart(2, '0');
/** The day after, as all-day events end (the end is not in the event). */
const nextDay = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(y, m - 1, d + 1)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };

/**
 * Each birthday and anniversary between `from` and `to` (days `YYYY-MM-DD`, both in): a 29 February one is on the
 * 28th in other years. The title says the age turned, or the years, when the year is known.
 */
export function birthdayEvents(people: readonly Contact[], from: string, to: string, alert: number | null): CalendarEvent[] {
  const first = Number(from.slice(0, 4));
  const last = Number(to.slice(0, 4));
  const out: CalendarEvent[] = [];
  // Someone kept in two address books has one birthday.
  const seen = new Set<string>();
  for (const p of people) for (const kind of ['birthday', 'anniversary'] as const) {
    const m = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec((kind === 'birthday' ? p.birthday : p.anniversary) ?? '');
    if (!m) continue;
    const born = m[1] === '-' ? null : Number(m[1]);
    const month = Number(m[2]);
    const dayOf = Number(m[3]);
    if (month < 1 || month > 12 || dayOf < 1 || dayOf > 31) continue;
    const name = p.name.trim() || p.emails[0]?.value || 'Someone';
    for (let y = first; y <= last; y++) {
      if (born !== null && y < born) continue;
      const d = month === 2 && dayOf === 29 && !isLeap(y) ? 28 : dayOf;
      const day = `${y}-${pad(month)}-${pad(d)}`;
      if (day < from || day > to) continue;
      const age = born !== null && y > born ? y - born : null;
      const once = `${kind} ${day} ${name.toLowerCase()}`;
      if (seen.has(once)) continue;
      seen.add(once);
      const what = kind === 'birthday' ? 'birthday' : 'anniversary';
      out.push({
        id: `${kind}:${p.book}/${p.id}:${y}`, calendar: BIRTHDAYS, title: age ? `${name}'s ${what} (${age})` : `${name}'s ${what}`,
        start: day, end: nextDay(y, month, d), allDay: true, location: '', notes: '', repeats: false, readOnly: true, alert,
      });
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

/** The contact a birthday event is for: its book and id. */
export function birthdayOf(event: Pick<CalendarEvent, 'id'>): { book: string; id: string } | null {
  const m = /^(?:birthday|anniversary):(.*)\/([^/:]+):\d{4}$/.exec(event.id);
  return m ? { book: m[1]!, id: m[2]! } : null;
}
