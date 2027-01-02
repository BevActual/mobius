# Tasks: what comes next

The look for the Tasks round of 25 November 2026 (one app at a time to a refined state, after Docs and Calendar). The
Apps lead builds it in one pull request for the round; this page is what it should look like. It follows the
[design guide](guide.md), with Things 3 and Todoist as the references, and Part B of Design's panel-look review of
Tasks. Where this page and the guide disagree, the guide wins.

## When and Deadline

As Things has them: **When** is the day you plan to do a task, **Deadline** is the day it is due. Most tasks need only
one, and they can differ ("plan it Monday, due Friday").

- **When** is a day, or **Someday** (put off, out of the way until you look). Without one a task is **Anytime**.
- **Deadline** is the date the list already had, with its time and repeat as before. A date typed at the end of a new
  task ("Pay rent by fri", "Call Sam tomorrow at 3pm") sets the deadline, as in Todoist's Quick Add.
- **Kept in the list file** after the words: `(when 2026-11-20)` or `(when someday)` beside `(due 2026-11-28)`, so a
  list stays plain Markdown. A ticked-off task keeps the day it was done, `(done 2026-11-25)`, for the Logbook.
- **On a CalDAV list** When is the task's `DTSTART` (Someday is `X-MOBIUS-WHEN:SOMEDAY`, which other apps ignore) and the
  done day is `COMPLETED`.
- **A repeating task** planned for a day with no deadline moves its When to the next day when ticked off.
- **On a row** the planned day shows as the day alone ("Today") and the deadline says it is one ("Due Thursday"),
  so the two never read alike. The tool row names its main tools: Task, Heading, Filter (the filter in use), Sort.
- **Mobius** can set When too (`tasks.add` and `tasks.update` take `when`).
- **A new task's day comes from words.** What the person said and what was read for them go with `tasks.add`, and
  `said_days.rs` checks each day against them: a day that was named is set or put right, one that nobody gave is left
  out. Words it can't work out ("in two weeks"), or that are not English, leave the day as the model gave it.
  - **One of several.** "4 steps, the first one due tomorrow" gives the day to the first step only, whatever the model
    wrote. "The last one" works the same way. A sentence that also speaks of the others is left to the model.
  - **Times.** A time is left out when the person spoke of none and it is not in what was read, in `tasks.add` and
    `tasks.update`. Any time in their words, or words such as "this evening", leaves it as it is.

## The views

The Lists panel's views across every list, in Things' order, then Flagged:

- **Today**: planned for today or before, and anything with a deadline today or past (overdue in red). A task typed here
  is planned for today.
- **Upcoming** (was Scheduled): what is after today, day by day for the week, then by month, each task on the day it is
  planned for, else on its deadline (a Someday task with a deadline shows there too, so the deadline is not missed,
  as Things shows deadlines). A day's + adds a task planned for that day.
- **Anytime** (was All): every open task not planned for later and not Someday, list by list.
- **Someday**: what was put off, list by list. A task typed here goes to Someday.
- **Flagged**: as before.
- **Logbook** (was Completed): what was done, the latest first, under the day it was done (Today, Yesterday, the date;
  Earlier for tasks done before the day was kept).

The views keep their old ids, so tiles in Views and the menus still open them. **Your day** in the Mobius panel counts
Overdue, the rest of Today, and Flagged.

## With the Desk on

With no side bar ([the Desk](desk.md)) Tasks is one quiet page (drawing 123). With the Desk off it stays as described above.

- **Today is the day itself.** The tasks stand between today's events: "Before 10:30", the event, "12:00 to 1:00 free",
  "After 4:30". Events that have ended leave the page, ones for the whole day stand first, and calendars hidden in
  Calendar stay hidden. An event opens in Calendar. With no events left Today is one list.
- **Only the order, never a date.** A task with a time today stands in the free time that has it, or before the event it
  falls in. The others follow in their usual order (late ones first): one for each half hour of a free time, the rest after
  the last event. Nothing is written to a list, and since tasks have no length, none is shown or added up.
- **Beside today** are the days to come (each task on the day Upcoming has it, and "Kestrel P2 is due" for a space's day)
  and the tasks with no date. Choosing one opens its card; the headings open Upcoming and Anytime. Where there is no
  room they follow the day.
- **Done** closes the page with what was ticked off today. Only the day is kept, so no time is shown.
- **One field at the foot**, on every page of Tasks: "Call the bank tomorrow at 9". What the words were read as, and the
  list the task goes to, stand over it while typing. N and Ctrl+N go to it. A heading's or a day's + points it there; Esc
  takes that back.
- **Rows** say their list, where they were made ("from your mail") and their note on a second line.
- **Where the rest went.** The lists, the smart lists, tags and the search are under the name, with Show, Sort by and New
  heading. Show and Sort stand beside the name only while they are on. A chosen task's When, deadline, flag, list, Done
  and Delete are on the card beside it (`TaskCard.tsx`: six days to press, its steps, then a row for each of the rest); several chosen keep their tools in the bar.
- **A space's list** has a bar under its goal for how much is done. The first list made in a space is that space's from the
  start; "Take this list out of <space>", in the goal's Details, undoes that, and "Use this list for <space>" puts it back.
  A list with another name stays the space's, and when it is deleted the space can take a new one.
  Until the space has a status, a day, an update or a milestone, its line is only its name and the count: the rest waits
  under Details, and the bar comes with the first task done.
- **A new list** is in the page's menu and at the head of the lists. Once it is named the keyboard is in the field at the
  foot, for its first task. An empty list says "No tasks yet", never "All done".
- **Where a list opens** (`list-place.ts`): at the first task of a change that waits for Keep, with its Keep and Discard
  clear of the field, once; after that where it was left, while Mobius runs. Look under Needs you goes to the change
  every time (`common/work/look.ts`).
- **What was just done** ("4 tasks added", with Undo) is said over the field, never on it.

Code: `tasks-day.ts` (the order, tested), `TasksToday.tsx`, `NewTask.tsx`, `tasks-desk.css`.

## Tasks that wait for others

A task can wait for others in its list: "Send invites" for "Book the hall".

- **Kept in the list file** by the other task's words, `(after "Book the hall")`, once for each. The quotes keep words such
  as "Walk (after lunch)" as words. Rewording the other task rewords it here too.
- **It waits while one of them is open.** One that is done, deleted or in another list holds nothing up, and undoing any
  of those makes it wait again. Ticking off a repeating task frees what waited for it, though the task itself comes back.
- **Nothing is blocked**: a waiting task can still be ticked off. Two tasks can't wait for each other, straight or through
  others, nor can a task and its subtask.
- **On a row** the words step back to grey and "Waits for Book the hall" (or "Waits for 2 tasks") comes first at the right.
- **Anytime** leaves it out until it can start. Today and Upcoming keep it, so a day is never missed.
- **Set in Details** (Waits for) or from the right-click menu (Wait for another task…). Ticking off the last one it waits
  for says so: "Completed “Book the hall”. “Send invites” can start".
- **On a CalDAV list** it is `RELATED-TO;RELTYPE=DEPENDS-ON` (RFC 9253). One that names a task Mobius doesn't have is kept.
- **Mobius** sets it with `after` in `tasks.add` and `tasks.update`; `tasks.list` gives `after`, and `waiting` for those
  still open. The host works out `waiting` (`tasks_of` in tasks.rs), so the window and Mobius always agree.

## The timeline

A list has **List** and **Timeline** beside its name, with the Desk on or off; the choice is kept on the device. Drawings approved 25 December 2026.

- **A bar for each task**, from When to Deadline, in the list's colour; its solid end is the deadline. The rows keep the
  list's order, headings, Show and Sort. Open tasks with no day come last, under "No day yet": a press on a day in their row
  plans them for it. A done task stays through the week it ended in, and a subtask has a row when it has a day.
- **The days a task is on** come from `common/time/task-days.ts`, which Calendar reads too, so both follow the same rules: one of the two
  dates is one day; Someday is not a day; the same day twice is one mark, the deadline; a passed day stays where it is. Planned
  for after its deadline, a task has no span: each day stands alone and the planned one is outlined in red. Calendar shows
  `marksOf(task)`, never a bar.
- **Lines** run from a task to those that wait for it. **Milestones** are the space's own, in a row at the top.
- **Drag** a bar to move it, or an end to change that day alone; it never passes the other end. The change is kept when the
  bar is let go. If tasks that wait would then start too early, their new days show dashed and a bar asks **Leave them** or
  **Move them too** (`pushedBy`): only those that must move do, each to start the day after what it waits for, keeping its
  length. One Undo puts everything back.
- **Keyboard**: left and right move the focused bar, with Shift its last day, with Alt its first; Enter keeps it, Escape puts
  it back; up and down go between bars; Space ticks the task off.
- It opens on three weeks from this Monday and scrolls to whatever the list holds, up to a year from today either way.

## Tasks made in other apps

Any app makes tasks from words through the same few files in `apps/desktop/src`, so a day is read the same everywhere:

- **Reading them**: `tasksSaid(text, now)` (said-tasks.ts) gives a task for each line, for a note or several stickies.
  `taskSaid(text, sentOn)` (days-said.ts) gives one for a message, or one for each line of a list in it, with "Tuesday"
  counted from the day it was sent. `daysSaid` finds the deadlines in running text ("by Tuesday", "due Jan 6"), to
  underline them; only a day after by, due, needed or before counts, and "before Friday" is Thursday.
- **Making them**: `offerUndo(await makeTasks(said, { from }))` (make-tasks.ts) adds them to `list`, else to the list of
  the space that holds what they are made from (`setTaskPlace`, in App.tsx), else to Inbox. It says which in one line with
  the day it read, and offers one Undo for all of them. `TaskOffer` is the same as a small pop-up at the words,
  with the name and the deadline to change first.
- **The way back**: a task keeps what it was made from, `(from [Open day](note:Work/Open%20day.md))` in the list file, and
  Details shows it as a row that opens it (`targetOf` in goes-with.ts). The kinds are mail, note, doc, page, message, board
  and event (`TaskFrom` in packages/shared says what each id is). A note or document moved in Mobius is followed; one
  renamed outside it is not. A task made from a line of a note and that line's checkbox are ticked together
  (useNoteTicks.ts), found by the task's words, so a line or a task reworded since stands on its own, and so do two that say the same. A repeating
  task moves to its next day and its line stays open. On a CalDAV list it is `X-MOBIUS-FROM`, which other apps ignore.
- **Pasting several lines** into the empty add row makes a task of each, as in Things. One line goes in the field.

## Setting them

- **A row** shows its When in grey beside the deadline ("Fri", "Someday") in lists, Anytime and Flagged; Today, Upcoming
  and Someday say it already.
- **Details** has a When row (a date field, with Today, Tomorrow, Next week, Someday and Anytime) above the Deadline row
  (the date field, its time and repeat, and No deadline).
- **Right-click** a task: Do today, Do tomorrow, Do next week, Someday, Anytime; then Deadline today, tomorrow, next week
  and No deadline.
- **Set aside time…** in the same menu opens a new event in Calendar with the task's words and the task under Goes with
  this, on the day it is planned for if that is to come. Nothing is saved until the event is added.
- **Keyboard** on a selected task, as in Things: Ctrl+T (⌘T) Today, Ctrl+R Anytime, Ctrl+O Someday, Ctrl+Shift+D the
  deadline, Ctrl+↑ and Ctrl+↓ move it within its list (with its subtasks). Space, Enter, Ctrl+I and Delete are as before.
- **Ticking off** shows "Completed “…”" with Undo, as before; Ctrl+Z works too.

## Later

From Design's review, not in this round: Quick Entry from anywhere (B1, with the launcher's "task …"), This Evening in
Today (B3), "every … after done" repeats (B4), projects with headings and progress (B5), saved filters and labels (B6),
the Board view (B7), calendar events greyed above each day in Upcoming (B2), and Assign to Mobius (B10, a seam only, not
approved).

## Done in this round

| Piece | State |
| --- | --- |
| When (a day or Someday) beside Deadline, the done day | Built |
| Today, Upcoming, Anytime, Someday, Logbook | Built |
| Details, the menu and the keyboard for When and Deadline | Built |
