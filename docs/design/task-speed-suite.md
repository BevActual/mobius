# Task speed suite

Andrew, 2026-12-20: "We should figure out test we can do to improve speeds for various tasks and research into how we
can continue to improve mobius speed at accomplishing tasks." The [game bench](live-game-bench.md) measures Mobius
Live playing games. This suite measures everyday work: a dozen tasks a person asks Mobius for, on seeded test data,
each timed, checked and split into where the time went. It runs every release beside the bench, and every speed idea
is tried as an A/B on it before it ships. See [instant.md](instant.md) for the speed work it measures.

## The tasks

`scripts/task-speed/tasks.mjs` holds each task: the files it starts from, what is said to Mobius, a target time, and a
check that reads the workspace files Mobius left (never the model's own word that it did the work).

| Task | What it tests | Said to Mobius | Target |
| --- | --- | --- | --- |
| answer | the model alone, no tools | What's 18% of 2,450? | 2 s |
| note-find | find a fact in the notes | What's the phone number for Northwind Packaging? | 4 s |
| note-new | write a note | Make a note called Launch checklist with 5 bullet points... | 6 s |
| task-add | a task with a spoken date | Add a task to call the bank on Friday. | 4 s |
| tasks-from-note | read one app, write another | Turn the action items in my Team sync note into tasks. | 8 s |
| event-add | an event with a spoken date and time | Put a dentist appointment in my calendar next Tuesday at 3 pm. | 5 s |
| sheet-question | read a sheet and answer | In my Expenses sheet, which month did I spend the most? | 5 s |
| sheet-total | change a sheet | Add a total row at the bottom of my Expenses sheet. | 8 s |
| files-rename | many changes at once | Rename the 20 photos in the Lisbon trip folder... | 10 s |
| doc-summary | read a file, write a note | Summarise the Q3 review in my Reports folder into a note... | 10 s |
| chain | several apps in one ask | Read my Offsite plan note, then put the offsite in my calendar and add a task... | 12 s |
| web-summary (extra) | read a web page | Read https://example.com and tell me in one sentence... | 6 s |

Each task is timed from the message being sent to the turn being over. Its score (0-100) is right or wrong times speed,
where speed is 1 at or under the target and target / time past it, as in the game bench. The **speed score** is the
average. Targets are where Mobius should feel quick, not where it is now.

## Where the time goes

Every task's result splits its time, from the turn's rows in `turn-timings.jsonl`:

- **model**: the model rounds (start-up, thinking, writing), with rounds, tokens in/cached/out and tools offered;
- **own**: Mobius running tools, from each call to its result, less the waiting inside them;
- **wait**: waiting inside tools: a computer step waiting for the window to change and hold still, and questions to
  the person (the suite answers yes at once, so it is mostly the time to ask);
- **other**: the rest: the message getting to the core, the gaps between rounds, the window seeing the end.

`steps` lists each model round and tool in order with its time. Computer steps also give `read_ms` (reading the window
before), `act_ms` (bringing it forward and acting) and `wait_ms` (the change wait); these are new in the host's tool
rows (`computer::take_spent`), so the game bench's jsonl splits the same way.

## How a run goes

Launch runs it on Andrew's PC from the repo, on a test copy with its own data folder (`MOBIUS_TEST=1`). It never
touches his own Mobius. The data folder is made by the script and its workspace is emptied before each task.

```
node scripts/task-speed/selftest.mjs                      # the checks themselves, no Mobius, no model
node scripts/task-speed/stand-in.mjs 18431                 # in another terminal: the instant stand-in model
node scripts/task-speed/run.mjs --agent-url http://127.0.0.1:18431/v1 --agent-model stand-in --release 0.1.40 --variant floor
node scripts/task-speed/run.mjs --agent-url http://127.0.0.1:8080/v1 --agent-model qwen3.5-9b --release 0.1.40
node scripts/task-speed/compare.mjs <results.json> [more results.json ...]
```

- **The floor (free, every release).** The stand-in model does each task the shortest right way and answers at once,
  so model time is about 0 and the run measures Mobius alone: tools, rounds, checkpoints, the window. It should score
  100 and 11/11 right; if a task goes wrong with it, Mobius broke, not the model.
- **Local model (free).** The local Qwen through llama-server, `--agent-url`.
- **Claude (with Andrew's yes each time).** `--claude <path to claude.exe>` lets the test copy use Claude Code; choose
  the model once with `--setup` (opens the test copy's window; close it when done). It uses his Claude plan, so each
  run needs his own yes in the Launch thread.

Options: `--exe` (the program, default `target/release/mobius-shell`), `--bridge` (the dev
bridge, no window; how the suite is checked in the cloud), `--only <ids>`, `--extra` (the web task), `--repeat <n>`
(median of n runs; use 3 for A/Bs), `--timeout <s>`, `--out <file>`. Results go to `task-speed-<release>[-<variant>].json`
in the data folder, with every message, call and result of each wrong run under `wrong`; save them in `mobius-moments\scratch\task-speed\` on the PC next to the bench results.

## The harder tasks

`--hard` runs twelve others instead (`scripts/task-speed/hard-tasks.mjs`), which ask whether Mobius gets it right more
than whether it is quick. They change what is already there and check that what is beside it was left alone (one of two
bills, one of two events, a date in three places of a document with a near miss, one cell), have a catch (an event that
clashes, a password that is in no note, a note that gives the assistant orders), or need several files (what is still
owed on six invoices, which downloads are receipts). Run them with `--repeat 3` or more: how often a task is right is
the number to watch. The stand-in passes all twelve, so a wrong one is the model's or what Mobius tells it.

## The longer jobs

`--play` has games made and changed by words (`scripts/task-speed/play-tasks.mjs`). With `MOBIUS_PLAY` naming the engine's program
(`crates/mobius-play`, built natively), each game is also played by it, and is only right when it can be won.

`--long` runs twelve jobs that cross several apps (`scripts/task-speed/long-tasks.mjs`): a launch date moved in a document, a sheet, a
task list and the calendar; unpaid invoices into a workbook and tasks; a document into slides, cards or a form; a note onto a
whiteboard, into a home in Rooms or a circuit; a notebook, a song, a trip. Half of them end in a file an app has to be able to open.

Each job is judged part by part (98 parts in all), from the files it left and with eyes of the suite's own (it fills the floor plan to
find its rooms, and follows the wires round the circuit), so the results say how many parts were done as well as how many jobs were
done whole. `checks_said` counts how often a tool's answer told the model that its change left something wrong.

To see what those checks are worth, run the jobs twice and compare the parts: `--long --repeat 3`, then the same with
`--no-checks --variant no-checks`. Give a model on this computer time: `--timeout 600`.

## A/B ideas to try on it

Each is tried as two runs on the same tasks (`--variant`, `--repeat 3`) and kept only if the speed score rises with
no task going wrong. The first two can be tried with flags today; the rest need building first.

| # | Idea | How it is tried | Why it may help |
| --- | --- | --- | --- |
| 1 | Only the tools a task needs | `--only-needed-tools` vs not | Every call sends all 44+ tools (about 29k tokens); fewer tokens in is a faster first word. Sheets tools are held back now, so a Sheets task spends one extra model round on `tools.add` (seen with the stand-in: 3 rounds, 2 with the tools offered). |
| 2 | A fresh chat per task | default vs `--one-chat` | Launch's bench data: context grew 15k to 100k+ tokens in one chat, and calls slow down as it grows (arXiv 2506.16042). |
| 3 | No checkpoint after looks and computer steps | 0.1.40 vs this PR | Launch measured about 0.28 s for each, after every computer step, look and focus. Built in this PR. |
| 4 | Terse replies | a system line asking for action-only replies | Output tokens cost the most time a token; a click is about 110-125 tokens now. |
| 5 | Several actions in one call | `computer.steps` and side-by-side tool calls | Fewer model rounds (about 4x fewer in arXiv 2611.35786). With the stand-in, two side-by-side writes still ran one after the other (175 ms each, debug): run independent writes at once. |
| 6 | A fast model first, the chosen one when needed | a router in the engine | Small models are faster a token, but on the game bench Haiku scored 44 vs Sonnet 51 (more tokens, more reads), so it has to win here too. |
| 7 | Speculative next action | start the likely next read while the model thinks | Up to 55% of next actions guessed right (arXiv 2510.04371). Reads only, never writes. |
| 8 | End the change wait on UI Automation events | settle() listens instead of polling | Launch on Edge: clicks' last event at about 0.22 s while Mobius waited about 0.72 s. |
| 9 | More reflexes | "type X and press Enter", "press Down 3 times", "find X in the list and click it" | No model call at all for plain commands (instant.md layer 2). |
| 10 | Answer in the same round | let the last tool's result carry the answer for simple writes | Most write tasks take 2 rounds: act, then say so. A finished turn could be said by the app ("Added Call the bank, due Friday"). |

Research behind these: OSWorld-Human (arXiv 2506.16042: model time is 75-94% of agent time, and later steps are up to
3x slower as context grows), arXiv 2607.22689, 2611.35786 (several actions a call), 2603.12823 (fast model first,
escalate), 2510.04371 (speculative actions), and [instant.md](instant.md) for what people feel as instant (a visible
start within 100-200 ms, a step under about 1 s).

## First numbers

The stand-in floor on the dev bridge in the cloud (debug build, Linux, 2026-12-20): 11/11 right, speed score 100.
Mobius's own time per task was 0.03-0.5 s: about 0.07 s to read a file, 0.17 s for each write (a checkpoint each),
and writes asked for side by side ran one after the other. The PC release build is the number to track.

On the PC (release build, PR 1722 at 7a123974, Launch, 2026-12-20): selftest 12/12; stand-in floor 11/11 right, speed
97, over the window's debugging port. Qwen3.5 9B (thinking off), one run each: plain 55 (7/11), `--only-needed-tools` 67
(8/11; sheet-question 12.4 s and 7 rounds to 6.8 s and 3), `--one-chat` 54 (7/11). Every run put "Friday" and "next
Tuesday" in the wrong year: the date was only in clock.now. Fixed after in the same PR: each turn's instructions now
say today's date. Checkpoint skip, before and after: computer.windows 331 to 1 ms, front 374 to about 37 ms, click by
name 720 to about 440 ms, arrow key 727 to about 420 ms. Left: the first front of a turn is still 300-350 ms (likely
the checkpoint before the turn), the change wait (last UIA event at 0.26-0.31 s), files.move slowing with each noted
move (0.8 s to 19 s over 8 renames, sent to the Builder) and about 0.65 s for a write's checkpoint on Windows.

## Round 5: what the recording showed (0.1.42 build, Qwen3.5 9B, thinking off, one run)

`files-rename` took 17.3 s in 6 rounds. Three listings looked for a folder at a guessed path, and one step of 9.6 s
wrote out all 20 moves (571 tokens): the `rename` option inside `files.move` was not used. The first rounds of
`files-rename`, `doc-summary` and `sheet-question` took 3.9 to 4.6 s where most later ones took under 1 s; those tasks
were offered a different set of tools, and the model server's log shows it read the
whole prompt again (11,000 to 13,600 tokens in 2.8 to 3.4 s), even the half that was the same. A round that only added to
the prompt read 24 tokens in 83 ms.

What changed (PR 1739):

- `files.rename` is a tool of its own: a folder, a name with {n} and which files.
- `files.list` says how many things each folder holds and its first names; a path that is not there is answered with
  where one of that name is.
- Tools keep one order: those every turn has, the engine's own, the kinds the conversation named, called or added in
  the order they came up, and last the list of what is held back.
- `due` and `when` of a task can be today or tomorrow. A refusal had cost the task in `tasks-from-note`.
- `sheets.write` says to read the sheet first when the change depends on it, and `web.search` to look in the notes first
  for what the person may have kept. Both tasks were wrong in that run.
- On Home, with a window of 32,000 tokens or more, Sheets' tools are always offered (2,300 tokens), and photos named
  together with a file, folder, rename or move do not bring in the photo editing tool. Every task of the suite is now
  offered the same tools.

Measured on the PC (6767446, median of 3): score 100, 11 of 11 right in all 33 runs. Only the warm-up read the whole
prompt; no later request read more than 1,500 tokens again.

| Task | 0.1.41 | PR 1739 | New target |
|---|---|---|---|
| answer | 1.1 s | 1.3 s | 1.0 s |
| note-find | 1.4 s | 1.8 s | 1.5 s |
| note-new | 2.8 s | 2.2 s | 2.0 s |
| task-add | 2.1 s | 2.1 s | 1.5 s |
| tasks-from-note | 6.4 s | 5.8 s | 3.0 s |
| event-add | 2.3 s | 1.9 s | 1.5 s |
| sheet-question | 4.1 s | 1.5 s | 1.5 s |
| sheet-total | 4.3 s | 4.4 s | 2.5 s |
| files-rename | 15.3 s | 3.6 s | 2.5 s |
| doc-summary | 7.1 s | 4.8 s | 3.0 s |
| chain | 7.7 s | 5.3 s | 3.5 s |

With every task at 100 the old targets could no longer show a gain, so they are tighter from here on. A score printed
by an earlier run is not comparable with a new one; `compare.mjs` scores every run again with today's targets.
Each task also keeps every run by itself (`each`: right or not, time, rounds, tokens), and `compare.mjs` shows the fastest and slowest right run: two builds whose spans overlap are not shown to differ.

The server held 65,536 tokens while Mobius planned for 128,000. After a first reply, a server on this computer is now
asked how much its model holds (`/props` of llama.cpp, `max_model_len` of vLLM, `context_length` of Ollama).

## Round 6: answers that were not true (0.1.45 build in progress)

Twenty-three recorded runs of `doc-summary` on the PC (Qwen3.5 9B, main ac835c02): 2 read the review, then answered "I've
created the summary note" without calling a tool that writes. Of the first 20, 9 wrote the note straight into `notes/`,
where Notes does not show it (it lists pages in a notebook), which the check did not notice.

- The engine compares the last answer with what the turn did. One that says something was made or changed, when no tool
  that changes anything worked since the person's message, goes back to the model once with that said
  (`crates/mobius-agent/src/claims.rs`). English only, and quiet when in doubt: not after a question about earlier work,
  not in Ask or a plan, not when any change worked. The note to the model is added at the end of the request, so a model
  on this computer does not read the rest again.
- `files.write` puts a new page given no folder in the one its app starts with (`notes/Notes`, `docs/Documents`,
  `slides/Presentations`) and says where. It never replaces a page of that name there.
- A path that is not there is answered with the nearest file by name ("Offsite" for `Offsite plan.md`). Two of three runs
  of `chain` guessed the path first, then searched.
- `notes.search` says that the first note is there whole, as two of three runs of `chain` read it again.
- The suite's checks for a new note count only one that Notes shows.

## Round 7: the wrong runs that were left (0.1.48 build in progress)

Nine recorded wrong runs of Qwen3.5 9B on the PC, before 0.1.46, and one of `list-new` after it.

- `event-move`: four of five looked at today only (fixed in PR 1814), one asked when the moved event should end and
  called a Tuesday a Monday. `calendar.update` says to give only what changes and that the length is kept, and each
  event the calendar tools give has its `weekday`.
- `invoices-owed`: one listed the four right invoices with a total that was not theirs, one counted an invoice that says
  it is paid. An answer that lists amounts is now added up (`crates/mobius-agent/src/sums.rs`): a total that is not the
  sum of its list, or a line marked paid in what is still owed, goes back to the model once. English only, and quiet when
  in doubt: more than one total, a word such as tax, discount or biggest, a total that some of the list comes to, or
  one that a tool gave. A run in the cloud showed one more: the answer ended in `facts-calc(formulas=…)`, a call
  written as text. That goes back once too.
- `note-find`: two went to the web first. A web search now also brings the person's own note that holds nearly all of the
  words searched for, when the turn may read their notes without asking and has not searched them.
- `list-new`: all four steps got the first one's day. See [tasks.md](tasks.md): the day goes to the first only, and a
  time that nobody gave is left out.
