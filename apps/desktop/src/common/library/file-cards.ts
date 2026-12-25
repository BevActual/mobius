/** What a calendar file and a person's card say, read just enough to be drawn small in Files. */

const unfolded = (text: string) => text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
const plain = (v: string) => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
/** A line's name without its parameters or group ("item1.EMAIL;TYPE=work" is EMAIL), and its value. */
function part(line: string): [string, string] | null {
  const m = /^([^:;]+)((?:;(?:"[^"]*"|[^:"])*)?):(.*)$/.exec(line);
  return m ? [m[1]!.split('.').pop()!.toUpperCase(), m[3]!] : null;
}

/** "20270106T100000Z" and "20270106" as a Date, in this computer's time unless it ends in Z; null for anything else. */
function dateOf(v: string): Date | null {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(v.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4] ?? 0, m[5] ?? 0].map(Number) as [number, number, number, number, number];
  return m[7] ? new Date(Date.UTC(y, mo - 1, d, h, mi)) : new Date(y, mo - 1, d, h, mi);
}

export interface CardEvent { title: string; at: Date }
/** The next events a calendar file holds, soonest first; with none ahead, the latest ones, newest first. */
export function eventsIn(ics: string, now: Date, most = 5): CardEvent[] {
  const all: CardEvent[] = [];
  let event: { title: string; at: Date | null } | null = null;
  // An alarm inside an event has lines of its own.
  let inner = 0;
  for (const line of unfolded(ics)) {
    const got = part(line);
    if (!got) continue;
    const [name, value] = got;
    if (name === 'BEGIN' && value.trim() === 'VEVENT') { event = { title: '', at: null }; inner = 0; }
    else if (!event) continue;
    else if (name === 'BEGIN') inner += 1;
    else if (name === 'END' && value.trim() !== 'VEVENT') inner -= 1;
    else if (name === 'END') { if (event.at) all.push({ title: event.title || 'Untitled', at: event.at }); event = null; }
    else if (inner === 0 && name === 'SUMMARY') event.title = plain(value);
    else if (inner === 0 && name === 'DTSTART') event.at = dateOf(value);
  }
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  all.sort((a, b) => a.at.getTime() - b.at.getTime());
  const ahead = all.filter((e) => e.at.getTime() >= today);
  return (ahead.length > 0 ? ahead : all.reverse()).slice(0, most);
}

/** Who a card is, and the first things it says of them. */
export function personIn(vcf: string): { name: string; lines: string[] } | null {
  let name = '';
  const said: Record<string, string> = {};
  for (const line of unfolded(vcf)) {
    const got = part(line);
    if (!got) continue;
    const [key, value] = got;
    if (key === 'END') break;
    if (key === 'FN') name = plain(value);
    else if (value.trim() && !(key in said)) said[key] = plain(value);
  }
  if (!name) return null;
  const work = [said['TITLE'], said['ORG']?.split(';').filter(Boolean).join(', ')].filter(Boolean).join(', ');
  return { name, lines: [work, said['EMAIL'], said['TEL']?.replace(/^tel:/i, '')].filter((l): l is string => !!l) };
}
