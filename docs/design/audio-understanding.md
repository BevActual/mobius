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
| Rhythm | BPM, confidence, alternative (half/double), beats, beats per bar, downbeat, drift | onset strength, autocorrelation weighted to 120 BPM, beats by dynamic programming (Ellis 2007) |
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

## 3. Listening models (optional, for "how does it feel")

Some models take sound directly and hear tone, emotion, instruments and style. `audio.listen` sends a
stretch of a recording to the listening model the person chooses in Settings, Models, Hearing (preference
`hearingModel`, empty = None), and asks it a
question. Off until they choose one: no sound leaves the computer before that, and the tool says so instead of
sending. It is sent as 16 kHz mono WAV (small, and every service takes it), at most five minutes at a time, to:

- Google Gemini direct (`gemini-flash-latest`, `gemini-pro-latest`) through its OpenAI-compatible endpoint.

- OpenRouter with an audio-capable model (Gemini 2.5 Flash/Pro), Chat Completions with `input_audio` (`wav`).
- OpenAI `gpt-audio` models, Chat Completions with `input_audio`, text answer only.

Each use may cost money on the person's account, which the tool's description says, like `images.generate`.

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

## Where it shows

- Music: the agent hears the open song (rendered), samples, recordings and stems.
- Video: clips' sound (loudness to match clips, beats to cut on, pauses to cut at).
- Notes and Files: voice recordings and any sound file.
- Turns from Music, Video and Notes are offered the `audio` tools even on small-window models.

## Licences

Mobius stays MIT. Symphonia and symphonia-opus are MPL-2.0, used unchanged (as Eigen is for stems); noted in
THIRD_PARTY_NOTICES.md. The diarization models are MIT and Apache-2.0. Listening models are services the person signs
in to; nothing of theirs is built in.
