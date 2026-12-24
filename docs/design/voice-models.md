# Voice models: quicker, lighter, as good or better

Andrew, 2026-12-20: "make our voice model as efficient and as good as possible", and "as resource efficient as
possible as well". This page holds the numbers that picked the models, and what changed in mobius-voice 0.4.0.

## How it was measured

`crates/mobius-voice/examples/bench.rs` loads one model, times it, and reports the most memory the process held.
Run it once per model:

```text
cargo run --release --example bench -- listen <whisper|moonshine|parakeet> <model folder> <silero_vad.onnx> <16 kHz WAV>...
cargo run --release --example bench -- speak <kokoro|pocket|supertonic> <model folder> <out folder> [threads]
```

The listening set was 123 recordings: 20 dictation-style requests ("Move my three o'clock with Marcus to next
week…") read by four Kokoro voices and two Supertonic voices with light pink noise added, plus three real
recordings. The machine was a 4-core cloud computer with no GPU, so Andrew's i9 will be quicker on every row. The
recordings are mostly synthetic, which flatters every listener, so accuracy also cites the published Open ASR
leaderboard averages (real speech).

## Listening

| Model | Download | Peak memory | One sentence (median) | 49 s recording | WER here | Published avg WER |
| --- | --- | --- | --- | --- | --- | --- |
| Whisper base.en (the old default) | 160 MB | 420 MB | 661 ms | 8.2 s | 0.7% | about 10% |
| **Moonshine v2 base** | 141 MB | 345 MB | **171 ms** | 3.4 s | 1.2% | 7.8% |
| Moonshine v2 tiny | 43 MB | 149 MB | 108 ms | 2.3 s | 2.4% | 12.0% |
| Parakeet TDT v2 (English) | 640 MB | 932 MB | 337 ms | 4.2 s | 0.5% | about 6% |
| Parakeet TDT v3 (25 languages) | 670 MB | about 930 MB | 314 ms | n/a | 0.6% | about 6.3% |

Most of Moonshine's misses here were one name ("Priya"). Whisper always works on a 30-second window, so a
three-second sentence costs as much as a 30-second one. Moonshine's work grows with the length of what was said.

**Choice:** Moonshine v2 base (MIT) is the new default listener for dictation, Talk and meetings in English. It
writes a sentence down about four times sooner than Whisper base, with less memory and a smaller download, and its
published accuracy is better than Whisper small.en's. Parakeet stays the choice for the most accuracy and for other
languages. Whisper stays for anyone who has it.

## Speaking

| Voice | Download | Peak memory | "I moved your dentist appointment…" | 9 s answer | Misheard by a listener |
| --- | --- | --- | --- | --- | --- |
| Kokoro full size (the old default) | 366 MB | 631 MB | 0.91 s | 2.1 s | 0.5-1.8% |
| Kokoro int8 | 155 MB | 433 MB | 2.48 s | 5.7 s | not tried |
| **Supertonic 3, 6 steps** | 145 MB | **285 MB** | 0.9 s | 1.3 s | 0% |
| Supertonic 3, 4 steps | 145 MB | 285 MB | 0.66 s | 1.3 s | 1.0% (dropped a first word) |
| Pocket TTS (voice cloning) | 197 MB | 579 MB | 2.6 s | 5.9 s | not tried |

"Misheard" is Parakeet v2 writing down 40 sentences each voice read: a check that every word comes out, not a
measure of how natural a voice sounds. Choosing by ear is Andrew's: samples are in
`/mnt/project-files/voice/samples-2026-12-21/`.

**Choice:** Supertonic 3 (code MIT, weights OpenRAIL-M) is offered beside Kokoro and is the default for anyone who
sets up a voice from now on. It uses less than half of Kokoro's memory, starts as quickly and has ten voices. The
model reads 31 languages; Mobius asks for English for now. Kokoro stays, and anyone using it keeps it. Supertonic speaks a little slower than Kokoro at speed
1.0. Pocket TTS clones a voice from a clip, but it was the slowest on a CPU here. It is a candidate for the voice
designer, not for everyday speaking.

OpenRAIL-M lets anyone use and pass on the weights. Its use restrictions (no impersonating people without consent,
and others) travel with them, so the Voice workflow publishes its text beside the model.

## On Andrew's PC (i9-14900HX, 2026-12-21)

The same bench, with peak memory read from PowerShell:

| | Load | Peak memory | Typical sentence | 9-11 s answer |
| --- | --- | --- | --- | --- |
| Kokoro, 8 threads | 0.91 s | 598 MB | 0.80-0.84 s | 1.87 s (first sound at 0.67 s) |
| Supertonic, 6 steps | 0.90 s | 291 MB | 0.94-1.18 s | 1.88 s |
| Supertonic, 4 steps | 0.68 s | 290 MB | 0.75 s | 1.41 s |
| Moonshine (listening) | 0.79 s with first file | 356 MB | 97-111 ms | 248 ms |
| Whisper base.en | 0.68 s | 401 MB | 273-300 ms | 727 ms |
| Parakeet v3 | 1.57 s | 828 MB | 226-262 ms | 579 ms |

Moonshine got every word on the PC but one "The". Whisper misheard "Quarterly" and added a made-up "(buzzer)".
Supertonic reads a sentence in one piece, so a long sentence's first sound waits for all of it. Kokoro splits long
sentences. Talk already sends sentences one at a time, so the effect is small.

## Other changes in 0.4.0

- **One voice in memory at a time.** Loading Supertonic drops Kokoro, and loading Kokoro drops Supertonic.
- **Whisper's short pieces are written down together**, up to 27 s at a time with short silences between, when no
  speaker labels are asked for. Each piece used to fill a whole 30-second window. This was 16% quicker on the 49 s
  recording and more on meetings made of short turns.
- **Memory comes back sooner.** The program stops after 2 idle minutes (was 5). Turning Talk on still loads it ahead
  of the first sentence.
- **Updates no longer need setting up again.** After Mobius updates, a newer voice program downloads in the
  background (about 15 MB, the models stay), and older copies of the program are deleted.
- **A new default never leaves someone without voice.** When the chosen listener or voice isn't set up, Mobius uses
  one that is: Whisper base stays in use until Moonshine is set up, and Kokoro until Supertonic is.

## One voice: Chatterbox Nano in the Studio voice (0.5.0)

Andrew (2026-12-21): something like ElevenLabs voices, as efficient as possible; one voice, not a Studio one and a
regular one; more tags; a voice box to tune it or make one from a prompt.

- **The voice.** Chatterbox Nano (Resemble AI, MIT; owensong's ONNX at 4a66d7da) clones a short recording, so it
  speaks in the Studio voice (studio-voice-0.1.0's `ref.wav`) on any computer, CPU only. It runs in mobius-voice through
  the `ort` crate on the onnxruntime sherpa-onnx already links (`crates/mobius-voice/src/nano.rs`). 396 MB download
  (graphs with weights inside, the Studio voice described once by the workflow), about 770 MB in use.
- **Speed** (cloud, 4 cores): a 3.7 s line in about 2.0-2.3 s, the same as the conversion's own Python. The decoder
  carries the voice prompt in every line, so the prompt is cut to its last 5 s: about 25% quicker, same likeness
  (CAM++ voice-print match 0.77 against 0.78; 3 s lost the words). Turbo's int8 and fp32 decoders were no faster.
- **Steadier.** At the conversion's temperature 0.8, Moonshine heard a wrong word in 9 of 18 lines (6 sentences, 3
  seeds); at 0.5 in 3 of 18, with no flatter pitch (3.4 against 3.7 semitones of spread).
- **Tags** (`tags.rs`): Nano's 19 (`[laugh]`, `[sigh]`, `[whispering]`, `[happy]`, …), 35 other words for them
  (`[laughs]`, `[excited]`, `[whispers]`, `[annoyed]`, …), and Mobius's own on the sound: `[pause]`, `[short pause]`,
  `[long pause]`, `[slow]`, `[fast]`, `[quiet]`, `[loud]`, `[normal]`. Other voices get the words without tags.
- **Voice box** (`voicebox.rs`, Settings `speakTune`): pitch (±6 semitones, length kept), tone (warmer/brighter tilt),
  breath, expression (Nano's temperature 0.25-0.85) and, in the program, blending another voice's print (60% of a man's
  voice moved the match to the Studio voice from 0.78 to 0.67 and to his from 0.15 to 0.24). Samples:
  `/mnt/project-files/voice/voice-box-2026-12-21/`.

- **More of the voice box** (after the research doc, "Mobius voice: expression sliders"): pitch range (TD-PSOLA:
  spread 3.5 semitones became 1.4 flat and 5.8 animated), size (formants without pitch), pauses (silences half to
  twice as long), presence (broadcast compression) and room. All on the sound, milliseconds, nothing to download.
- **Mood**: the Studio voice recorded calm, excited, friendly and serious (`crates/mobius-voice/moods`); Nano follows
  that delivery and keeps the Studio voice's print. Prompts under 5 s garble the line's start, so each is 6.6-9 s.

- **Base voices**: one line read by each of Kokoro's 19 English voices (US and British, women and men), described for
  Nano by the workflow (`nano-voice-*`, 469 KB each). Nano read the test line exactly in 17 of 19 (af_sarah dropped
  an "Okay", am_onyx changed a word); CAM++ likeness to the Kokoro original 0.40 (bm_george) to 0.80 (af_sky), so
  they are new voices near the originals rather than copies. Base voice and "Blend in" are in the voice box.
- **No accents.** An accent detector (Jzuluaga/accent-id-commonaccent_ecapa) heard all seven of Kokoro's British voices
  as English, and the same seven through Nano as American, with 9 s of recording instead of 5 and at temperature 0.8
  as well. So no Nano voice is named by an accent, and Describe a voice says when one was asked for. For British
  English, choose one of Kokoro's British voices. VoiceDesign itself gave a British voice once when told so firmly,
  and never a Scottish, Irish, Australian or Indian one, so accents need another model.
- **Describe a voice** (`voice_design.rs`, `voice.design`): words in the description pick a base voice (woman/man,
  deep/bright, calm/lively) and move the knobs ("a bit" half as far, "very" half again). "Calm
  British man, very deep, a bit husky" gave bm_lewis, pitch -3.75, breath 0.23, mood calm. Instant, nothing
  downloaded; the Studio voice stays unless a man is asked for.

## New kinds of voices and a more natural sound (research, 2026-12-21)

- **Voices from a description: Qwen3-TTS 1.7B VoiceDesign** (Apache-2.0) is the open model that best follows a
  description of a voice (InstructTTSEval EN 78/79/72, against MOSS-VoiceGenerator's 68/82/69; OmniVoice is
  CC-BY-NC, so it is out). Eight descriptions (an old storyteller, a Scottish woman, a late-night radio host, a soft
  near-whisper, a posh butler, a nerdy teen, a news anchor, a bubbly young woman), one 8-13 s line each: about 30 s
  per line on 4 cloud cores in Python bf16 (the community GGUF port: about 1.8 GB, RTF 1.3 on CPU and 0.35 on a small
  GPU). Nano then spoke two other lines in each: 13 of 16 read exactly, and the CAM++ match to the designed clip was
  0.52-0.78, where the designed voices match each other at 0.23-0.53. So a designed voice is made once, slowly,
  and Nano speaks it quickly from then on. Samples: `/mnt/project-files/voice/designed-2026-12-21/`.
- **A cleaner Nano: KitsuMate's v2 export** (MIT, from the original FP32 weights, fused GPT-2 kernels, layers 0-3
  kept FP32). It reads the same `.nanovoice` files (the runner now takes its one end token and f32 cache). Same 18
  lines as above: 3 with a slip against 5 for owensong's q4f16, about 8% quicker (0.70 against 0.76 s per second
  of speech), but 700 MB to download against 391 and 750 MB in use against 570. A candidate for the next release
  after a bigger word test.
- **What makes Nano sound natural is mostly the recording it copies.** It copies the pace, pauses and pitch of
  the prompt, so a conversational recording (rather than a read one) is the biggest step; VoiceDesign can make
  one to order ("speaking casually to a friend, relaxed, with natural pauses").

- **Listening back** (`check.rs`, Settings "Listen back before speaking", on by default; 0.5.1). Nano's slips
  are draws, not the voice: another seed reads the line right. So each take is written down by Moonshine (about
  0.2 s for a 4 s line) and compared word for word with the line (numbers in words, tags and "hmm"/"ha" left out);
  a take with a slip is read again, up to three takes, and the one with the fewest slips is kept. On the 24 designed
  voices and two hard lines, Parakeet, which takes no part in the choice, heard 19 wrong words against 39 without it,
  and 36 of 48 lines exact against 34. (Moonshine's own count, 30 against 22, flatters it: it chose the takes.)
  31 of 48 needed one take, 6 two and 11 three (0.6 extra takes a line, about 1.5 s, mostly hidden while the line
  before plays). Only when Moonshine is the listener here, so it never pushes a Whisper or Parakeet listener out
  of memory.
- **Designed voices: 15 kept of 24, in the voice box from voice-0.6.0** (`crates/mobius-voice/voices`). Nano read six everyday lines in each of 56 takes
  (clear and casual), Parakeet writing them down: 251 of 336 exact, and neither delivery was better for every voice,
  so the best take of each was kept. Read again on four new lines, the best takes of 21 voices got 75 of 84 exact, where
  the Studio voice got 3 of 4. Six named for an accent were dropped (above), and an Irish, a London and a husky voice
  read badly in every take. The 15 differ: middle pitch 107 to 349 Hz, and CAM++ match to the nearest other kept voice
  0.75 or less (Kokoro's nearest pair is 0.76).
- **A conversational Studio recording is no better** (2026-12-22). The Studio voice (MOSS) read three chatty scripts, each
  with and without "talking casually to a friend", and Nano read six everyday lines from each. Today's recording had
  no wrong words, the closest match to the Studio voice (CAM++ 0.84 against 0.70-0.77) and the most pitch movement
  (4.4 semitones against 2.4-4.1); three of the six new ones matched it on words, none on the rest. It stays.
- **Your own voices** (2026-12-22): the voice box saves what you made under a name (`myVoices`: a base voice, its voice
  box and its speed, up to 100), and "My voices" brings one back with one pick. The 15 designed voices are in the base
  voices, fetched from voice-0.6.0.
- **Characters** (Andrew, 2026-12-22: "something like darth vader", and people can make whatever they want: nothing is
  blocked). Six effects in the voice box, all on the sound (`voicebox.rs`): deeper layers, mask, mask breathing, robot
  (a channel vocoder), radio and echo; pitch now goes an octave either way. Describe a voice knows ten kinds of
  character (`CHARACTERS` in `voice_design.rs`): a masked villain is Victor four semitones down with some layers, the
  mask and the breathing. Parakeet wrote one line down word for word through all ten, and they add up to 0.8 s to a
  4 s line on 4 cloud cores. What Mobius ships are kinds of voices made from descriptions, never an actor's recording.
- **A voice from your own recording** (2026-12-22): read a few lines into the microphone or choose a sound file, and the
  window finds the best five seconds of talking (`recorded-voice.ts`) and evens its level. Nano's speech encoder (177 MB,
  its own one-time download) hears the voice in it (`DeviceVoice::voice_from`), about 7 s on 4 cloud cores with the
  models loading. Only what Nano heard is kept, not the recording, and it stays when Mobius's voice is removed. Tried on
  8 LibriSpeech readers: 32 of 40 lines exact (Parakeet), and each copy was closest to its own person: CAM++ 0.59-0.76,
  where two recordings of one person match at 0.81-0.89 and the nearest other person at 0.46 or less.
- **A brand new voice from any description** (2026-12-22): "Describe a voice" still answers at once from the base voices,
  and "Make a new voice" beside it makes one from nothing. `scripts/voice-designer.py` turns Qwen3-TTS 1.7B VoiceDesign
  into four ONNX graphs (4-bit language model, 8-bit sound decoder: 1.42 GB, from 4.5 GB), and our own Rust runs them
  (`crates/mobius-voice/src/design.rs`, no Python) on the onnxruntime already in the voice program. It reads one line as
  described; Moonshine listens, and a take with more than two wrong words is drawn again, up to three; Nano's encoder
  then copies the clearest and only that copy (0.5 MB) is kept (`DeviceVoice::make_voice`). On 4 cloud cores a voice took
  39 to 70 s, listening and copying included, with 1.85 GB of memory at its peak and none of it held afterwards. A
  masked villain, a bubbly young woman, a grandmother and a goblin each then read a line that Parakeet wrote down with one
  wrong letter in all. A mask, a radio or a hall in the description is added as an effect. Each asking makes another take.
- **Quicker and lighter** (0.8.0; Andrew, 2026-12-22: "blazingly fast lifelike and light on resources"). The same model
  and the same weights, so the same voice. `scripts/voice-nano-parts.py` makes its files; numbers are 2 threads of a
  cloud processor, before and after:

  | | 0.7.0 | 0.8.0 |
  |---|---|---|
  | Loading | 3.3-4.3 s | 1.0 s |
  | A 4 s line | 3.3-3.8 s | 3.0-3.2 s |
  | Memory at its highest (a 6 s line) | 809 MB | 485 MB |
  | Download | 392 MB | 340 MB |

  - Loading: onnxruntime (up to 1.31) takes longer than in proportion as a graph grows, so the decoder is cut in three
    and the parts load side by side. The step from noise to sound was in the graph twice; now it is once, run twice.
  - Speaking: the language model multiplies in whole numbers (9 ms a token, from 15) and remembers the voice, so a line
    starts at its text. Parakeet wrote down 59 of 64 short lines word for word, and 49 before (some of that is luck).
  - Memory: the embeddings are read from the disk a few rows at a time, the weights are mapped from one file, and
    nothing is kept from one line for the next. Between lines about 200 MB is its own and the rest can be taken back.
    (That last part made it slower on Windows: see 0.8.1.)
  - Tried and left out: one move instead of two (a quarter less time in the decoder, but a little less like the voice: CAM++
    0.858 against 0.885, and no better on words), a shorter voice prompt (less like the voice), an 8-bit decoder and
    two-dimensional convolutions (no quicker).

- **On Andrew's PC, 0.7.0 in the app** (2026-12-22, eight threads, silent): 0.5 s for a word or two, 1.0 s for 50
  characters, 1.7 s for 98, 3.8 s for 214, and 3.1 s for the first line after the program starts. 510 MB loaded, about
  695 MB while speaking, all given back after two quiet minutes.
- **0.8.0 there was slower on longer lines, and 0.8.1 is the fix** (2026-12-22). On that PC: 1.3 s for 44 characters, 2.7 s
  for 92 and 7.2 s for 208, against 1.0, 1.7 and 3.8 s before. To use less memory, 0.8.0 asked the system for memory at
  every step and gave it straight back. Linux does that for nearly nothing; Windows does not. 0.8.1 reuses the memory
  while a graph of the decoder runs and gives it back after. On a GitHub Windows machine (2 threads, seconds for each
  line, the better of two runs; the sound is the same, byte for byte):

  | | 1 word | 44 characters | 92 | 208 | Highest | Held between lines |
  |---|---|---|---|---|---|---|
  | 0.7.0's way (program 0.5.1) | 0.76 | 1.31 | 2.42 | 5.45 | 759 MB | 849 MB |
  | 0.8.0 | 0.84 | 1.42 | 2.73 | 7.06 | 482 MB | 209 MB |
  | Reuse and never give back | 0.62 | 1.03 | 1.96 | 4.72 | 709 MB | 793 MB |
  | 0.8.1: reuse, give back after | 0.66 | 1.11 | 2.03 | 4.84 | 540 MB | 284 MB |

  On Andrew's PC, 0.8.1 in the app (2026-12-23): 0.9 s for 44 characters, 1.9 s for 92 and 4.3 s for 208 (11.3 s of
  sound), 566 MB at its highest, 754 MB with listening back. That is within about 15% of 0.7.0 with about 130 MB less.
  One slip in the 208 characters meant a second take, 8.6 s in all, still quicker than it plays. Six threads were
  6% quicker than eight, one run each, which is within the noise, so it stays at eight; sixteen are much slower.
  `scripts/voice-pace.mjs` times any program with any number of threads. **Time Windows as well as Linux before calling a
  change free.**
- **The voice's own five seconds done once** (0.8.2, 2026-12-23). Before the sound of a line the decoder went through the
  five seconds that describe the voice, for every line: most of a short line's time. `nano-step-quick.onnx` (1.4 MB, the
  same weights) keeps what it saw of them during the first line in a voice, and later lines start after them. On two
  cloud threads a word takes 0.75 s instead of 1.3 s, 44 characters 1.6 s instead of 2.3 s, and 208 characters 8.9 s
  instead of 10.4 s, for about 30 MB more. The first line in a voice takes what it did.
  On a GitHub Windows machine: 0.39 s instead of 0.62 s, 0.80 s instead of 1.03 s, 1.78 s instead of 1.91 s for 92
  characters, and no quicker for 208 (4.7 s either way), 565 MB at its highest instead of 541.
  - It is very nearly the same sound: what a line's picture changes by is 0.05, and 0.52 when only the noise it starts
    from is drawn again. Parakeet wrote down 32 lines in two voices (Studio and Walter) the same either way but for
    three words, two of them right only in the new one, and CAM++ hears the same speaker (0.99).
  - What is left of a word's time is the language model, and the decoder's first part, which still reads all five seconds.
- **Only the sentence with a slip is read again** (0.8.3, written 2026-12-24). A line of several sentences used to be
  read again whole when Mobius heard one slip in it. Now that sentence alone is read again and put in its place between
  its own silences, then the line is heard once more; when it can't be cut there, the whole line is read again as before.
  48 lines of about 200 characters each way, three voices, four cloud cores: lines with a slip take 1.43 times their
  length instead of 1.77, the worst 18.7 s instead of 25.6 s, all lines 9.8 s instead of 10.7 s. Whisper heard about as
  many wrong words either way. Lines of one sentence, and lines without a slip, take what they did.
- **Handing over a line's sound as it is made: looked at, not built.** The decoder is most of the time (two cloud threads:
  1.1 s for a word, 1.8 s for a 2.6 s line, 3.3 s for a 6.6 s one), and the voice's own five seconds are about 1 s of each
  run. Every piece would pay that again, so sound would start sooner but the computer would work more, and the pieces
  after the first could come too late. Read aloud already starts with the opening phrase (`speechParts`), which gets
  most of it. It would help a long first sentence with no comma.

## Next

- Tags in what Mobius says aloud (Talk and Live).
- The decoder's first part can't do the voice's five seconds once (tried 2026-12-24): its attention looks both ways, so
  what it makes of them changes with the words that follow. It takes 0.11 s of a short line on two cloud threads.
- onnxruntime 1.32 loads large graphs properly; take it when sherpa-onnx does.

- Personal dictionary ("Priya", product names): Parakeet takes hotwords in sherpa-onnx, and Moonshine's misses here
  were names.
- Streaming listening with Moonshine v2's streaming encoder, so Talk has the words as soon as you stop.
- GPU (CUDA or DirectML) builds of the voice program for computers with a graphics card.

## A voice that performs: ZONOS3-Mini (a trial, 2026-12-24)

After hearing Nano shout, whisper and rap, Andrew said: "Ours sounded pretty bad for expressive stuff as well in general".
Effects put on Nano's speech afterwards (a whisper made by swapping the voice's buzz for breath, a raised pitch for a
shout) did not sound good to Andrew either. Of three models saying the same seven lines, Andrew picked
ZONOS3-Mini (Zyphra; weights Apache-2.0, code MIT) to build on. **Nothing here is released, and Mobius does not offer
it yet**: a release and any download need Andrew's yes first.

`crates/mobius-voice/actor` is a small C++ program that keeps the model loaded; `src/actor.rs` starts it, turns a
line's tags into the model's own controls, and hands back the sound, so listening back and the voice box work as with
Nano. `"actor"` in a `speak` request uses it.

Measured on 4 cloud cores, no graphics card, the Studio voice, both through `mobius-voice` with 4 threads:

| | Nano (today) | ZONOS3-Mini |
| --- | --- | --- |
| "I moved your dentist appointment to Tuesday." | 1.0 s | 1.5 s |
| 92 characters | 2.0 s | 3.0-3.6 s |
| 210 characters | 5.9 s | 6.1-7.4 s |
| Peak memory | 565 MB (Windows) | 947 MB with the packed decoder, 1.42 GB without |
| Download | 340 MB | 862 MB |

What it does with a delivery, by measurement (pitch in Hz: Nano stays at 218-250 for every one of them):

- Shouting 334, excited 326, angry 329, laughing 341, calm 255, sad 233, one take each. Twice the strength reaches
  400-500 Hz and sounds less like the voice, so the gentle strengths are used.
- Likeness to the Studio recording (CAM++) at those strengths is 0.53-0.73, against 0.47-0.77 for Nano.
- A whisper from the whisper control alone keeps a pitch in 38% of the sound. Given a description of the same voice
  *whispering* as well, that is 8-11% in two takes, with at most one word of 13 wrong. That second description came
  from VoxCPM2 (Apache-2.0) whispering in the Studio voice. A man's voice whispered (2%) without one; a British
  woman's kept 35-39%. CAM++ scores a whisper 0.34, as it does not know a voice without its pitch.
- One or two words alone run on into words of its own ("Okay, one say see"). `actor.rs` puts a sentence after them and
  cuts at the pause between: right in 16 tries of 16, about 1.2 s for such a line.
- It has no sigh, cough, gasp, groan, sniff or cleared throat. Those tags are left out, not read aloud.
- It has accents (British, Scottish, Irish, Australian, Indian and more), which Nano can't keep. Not tried.

Left to do before it could be offered: build and time it on Windows and a Mac, describe a person's own recording
(`spk-encoder.gguf`, 45 MB) and each voice Mobius ships, the host's pins and Settings, its notice in THIRD_PARTY_NOTICES.md, and quicker short lines (most
of the time goes into the decoder).

Also tried: VoxCPM2 (Apache-2.0) performs well but needs 7 to 11 seconds for each second of speech and 11 GB without
a graphics card. Caramel-2 (MLX) is for Macs and has two fixed voices. AuK-Flash needs Qwen2.5-Omni beside it.
Ming-3.0-tts-0.5B rambled for 35 seconds a line on a processor here, which may be our setup.
