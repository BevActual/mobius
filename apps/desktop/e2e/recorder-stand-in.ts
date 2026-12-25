import type { Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/**
 * A screen, a camera and a microphone for Recorder's tests, where there are none: the shell's half of Recorder answers
 * from here, and the window's own capture gives a drawn screen, a drawn face and a voice that comes and goes.
 */
export async function standInForScreen(page: Page, userData: string): Promise<void> {
  // The shell answers the media address (Windows); in a plain browser the files are read from here.
  await page.exposeFunction('recorderFile', (name: string, file: string) => { try { return fs.readFileSync(path.join(userData, 'workspace', 'recordings', name, file)).toString('base64'); } catch { return null; } });
  await page.evaluate(() => {
    const seen = { allowed: 0, refused: 0, bar: null as unknown, calls: [] as string[], scroll: 0 };
    (window as unknown as { recorderSeen: typeof seen }).recorderSeen = seen;
    const plain = window.fetch.bind(window);
    if (window.mobius.platform !== 'win32') window.fetch = async (what, init) => {
      const [, name, file] = /\/%40recorder\/(.+)%0A(.+)$/.exec(String(what)) ?? [];
      if (!name || !file) return plain(what, init);
      const got = await (window as unknown as { recorderFile: (name: string, file: string) => Promise<string | null> }).recorderFile(decodeURIComponent(name), decodeURIComponent(file));
      return got === null ? new Response(null, { status: 404 }) : new Response(Uint8Array.from(atob(got), (c) => c.charCodeAt(0)), { headers: { 'content-type': 'video/webm' } });
    };
    const drawScreen = (g: CanvasRenderingContext2D, t: number) => {
      g.fillStyle = '#e9ecf2'; g.fillRect(0, 0, 1280, 720);
      g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(90, 50, 1100, 620, 14); g.fill();
      g.fillStyle = '#f3f4f7'; g.beginPath(); g.roundRect(90, 50, 240, 620, 14); g.fill();
      g.fillStyle = '#2f3440'; g.font = '700 34px system-ui'; g.fillText('Spring orders', 370, 124);
      g.font = '500 19px system-ui';
      ['Lamp, oak', 'Lamp, walnut', 'Shade, linen', 'Cable, 3 m', 'Bulb, warm'].forEach((name, i) => {
        g.fillStyle = i % 2 ? '#ffffff' : '#f6f7fa'; g.fillRect(370, 170 + i * 58, 780, 58);
        g.fillStyle = '#2f3440'; g.fillText(name, 392, 206 + i * 58); g.fillText(String(12 + i * 7), 1080, 206 + i * 58);
      });
      g.fillStyle = '#3f7ae0'; g.beginPath(); g.roundRect(1010, 580, 140, 46, 23); g.fill();
      g.fillStyle = '#fff'; g.font = '600 18px system-ui'; g.fillText('Send order', 1034, 609);
      // The mouse goes to the button.
      const go = Math.min(1, t / 2), mx = 700 + go * 385, my = 540 + go * 70;
      g.fillStyle = '#111'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(mx, my); g.lineTo(mx, my + 25); g.lineTo(mx + 6, my + 19); g.lineTo(mx + 17, my + 18); g.closePath(); g.fill(); g.stroke();
    };
    // A long page in a program's window: what the person scrolls (`seen.scroll`), between its own bar and a list beside it.
    const drawPage = (g: CanvasRenderingContext2D) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, 1100, 620);
      g.save(); g.beginPath(); g.rect(230, 56, 870, 564); g.clip();
      for (let i = 0; i < 60; i++) {
        const y = 56 + i * 46 - seen.scroll;
        g.fillStyle = `hsl(${(i * 47) % 360} 60% 55%)`; g.beginPath(); g.roundRect(262, y + 10, 26, 26, 6); g.fill();
        g.fillStyle = '#2f3440'; g.font = '500 18px system-ui'; g.fillText(`Order ${1000 + i * 37}, ${['lamp', 'shade', 'cable', 'bulb'][i % 4]} number ${i + 1}`, 306, y + 30);
        g.fillText(String((i * 7919) % 900), 980, y + 30);
      }
      g.fillStyle = '#b9bcc6'; g.beginPath(); g.roundRect(1088, 60 + (seen.scroll / 2760) * 560, 8, 110, 4); g.fill();
      g.restore();
      g.fillStyle = '#2f3440'; g.fillRect(0, 0, 1100, 56); g.fillStyle = '#fff'; g.font = '700 20px system-ui'; g.fillText('Orders', 24, 35);
      g.fillStyle = '#f0f1f5'; g.fillRect(0, 56, 230, 564); g.fillStyle = '#2f3440'; g.font = '500 17px system-ui'; ['Open', 'Packed', 'Sent', 'Returned'].forEach((name, i) => g.fillText(name, 24, 96 + i * 38));
    };
    const drawFace = (g: CanvasRenderingContext2D, t: number) => {
      g.fillStyle = '#7d9bb0'; g.fillRect(0, 0, 640, 360);
      g.fillStyle = '#2d4a5e'; g.beginPath(); g.ellipse(320, 400, 150, 130, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#e3b492'; g.beginPath(); g.ellipse(320, 185, 72, 90, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#3a2a20'; g.beginPath(); g.ellipse(320, 118, 78, 44, 0, Math.PI, 0); g.fill();
      g.beginPath(); g.arc(294, 180, 6, 0, 7); g.arc(346, 180, 6, 0, 7); g.fill();
      g.fillStyle = '#a34f45'; g.beginPath(); g.ellipse(320, 230, 20, 4 + 6 * Math.abs(Math.sin(t * 9)), 0, 0, 7); g.fill();
    };
    const film = (w: number, h: number, draw: (g: CanvasRenderingContext2D, t: number) => void) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d')!, from = performance.now();
      draw(g, 0);
      const stream = c.captureStream(30), track = stream.getVideoTracks()[0]!;
      const timer = window.setInterval(() => { if (track.readyState === 'ended') window.clearInterval(timer); else draw(g, (performance.now() - from) / 1000); }, 33);
      return track;
    };
    const voice = () => {
      const audio = new AudioContext(), out = audio.createMediaStreamDestination(), tone = audio.createOscillator(), loud = audio.createGain();
      tone.type = 'sawtooth'; tone.frequency.value = 160; loud.gain.value = 0;
      // Speaks for a second and a half, is quiet for two, and so on.
      for (let i = 0; i < 12; i++) { loud.gain.setValueAtTime(0.4, audio.currentTime + i * 3.5); loud.gain.setValueAtTime(0, audio.currentTime + i * 3.5 + 1.5); }
      tone.connect(loud).connect(out); tone.start(); void audio.resume();
      return out.stream.getAudioTracks()[0]!;
    };
    interface Wanted { mandatory?: { chromeMediaSource?: string; chromeMediaSourceId?: string } }
    navigator.mediaDevices.getUserMedia = async (ask) => {
      const video = ask?.video as Wanted | boolean | undefined, audio = ask?.audio as Wanted | boolean | undefined;
      const tracks: MediaStreamTrack[] = [];
      if (typeof video === 'object' && video.mandatory) {
        if (!seen.allowed) { seen.refused++; throw new DOMException('no', 'NotAllowedError'); }
        seen.allowed--;
        tracks.push(video.mandatory.chromeMediaSourceId === 'window:42:0' ? film(1100, 620, drawPage) : film(1280, 720, drawScreen));
      } else if (video) tracks.push(film(640, 360, drawFace));
      if (audio) tracks.push(voice());
      return new MediaStream(tracks);
    };
    const picture = (() => { const c = document.createElement('canvas'); c.width = 1280; c.height = 720; drawScreen(c.getContext('2d')!, 0); return c.toDataURL('image/jpeg', 0.7); })();
    let begun = 0;
    const none = () => Promise.resolve();
    Object.assign(window.mobius.recording!, {
      sources: () => Promise.resolve({ ok: true, screens: [{ id: 'screen:0:0', name: 'Screen 1', main: true, width: 1280, height: 720, picture }, { id: 'screen:1:0', name: 'Screen 2', width: 1920, height: 1080, picture }], windows: [{ id: 'window:42:0', name: 'Spring orders', app: 'Sheets', width: 1100, height: 620, picture }] }),
      allow: () => { seen.allowed = 1; return none(); },
      aside: () => { seen.calls.push('aside'); return none(); },
      pin: (name: string) => { seen.calls.push(`pin ${name}`); return Promise.resolve({ ok: true }); },
      begin: (source: string, _aside: boolean, presses = true) => { seen.calls.push(`begin ${source}${presses ? '' : ' without presses'}`); begun = Date.now(); return none(); },
      push: (view: unknown) => { seen.bar = view; return none(); },
      end: () => { if (!begun) return Promise.resolve([]); begun = 0; seen.calls.push('end'); return Promise.resolve([{ at: 1200, x: 0.84, y: 0.84 }]); },
      forward: () => { seen.calls.push('forward'); return none(); },
    });
  });
}
