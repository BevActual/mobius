# Play

Play is Mobius's game engine, with an app over it to come. The aim is an engine that can one day stand beside
Unreal, so the first game is small and what it stands on is not. This page says what is built, how a game is kept, and
why it is built this way.

**State:** the engine and one game, Lantern Island, in `crates/mobius-play`. It runs as a program of its own. The app,
sharing a game as a web page, and Mobius making one from words come after it has been tried on a real computer.

## What is where

| Path | What it holds |
| --- | --- |
| `crates/mobius-play/world` (`play-world`) | What a game is: its files, places, physics, rules, the one you play, and a player that tries a game by itself. It draws nothing |
| `crates/mobius-play/src` | Drawing, the camera, keys and gamepads, sound, words on the screen, measuring |
| `crates/mobius-play/games/lantern-island` | The game's files, also built into the program |
| `crates/mobius-play/maker` | The scripts that made those files, from 3D's own shapes and characters and Music's own song file |

It is a workspace of its own, like `mobius-plugins`, because Bevy needs a newer Rust and a long build that the rest of
Mobius shouldn't wait for. `.github/workflows/play.yml` checks it on Linux and Windows and keeps the Windows program.

## Bevy, or wgpu directly

Both were tried with the same scene: 10,000 moving boxes under one sun with shadows. **Bevy 0.20.1** was chosen.

| | wgpu directly | Bevy |
| --- | --- | --- |
| Program | 5.5 MB | 59 MB |
| Built from nothing (4 cores, busy) | about 1 minute | about 11 minutes |
| Already there | Triangles on the screen | Shadows, light from the sky, bloom, soft shade in corners, animation, models, sound, gamepads, text; ray-traced light and very detailed models as experiments |

The boxes were drawn by a processor, with no graphics card, so their speeds say nothing about a real computer and are
not used here. What decided it is the last row: that is years of work, and it is where a game starts to look good.

Bevy changes in ways that break things every few months, so:

- its version is fixed exactly (`=0.20.1`) and only `src/` uses its drawing;
- a game's files never name anything of Bevy's;
- `play-world` uses only Bevy's store of things (`bevy_ecs`), so the rules, the physics and the tests don't move when
  the drawing does.

## How a game is kept

A folder of small text files, so that two people, or a person and Mobius, can change parts of it at once.

| File | What it says |
| --- | --- |
| `game.json` | Name, version, who you play, where you start, how you move, the camera, the sky, the music |
| `kinds/<name>.json` | One kind of thing: its look (3D's own objects and materials, or a glTF model), its light, and its body: nothing, stays, or falls |
| `squares/<x>_<y>.json` | What stands in one square of the world: which kind, where, which way, how large, and where it travels |
| `rules.json` | What happens when: touches, all lit, falls below; then light, play, count, say, vanish, go back, win |
| `models/`, `sounds/` | glTF, Ogg |

Distances are in metres and z is up, as in 3D. A file with a word it doesn't know is refused with the file and the
word, so that a mistake is seen when it is made.

## How it runs

- **Steps.** The world moves in steps of a sixtieth of a second, whatever the screen does. The same keys give the same
  game, to the last bit, on every run. What is drawn lies between the last two steps.
- **Places** are 64-bit numbers, drawn from a point near the camera, so things far out don't shake.
- **Squares** near the player are loaded and far ones let go. What was changed in them is remembered.
- **Rules** become small steps that can touch the game and nothing else. Scripts will become the same steps.
- **Trying itself.** `--try` plays a game without a window: it finds the ground, plans the way with jumps, and presses
  the keys a person would. If it wins, the game can be won. If it doesn't, it says where it stopped. This is how Mobius
  will test a game it makes.

## Running it

```text
cd crates/mobius-play
cargo run --release                        play Lantern Island
cargo run --release -- <folder>            play another game's folder
cargo run --release -- --try               can it be won?
cargo run --release -- --measure 30 --out speed.json          how fast is it here?
cargo run --release -- --measure 30 --many 10000              with 10,000 more things
cargo run --release -- --film pictures --seconds 10           a picture for each frame, without a window
```

`--measure` plays the game by itself, without waiting for the screen, and writes the time of the middle frame, of the
slowest one in twenty and one in a hundred, and the longest, with the graphics card's name. `--size` is in the
screen's own dots, however Windows scales it. What the self-playing player spends thinking is given apart, since a
person's game has none of it.

## How fast it is

Measured on 2026-12-25 on a laptop with an RTX 4080 (Vulkan, mains power, 30 seconds each, without waiting for the
screen). No slower computer has been measured.

| Pixels | Things | Frames a second | 99 in 100 frames under |
| --- | --- | --- | --- |
| 2240 x 1260 | 104 | 369 | 3.9 ms |
| 4480 x 2520 | 104 | 141 | 10.4 ms |
| 2240 x 1260 | 10,140 | 195 | 8.1 ms |

With 10,140 things the longest frame was 115 ms. The likely cause is the self-playing player's first look at so large a
world: without a window that took 72 ms on a cloud processor, where the longest step of the game after the first took
2.4 ms. Starting such a game again takes about 50 ms there.

## The road

Each step is a game that plays, and shows what the next one needs.

1. **Lantern Island**, steady on a real computer. *Done: see How fast it is.*
2. **Making and changing:** the app, the rules as sentences, Mobius making a game from words, sharing it as a page.
3. **A real small game:** several levels, others who find their way, menus, saving, flat games drawn in Paint.
4. **A good-looking one:** real light, weather, water, plants, blended movement.
5. **A big world:** land shaped by hand or by Mobius, far things drawn simply, very detailed models.
6. **For studios:** online play, a team on one game, scripts with debugging, measuring what is slow.
7. **Side by side with Unreal:** the same scene in both on the same computer. Until then nobody says Play matches it.
