# Recorder

The screen, the camera, the voice and screenshots, finished and sent on from one place. Approved as its own app on
23 December 2026. What it does today is in the [app page](../apps/create.md#recorder); this page says how it is built and
why.

## Why an app

Recording had no home: Video cuts films, but a voice memo or a screenshot is not a film, and most screen recordings never
need a timeline. Recorder keeps them all in one library and finishes them with switches. Whoever wants more opens the
film in Video, where the same choices are shots, zooms and captions to change by hand.

## How it is made

- **Capture** (`recorder-capture.ts`) is the window's own recorder: Chromium's desktop capture by a screen or window id
  from the shell, `getUserMedia` for the camera and microphone, `MediaRecorder` for the files. The screen, the camera and
  the voice are separate tracks. Each is written to disk every two seconds, so a crash loses about that much, and an
  unfinished recording is made whole the next time it is listed.
- **WebM made whole** (`mobius-workspace/webm.rs`): the window's recorder leaves out how long a film is and where its
  pictures are. Both are written in when it stops, so players can move about in it.
- **The film** (`recorder-film.ts`) is Video's cut format, worked out from `about.json` and the switches each time. Nothing
  is drawn into the recording. Video's own drawing makes the picture on the page and the file, so they are the same.
- **Marks** (`markup.ts`) are kept as data in `about.json` and drawn over the picture. The picture as taken is kept beside
  the marked-up one, and the app page says so, since hiding something does not take it out of the original.

## Rules it keeps

1. The shell lets the window see a screen once, within seconds of the person pressing Record or Screenshot
   (`recorder.rs`, `allow`). At any other time it is refused.
2. Where the mouse is pressed is noted by a listener of its own (`recorder_watch.rs`), only while a screen is recorded. It
   ignores presses made by programs, ends with the recording, and there is none for keys.
3. A recording always shows: the bar over other programs, with Stop on it, or Recorder's own page.
4. No agent tool starts a recording. Mobius may read and change what was recorded, as Settings, Access allows.

## Next

Scrolling a long page into one screenshot, a picture pinned on top of other programs, two pictures compared, and a
magnifier. Copying words and QR codes straight from the screen belongs in the launcher, and measuring in Design.
