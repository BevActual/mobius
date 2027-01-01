# Looking at what another model made

**A plan, not built.** Andrew asked for the checks in every app on 1 January 2027 ("Go ahead") and then wrote: "We also have things for
voice image video ect". When Mobius has a picture, a shot, a song or a voice made, another model makes it, and the chat model says it is
done without having seen or heard it. This is how it would look first. The checks on files are in [app-cards.md](app-cards.md).

## What it does

1. The maker finishes. Code looks first, at what needs no model: the file opens, it is the shape, size and length asked for, the
   picture is not one colour, the shot is not still or black, the sound is not silent, clipped or cut off in the middle of a word.
2. If the chat model can see, the same answer brings the picture with it, and for a shot its first, middle and last frame side by side.
   For a song or a voice it brings what `audio.analyze` measured: tempo, key, length, loudness, and for a voice the words heard in it.
   That runs on this computer for nothing.
3. The model is given the person's own words beside it and answers one question: is something they asked for missing or wrong? It is asked
   for things that can be seen or heard (three boats and not two, a name spelled wrong, no singing where there was to be some), never
   whether it is good. Taste is the person's.
4. If something is, it may try again within the limits below. Then it keeps the best one and says plainly what is still not as asked.

| Made | Code looks at | The model gets |
| --- | --- | --- |
| Picture | Opens, shape, not one colour | The picture |
| Shot | Opens, length, moves, not black | Three frames in one picture |
| Song, sound | Length, silence, clipping, tempo and key if they were named | What was measured, and a picture of the sound if it can see |
| Voice | Length, silence, cut-off ends | The words heard in it, beside the words it was to say |

## Limits

- **Made on this computer: one more try, and never more than two in all.** A second try is worth its wait only when the first is wrong,
  and a third rarely brings what two did not. A shot takes about a minute, so for shots it says what is wrong and offers the second try.
- **Made by a paid service: no second try by itself, ever.** It shows what it got, says what is wrong, and asks, with the price when the
  service gives one. Permissions set to run everything do not change this: a yes to one picture is not a yes to two.
- It says how many it made. The ones it did not keep go where Undo can bring them back.
- With "Only this computer" on, nothing is sent out to be looked at or heard.
- A model that can't see gets step 1 only, and Mobius does not claim to have looked.
- A song is not judged by ear: `audio.listen` may cost money and leaves the computer, so it stays a thing the person asks for.

## What it waits for

- **Models taking turns on the graphics card.** On a 12 GB card the chat model leaves to make room for a picture or a shot and has to come
  back to look at it. The rules are built ([model-memory.md](model-memory.md)) and have not run on a real card. What to measure: how long
  from the picture being done to the chat model having seen it. If that is over about 15 seconds, only step 1 runs by itself and the
  look is offered.
- **A chat model on this computer that sees.** Qwen3.5 9B can, with its picture part, a second file. Trying that on Andrew's PC needs
  their yes to the download.
- Paid tries need Andrew's yes, each time.

## How to build it, when it is wanted

1. Step 1 for all four, in the answers of the tools that make them. No model, no wait, nothing to decide.
2. Pictures: the picture in the answer, the question, one more try on this computer.
3. Voices, by the words heard; then songs, then shots.
4. Measured as the rest is: twenty asks with something countable in them (three boats, a word on a sign, 90 beats a minute), with the look
   and without. It stays only if clearly more come out as asked.
