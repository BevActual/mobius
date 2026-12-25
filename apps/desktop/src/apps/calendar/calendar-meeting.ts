import { useEffect, useState } from 'react';
import { isNotesFailure, type CalendarMeeting } from '@mobius/shared';
import { channelLabel } from '../messages/messages-view';
import { teamName } from '../messages/messages-team';

/**
 * An event's team call (docs/design/calendar.md, "Team calls"): the team conversation it meets in, kept on the event
 * as `X-MOBIUS-MEETING`. Join call opens Messages there and joins.
 */

/** A team conversation an event's call can be in, as Messages lists it. */
export interface TeamRoom { account: string; room: string; name: string; team: string }

/** An event's call as one text, for the Team call choice: "<account> <room>", or '' for none. */
export function meetingKey(m: CalendarMeeting | null | undefined): string {
  return m ? `${m.account} ${m.room}` : '';
}

export function meetingOfKey(key: string): CalendarMeeting | null {
  const at = key.indexOf(' ');
  return at > 0 && at < key.length - 1 ? { account: key.slice(0, at), room: key.slice(at + 1) } : null;
}

/** What a call's conversation is called: "#general · Northway", or "a team conversation" when it isn't listed. */
export function roomLabel(rooms: readonly TeamRoom[], m: CalendarMeeting): string {
  const r = rooms.find((x) => x.account === m.account && x.room === m.room);
  return r ? `${r.name} · ${r.team}` : 'a team conversation';
}

/** A call's conversation by its own name, for the call bar: "#general", or "the team call" when it isn't listed. */
export function roomName(rooms: readonly TeamRoom[], m: CalendarMeeting): string {
  return rooms.find((x) => x.account === m.account && x.room === m.room)?.name ?? 'the team call';
}

/** The Team call choices: none, then each team conversation by name; one no longer listed still shows as it is. */
export function teamCallChoices(rooms: readonly TeamRoom[], current: string): { value: string; label: string }[] {
  const list = [{ value: '', label: 'None' }, ...[...rooms].sort((a, b) => a.name.localeCompare(b.name)).map((r) => ({ value: meetingKey(r), label: rooms.some((x) => x.team !== r.team) ? `${r.name} · ${r.team}` : r.name }))];
  if (current && !list.some((c) => c.value === current)) list.push({ value: current, label: 'A team conversation' });
  return list;
}

/**
 * The team conversations this computer can meet in, read from Messages when Calendar opens: each ready Matrix account
 * that answers as a team's chat, and its channels and direct conversations by the names the team knows.
 */
export function useTeamRooms(): TeamRoom[] {
  const [rooms, setRooms] = useState<TeamRoom[]>([]);
  useEffect(() => {
    const api = window.mobius?.messages;
    if (!api?.teamPeople || !api.callJoin) return;
    let live = true;
    void (async () => {
      const accounts = await api.accounts().catch(() => null);
      if (!accounts || isNotesFailure(accounts)) return;
      const found: TeamRoom[] = [];
      for (const a of accounts.filter((x) => x.service === 'matrix' && x.status === 'ready')) {
        const team = await api.teamPeople!(a.id).catch(() => null);
        if (!team || isNotesFailure(team)) continue;
        const list = await api.channels(a.id).catch(() => null);
        if (!list || isNotesFailure(list)) continue;
        const chat = { people: team.people, ...(team.me ? { me: team.me } : {}) };
        for (const c of list) found.push({ account: a.id, room: c.id, name: channelLabel({ ...c, name: teamName(c, chat) }), team: a.name });
      }
      if (live) setRooms(found);
    })();
    return () => { live = false; };
  }, []);
  return rooms;
}
