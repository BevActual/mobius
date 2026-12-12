# Shared team calendars

Status: design. The Builder builds it now. This is item 3 of Andrew's order (2026-12-11 11:31 UTC "Go ahead"):
Office round trip, chat and meetings, **shared calendars**, then server-run agent jobs. The Apps lead builds the
Calendar screens on the bridge described here.

## What people get

- **Team calendars.** A calendar the team shares, such as "Team", "Holidays" or "On call". People or groups can
  read it or edit it, and everyone sees the same events on every computer.
- **Free/busy.** When planning a meeting, you see when people in the team are busy. You see only that they are
  busy, never what the event is.
- **Rooms.** A room is a team calendar that people book by adding an event to it. Booking refuses a time that is
  already taken.
- **Meetings.** An event can name a chat room (team chat C4). Its Join button opens that room's call.

## How it is kept

**K1, team calendars.** A team calendar is a shared folder with one calendar file in it:
`calendar/<name>/<name>.ics`.

- It reuses everything shared folders already have: end-to-end sealing, sharing with people and groups by role, Change
  key, versions and activity, and live sync. The server can't read any of it.
- Calendar lists such a folder as the calendar `<name>`, next to the person's own calendars, and keeps its events in
  that file.
- Renaming or deleting it goes through its sharing, never by moving the file out of its folder.
- The `.ics` file merges as text, so two people adding events at once both keep theirs.

**K2, free/busy.** Each computer writes the person's busy times (start, end and nothing else) for the next eight
weeks into a team-wide shared folder that an admin's computer makes, `calendar/people/<Name>.ics`, where Calendar
already looks for other people's calendars when it finds free times. Each file carries `X-MOBIUS-ACCOUNT`, so it is
found by account, not by name. Everyone in the team gets that folder, kept in line with the team the way a folder
shared with a group is (the group `*` means everyone). The server records which folder it is, and still reads nothing.

**K3, rooms.** A room is a team calendar marked as a room (`X-MOBIUS-ROOM`). Adding an event checks the room's
calendar for a clash first. Because sync is local-first, two bookings made at the same moment on two computers can
both land. The later one is then flagged on both computers for its booker to move, never dropped.

**Later.** CalDAV on the server for other apps (stage 4, with the web view), and invitations by email to people
outside the team.

## Bridge

- `calendar.makeTeamCalendar(name, color?)` answers `{ name, id }`. The colour goes in the file (`X-APPLE-CALENDAR-COLOR`) so the team shares it. It makes `calendar/<name>/<name>.ics` and shares the
  folder. `id` is the shared folder's id, used with `serverSync.teamShare(id, person, role)` and
  `serverSync.teamShareGroup(id, group, role)`.
- `calendar.teamCalendars()` answers `{ calendars: [{ id, name, color, role, from, error }] }`.
- K2: `calendar.freeBusy(accounts, fromMs, toMs)` answers `[{ account, busy: [{ start, end }] }]`.
- C4: events gain `meeting?: { account, room }`. Join calls `messages.callJoin(account, room)`.
