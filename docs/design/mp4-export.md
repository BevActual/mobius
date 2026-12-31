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
- `frame(id, atUs, jpeg)` (the picture as a JPEG of the film's size) and `sound(id, atUs, pcm)` send bytes through the `mp4_part` command, without JSON or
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

- **Which recorder.** Where the window can encode H.264 on the graphics card (WebCodecs with `prefer-hardware`,
  `h264Here` in `apps/desktop/src/common/media/system-mp4.ts`), the film goes to the
  system's MP4 writer as encoded frames (`video: 'h264'`, below). This comes first in every app, even where the
  window's own MediaRecorder makes MP4 (Video since 2026-12-24). Otherwise the window's MediaRecorder
  comes first wherever it makes H.264 MP4. Pictures sent to the system are kept for a window that can do
  neither, or whose MP4 recorder failed before (as on Andrew's RTX 4080 in Video). They go as JPEGs at 0.95 since
  2026-12-24, up to four on their way while the next is drawn. Before that they went as raw RGBA, 8.3 MB a 1080p
  frame: about 390 ms each on Andrew's PC, 334 ms of it in `mp4_part`, and 680 ms on a test machine with no
  graphics card, where a 15 s film would have taken five minutes.
  The JPEGs are made in a worker (`film-jpeg.worker.ts`): the window's own `toBlob` waits until the window is idle, so
  on a busy computer a film stood still for up to a second. Eight films of 1.2 s made four at a time on a test machine
  with no graphics card got 2 to 6 pictures each before, and 15 to 30 since.
- **Video** plays the cut through in real time, as before, because its clips and sound have to play. Where the
  system's writer is used, the recorder is `Mp4Recorder`, which works like the window's MediaRecorder. It reads the
  canvas 30 times a second, encodes it in the window (or sends it as a JPEG), and taps the mixed sound at 48 kHz stereo.
  Time spent paused between shots is left out. A picture is skipped while the encoder is behind; the sound never is.
  The film plays only once the encoder has encoded a picture that is thrown away (`Mp4Recorder.ready`,
  `recorderReady`), so what it needs to begin is not taken from the film.
- **Every finished film is checked.** `mp4Pictures` reads from the file itself how many pictures it holds and how long
  they play. A film more than half a second (or 2%) shorter than it was meant to be is not saved: it counts as the
  recorder having failed, and is made again the next way. One of the right length with less than 80% of its
  pictures is saved, and Video says how many it has. An MP4 from
  the window's own recorder is checked for its length too, and so is a WebM (`webmSeconds`). There is no way left
  after WebM, so a short one is made once more, its first picture held until the recorder has begun; if that is short
  too, no film is saved and the person is told. The window's MP4 recorder took 3.4 s to begin on Andrew's
  PC and lost what was shown meanwhile: up to 0.1.46 a 6 s film came out 2.6 s long, without its first half.
- **A film with no sound of its own** still has silence in it (`renderCut`). The window's recorder writes nothing until
  sound arrives, and a sound track with nothing connected to it never brings any: a film of title cards alone came
  out empty.
- **Motion and Scene** need no real time: `encodeFrames` draws each frame at its exact time and encodes it as fast as
  the encoder takes it, with at most 6 frames in hand. Scene copies its WebGL picture to a 2D canvas right after each
  frame is drawn. In the cloud (the test browser's software encoder standing in for a card), 31 frames of 1080p
  took about 0.35 s.
- **Licences.** Only the graphics card's encoder is used, which Chromium reaches through Media Foundation (or
  Direct3D 12 video), the system's and the driver's own, licensed with them. `prefer-hardware` does not fall back to
  software, so a window with no card never encodes H.264 itself. A software H.264 encoder inside the window would be
  one Mobius ships. Chromium's `proprietary_codecs` builds normally compile OpenH264 in from source (for WebCodecs
  and WebRTC), and Cisco's patent licence does not cover that; it covers only Cisco's own downloaded binary. So
  Mobius's own CEF build should check its gn args and set `media_use_openh264=false` and `rtc_use_h264=false`
  (Builder). WebView2's codecs come with Microsoft's runtime,
  as its MediaRecorder's did before.
- **Encoder settings** (`h264Config`): High profile, at the lowest level that holds the size and rate (`avcCodec`:
  4.0 for 1080p30, 4.2 for 1080p60, 5.1 for 4K30). The bitrate is 0.15 bits a pixel a frame, from 2 to 40 Mbit/s
  (9.3 at 1080p30). There is a key frame every two seconds, and `latencyMode: 'quality'`.
- **Falling back.** Off Windows, the window's own recorder is used as before (WebM, or MP4 where the window makes
  it). If the system's writer refuses or stops on Windows, the film is made again by the window's recorder, and it
  isn't tried again until Mobius restarts.

## What the PC trial found (2026-12-16)

- **Playing MP4 in web tabs** needs our own CEF build (`scripts/build-cef.ps1`) *and* the GPU. With `disable-gpu` or
  `disable-gpu-compositing`, Chromium turns GPU video decoding off and H.264 can't play at all. `MOBIUS_CEF_GPU=1` now
  drops both switches. With it, YouTube 720p60 played with picture and sound (H.264 through D3D11, AAC through
  Windows). A plain MP4 file still lost its sound, because Chromium drops an AAC track that FFmpeg can't describe; the
  fourth patch (`aac-without-ffmpeg-decoder.patch`) brings it back. GPU drawing then ran 31 minutes without a crash on the
  PC's RTX 4080. Our build turns it on by default (`GPU_BY_DEFAULT` in `crates/mobius-shell/src/gpu_watch.rs`, off
  until the build ships), watched: four GPU process starts within two minutes write `gpu-off` in the profile, and
  later starts draw in software.
- **Exporting films through `mp4_part` is slow at 1080p.** Sending each 8.3 MB RGBA frame through the bridge takes
  about 330 ms, while Windows' encoder is nearly idle. MediaRecorder's MP4 (the path the apps had before) stays the
  default for Motion and Scene. The fix is to encode in the window with WebCodecs and send only the compressed
  frames, which Media Foundation then muxes, with the sound, without encoding them again.

## Encoded frames from the window (`video: 'h264'`)

At 1080p, sending raw RGBA through the bridge costs about 330 ms a frame. So the window can encode the picture
itself with WebCodecs and send only the result:

```ts
const film = await mobius.mp4.open({ width, height, fps, sampleRate, channels, video: 'h264' });
const encoder = new VideoEncoder({
  output: (chunk) => { const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); mobius.mp4.coded(film.id, chunk.timestamp, chunk.type === 'key', b); },
  error: fail,
});
encoder.configure({ codec: 'avc1.640028', width, height, framerate: fps, avc: { format: 'annexb' }, hardwareAcceleration: 'prefer-hardware' });
```

- The first chunk must be a key frame. Its SPS and PPS go into the file's H.264 settings
  (`MF_MT_MPEG_SEQUENCE_HEADER`), and the sink writer then only puts the frames in the file (input type = output
  type), with key frames marked. Sound is still sent as PCM and encoded to AAC.
- Sound that comes before the first frame waits until then.
- Chunks must come in time order, as WebCodecs gives them when B-frames are off. B-frames are off by default in
  Chromium's WebCodecs H.264.
