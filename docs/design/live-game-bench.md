# Mobius Live game bench

Andrew, 2026-12-20: "our benchmark for how well Mobius Live runs is by playing games." Games are a fair test of Live
because they need everything at once: seeing the screen (often a picture with nothing to read), deciding, acting in
time, and recovering from a wrong move. They also show plainly when it is too slow.

Each result records the model that played and the release (header boxes or `?model=` / `?release=`), and the score shown counts only that model and release.

The bench has three tiers. Tier 1 runs on every release so the score compares; tiers 2 and 3 are the real world.

## Tier 1: the bench page (every release)

`scripts/live-bench/index.html` is one page with no network. Open it in a browser on the PC (Edge or Chrome, or a
Mobius Browser tab) and ask Mobius Live to play each game. The same seed (`?seed=7`, the default) gives the same rounds,
so runs compare across releases.

| Game | What it tests | Target a step |
| --- | --- | --- |
| Lights | see and click, buttons with names (the readable path, UI Automation) | 2.0 s |
| Lights, drawn | the same game drawn as a picture, nothing to read (the path most games need) | 2.5 s |
| Sums | read, type, press Enter | 2.5 s |
| Maze | plan a route, arrow keys, picture only; also scored on moves against the shortest way | 1.2 s a move |
| Menus | find a setting behind tabs, as in a game's options screen | 4.0 s |
| Inventory | scroll a long list and click the named item | 4.0 s |

Each step is timed from the moment it shows to the moment it is answered. A game's score (0-100) is accuracy x speed,
where speed is 1 at or under the target and falls off past it (target / median step), less a little for each wrong
click. The maze uses shortest-way / moves in place of the wrong-click part. The Live score is the average of the games
played. A step left unanswered ends as wrong after 15-40 s, so a stuck run still finishes. Results show on the page as
text (Mobius can read them) and as JSON; **Copy results** copies the JSON.

Targets are where Live should feel quick, not where it is today: typed turns were 2-8 s on the PC in 12-17's speed
pass, so the first runs will score low on speed. That is the point: the score should rise as Live gets faster.

### How a run goes

1. Install the release, turn on Live and the screen button (computer control).
2. Open `index.html?model=<model>&release=<release>` (or type them in the header; `?seed=7` is the default). For each game, say or type to Mobius:
   "Play the *Lights* game on the bench page until it says Done. Don't ask me anything." The prompt names the game and
   nothing else; how to play is on the page.
3. When all six are done, Copy results and save it as `<release>.json` (for example `0.1.37.json`) in
   `mobius-moments\scratch\live-bench\` on the PC, together with that run's `turn-timings.jsonl`.
4. `node scripts/live-bench/compare.mjs 0.1.36.json 0.1.37.json` shows the runs side by side;
   `node scripts/turn-timings.mjs <turn-timings.jsonl> 6` shows where each game's time went (model, start-up, tools).

**Voice mode** (`?mode=voice`): a person plays Maze by saying each move ("left", "up twice") and Mobius presses the
keys. That measures hearing-to-action time; the results say `mode: voice` so they never mix with Mobius-alone runs.

`node scripts/live-bench/selftest.mjs <path to index.html> <folder>` plays every game perfectly (with planted mistakes)
in headless Chromium to check the page itself; it should report a Live score in the 90s and no errors.

## Tier 2: browser games (each release, a few minutes)

Turn-based games on free sites, played against the computer only (never rated games against people):

- Chess against the easiest computer level (for example lichess.org, "Play with the computer", level 1): win or not,
  moves, time a move, illegal or mis-clicked moves.
- A sudoku (easy): solved or not, time, wrong entries.
- Klondike solitaire: cards moved a minute, games finished.

## Tier 3: Andrew's Steam games

Andrew has a large Steam library. Pick from games that are installed, in this order:

1. **Single-player and offline only.** Never online or multiplayer games, and never games with anti-cheat (Easy
   Anti-Cheat, BattlEye, Vanguard and so on): simulated input can get an account flagged or banned.
2. **Turn-based or slow first:** card games, puzzle games, turn-based strategy, point-and-click adventures. These show
   whether Mobius can see and play a real game at all.
3. **Real-time later:** platformers and action games show the ceiling (every look-act step is a model round today) and
   are where a fast local "reflex" loop would one day matter.

For each game, a run is a short task with a clear end ("finish the first level", "win one hand", "set the difficulty to
easy and start a new game"). Record: done or not, time, steps, times it asked for help, times a person took over, and
the `turn-timings.jsonl`. Windowed or borderless mode works better than exclusive full screen, where screenshots can
come back black and the Live bar hides.

## What we learn from it

- **Readable vs drawn:** Lights against Lights, drawn shows how much slower the picture path is than reading controls.
- **Where the time goes:** turn-timings splits each step into model time, start-up and tools, so a slow score points at
  the part to fix (fewer tools offered, cached prompt prefix, batched actions, a faster model for simple steps).
- **Real games:** whether Mobius can play at all in programs with nothing to read, which is most games.

## Baselines

- 0.1.38, Sonnet (2026-12-20): Live score 41. Menus 81, Sums 78, Lights 74, Lights drawn 10, Maze 0, Inventory 0; 97 calls in 9 minutes. Failures were mostly Mobius bugs, sent to the Builder: the circles check ignores pictures, scroll barely moves, text chosen over buttons, Live switching off mid-turn.
