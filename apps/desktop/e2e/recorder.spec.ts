import { execFileSync, spawn } from 'node:child_process';
import { test } from '@playwright/test';
import { launch, startFixture, type Fixture, type Launched } from './harness';

// What Mobius's own window can record on Windows (Recorder): each source is asked for, recorded for two seconds, and
// what came out is printed.
test.skip(process.env.MOBIUS_SHELL !== 'tauri' || process.platform !== 'win32', 'Chromium draws the window on Windows');

let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeEach(async () => { fixture = await startFixture(); });
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
});

const ps = (script: string) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim();

test('what the window can record', async () => {
  test.setTimeout(180_000);
  mobius = await launch(fixture.origin + '/', { openMobius: true });
  const other = spawn('notepad.exe', [], { stdio: 'ignore' });
  let handles = '';
  try {
    await new Promise((r) => setTimeout(r, 4000));
    handles = ps("Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { \"$($_.ProcessName)|$($_.MainWindowHandle)|$($_.MainWindowTitle)\" }");
    console.log('WINDOWS', handles);
    const windows = handles.split(/\r?\n/).map((l) => l.split('|')).filter((p) => p.length >= 2).slice(0, 4).map((p) => ({ name: p[0]!, id: `window:${p[1]}:0` }));
    const asks: { name: string; id: string | null; audio: boolean }[] = [
      { name: 'getDisplayMedia', id: null, audio: true },
      { name: 'getDisplayMedia, no sound', id: null, audio: false },
      ...['screen:-1:0', 'screen:0:0', 'screen:1:0'].map((id) => ({ name: id, id, audio: false })),
      { name: 'screen:0:0 with sound', id: 'screen:0:0', audio: true },
      ...windows.map((w) => ({ name: `${w.name} ${w.id}`, id: w.id, audio: false })),
    ];
    const says = await mobius.shell.evaluate(() => ({
      agent: navigator.userAgent,
      processor: 'MediaStreamTrackProcessor' in window, generator: 'MediaStreamTrackGenerator' in window,
      kinds: ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=av1,opus', 'audio/webm;codecs=opus'].map((k) => [k, MediaRecorder.isTypeSupported(k)]),
      screen: [screen.width, screen.height, devicePixelRatio],
    }));
    console.log('SAYS', JSON.stringify(says));
    for (const ask of asks) {
      const got = await mobius.shell.evaluate(async (ask) => {
        const late = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('no answer')), ms))]);
        let stream: MediaStream;
        try {
          const source = { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: ask.id, maxFrameRate: 30 } };
          stream = await late(ask.id === null
            ? navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: ask.audio })
            : navigator.mediaDevices.getUserMedia({ video: source, audio: ask.audio ? { mandatory: { chromeMediaSource: 'desktop' } } : false } as unknown as MediaStreamConstraints), 10_000);
        } catch (e) { return { refused: String(e) }; }
        const tracks = stream.getTracks().map((t) => ({ kind: t.kind, label: t.label, settings: t.getSettings(), muted: t.muted }));
        const out: Record<string, unknown> = { tracks };
        try {
          const video = document.createElement('video');
          video.muted = true;
          video.srcObject = stream;
          await late(video.play(), 5000);
          const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' });
          const parts: Blob[] = [];
          recorder.ondataavailable = (e) => parts.push(e.data);
          recorder.start(500);
          await new Promise((r) => setTimeout(r, 2500));
          const canvas = document.createElement('canvas');
          canvas.width = 64; canvas.height = 36;
          const g = canvas.getContext('2d')!;
          g.drawImage(video, 0, 0, 64, 36);
          const px = g.getImageData(0, 0, 64, 36).data;
          let lit = 0;
          for (let i = 0; i < px.length; i += 4) if (px[i]! + px[i + 1]! + px[i + 2]! > 30) lit++;
          const q = video.getVideoPlaybackQuality();
          await new Promise<void>((r) => { recorder.onstop = () => r(); recorder.stop(); });
          Object.assign(out, { size: [video.videoWidth, video.videoHeight], lit: `${lit} of ${64 * 36}`, frames: q.totalVideoFrames, bytes: parts.reduce((n, p) => n + p.size, 0) });
        } catch (e) { out.failed = String(e); }
        stream.getTracks().forEach((t) => t.stop());
        return out;
      }, ask).catch((e: unknown) => ({ gone: String(e) }));
      console.log('ASK', ask.name, JSON.stringify(got));
    }
  } finally {
    other.kill();
  }
});
