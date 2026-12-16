# MP4 through the system's own codecs

Andrew's decision (2026-12-16): Mobius makes and plays MP4 (H.264 picture, AAC sound) with the codecs the operating
system already has, and ships none of its own. Windows is licensed for H.264 and AAC; a codec inside Mobius would need
paid licences (AAC has no free tier). Mac will use VideoToolbox and AudioToolbox, and Linux the system's codecs or
"Open in your usual browser". Those come later.

## Making films (export)

`crates/mobius-shell/src/mp4_writer.rs` writes MP4 files with Media Foundation's sink writer, which uses the GPU's
encoder when there is one.

- The window draws each frame and mixes the sound itself, as it does for WebM today.
- `mobius.mp4.open(shape)` starts a film in a temporary file of the shell's own. The window never names a path.
- `frame(id, atUs, rgba)` and `sound(id, atUs, pcm)` send raw bytes through the `mp4_part` command, without JSON or
  base64. Each call waits while the encoder is 8 parts behind, so memory stays bounded.
- `finish(id)` closes the file, returns the bytes and removes the temporary file. The app then saves the film where
  its exports go (for Video, `video.saveExport`).
- `cancel(id)` stops the film and removes what was written.

The shape is an even size from 16 to 4096, 1 to 120 frames a second, and sound at 44100 or 48000 Hz in mono or stereo.
At most 4 films can be made at once. Outside Windows, `open` says the system's encoders are only on Windows for now.

Video, Motion and Scene switch their MP4 export to this. WebM through MediaRecorder stays as it is.

## Playing films (CEF)

CEF's ready-made builds cannot play H.264 or AAC. `scripts/build-cef.ps1` builds Mobius's own CEF with
`proprietary_codecs=true` and `ffmpeg_branding=Chromium`, so Chromium decodes MP4 through Media Foundation rather than
with Chrome's FFmpeg (CEF issue 3559). Launch runs the build on Andrew's PC: about 6 to 10 hours and about 200 GB, which
is deleted afterwards. The all-CEF switch waits on that build playing MP4 in Video and in Browser tabs.

## In the apps

- **Video** plays the cut through in real time, as before, because its clips and sound have to play. On Windows the
  recorder is `Mp4Recorder` (`apps/desktop/src/system-mp4.ts`), which works like the window's MediaRecorder. It reads
  the canvas 30 times a second and taps the mixed sound at 48 kHz stereo. Time spent paused between shots is left
  out. A picture is skipped while the encoder is behind; the sound never is.
- **Motion and Scene** need no real time: `encodeFrames` draws each frame at its exact time and hands it over as fast
  as the encoder takes it. Scene reads its WebGL picture through a 2D canvas right after each frame is drawn.
- **Falling back.** Off Windows, the window's own recorder is used as before (WebM, or MP4 where the window makes
  it). If the system's encoders refuse or stop on Windows, the film is made again by the window's recorder, and they
  aren't tried again until Mobius restarts.

## What the PC trial found (2026-12-16)

- **Playing MP4 in web tabs** needs our own CEF build (`scripts/build-cef.ps1`) *and* the GPU. With `disable-gpu` or
  `disable-gpu-compositing`, Chromium turns GPU video decoding off and H.264 can't play at all. `MOBIUS_CEF_GPU=1` now
  drops both switches. With it, YouTube 720p60 played with picture and sound (H.264 through D3D11, AAC through
  Windows). A plain MP4 file still lost its sound, because Chromium drops an AAC track that FFmpeg can't describe; a
  fourth patch for that is being tried. Until GPU drawing is shown to be stable on the PC (it was turned off for a GPU
  process crash), our CEF build doesn't ship: it would offer MP4 and then fail to play it.
- **Exporting films through `mp4_part` is slow at 1080p.** Sending each 8.3 MB RGBA frame through the bridge takes
  about 330 ms, while Windows' encoder is nearly idle. MediaRecorder's MP4 (the path the apps had before) stays the
  default for Motion and Scene. The fix is to encode in the window with WebCodecs and send only the compressed
  frames, which Media Foundation then muxes, with the sound, without encoding them again.
