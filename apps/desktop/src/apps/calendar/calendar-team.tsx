import { useCallback, useEffect, useState } from 'react';
import { isNotesFailure, type TeamCalendar } from '@mobius/shared';
import { PALETTE, PALETTE_NAMES, hasChosenColor, setCalendarColor } from '../../common/time/calendar-view';
import { Button, Dialog, Switch, TextField } from '../../ui';

/**
 * Team calendars in Calendar (docs/design/mobius-team-calendars.md): calendars a team keeps in shared folders on its
 * own server (`calendar/<name>/<name>.ics`), listed under their own heading and made from the "+" there. Who has one
 * is the shared folder's: its menu has Invite people…, People… and Activity… as a shared folder's has in Files.
 */

/** The team calendars this computer has; null where it is not signed in to a team with sync on. */
export function useTeamCalendars(key: unknown): { list: TeamCalendar[] | null; reload: () => void } {
  const [list, setList] = useState<TeamCalendar[] | null>(null);
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((k) => k + 1), []);
  useEffect(() => {
    const ask = window.mobius?.calendar?.teamCalendars;
    const sync = window.mobius?.serverSync;
    if (!ask || !sync) { setList(null); return undefined; }
    let live = true;
    void (async () => {
      const status = await sync.status().catch(() => null);
      const team = status?.on ? await sync.team?.().catch(() => null) : null;
      if (!status?.on || !team || !('team' in team) || !team.team) { if (live) setList(null); return; }
      const got = await ask().catch(() => null);
      if (!live) return;
      if (!got || isNotesFailure(got)) { setList(null); return; }
      // The colour the team keeps in the calendar's file, unless the person chose their own here.
      for (const c of got.calendars) {
        const team = c.color?.toLowerCase();
        const known = PALETTE.find((p) => p.toLowerCase() === team);
        if (known && !hasChosenColor(c.name)) setCalendarColor(c.name, known);
      }
      setList([...got.calendars].sort((a, b) => a.name.localeCompare(b.name)));
    })();
    return () => { live = false; };
  }, [key, n]);
  // A calendar shared with this person arrives with a sync round: read again then (at most every few seconds).
  useEffect(() => {
    let last = 0;
    return window.mobius?.serverSync?.onChanged?.(() => { if (Date.now() - last > 5000) { last = Date.now(); reload(); } });
  }, [reload]);
  return { list, reload };
}

/** The workspace folder a team calendar is kept in, for its sharing menu. */
export const teamCalendarFolder = (name: string) => `calendar/${name}`;

/** One line about a team calendar for its row's tooltip: who shared it, or that it is the person's. */
export function teamCalendarNote(c: TeamCalendar): string {
  const role = c.role === 'owner' ? 'Yours, shared through your team' : c.role === 'edit' ? 'You can add and change events' : 'You can view it';
  const what = c.from && c.role !== 'owner' ? `Shared by ${c.from}. ${role}` : role;
  return c.room ? `A room your team books. ${what}` : what;
}

/** The "+" on Team calendars: a name and a colour; the calendar is the person's, and shared with nobody yet. */
export function NewTeamCalendar({ taken, onClose, onMade }: { taken: readonly string[]; onClose: () => void; onMade: (made: { id: string; name: string }) => void }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(PALETTE[0]!);
  const [room, setRoom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const typed = name.trim();
  const clash = taken.some((t) => t.toLowerCase() === typed.toLowerCase());
  const make = async (e?: { preventDefault(): void }) => {
    e?.preventDefault();
    const api = window.mobius?.calendar;
    if (!api?.makeTeamCalendar || !typed || clash || busy) return;
    setBusy(true);
    setProblem(null);
    const got = await api.makeTeamCalendar(typed, color, room).catch((err: unknown) => ({ ok: false as const, message: String(err) }));
    setBusy(false);
    if (!('id' in got)) { setProblem(got.message); return; }
    setCalendarColor(got.name, color);
    onMade(got);
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="New team calendar" description="It is kept on your team’s server, sealed so only the people you share it with can read it."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!typed || clash || busy} onClick={() => void make()}>{busy ? 'Making…' : 'Make Calendar'}</Button></>}>
      <form className="cal-team-form" onSubmit={(e) => void make(e)}>
        <TextField label="Name" placeholder="Team" value={name} onChange={setName} autoFocus maxLength={80}
          error={clash ? 'There is a calendar with that name already.' : problem ?? undefined} />
        <div className="cal-team-colours" role="radiogroup" aria-label="Color">
          {PALETTE.map((hex, i) => (
            <button key={hex} type="button" role="radio" aria-checked={color === hex} aria-label={PALETTE_NAMES[i]} title={PALETTE_NAMES[i]} className="cal-team-colour" style={{ ['--swatch' as string]: hex }} onClick={() => setColor(hex)} />
          ))}
        </div>
        <Switch label="A room people book" detail="A meeting room, a car or a projector: booking a time someone else has is refused." checked={room} onChange={setRoom} />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
