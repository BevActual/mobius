/**
 * How one shot gives way to the next, over the seconds of the shot's `dissolve`. The new shot is already drawn on the
 * canvas; this lays what is left of the shot before over it. The viewer and the exported film both draw it here.
 */
export type Between = 'wipe' | 'push' | 'zoom' | 'iris' | 'blur' | 'light' | 'white' | 'black';
export const BETWEENS: readonly { id: Between | ''; name: string }[] = [
  { id: '', name: 'Dissolve' }, { id: 'wipe', name: 'Wipe' }, { id: 'push', name: 'Push' }, { id: 'zoom', name: 'Zoom through' }, { id: 'iris', name: 'Iris' },
  { id: 'blur', name: 'Blur' }, { id: 'light', name: 'Light leak' }, { id: 'white', name: 'White flash' }, { id: 'black', name: 'Dip to black' },
];
export const BETWEEN_IDS: readonly string[] = BETWEENS.map((b) => b.id).filter(Boolean);

const ease = (p: number) => p * p * (3 - 2 * p);

/**
 * `left` is how much of the shot before is left: 1 as the new shot starts, 0 when it is over. `before` is a frame of the
 * shot before, the size of the canvas.
 */
export function drawBetween(g: CanvasRenderingContext2D, kind: Between | undefined, left: number, was: CanvasImageSource, w: number, h: number): void {
  if (left <= 0) return;
  const p = Math.min(1, 1 - left), e = ease(p), before = () => g.drawImage(was, 0, 0, w, h);
  g.save();
  switch (kind) {
    case 'wipe': {
      // A soft edge crossing from left to right: the shot before in thinner and thinner strips.
      const soft = w * 0.12, edge = -soft + (w + soft) * e, strips = 24;
      const a = g.globalAlpha;
      g.beginPath(); g.rect(edge + soft, 0, w, h);
      g.save(); g.clip(); before(); g.restore();
      for (let i = 0; i < strips; i++) {
        const x = Math.floor(edge + (soft * i) / strips), next = Math.floor(edge + (soft * (i + 1)) / strips);
        if (next <= 0 || x >= w || next <= x) continue;
        g.save(); g.beginPath(); g.rect(x, 0, next - x, h); g.clip(); g.globalAlpha = a * ((i + 0.5) / strips); before(); g.restore();
      }
      break;
    }
    case 'push': {
      const x = Math.round(w * e);
      g.drawImage(g.canvas, 0, 0, w, h, w - x, 0, w, h);
      g.beginPath(); g.rect(0, 0, w - x, h); g.clip();
      g.translate(-x, 0);
      before();
      break;
    }
    case 'zoom': {
      // Into the shot before until the new one is there, still settling.
      const s = 1 + 0.35 * (1 - e);
      g.save(); g.translate(w / 2, h / 2); g.scale(s, s); g.drawImage(g.canvas, -w / 2, -h / 2, w, h); g.restore();
      const z = 1 + 2.2 * p * p;
      g.globalAlpha *= 1 - ease(Math.min(1, p * 1.35));
      g.translate(w / 2, h / 2); g.scale(z, z); g.translate(-w / 2, -h / 2);
      before();
      break;
    }
    case 'iris': {
      g.beginPath(); g.rect(0, 0, w, h); g.arc(w / 2, h / 2, (Math.hypot(w, h) / 2) * e, 0, Math.PI * 2, true); g.clip('evenodd');
      before();
      break;
    }
    case 'blur': {
      g.globalAlpha *= 1 - e;
      before();
      g.globalAlpha = 1;
      const r = Math.sin(Math.PI * p) * h * 0.03;
      if (r > 0.5) { g.filter = `blur(${r.toFixed(1)}px)`; g.drawImage(g.canvas, 0, 0, w, h); }
      break;
    }
    case 'light': {
      g.globalAlpha *= 1 - ease(Math.min(1, Math.max(0, (p - 0.25) / 0.5)));
      before();
      // Warm light spilling in from one side and across, as when a film camera's back is opened.
      const a = Math.sin(Math.PI * p);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'screen';
      for (const [x, y, r, c, k] of [[-0.1 + 1.1 * p, 0.35, 0.75, '255, 120, 40', 1], [0.15 + 0.9 * p, 0.8, 0.5, '255, 60, 80', 0.8], [-0.25 + 1.3 * p, 0.5, 0.42, '255, 225, 160', 1]] as const) {
        const f = g.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * w);
        f.addColorStop(0, `rgba(${c}, ${(a * k).toFixed(3)})`);
        f.addColorStop(0.5, `rgba(${c}, ${(a * k * 0.45).toFixed(3)})`);
        f.addColorStop(1, `rgba(${c}, 0)`);
        g.fillStyle = f;
        g.fillRect(0, 0, w, h);
      }
      break;
    }
    case 'white': case 'black': {
      if (p < 0.5) before();
      g.globalAlpha = ease(1 - Math.abs(2 * p - 1));
      g.fillStyle = kind === 'white' ? '#fff' : '#000';
      g.fillRect(0, 0, w, h);
      break;
    }
    default:
      g.globalAlpha *= 1 - p;
      before();
  }
  g.restore();
}
