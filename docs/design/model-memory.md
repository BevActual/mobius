# Models in the graphics card's memory

Andrew, 2026-12-24: "Are we able to swap unload and load models dynamically could help save resources as well". Until
then the model run by llama-server stayed loaded until it was stopped, and nothing let one kind of model make room for
another. On a 12 GB card, the 9B model (6.8 GB) and the Studio voice (5.3 GB) already fill it.

## Who does what

| Part | Where |
| --- | --- |
| The manager: who is loaded, who rests, who comes back | `crates/mobius-center/src/model/model_memory.rs` |
| The local AI model: rests, and loads when it is asked something | `crates/mobius-cored/src/local_server.rs` |
| Songs, sounds, voices, listening, pictures, shots | `crates/mobius-center/src/sound/sound_local.rs` |
| Lab's Test, and the model chosen for sorting mail | `crates/mobius-host/src/apps/lab/{test,job}.rs` |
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

7. **What a picture or a shot needs is taken for as long as it is being made.** Their program keeps one part of the model
   on the card at a time, so between two parts the card looks empty. Nothing else may load into that gap, or the work
   fails.

## When something goes wrong halfway

- **Rested means gone.** Memory counts as free only when the program has ended. One that has not ended 5 seconds after it
  was told to still counts as loaded, is asked nothing more, and is told again (songs, voices, pictures and shots every 10
  seconds; the AI model at each look of the manager and whenever something is asked of it).
- **A question meanwhile** goes to the chat model, or says that the model is still being stopped.
- **Work and stopping never cross.** Whether a model is at work is looked at while its slot is held, and work is marked
  before the model starts, so a stop can't fall between the two.
- **If it can't load again** the model is resting, not broken: the next question tries again.
- **If Mobius itself is killed,** Windows ends these programs with it (`Tied`). Elsewhere only llama-server is found and
  stopped at the next start.

## When it doesn't fit

| Asked for | Used instead |
| --- | --- |
| Quick model | The chat model |
| Live's own model, where one is chosen | The chat model. One model runs here at a time, so a different one than the chat or quick jobs already uses here can't be chosen |
| Studio voice | The next voice in Settings; loaded anyway when there is none |
| Change Voice, Sing, listening | The processor |
| Songs and sounds | Nothing: they load with what there is, as before |
| Anything that doesn't fit beside a picture or shot being made | Listening and Change Voice use the processor, and so does the chat model until it next rests. The rest say to try again when it is done |
| Chat model on this computer | Itself, partly on the processor; if it can't load at all, the largest smaller model here that fits |

## Limits

- Free memory is read with `nvidia-smi`. On other cards nothing is known, so any model not at work rests before another
  loads, and a game isn't noticed.
- A game is noticed within 15 seconds, by memory only: less than 1 GB free, and at least 384 MB taken since the models
  loaded.
- What each needs is worked out from the size of its files, not measured. For pictures (6.4 GB) and shots (7.6 GB) it is the
  largest part of the model and 2 GB to work in. On a 12 GB card a picture made from another took 6.3 GB, and a shot of 3
  seconds 6.1 GB (2026-12-25). A shot of 5 seconds and a picture made from four others have not been measured.
  For 3D models it is all of its parts (6.5 GB) and a guess of 3 GB to work in.
- Of pictures and shots only one stays loaded, since each also holds up to 10 GB of ordinary memory.

## To check on a real graphics card

The rules above have not run on one yet; only the picture and shot program has, by itself.

1. Memory in `nvidia-smi` before a model rests, 5 seconds after, and once it is back. Seconds it takes to come back.
2. It comes back at the same port on Windows, straight after a stop.
3. A game takes the memory: the model is gone within 15 seconds or so, and back after the game.
4. A shot while the quick model is loaded: the model rests, the shot is finished, the model comes back.
5. A question to a chat model on this computer, a song and a picture, each while a shot is being made: the shot is finished
   every time. Note the most memory a shot of 5 seconds and a picture made from four others take.
6. Listening and Change Voice with a full card use the processor.
7. End Mobius in Task Manager with a song model or the picture model loaded: its program goes too.

## Adding a model

Implement `Loads` (its name, what it holds, how to stop it), give it to `ModelMemory::look_after`, and call `make_room`
before it loads.
