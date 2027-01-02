# Calendar: what comes next

The look for the Calendar round of 25 November 2026 (one app at a time to a refined state, after Docs). The Apps lead
builds it in one pull request for the round; this page is what it should look like. It follows the
[design guide](guide.md), with Google Calendar and Fantastical as the references. Where this page and the guide
disagree, the guide wins.

## The Event panel keeps changes as they are made

The guide's one open item for Calendar.

- **An event in the Event panel** (More options from its popover) keeps each change a moment after the typing stops,
  as Google Calendar's event page and Fantastical do. There is no Save: a quiet grey Saved sits in the panel's action
  row once a change is kept, and Done closes the panel, keeping anything typed since.
- **A repeating event keeps Save**, because each change asks which times it is for, and asking on every keystroke
  would be worse than one Save.
- **A new event keeps Add**, because nothing exists until it is added.
- **The popover** is as before: a click elsewhere or Enter keeps the change, and Escape takes it back.
- **A kept change keeps the file's own form of the times**: a time in UTC (as Google writes) stays in UTC, and a time
  with a named zone (as Outlook writes) keeps its `TZID`, so other apps read the same moment.

## Alerts

As Google Calendar and Fantastical have them: one Alert row in the event, under Repeat.

- **The choices:** None, At the time, 5, 10, 15 or 30 minutes before, 1 hour before, 1 day before. An all-day event
  offers None, On the day (9:00) and The day before (9:00). A new event starts on None. An alert set in another app
  that is not among these shows in words ("2 hours before") until it is changed. Turning All day on or off sets it
  back to None, as the two lists differ.
- **Kept in the calendar file** as a standard `VALARM` with a `TRIGGER`, so other calendar apps ring the same alert;
  alarms Mobius does not show are kept as they were written.
- **When it comes**, the shared pill at the foot of the open app says "{Event} in 10 minutes" (or "{Event} is
  starting", or "{Event} is today" for an all-day event), with Open, which goes to its day in Calendar, and ×. Once per
  alert, for up to two minutes after its time, and gone by itself after a minute. A meeting's own "is starting" nudge
  takes its place when both say the same. Later: a system notification with the same words when Mobius is in the
  background.

## A calendar's own menu

As a notebook's in Notes: ⋯ at the trailing edge of a calendar's row in the Calendars panel, shown on hover or focus,
and the same menu on right-click, Shift F10 or the Menu key.

- **Only the person's own calendars** have it. The default calendar is always there, and an account's calendars
  (CalDAV, Google, Outlook, subscriptions) are managed in Settings, Calendar.
- **Rename** puts the name in a field in place, chosen, with a plain Rename button; Enter keeps it and Esc puts it
  back. The file is renamed with it, and the name inside it (`X-WR-CALNAME`) follows. A hidden calendar stays hidden.
- **Delete calendar** never asks: the calendar and its events go, kept aside, and the Undo pill says "Deleted “Work”
  and 12 events", with Undo.
- Later: a colour of the person's choosing, from the content palette; Unsubscribe in a subscribed calendar's menu.

## Team calendars

Server side in `docs/design/mobius-team-calendars.md`. On a computer signed in to a team with sync on, the Calendars
panel has a **Team calendars** section under My calendars.

- **Rows** are like any calendar's, with a small people mark. The tooltip says whose it is ("Shared by Ann Lee. You can
  view it", or "Yours, shared through your team"). A sync problem shows under its row, as an account's does.
- **+** opens New team calendar: a name (one already used is refused as it is typed) and a colour. It is made, shared
  through the team's server, and listed at once.
- **Its menu** keeps the colours and Export, and adds what a shared folder has in Files: Invite people… (someone in
  the team, a group, or a link), People… and Activity… for its owner, and Activity… plus **Leave calendar…** (asks
  first) for everyone else. A team calendar is never renamed or deleted from here.
- **Free/busy (K2)** shows in a timed event's sheet once anyone in the team is invited by an address the team knows:
  one line under Invite says who is busy then ("Busy then: Ben Okafor"), or that everyone invited is free.
  **Find a time…** beside it opens the day for the person and those invited: each person's busy times as grey bars
  (never what they are), and below them every start, on the half hour, where all of them are free for the event's
  length. Times already gone are never offered. Picking one moves the event there, keeping its length; the arrows
  go to the day before or after.
- Rooms come next (K3), then meetings with a Join (C4).

## Rooms

- A team calendar can be a room (a meeting room, a car, a projector): "A room people book" in New team calendar. The
  file says so with `X-MOBIUS-ROOM:TRUE`, and its row shows a small Room mark.
- Booking is adding an event to it. A time already booked is refused, naming the booking in the way (a repeating
  booking is checked a year ahead); moving a booking onto another is refused the same way.
- Two bookings made at once on two computers can both land. Neither is dropped: the later one (by `CREATED`, else
  `DTSTAMP`) is striped in red on every computer, and its details say which booking had the room first, for its booker
  to move.

## Done in this round

| Piece | State |
| --- | --- |
| The Event panel keeps changes as they are made | Built |
| Alerts | Built |
| A calendar's own menu: Rename, Delete with Undo | Built |

## Event blocks in a narrow week

With the Mobius panel open, a week's day columns are about 110 px wide. A block an hour or longer shows up to two
lines of title and when it starts; a shorter one keeps its title alone. Its place waits for the tooltip and the
popover, and so does the time of a block that shares its hour with another (under 76 px wide). The tool row's New
event tool carries its name ("Event"), as the tool row rule asks.

## Team calls on events

- An event can meet in a team conversation's call: the Call row in its details lists the team's channels and direct
  conversations (read from Messages when Calendar opens), with None first. Only shown when the person is in a team.
- It is kept on the event as `X-MOBIUS-MEETING:<chat account> <room>`; other calendars keep the line and show nothing.
- Join call sits beside the place (where a link's Join goes), in the event's menu and in the Event tab: it opens
  Messages in that conversation and joins the call there (docs/design/messages.md, "Team calls").

## Events from an email, and what an event starts

- **A time picked in an email** fills in the event: its place and who wrote, as well as its name. The place is read from
  the words beside the time (an address, a "Where:" line, "meet at the cafe"), and stays empty when it is not clear; an
  address in a signature is not taken. The name says the meeting ("Meeting with Jonas") when the subject is about
  something else. All of it can be changed before Add to Calendar.
- **The guest** is a box, ticked for a person when the calendar is one kept here, where nothing is sent. On an account's
  calendar it starts unticked and says why: that server may email the guest an invitation on its own.
- **An event's menu** has Email (its guests, without yourself; it starts an email and sends nothing) and Make a task to
  prepare: "Prepare for ..." in Inbox, due on the event's day, with Undo. The event keeps the task under Goes with this,
  unless it repeats or is on an account's calendar.
- **Other apps** open a new event with `EventFor` (calendar-view.ts): a title kept word for word, a day, guests and what
  it goes with. Nothing is saved until Add.

## Tasks on their days

Agreed with Tasks and approved by Andrew on 25 December 2026, with the timeline in Tasks, which shows the same dates.

- **A task is on the day it is planned for and on its deadline**, never on the days between: those are the timeline's.
  Someday is no day, and with both on the same day it is there once, as due. A planned day that has passed keeps it.
- **On its deadline** it has a gray "Due" when it is on another day too, and sits at its hour if it has one. On its
  planned day it is always in the all-day row.
- **In a full day** come events, then what is due, then what is planned. Pointing at one end lights up both, and the
  tooltip gives both dates.
- **Time set aside** for a task (an event that goes with it, or with the same words) stands for it on its planned day.

## With the Desk on

Drawn in `123-app-redesigns/calendar.png`: see today, find room. Without the Desk, Calendar is as it was. What is worked
out for it is in `calendar-desk.ts`.

- **Today is the widest day** of a week, more than twice another day; days gone are narrow and a weekend to come a
  little narrower. A week without today is even. The wide day has room for who is coming, and Join on a meeting that is
  not over.
- **No line stands between days**, and today is lit through every hour. An event is a soft ground of its calendar's color
  with its time in that color.
- **Free time is said in words**, only for today and only what is true: beside the date, when the rest of the day is
  free; between two events, how long. Less than 45 minutes is not said, nor anything over, and an invitation turned down
  or a suggestion does not count as busy. A day with only an all-day event says nothing.
- **An all-day event over several days** is one bar that keeps its row, with its name once.
- **The bar** has back, Today, forward and the views. Adding is at the foot and what is done to an event is on its card,
  so the bar has neither; Ctrl+K has both.
- **The field at the foot** (Q) takes an event in a sentence. Over it stands what was understood (name, when, repeat,
  place, calendar), and its hours are drawn on the day, before Enter or Add puts it in. Undo takes it back. Details…
  opens the whole form with the same words.
- **A bare hour from one to six is the afternoon's**: "lunch at 1" is 1 PM. "1am" and "01:00" are what they say.
- **What a sentence can say**: hours after "from" or "between", a part of the day ("Wednesday afternoon" is 1 to 5 PM,
  morning 9 to 12, evening 6 to 9, night 8 to 10; "at 8 in the evening" is 8 PM), and who it is with or what it is about
  at the end, which stays in the name. "Movie night Friday" keeps its night. The reader is `parseEventWords`.
- **An event added on a day that is not on screen**: the calendar goes there and the line says the day ("Added to
  Saturday, January 2: “Lunch”"), so a day read wrong is seen at once.
- **An event's card** stands beside it. Its ⋯ has what the bar had: Duplicate, Move, Use in… and the rest.
- **A small window** (under 1000 px) shows Day with the next day beside it, and names the view in the bar, where a
  press lists all five. Under 780 px back and forward leave the bar; the arrow keys and the small month have them.

## Undo

The last change can be taken back with Undo in the bar, Edit › Undo or Ctrl+Z: an event added (from the form, in words or
at the foot), duplicated, moved or deleted. The line that says so goes after ten seconds; Undo stays until the next change. A
change that cannot be put back whole (an edit in the form, some times of a repeating event) clears it, so Undo never
takes back something older than what was last done.
