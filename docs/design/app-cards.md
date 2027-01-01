# App cards

Every app says once what it is, on a card, and the rest of Mobius reads the card. Andrew approved this on 25 December
2026 ("Yes, all the steps in order"), to be built after the code clean-up. The decision is
[ADR 0011](../adr/0011-apps-describe-themselves.md).

**State.** Steps 1 and 2 are built: every app Mobius can work in has a card, and so have Knowledge and Dashboards. The agent,
Files, Passwords and the Terminal have none, as they keep nothing of their own in the workspace. Each app's tools run in its own
part of the engine (`app_tool` in `bridge/tools.rs` hands them what they need), and Code, Database and Mail are crates of their own.
Still run by the host: the browser's tools, a look at a page Code serves, and Music's songs from a service.
`apps/desktop/src/app-lists.test.ts` fails when an app is missing from a list.

## Why

Adding Circuits, and adding Recorder, each changed 48 files that were already there. Most of those are lists of apps kept by
hand, and a list that is forgotten says nothing. On 25 December 2026:

- A space's rules offered 18 of the 33 apps that Settings has a level for (`RULE_APPS` in `Projects.tsx`).
- Paint and Messages had no level in Settings at all (`access.rs`).
- Circuits was missing where Mobius waits for a turn to be saved before the person's own change goes in
  (`edits_files` in `bridge.rs`), so Discard could have taken that change with it.

## Three parts, by who may decide

| Part | Where | Holds |
| --- | --- | --- |
| The card | `packages/shared/apps/<id>.json` | Facts both sides need. No code |
| The window's part | The app's folder in `apps/desktop/src/apps/` | Its icon, its page and its list, loaded when first opened, and how a new thing is made |
| The engine's part | The app's folder in `crates/mobius-host` | Its calls and its tools, and how it reloads after Undo |

Both sides build the cards in: Rust with `include_str!`, the window as an import. Nothing reads a card while Mobius runs, so
nothing outside Mobius can change what an app may do. The engine alone decides from a card; the window only shows it.

The clean-up leaves each app's calls in `bridge/calls/<app>.rs`, because they use the bridge's private fields. They move into the
app's folder when the app gets its card: its part is then handed only what it needs (its own files, a way to tell the
window, the settings it reads) and not the whole bridge. Without that, any app could reach any other through it. An
app's tools in `run_host_tool`, and its files in `mobius-workspace`, follow in the same change.

An id and a workspace folder never change once an app has shipped, whatever the app is called later. They are in people's
settings, files and permission rules.

## What a card holds

```json
{
  "id": "circuits",
  "name": "Circuits",
  "group": "Engineering and architecture",
  "also": "Electronics Schematic Circuit diagram Simulator",
  "things": [
    { "kind": "circuit", "label": "Circuit", "one": "circuit", "many": "circuits", "folder": "circuits", "ends": [".json"],
      "page": true, "calls": "circuits", "tells": "path", "sync": true }
  ],
  "mobius": {
    "read": [{ "can": "files.read", "in": "circuits/*" }],
    "change": [{ "can": "files.write", "in": "circuits/*" }],
    "tools": { "own": ["circuit"], "with": [] },
    "checks": [{ "tool": "circuit.check", "after": ["files.write", "files.edit"], "in": "circuits/", "runs": "itself" }]
  }
}
```

Tasks differs where it should: its thing is a list in `tasks/` ending in `.md`, Mobius reaches it through `tasks.read` and
`tasks.write` and not through files.

- **`things`** answers which app a file belongs to, what to call it, how it opens and whether it syncs. `page` means it is kept as
  `<folder>/<notebook>/<page>` and opened by that path. `calls` is the name of its calls from the window and of the event that says one
  changed (`mobius:circuits-changed`), and `tells` is what that event says: the `path`, or the name alone under another word (`list`).
  `isFolder` says that each is a folder of such files, as a workbook is of its sheets.
  `beside` names files kept next to one that say something of it, such as a photo's edits: a change there is a change of it. `inFiles` says the same of the `<name> files` folder beside it, where most of a game is. `tellsOf` is
  for an event that names the folder one is in (`folder`, a contact's address book) or none of them (`any`, Paint).
- **`shows`** is what the app can keep current inside a card Mobius makes: its `id` (asked for as `<app>/<id>`), the reading it needs
  (`can`, one that `mobius.read` has) and what it `takes`, a `list`, a `day` or a `place` in a file ([Made for you](made-for-you.md)). One
  with `"by": "person"` is only kept by the person, from the Desk or inside the app, and no model is offered it.
- **`modes`** are the app's own ways to work with Mobius, such as Mail's Triage: an `id` the window names, and what a turn in it
  reads first, may change and may use. What Mobius is told is in `docs/agent/<app>-<id>.md`.
- **`mobius`** is what the levels in Settings and the rules of a space are made from. An app with no `mobius` part has to say
  why in `"mobiusNone"`, so that leaving it out is a choice.
- **`free`** is what is never asked about, as it changes nothing, or nothing until the person takes it: a draft in Mail, an event suggested
  in Calendar, a run of Code's tests. Off blocks it.
- **The guide** to an app's files is `docs/agent/<id>.md`, joined to its card in `crates/mobius-apps`. An app without one says why in
  `"guideNone"`.
- **`tools` and `checks`** are what any model gets to work with in the app. See the next section.
- **Not on a card yet:** `colour` (still in `tokens.css` and `app-tiles.css`), `sees` (still in `surface.ts`) and how a changed file is
  shown before Undo (still in the app's code). They come when the first app needs them read from one place.
- **`controls`** is kept free for sliders on request (approved by Andrew on 25 December 2026, built after the clean-up): the app's own
  settings that Mobius may offer as a slider, such as Photo's Warmth. Neither of the first two cards has it.
- **`gives` and `takes`** are for handing work over (step 3). They stay out of the first two cards until that step.

## Which thing it is

Tabs, the Desk, spaces, recent work and what waits for Keep all have to know whether two of them mean the same thing.
`apps/desktop/src/things.ts` answers for all of them, from the cards:

- `placeOf(ref)` is where a thing is in the workspace: `docs/Work/Plan.md`, and for a workbook its folder, `sheets/Costs`.
- `keyOf(ref)` is which thing it is: its place, small and capital letters alike, or its kind and its id where there is no file
  (`thread:<id>`, `page:<id>`). Where in it one is (the sheet, the task) is not part of the key. `keyOfFile(path)` gives the same key from a file.
- `mobius:moved` is told once when something is renamed or moved, with both paths, whichever app or tool did it
  (`bridge/moved.rs`). `refMoved` gives the reference of a thing after that, so tabs, spaces, recent work and the tasks made from a page follow.

## What a model gets from each app

Andrew asked on 25 December 2026 whether the design keeps in mind which tools and senses help a model decide well. Each card
answers three questions, in the same way for every app. The thread that looks after the agent has gone over these fields.

| Field | Question | Today |
| --- | --- | --- |
| `sees` | What does Mobius know of the app without asking: what is open, what is selected, a picture of it? | A field per app, written by hand, in `SurfaceState` (`surface.ts`) |
| `tools` | Which kinds of tools are the app's `own`, and which of others does it need `with` them (Mail needs `calendar` and `tasks`)? | `APP_TOOLS` and `NAMED_KINDS` in the agent's `engine.rs`. Circuits, CAD, 3D, Motion and Page layout have tools and are not in `APP_TOOLS` |
| `checks` | What looks at a change and says what is wrong with it, and who starts it? | Every app whose files Mobius writes has one that runs by itself, and dates and sums are checked in written pages. Paint, Dashboards and Knowledge say on their card why they have none |

An app whose work is all in its files (Slides) has no tools of its own and gets the ones Home gets. An app that has nothing for one of them says why, as with `mobiusNone`. `"runs"` is `"itself"` when the check's result comes
back in the answer of the tool that made the change, and `"asked"` when the model has to call it. A test lists the apps where
it is `"asked"` or missing.

A check names the folder it is for, so that writing a note never starts one. A test holds each kind of tool against
`agent-tools.txt` and each app against its real id: Music was once listed as `music` while its id is `studio`, and so never got
its sound tools.

Memory, limits, the choice of model and the checks of a final answer are not on a card. They belong to the center and are the
same in every app.

What the agent's measurements ask of the card (Qwen3.5 9B on Andrew's PC; other models may differ):

- **The card never makes the list of tools change from turn to turn.** Offering each task only its apps' tools scored 86, against 97
  with the usual set. A likely reason is that a change early in the request makes a model on this computer read it all again,
  about 3 seconds. The same tools in the same order for every task scored 100. How tools are chosen stays the
  agent's to decide; the card only says which are whose.
- **What Mobius sees goes last**, with the person's message or in a tool's answer, for the same reason.
- **A check runs by itself.** The model ignored a check it was asked to make, and did better when the tool did the
  checking. A check names what is wrong and the right value, and says nothing when it is not sure.

In Circuits, CAD, 3D, Motion and Page layout the check used to be a tool the model had to ask for; it now runs by itself as well
(Andrew, 25 December 2026: "Yes, as each app gets its card"), and the tool stays for the whole report. The apps that had none
got one in January 2027 (Andrew, 1 January 2027: "Go ahead", to Mobius checking its own work in every app).

A `tool` such as `rooms.check` or `video.check` is only the check's name on the card (`check_of` in
`crates/mobius-host/src/apps/mod.rs`): no model is offered it, so the list of tools is as long as it was. What the checks share is in
`apps/looked.rs`. A new check is a function from the file as it was and as it is to a few sentences, and needs three things: its app's
own guide passes, what the app starts a new one with passes (`a_new_one_and_older_work_pass_every_check`), and where
the window keeps its kinds in one list, a test holds the check's against it, as the window leaves out what it does not know.

What they look for, in this order: a file the app can't open; what the app would leave out, rename or cut short without a word (a kind
it does not know, a second thing with one id, a number past its end, a name of something that is not there); and the mistakes of the
app's own work (walls that do not meet, stickies on top of each other, two lines of code run together, the bank's own figures changed).

A new file's answer also says how much is in it ("It has 4 slides."), from `crates/mobius-host/src/apps/made.rs`: a small model said
"with 5 slides" of the four it had written. An app whose files are made of things people count adds its words there.

A file the person would not find is said too: one outside any folder of its app, or named "board" after what it is.

## The guide that goes with a message

A card's `asked` holds what people call the app's things when they ask for one ("flashcard", "circuit"). When a message asks
for something to be made and has one of them, or "in Rooms", the app's guide goes with it before the model is asked
(`workspace_guide.rs`, two apps at most, the first 7,000 characters of a long guide), once in a conversation. Before this a local
model on the PC wrote a page for a form and slides for flashcards: 12 of 18 runs of six jobs made no file the app could open, and
it read no guide in any of them, as `skills.read` was not among its tools. Words that other apps have too are joined with one
more ("notebook+csv"). A check that finds something also says where the guide is.

The guide is said to be Mobius's own and its example nobody's: the model once took the circuit in it for the person's. When the turn
ends and no tool has worked on that app's files, the model is told once that there is no circuit to open (`asked_for_and_not_made` in
the agent's `engine.rs`); not in Ask or a plan, after a question, or when the answer asks the person something.

How a check that runs by itself behaves:

- It runs after each change and reports only what that change made wrong. What was wrong before is the person's own work, and the
  model is not sent to repair it.
- Its answer is short: the worst first, about five things.
- Something unfinished is a note, not an error. A half-built circuit or part is normal.
- It speaks at most twice about one file in a turn. After a third try the model is told to leave the file, do the rest and tell the
  person what is still not right (`apps/again.rs`). Without that, one floor plan was written eleven times in ten minutes.
- It names one place or value that puts all of it right, so mending one thing does not bring the next.
- What the checks are worth is measured with the longer jobs of the task suite, run with and without them (`run.mjs --long`,
  `--no-checks`; [task-speed-suite.md](task-speed-suite.md)).

### Controls

```json
"controls": [
  { "id": "warmth", "name": "Warmth", "from": -100, "to": 100, "rest": 0, "does": "Makes the picture warmer or cooler" }
]
```

The numbers above only show the shape. The real ones are the app's own, and a test holds the card's range against the app's, so the
two can't drift apart. The model chooses from this list and names the slider in the person's words. The engine drops what
is not on the list or is out of range before it shows. The list goes to the model only when it is asked for, never with every
request. Whoever builds the sliders settles the fields.

## Mobius's tools

Putting Mobius's tools in order is a goal of this plan of its own (Andrew, 25 December 2026: "So organizing this should be one of
our goals as well").

**Before.** 118 built-in tools were kept in three places in the host, by hand: one line that joined 48 lists together (`host_tools` in
`bridge.rs`), one line that asked each of them whether a name was theirs, and about 600 lines that found the one to run (both in
`run_host_tool`, `bridge/tools.rs`). Nothing said which app a tool belonged to. The first line is still there. The second reads the
first, and the third is a short list of apps (`app_tool`) beside the center's own tools.

**Where it ends up.**

- Every tool has one owner: an app, or the center. The center's are those every app uses: files, web, memory, settings, showing
  things, looking, checking facts, skills and the computer.
- An app's tools are described and run in the app's own folder. The center joins them into one list and asks the permission gate
  before each one, as now. No app can skip the gate.
- Tools from outside, through MCP, join the same list and pass the same gate, marked with the connector they came from. They never
  go on a card: a card is only for what is built in.
- Names and their order stay as they are. People's permission rules and skills use the names, and a changed order makes a
  model on this computer read its request again. A better name is a change of its own, with the old one still working.

**When.** Step 1: a test that every tool has an owner, and Circuits' and Tasks' tools in their folders. Step 2: each app's tools move
with its card. Step 4: what is left in `run_host_tool` is the center's own. `agent-tools.txt` shows at each step that
no tool was lost, renamed or moved in the list.

**Apps with few tools.** Few is not the same as poor: Docs, Slides, Design and many others are files, and Mobius writes those well with the file tools.
What to look for is an app where Mobius works on files with neither a tool nor a check of the app's own to catch a mistake.
Read from the code, those are Rooms, Money, Whiteboard, Forms, Cards and Type. Step 2 notes for each app what a tool or a check would add. That list goes
to Andrew; building from it is new work.

**An app's level is a rule on its folder**, held against the path a tool is given. So that it can't be walked around: a path is judged
without what is only a way of writing it (spaces, `\\`, `./`), a folder opens by the name it has on the disk and no other
(`Notes/` is refused where the folder is `notes/`, as Windows would open it all the same), a rule that refuses or asks covers the folder
itself, and moves in the whole workspace leave out the apps at Off or Always ask. A tool that takes a path inside its app's folder says
which folder (`resource_folder`).

Offering the apps' tools to other agents over MCP is not part of this plan. Today they can be given Mobius's files only.

## What reads it

| Today | Reads instead |
| --- | --- |
| `AppId`, `APPS`, `--app-<id>`, `app-tiles.css` | `id`, `name`, `group`, `also`, `colour` |
| `appOf`, `SCOPE_FOLDERS`, `NAMES`, `APP_IDS`, `APP_OF_KIND`, `describeFile`, `FOLDERS` in `work-tabs.ts`, the same maps in `useOpening.tsx` and `useSpaces.tsx` | `things` |
| `RULE_APPS`, `ACCESS_APPS`, `APP_ACCESS_APPS`, `capabilities` in `access.rs` | `mobius` |
| `FOLDERS` in `mobius-sync`, `reload_after_undo` in `steps.rs` | `things` |
| `APP_GUIDES` in `workspace_guide.rs` | `mobius.guide` |
| `APP_TOOLS` in the agent's `engine.rs` | `mobius.tools`, given to the agent by the host, with the same tools offered as before |
| The app's lines in `call` and `run_host_tool`, and `edits_files` | The engine's part: each call says whether it looks or changes |

A call that says neither counts as a change. That is the safe side: at worst Mobius waits a moment before a look.

The words that explain each level in Settings stay written by hand, beside the app. They are sentences for people.

## Order

1. **Circuits and Tasks.** Circuits is one of the plainest apps and Tasks is tied to the most others, so between them they show
   whether the card is right. First a test that compares every list above with `APPS` and names what is missing, with a reason
   for each app left out on purpose. Then the gaps. Then the two cards, with the lists made from cards plus what is still
   written by hand.
2. **Every other app**, a few at a time, each by its own thread. A list written by hand goes away when its last app has a card.
3. **Handing work over**, from `gives` and `takes`.
4. **The center on its own**, with a build that fails when it names an app. Built in part: `crates/mobius-center` holds the
   assistant, spaces, models, sound, signing in and the computer, and cannot reach an app. The bridge, which puts the center
   and the apps together, is still in `crates/mobius-host` and names them.

## Checks

- Starting Mobius and switching apps are measured before and after each step ([Speed](../developers/speed.md)).
- Saved settings from the last release still open with every level and rule as it was.
- The rules sent to the core for a given setting are the same, letter for letter, before and after an app gets its card,
  except where a gap is closed on purpose.
- [Adding an app](../developers/adding-an-app.md) shrinks with each step.
