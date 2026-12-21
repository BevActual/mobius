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

## Next

- Personal dictionary ("Priya", product names): Parakeet takes hotwords in sherpa-onnx, and Moonshine's misses here
  were names.
- Streaming listening with Moonshine v2's streaming encoder, so Talk has the words as soon as you stop.
- GPU (CUDA or DirectML) builds of the voice program for computers with a graphics card.
