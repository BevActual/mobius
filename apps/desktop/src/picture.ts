/** Pictures attached to a message: made small enough to send (at most 1600 px on the long side, as JPEG). */
export const MAX_PICTURES = 4;
const LONG_SIDE = 1600;

function shrink(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, LONG_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.88);
}

/** One still of a playing video (the camera), as a small JPEG data URL. */
export const pictureOfVideo = (video: HTMLVideoElement) => shrink(video, video.videoWidth, video.videoHeight);

/** A picture file (or one pasted) as a small JPEG data URL; null when it is not a picture that opens. */
export function pictureFromFile(file: Blob): Promise<string | null> {
  // Read as a data: address: the window's rules let pictures load from those, not from blob: ones.
  return new Promise((resolve) => {
    if (!/^image\//.test(file.type)) { resolve(null); return; }
    const reader = new FileReader();
    reader.onload = () => void pictureFromUrl(String(reader.result)).then(resolve);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

/** A picture already shown as a data URL (the photo open in Photo), made small enough to send. */
export function pictureFromUrl(src: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(shrink(img, img.naturalWidth, img.naturalHeight));
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Look at this: the person chooses a window (or a screen) in the system's own picker, and one still of it is taken.
 * Nothing is recorded; the capture stops as soon as the still is taken.
 */
export async function pictureOfWindow(): Promise<{ ok: true; picture: string } | { ok: false; error: string }> {
  const media = navigator.mediaDevices as MediaDevices | undefined;
  if (!media?.getDisplayMedia) return { ok: false, error: 'Showing a window is not available here.' };
  let stream: MediaStream;
  try {
    // The window may be captured only for a moment after the person asked (recorder.rs).
    await window.mobius.recording?.allow();
    stream = await media.getDisplayMedia({ video: true, audio: false });
  } catch {
    return { ok: false, error: 'No window was shared.' };
  }
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (!video.videoWidth) return { ok: false, error: 'That window could not be seen.' };
    return { ok: true, picture: shrink(video, video.videoWidth, video.videoHeight) };
  } catch {
    return { ok: false, error: 'That window could not be seen.' };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

/**
 * Several photos as one picture to send, a contact sheet: each in its own cell, in order, numbered 1, 2, 3… in the
 * corner, so a model that reads pictures can compare them all at once. Null when none of them opens.
 */
export async function contactSheet(urls: readonly string[], cell = 320): Promise<string | null> {
  const loaded = await Promise.all(urls.map((src) => new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  })));
  if (!loaded.some(Boolean)) return null;
  const cols = Math.min(5, Math.max(1, Math.ceil(Math.sqrt(urls.length * 1.6))));
  const rows = Math.ceil(urls.length / cols);
  const gap = 8;
  const canvas = document.createElement('canvas');
  canvas.width = cols * cell + (cols + 1) * gap;
  canvas.height = rows * cell + (rows + 1) * gap;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = '600 22px sans-serif';
  loaded.forEach((img, i) => {
    const x = gap + (i % cols) * (cell + gap);
    const y = gap + Math.floor(i / cols) * (cell + gap);
    if (img) {
      const s = Math.min(cell / img.naturalWidth, cell / img.naturalHeight);
      const w = img.naturalWidth * s;
      const h = img.naturalHeight * s;
      ctx.drawImage(img, x + (cell - w) / 2, y + (cell - h) / 2, w, h);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(x, y, 34, 30);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(i + 1), x + 8, y + 23);
  });
  return shrink(canvas, canvas.width, canvas.height);
}
