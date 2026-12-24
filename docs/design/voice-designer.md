# Voice designer

Andrew, 2026-11-29: "we'd want to be able to create any voice we want, we shouldn't be limiting ourselves." A voice
made here is one shared thing across Mobius. It is Mobius's own speaking voice, the voice that reads aloud, and a
singer or rapper in Music. This page picks the models, sets the rules, and sets the order to build in. It updates the
"Voice cloning" and "Your voice" rows and the consent rule in [voice-and-capabilities.md](voice-and-capabilities.md).
Licences were read from each project's own page on 2026-11-29.

## What it does

- **Describe a voice in words**, for example "a warm, slightly husky alto in her forties, unhurried, Irish accent",
  and hear it at once.
- **Shape it with controls**: age, pitch, tone (dark to bright), breath, accent and character. Moving a control
  rewrites the description, and pitch and tone can also be moved after the fact with the pitch editor's own engine.
- **Make a voice from any sample**: a recording, a clip in a song, or a file. There is no consent gate, ID check or
  blocking. A plain warning appears once each time: "You're making a voice from a recording. What you do with it is
  your responsibility." (Andrew 11:29 and 11:32: the tool doesn't police which voices are made.)
- **Blend two voices** with a single slider, and **randomise** for a fresh voice from a seed.
- **Save it and reuse it** for talking, singing and rapping, anywhere in Mobius.

## Models

| Job | Model | Licence (code / weights) | Runtime | Notes |
| --- | --- | --- | --- | --- |
| Voice from words | **MOSS-VoiceGenerator** | Apache-2.0 / Apache-2.0 (model card metadata) | **openmoss** `moss-tts-server` (Apache-2.0), which already runs our sound effects | Makes "speaker timbres directly from free-form text", with no reference audio. Qwen3-8B backbone, 24 kHz mono, so it needs a quantised build to fit 12 GB; measure on Andrew's PC. |
| Talking in a saved voice | **MOSS-TTS v1.5** (Local-Transformer, 48 kHz stereo) | Apache-2.0 / Apache-2.0 | openmoss, `reference_wav_b64` on the server | Zero-shot cloning from a reference clip, 31 languages. This replaces Chatterbox-Turbo, so cloning needs no Python. |
| Singing from notes and lyrics | **SoulX-Singer** (Soul-AILab) | Apache-2.0 / Apache-2.0 (the MLX and GGUF ports both state upstream is Apache-2.0) | **audio.cpp** (GGUF; CUDA, Vulkan, CPU), `--task gen` and `--task svc` | Score mode takes MIDI notes plus lyrics, and a short reference clip sets the timbre. Voice conversion (`svc`) turns a sung take into another voice. audio.cpp's own licence is not stated on the model page: **read it before building on it**, or port the two networks to openmoss ourselves. The GGUF build wants phoneme and note metadata in the upstream format, which Music writes from its notes. |

Nothing here has a non-commercial or revenue clause. SoulX-Singer's paper asks users not to impersonate people
without authorisation; that is guidance, not a licence term. All three join `mobius-sound`, the one signed add-on
from [sample-generation.md](sample-generation.md), so nothing new is installed for the person beyond that download.

## How a voice is kept

Every voice is anchored by a **reference clip**, about ten seconds of the voice speaking a neutral sentence. A voice
from words gets its clip from MOSS-VoiceGenerator, a voice from a sample uses a cleaned stretch of that sample, and
a blend gets one made from both (below). The same clip is then the reference for talking (MOSS-TTS) and singing
(SoulX-Singer), so the voice sounds like the same person in both.

A saved voice is a folder in `Voices/` holding `voice.json` and `reference.wav`:

```json
{ "name": "Harbour", "made": "words" | "sample" | "blend",
  "description": "warm, slightly husky alto...", "controls": { "age": 0.55, "pitch": -0.2, "tone": 0.1,
  "breath": 0.4, "accent": "Irish", "character": "unhurried" }, "seed": 4711, "parents": ["Ava", "Brook"] }
```

- **Blend** first writes a description halfway between the two, then morphs the two reference clips with WORLD
  (modified BSD, already ours): the spectral envelope and pitch are interpolated by the slider.
- **Randomise** picks a description from the controls' ranges and a new seed.

## Where it shows

- **Settings › Voice**: pick Mobius's speaking voice from the saved voices, or open the designer.
- **Music**: a **Voice** instrument on a MIDI track. Notes plus lyrics (typed per note, or a line spread across the
  notes) render offline into an audio clip that lands dashed for Keep or Discard. It is not played live, because the
  model is too slow for that. The take is then an ordinary clip, so the pitch editor, doubles and harmonies work on
  it. A **Change voice** action on any audio clip uses SoulX-Singer's voice conversion.
  Built so far (2026-12): **Sing…** on an Arrange MIDI clip (lyrics as a line spread across the notes, the example
  singer or another clip's voice, a new track under the clip) and **Change voice…** on an Arrange audio clip; see
  docs/reference/music-parity.md. Words can be written per note in the notes editor; Keep or Discard is still to come.
- **Rap**: the lyric is spoken by MOSS-TTS in the chosen voice, then each syllable is placed on the song's grid with
  Signalsmith Stretch (MIT) and our transient detection. A flow control picks the grid (straight 16ths, triplets,
  swung). No model that raps to a beat directly has been found with a fitting licence, so this is our own approach.
- **Mobius** can use any saved voice when you ask it to. Making a voice from a sample is an action like any other:
  it goes through your Permission setting and shows the same warning.

## Singers

Tried for real on 2026-12-24, on a processor, with one tune of 15 notes: a voice that has only ever talked can sing.
SoulX-Singer takes a recording of speech as its reference when it is also told the words, their times and their pitch.

| How | In tune (middle of the notes, in cents off) | Sounds like the voice (CAM++, its talking against its singing) |
| --- | --- | --- |
| **Sung straight from the voice's speech** (Zoe, Rose, Victor, Ben) | 7, 10, 7, 12 | 0.61, 0.42, 0.42, 0.63 |
| The same from Mobius's own spoken sample, its words placed as `singer.rs` does (Zoe, Victor) | 7, 7 | 0.49, 0.37 |
| Sung by the example singer, then Change voice (Zoe; Victor, an octave down) | 24, 28 | 0.57, 0.48 |

Every take was nearest its own voice among the four, and Whisper heard every word. So a singer is sung directly: one
model instead of two, half the wait, and better in tune. Short notes that start on a consonant can begin a semitone or
more low. How good it sounds is for a person to say; nobody had listened when this was written.

- `singer.rs` has the voice say one line, finds each word from the pauses and how long its sounds take, reads its pitch,
  and keeps both beside the model. Nothing else is downloaded, and a voice from a recording, from words or a blend works
  the same way, because all of them can speak.
- The recording is made evenly loud first: the part comes out as loud as its reference, and a loud one clipped.
- A voice sings easily about six semitones above where it speaks. A part more than nine from there moves by octaves.

**The Singer card** (`StudioSinger.tsx`, `studio-singer.ts`) is the first card of a track with a sung clip. A sung clip
keeps who sang it and its notes with their words (`Sung` in `song-format.ts`), so it can be sung again:

- **Another singer, or other words.** The whole part is sung again and takes the old one's place; undo brings it back.
- **A few words again.** Choose words, then **Try again**. The phrase is sung with a word either side, and only the
  chosen words are put into the take, joined over 16 ms (`Again` in `sing.rs`). Each try starts from the first take, so
  the rest of the part never changes, and every try can be heard and used until **Keep**.
- **Along a drawn line.** The line replaces the take's own pitch over the chosen words, and SoulX-Singer follows it
  (`control=melody`).

**New singer** (`StudioNewSinger.tsx`) makes one from words, from a recording or as a blend of two. It is saved with the
other voices made here; the voice Mobius talks in stays the same. A singer's picture is its loudness in 48 bands from
90 Hz to 9 kHz. Mobius's own were measured once (`studio-voice-prints.ts`); a new one is measured on this computer.

## Order to build

1. **Voices folder and format**, the designer panel with words, controls and randomise, on MOSS-VoiceGenerator
   through `moss-tts-server`. Unit tests use a stand-in server, the same way the Make place does.
2. **Talking in a saved voice** (MOSS-TTS with the reference clip), and Settings › Voice.
3. **Voice from a sample** with the warning, and **blend** through WORLD.
4. **Voice instrument in Music** with SoulX-Singer, after reading audio.cpp's licence.
5. **Rap** timing, and **Change voice** on clips.

Each step measures speed and memory on Andrew's PC once the add-on is published, which needs his word.

## Sources (read 2026-11-29)

- MOSS-VoiceGenerator model card: https://huggingface.co/OpenMOSS-Team/MOSS-VoiceGenerator ; paper
  https://arxiv.org/abs/2603.28086
- MOSS-TTS: https://github.com/OpenMOSS/MOSS-TTS ; openmoss: https://github.com/pwilkin/openmoss
- SoulX-Singer paper: https://arxiv.org/html/2602.07803 ; ports https://huggingface.co/mlx-community/SoulX-Singer and
  https://huggingface.co/audio-cpp/SoulX-Singer-GGUF
