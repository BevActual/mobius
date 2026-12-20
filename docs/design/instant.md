# Making Mobius feel instant

Andrew, 2026-12-20: "actions should feel instant", and the wider aim: "make mobius faster at doing stuff for you in
general as well finding what can make ai feel instantaneous".

## Where the time goes now

Measured on Andrew's PC with Sonnet (release 0.1.38, game bench seed 7, and the typed-turn speed test of 2026-12-17):

- **A Live action takes about 2.7 s.** About 2.0 s is the model's round trip (31k tokens in, 27k cached, about 130
  out, the tool call arriving at the very end), and about 0.9 s is Mobius's own step: reading the window before, the
  drawn pointer's 220 ms glide (waited for even when UI Automation had already pressed the button), then reading the
  window every 150 ms until it changed and held still.
- **A Live turn spends 2 or 3 model calls finding the window** (browser.tabs, computer.windows, computer.read or
  look) before its first action: 4 to 6 s of nothing visible.
- **A typed turn is 1 to 2 s per model round**, 2 to 7 s in all, almost all of it the model (first word at about
  1.6 s). Mobius's own tools take milliseconds.

So the model's round trips are the cost, and the way to feel instant is to need fewer of them, and to show something
true at once while one runs. Research agrees: on OSWorld, planning and reflection calls are 75 to 94% of an agent's
time and agents take 1.4 to 2.7 times the steps a person would; grouping actions that share one look roughly halves
the steps (OSWorld-Human, arXiv 2506.16042). Compiling a task into a plan of checked tool calls, instead of one model
call per click, made a web agent 10 times faster (Agent JIT, arXiv 2605.21470). OpenAI's Skydive (2026-12) says the
model, the network and the client all have to be fast, and its fastest mode clicks 300 times a minute. People read
under 200 ms as instant and over 1.5 s as slow; an acknowledgement or a partial result inside that time is what makes
a longer wait feel short.

## The layers

1. **Mobius's own step, about 0.9 s to about 0.3 s. Built (this PR).** A step done by UI Automation (Invoke, set
   value, scroll pattern) no longer waits for the pointer's glide, which plays while Mobius looks at what changed; a
   step that borrows the person's mouse or keyboard still waits for it, so they see where it will act. After acting,
   the window is read every 40 ms (was 150) and counts as still after 100 ms the same; a step that changes nothing the
   outline shows gives up after 1.2 s (was 2 s).
2. **The window up front. Built (this PR).** Every message sent while Live is on starts with the read
   `computer.front`: the program in front (when it isn't Mobius) with up to 200 of its controls, and the other
   windows. The model's first call can be the action. Off when computer use is off; nothing when Mobius is in front.
3. **Reflexes. Built (this PR).** A plain command said to Live (click / press / tap / select a named control,
   press Enter / Tab / Esc / arrows / Ctrl+S / Ctrl+Z, scroll up or down, type something, undo) is done on this
   computer with no model call, in roughly 0.2 to 0.4 s, when it is certain: one command (no "and", "then", "until",
   commas), aimed at the program in front, naming exactly one enabled control there. A name that fits none or
   several, a button that sends, pays, deletes or confirms, a password field, or any failure goes to the model as
   before. What reflexes did goes with the next message as a note ("Done at once by Mobius Live"), so the model knows;
   the Live bar says it at once. They run only when no turn is running (a running turn is steered as before).
4. **Reflexes in Mobius's own apps. Built (this PR).** A message, typed or said, that names exactly one of the
   launcher's commands ("New note", "Today") or asks for an app ("open Calendar", "go to my mail", "show me the chat
   app") runs it at once, as Ctrl+K would (app-reflex.ts; App.tsx keeps the commands current). Not when a page,
   file or picture goes with the message, or when the command deletes, sends, signs out, archives or the like, or
   when two commands share the name: those go to the model. What ran goes with the next message as a note.
5. **Next: say what will happen at once.** As soon as a Live message is heard, the bar shows what Mobius takes it to
   mean ("Opening the File menu…") from the reflex parser or the launcher match, and the drawn pointer starts towards
   the control the words name, before the model answers. When the model does something else, the bar follows it.
6. **Next: plans instead of steps.** Ask for `computer.steps` more (the model already can): after a look, the model
   writes the whole run of steps it is sure of, checked one by one on this computer, and is asked again only when a
   step fails or something unexpected opens. For games, a short loop (look, act, look) on this computer with the model
   setting the goal, not every key.
7. **Next: fast hands.** A quicker model (Haiku, or a local computer-use model such as Holo3.1 9B for those who have
   the graphics card) for the click-by-click steps inside a plan, the chosen model for planning and answers. Switch
   only where the game bench (live-game-bench.md) scores it as good or better, per model and release.
8. **Next: typed turns.** Fewer tools offered when the app says what the turn is about (91 tools, 29k tokens, now),
   reads chosen per app before the first round (as Triage does), and the answer said in the same round as the last
   change instead of one more round after it.

## How we know

The game bench (live-game-bench.md) is the measure for Live: its median step time per game, against its target
(Lights 2.0 s, Sums 2.5 s, Maze 1.2 s, Menus 4.0 s). The speed test (scripts on the PC, scratch\speed-test) is the
measure for typed turns. turn-timings.jsonl now also records each reflex (`step: "reflex"`, its time and whether it
worked).
