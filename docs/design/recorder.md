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
  The clock starts with the first picture. Stop pauses first and waits until no more comes out, because the window's
  recorder throws away pictures it has not encoded yet, which is a second or more of a big screen on a busy computer.
- **WebM made whole** (`mobius-workspace/webm.rs`): the window's recorder leaves out how long a film is and where its
  pictures are. Both are written in when it stops, so players can move about in it.
- **The film** (`recorder-film.ts`) is Video's cut format, worked out from `about.json` and the switches each time. Nothing
  is drawn into the recording. Video's own drawing makes the picture on the page and the file, so they are the same.
- **A long page** (`recorder-long.ts`, joined by `long-page.ts`) is the window's own picture, watched while the person
  scrolls. Nothing scrolls for them. Each new view is matched to the last by the edges in its rows. Every distance is
  tried, and one is taken only if most edges agree and no other distance comes close; otherwise the view is left out and
  the person is asked to scroll back, since a wrong join is worse than none. Rows that never move (bars) are kept once, a
  list at the side stays beside the first screen, and the scroll bar is painted out. A picture ends at 16,000 rows or 50
  million points.
- **A pinned picture** (`recorder_pin.rs`, `RecorderPin.tsx`) is a window of its own, `recorder-pin-<n>`, with its own
  capability file. It may ask the shell for its own picture, its size and its closing, and nothing else. At most five.
- **Comparing** (`compare-shots.ts`) looks at both pictures in squares of eight points and puts near changes together, so
  a changed word is one outline. Only pictures of one size can be compared this way; others are shown side by side.
- **Marks** (`markup.ts`) are kept as data in `about.json` and drawn over the picture. The picture as taken is kept beside
  the marked-up one, and the app page says so, since hiding something does not take it out of the original.

## The page to record from

With the Desk on, Recorder opens on what will be recorded (`RecorderHome.tsx`): its picture, one row under it, and the
newest recordings at the foot. The row says what is recorded, then the camera, the voice and the computer's sound, and
Record is the one filled button. What is chosen seldom (waiting three seconds, which camera, which microphone, the same
part again) is under the name. The whole library by day is one step further, and the step back at the top left leads from
a recording to the list, or to this page. With the Desk off there is the side bar and a dialog instead; both choose with
the same code (`recorder-choose.tsx`).

- **Nothing opens by itself.** The camera in its circle and the level beside Voice open when they are pressed, on this
  visit, even when they were on last time. They close when Recorder is left, out of sight, or Mobius's window is put away.
  Which cameras and microphones there are is looked up only while choosing or using one, since asking starts the window's
  video and sound services.
- **The picture is a still.** It is the small one from the list of screens and windows until one is chosen or the picture
  is pressed; then the window takes one close look, by the same single leave as a screenshot. It is held in memory only.
- **While it records** the page shows the screen, the camera or the voice as they are recorded, with how loud it is, and
  Stop, Pause, Start again and Discard. Start again puts the one being made in the Trash, where it can be got back from.

## Rules it keeps

1. The shell lets the window see a screen once, within seconds of the person pressing Record or Screenshot
   (`recorder.rs`, `allow`). At any other time it is refused. For a long page the same one leave is held until Done, Esc
   in Mobius's window, the window closing, the largest size, or a minute without scrolling. The bar with Done shows all
   the while, and the mouse is not listened to.
2. Where the mouse is pressed is noted by a listener of its own (`recorder_watch.rs`), only while a screen is recorded. It
   ignores presses made by programs, ends with the recording, and there is none for keys.
3. A recording always shows: the bar over other programs, with Stop on it, or Recorder's own page.
4. No agent tool starts a recording. Mobius may read and change what was recorded, as Settings, Access allows.

## Next

Copying words and QR codes straight from the screen belongs in the launcher, and measuring in Design.
