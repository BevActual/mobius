# Mobius hearing sound

Andrew asked (2026-12-18) for Mobius to understand music and voices "in a way besides just text". Today the agent only
gets words: a transcript of a meeting, a file name for a song. This gives it three ways to hear, which work together.

## 1. Analysis on this computer (the base)

`audio.analyze` turns a recording into facts with times, in Rust, on the person's computer, with nothing sent anywhere
(`crates/mobius-audio/src/hear/`). The agent reads "verse at 0:12, 92 BPM, A minor, vocal 35 cents flat at 0:41,
clipping at 1:02" instead of a bare transcript, and can quote the times.

| Part | What it gives | How |
| --- | --- | --- |
| Reading | WAV, MP3 (Music's own readers); M4A/AAC, FLAC, OGG, Opus, WebM, MP4, MOV, AIFF, ALAC, CAF | Symphonia 0.6 + symphonia-opus (MPL-2.0, pure Rust, unchanged); a video file's first audio track |
| Loudness | integrated LUFS, loudness range, loudest 3 s, sample and true peak, crest, clipping spans, DC, short-term timeline | ITU-R BS.1770-4 / EBU R128 (K-weighting at any rate, gated blocks), 4x true peak |
| Stereo | correlation, width (side/mid), balance, loss in mono | |
| Tone | band shares (sub to highs), tilt in dB/octave, narrow peaks (ringing), top frequency | long-term spectrum |
| Rhythm | BPM, confidence, alternative (half/double), beats, beats per bar, downbeat, drift | onset strength, autocorrelation of the beat and of its bars, weighted to 120 BPM, beats by dynamic programming (Ellis 2007) |
| Harmony | key (with runner-up), tuning against A440, chords per beat, the loop that repeats | chroma with tuning taken out, Krumhansl-Kessler profiles, triad templates smoothed by Viterbi |
| Sections | A/B/A parts with times and level; the likely chorus (returns most) | Foote novelty on beat-long harmony + timbre, parts compared to the piece's average |
| Voice | speaking time, pauses, syllables a second, pitch and range (flat or lively), phrases ending rising/falling, level spread, noise floor and SNR | level against the background, Music's YIN pitch tracker |
| Tuning | held notes off pitch, with cents and times (single voice or a stem only) | YIN notes against the music's own tuning |
| Notes | the notes heard (optional) | Basic Pitch, as Music's Convert to MIDI |
| Notices | plain sentences a careful listener would say, each with its time | from all of the above |

It reuses what Music has: Basic Pitch for notes, the YIN tracker for pitch, Music's renderer for a song
(`studio/....json` is rendered first, so "how does my mix sound" works without exporting), and Demucs stems (the agent
is told to separate stems before judging one part of a mix).

Checked on synthetic sounds in unit tests (a -20 dBFS tone reads -20 LUFS; click tracks at 96/120/140 BPM; C G Am F;
A B A sections; a flat note; a speaking voice), and by hand on three Creative Commons recordings (a song, a
drum-and-bass loop that reads 135 BPM, read speech). Rough edges, stated in the tool's own words: key and chords are
triads only; sections are letters, not "verse/chorus"; syllable rate is an estimate; tone thresholds are guides.

## 2. Pictures of sound (for checking and mixing)

`audio.picture` draws a spectrogram (log frequency from 30 Hz), a waveform (clipping red) or both, or the average
spectrum, 1200 px wide, with labelled time and frequency axes. `marks` box stretches of time with a label, so the
agent can say "at box 2" and the person sees the same box. The picture goes to the model as an image (the engine's
tool-picture path, as `computer.look` uses), so any model that reads pictures can see clipping, harshness, mud, hum,
sibilance and edits. Pitch and rhythm are better read from the numbers.

## 3. Listening (what numbers miss), always beside measuring

Andrew, 2026-12-24: "Measuring and actually being able to listen to something are pretty powerful combinations".
Measuring found that the launch film's track was mono and that its intro was louder than its drop. It can't say whether
the lead is catchy or silly. A listening model can, but it makes up tempos and may not hear width at all (Gemini mixes
every recording to one channel). So `audio.listen` does both over the same stretch:

1. The stretch is measured here, and split into the parts where the sound changes, each with its own loudness, width and
   tone (`hear::moments`).
2. The listening model hears it and answers one question. It is told the parts' times, so both talk about the same
   moments, and nothing that was measured, so its opinion stays its own.
3. The agent gets `answer` and `measured` side by side, and is told which to trust for what: measuring for tempo, key,
   loudness, width and clipping; the listener's opinion, said as an opinion, for taste.

`audio.compare` sends two versions, A and B, with one question, which is how a change is judged. It is a tool of its own,
allowed by folder and unable to reach outside it, so a standing yes to listen to one file never lets a second one along.

The model is the one chosen in Settings, AI model, Hearing (preference `hearingModel`, empty = None). No sound leaves the
computer before that, and the tool says so instead of sending. At most five minutes at a time. Music goes as a stereo MP3
and speech as 16 kHz mono WAV; a service that refuses the MP3 is asked again with the WAV. The choices are below
("Other listening models"), over Chat Completions with `input_audio`. Each use may cost money
on the person's account, which the tool's description says.

### Listening on this computer

What was looked at on 2026-12-24, for a model Mobius could run itself:

| Model | Licence | Size | Made for music | Runs in |
| --- | --- | --- | --- | --- |
| MOSS-Music-8B (OpenMOSS, May 2026) | Apache-2.0 | 7 GB at 4 bits, 10.4 GB at 8 | yes | its own GGML port (MIT, in HOT-Step CPP); not llama.cpp |
| Qwen3-Omni-30B-A3B | Apache-2.0 | 20 GB at 4 bits | partly | llama.cpp |
| Gemma 4 E4B | Apache-2.0 | 5 to 9 GB | no, speech first | llama.cpp |
| Music Flamingo, Audio Flamingo Next (NVIDIA) | research only | about 8B | yes | not usable here |

MOSS-Music is the one to try first: the only open one trained on music, and at 4 bits it should fit a 12 GB graphics card.
Its makers report it ahead of Gemini 3.1 Pro on their average of eight music question sets; nobody independent has
confirmed that. People who ported it warn that its tempo and key change from one run to the next, which is one more reason
to measure beside it.

First listen, 2026-12-24 (Andrew said yes): the film track "Showroom", at 4 bits, without a graphics card, 4 to 5 minutes
a question.

- **It hears the shape of a song.** Asked for the weakest moment, it named 0:31 to 0:46: the break and build, to the
  second. With the big drop moved to the front it named 1:02 to 1:18, where that same part had gone.
- **It has taste to offer, with mistakes in it.** It called the lead catchy and found the drop, but heard singing in a
  synth lead, said the ending came straight after the drop (it comes 31 seconds later), and gave 128 BPM for 123 each
  time it named a tempo. Asked to describe the version that starts with the drop, it described a quiet intro anyway: a
  description
  can be what songs usually do.
- **It can't find faults.** Asked whether anything was wrong, it reported a dropout in every version, the untouched one
  included, at the wrong times. A 5 second silence and a run of clashing notes both went unfound. It also takes up the
  words of the question, which is why the agent is told to ask open ones.
- **Its verdicts swing.** It called the lead "quite catchy" in one version of the track. In the next, with the same lead
  and more around it, "like a malfunctioning alarm". One answer is a prompt to listen again, never a score.

So the two halves need each other: the listener for shape and a second opinion, measuring for tempo, level and
faults. (The silence showed that measuring missed it too; `loudness.gaps` now reports it.)
Andrew said to build it in (2026-12-24). How it is made:

- `scripts/listen/mobius-listen.cpp`, Mobius's own small program around HOT-Step CPP's header files for MOSS-Music (MIT)
  and GGML (MIT), built from pinned commits by the Sound workflow for Vulkan, so one program serves every card.
- `Kind::Listen` in `sound_local.rs` downloads it with the model (6.9 GB, pinned by SHA-256) into a folder of its own. It
  is no server: each question loads the model, answers, and gives the graphics card's memory back.
- Settings, AI model, Hearing offers "MOSS-Music" under "On this computer", with its set-up, on Windows. The program is
  `LISTEN_PROGRAM`, published with Andrew's yes in sound-0.4.0 (2026-12-24).
- It hears one recording at a time, so `audio.compare` has each version heard alone and gives the agent both answers.
- First tried on Windows with a graphics card on 2026-12-24 (12 GB, one 20 second song). It works, and set-up and Remove
  do too. The answer took 99 seconds, because the chat model on this computer held most of the card and all but 1.6 GB of
  the listening model ran on the processor. Since then others rest first (model-memory.md). Still to measure: an answer
  with the card free.
- When the card has too little room even so, it runs on the processor. The step then says so, and that it takes minutes.
- Nothing is sent anywhere, and the question that asks for permission says that.

## 4. Who spoke when

`audio.analyze` gives speaker turns for meetings and interviews (Speaker 1, 2... numbered by who spoke first, each turn's
times, talk time each, time spoken over each other), on this computer, through tract (as Basic Pitch runs):

- pyannote segmentation 3.0 (MIT, 6 MB, built in as `models/pyannote-segmentation`; the int8 file meetings use has an
  onnxruntime-only LSTM op tract can't run) hears up to three voices in each 10 s window, windows every 5 s;
- a voice print of each voice in each window from 3D-Speaker's CAM++ English (Apache-2.0): the same file meeting notes'
  Speaker labels download (`speakers-campplus-en.onnx`, Settings, Voice), so no new download; 4 s of Kaldi fbank each,
  the model fixed to that length (3x quicker);
- average-linkage joining of prints at cosine 0.5; turns under 0.3 s dropped, gaps under 0.5 s closed.

About 9 s for a 47 s three-person test with all of audio.analyze (2 s of it loading), turns right to within half a second; 20 minutes at a time.
Without the voice print file the tool says where to set it up. Music is left alone (singers are not speakers).

### How it is asked decides much of the answer

Two versions of one song, each asked two ways (2026-12-24). "What sounds cheap or silly?" brought opposite verdicts on the
same lead, and invented singing. "What works and what does not? Give three of each" brought the same praise for both, no
singing, and different complaints. Adding "say what works as well" after the first question did not help. So
`audio.listen` tells the agent to ask questions that leave room for both sides. The steadier answers are also more general.

### What the first try found in the measuring

The song was Music's Live band template: C G Am F, with a walking bass. Its own notes are known, so the measuring could be
held against them.

- **Chords** came out as C, Em, Gm, F. The spectrum's bins were too wide to tell low notes apart, so the bass counted for
  its neighbors. Chords are now read over a window four times as long, from the notes' own peaks, and a chord outside the
  key has to be clearly better. Right for 75% of that song, up from 50%. On three other templates: 92% as before, 37% as
  before, and 41% down from 47% (both low ones have diminished chords, which aren't among those it knows). Still a best
  guess, and the report says so. The loop leaves out chords that last only a beat or so, and now reads C G Am F.
- **Off-pitch notes** were the bass, read as if it were a singer. A line under C3, or one that sounds among others, is no
  longer judged. A low solo voice isn't either: a wrong accusation costs more than a missing one.

### Other listening models

Andrew, 2026-12-24: "maybe be able to connect models that have similar capabilities as well". Settings, AI model, Hearing
offers:

- Gemini, GPT Audio 1.5 (OpenAI switches `gpt-audio` and `gpt-audio-mini` off on 2027-01-20, so a choice of either is
  asked as 1.5) and Qwen3.8 Omni Flash, each with that service's key.
- Every model OpenRouter's list says takes sound, and what a llama.cpp server on this computer is running, when it does
  (both say so in `architecture.input_modalities`).
- Another model: any name on a service with a key, on LM Studio or Ollama, or on a server of the person's own
  (`hearingUrl`, no key). A server that refuses `input_audio` is asked again with `audio_url`, which is how SGLang serves
  MOSS-Music. That opens models we can't ship, such as Music Flamingo, to people who run them.

"Try it" plays the model three rising beeps and shows its words, since a model that can't hear may answer anyway.
Not tried with a real service yet: only against stand-in servers.

### MP3s were read wrongly

Until 2026-12-24 MP3s were read by `puremp3`, which got parts of joint stereo files wrong: 28% of the frames of one
finished song, enough to report a true peak of +0.4 dBTP for a file at -1.0. Symphonia reads them now, and matches ffmpeg
to within rounding. `puremp3` only checks the encoder in tests. Loudness, peaks and faults measured on an MP3 before then
are not to be trusted.

## Where it shows

- Music: the agent hears the open song (rendered), samples, recordings and stems.
- Video: clips' sound (loudness to match clips, beats to cut on, pauses to cut at).
- Notes and Files: voice recordings and any sound file.
- Turns from Music, Video and Notes are offered the `audio` tools even on small-window models.

## Licences

Mobius stays MIT. Symphonia and symphonia-opus are MPL-2.0, used unchanged (as Eigen is for stems); noted in
THIRD_PARTY_NOTICES.md. The diarization models are MIT and Apache-2.0. Listening models are services the person signs
in to; nothing of theirs is built in. The one on this computer is MOSS-Music (Apache-2.0), downloaded when set up, run by
HOT-Step CPP's port (MIT) with GGML and yyjson (MIT).
