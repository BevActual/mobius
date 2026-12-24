import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';

/** Looks for a code through the camera. `onText` says whether what was read was one, else it goes on looking. */
export function Scan({ onText, onClose }: { onText: (text: string) => boolean; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const read = useRef(onText);
  read.current = onText;
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    let live = true, stream: MediaStream | undefined;
    void (async () => {
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }); } catch { if (live) setProblem(true); return; }
      const el = video.current;
      if (!live || !el) { for (const t of stream.getTracks()) t.stop(); return; }
      el.srcObject = stream;
      await el.play().catch(() => undefined);
      const { default: find } = await import('jsqr');
      const canvas = document.createElement('canvas'), draw = canvas.getContext('2d', { willReadFrequently: true })!;
      while (live) {
        if (el.videoWidth) {
          const by = Math.min(1, 800 / Math.max(el.videoWidth, el.videoHeight));
          canvas.width = Math.round(el.videoWidth * by); canvas.height = Math.round(el.videoHeight * by);
          draw.drawImage(el, 0, 0, canvas.width, canvas.height);
          const found = find(draw.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
          if (found && read.current(found.data)) return;
        }
        await new Promise((r) => setTimeout(r, 160));
      }
    })();
    return () => { live = false; for (const t of stream?.getTracks() ?? []) t.stop(); };
  }, []);
  return (
    <main className="screen scan">
      <video ref={video} playsInline muted aria-label="The camera" />
      <button type="button" className="round" aria-label="Close" onClick={onClose}><Icon name="close" size={24} /></button>
      <p role="status">{problem ? 'Mobius can’t use the camera. Allow it for this page, or copy the link on your computer and paste it here.' : 'Point the camera at the code on your computer.'}</p>
    </main>
  );
}
