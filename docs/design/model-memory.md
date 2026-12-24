# Models in the graphics card's memory

Andrew, 2026-12-24: "Are we able to swap unload and load models dynamically could help save resources as well". Until
then the model run by llama-server stayed loaded until it was stopped, and nothing let one kind of model make room for
another. On a 12 GB card, the 9B model (6.8 GB) and the Studio voice (5.3 GB) already fill it.

## Who does what

| Part | Where |
| --- | --- |
| The manager: who is loaded, who rests, who comes back | `crates/mobius-host/src/model_memory.rs` |
| The local AI model: rests, and loads when it is asked something | `crates/mobius-cored/src/local_server.rs` |
| Songs, sounds, voices, listening | `crates/mobius-host/src/sound_local.rs` |
| The sums: does it fit as usual, has another program come | `crates/mobius-runtime/src/room.rs` |

The everyday voices run on the processor and aren't managed here.

## Rules

1. **Never stop a model at work.** Everything that uses one holds on to it until it is done.
2. **Rest** means the program ends, so all its memory comes back. llama-server can sleep by itself
   (`--sleep-idle-seconds`), but it can't be told to, and we need it to make way at once.
3. **The address stays.** A resting model keeps its port, so the chat and the quick model stay as they were set. The
   core loads the model when something is asked at that address, whoever asks.
4. **The longest unused rests first**, and no more than needed.
5. **No taking turns.** The Studio voice has a stand-in, so it doesn't push out a model used in the last 45 seconds, and
   the quick model doesn't push out a voice used in that time. After a game, a model comes back only once about as much
   memory is free as before the game started.
6. **Come back only if missed.** A model that made way returns when the job's own model has rested (5 idle minutes for
   songs) if it would not have been resting by itself by then.

## When it doesn't fit

| Asked for | Used instead |
| --- | --- |
| Quick model | The chat model |
| Studio voice | The next voice in Settings; loaded anyway when there is none |
| Change Voice, Sing, listening | The processor |
| Songs and sounds | Nothing: they load with what there is, as before |
| Chat model on this computer | Itself, partly on the processor; if it can't load at all, the largest smaller model here that fits |

## Limits

- Free memory is read with `nvidia-smi`. On other cards nothing is known, so any model not at work rests before another
  loads, and a game isn't noticed.
- A game is noticed within 15 seconds, by memory only: less than 1 GB free, and at least 384 MB taken since the models
  loaded.
- What each needs is worked out from the size of its files, not measured.

## Adding a model

Implement `Loads` (its name, what it holds, how to stop it), give it to `ModelMemory::look_after`, and call `make_room`
before it loads.
