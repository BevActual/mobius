/**
 * Days and times typed in Sheets' cells, read as formulas read them (`crates/mobius-workspace/src/when.rs`): a day is its
 * number of days since 30 December 1899, a time a share of a day. For sorting them, filling them on, and showing them.
 */
export type WhenKind = 'day' | 'moment' | 'time';
/** `write` puts another day or time the way this one was typed. */
export interface When { at: number; kind: WhenKind; write: (at: number) => string }

const two = (n: number) => String(n).padStart(2, '0');
const serial = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86_400_000 + 25_569;
function dayOf(at: number): { y: number; m: number; d: number } {
  const day = new Date(Math.round((Math.floor(at) - 25_569) * 86_400_000));
  return { y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate() };
}
const iso = (at: number) => { const { y, m, d } = dayOf(at); return `${String(y).padStart(4, '0')}-${two(m)}-${two(d)}`; };

export function whenIn(typed: string): When | null {
  const day = /^(\d{4})-(\d{1,2})-(\d{1,2})(?: (\d{1,2}):(\d{1,2}))?$/.exec(typed) ?? /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(typed);
  if (day) {
    const slashed = typed.includes('/');
    // Month first, unless it cannot be.
    const dayFirst = slashed && Number(day[1]) > 12;
    const [y, m, d] = slashed ? [Number(day[3]), Number(day[dayFirst ? 2 : 1]), Number(day[dayFirst ? 1 : 2])] : [Number(day[1]), Number(day[2]), Number(day[3])];
    const at = serial(y!, m!, d!), back = dayOf(at);
    if (at < 61 || back.y !== y || back.m !== m || back.d !== d) return null;
    if (slashed) {
      const wide = /^0/.test(typed) || /\/0/.test(typed);
      const n = (v: number) => (wide ? two(v) : String(v));
      return { at, kind: 'day', write: (x) => { const p = dayOf(x); return dayFirst ? `${n(p.d)}/${n(p.m)}/${p.y}` : `${n(p.m)}/${n(p.d)}/${p.y}`; } };
    }
    if (day[4] === undefined) return { at, kind: 'day', write: iso };
    const [h, min] = [Number(day[4]), Number(day[5])];
    if (h > 23 || min > 59) return null;
    return { at: at + (h * 60 + min) / 1440, kind: 'moment', write: (x) => { const all = Math.round(x * 1440); return `${iso(Math.floor(all / 1440))} ${two(Math.floor(all / 60) % 24)}:${two(all % 60)}`; } };
  }
  const time = /^(-?)(\d{1,4}):(\d\d)(?::(\d\d))?( ?[ap]m)?$/i.exec(typed);
  if (!time) return null;
  const [h, min, sec] = [Number(time[2]), Number(time[3]), Number(time[4] ?? 0)], half = time[5]?.trim().toLowerCase();
  if (min > 59 || sec > 59 || (half && (h < 1 || h > 12 || time[1]))) return null;
  const hours = half ? (h % 12) + (half === 'pm' ? 12 : 0) : h;
  const wide = /^0\d/.test(typed);
  const write = (x: number) => {
    const all = Math.round(Math.abs(x) * 86_400), at = half ? all % 86_400 : all;
    const hour = Math.floor(at / 3600), shown = half ? ((hour + 11) % 12) + 1 : hour;
    return `${x < 0 && all > 0 ? '-' : ''}${wide ? two(shown) : shown}:${two(Math.floor(at / 60) % 60)}${time[4] === undefined ? '' : `:${two(at % 60)}`}${half ? `${time[5]!.startsWith(' ') ? ' ' : ''}${time[5]!.trim() === time[5]!.trim().toUpperCase() ? (hour < 12 ? 'AM' : 'PM') : (hour < 12 ? 'am' : 'pm')}` : ''}`;
  };
  return { at: (time[1] ? -1 : 1) * (hours * 3600 + min * 60 + sec) / 86_400, kind: 'time', write };
}

/** A length of time as hours and minutes, with seconds where it has them: `38:15`. */
export function hoursText(at: number): string {
  const all = Math.round(Math.abs(at) * 86_400);
  return `${at < 0 && all > 0 ? '-' : ''}${Math.floor(all / 3600)}:${two(Math.floor(all / 60) % 60)}${all % 60 ? `:${two(all % 60)}` : ''}`;
}
