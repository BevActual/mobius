/** How long a film or a sound is (0 when the window can't say), and how wide a film is for its height. */
export async function aboutClip(clip: Blob): Promise<{ seconds: number; ratio: number }> {
  const el = document.createElement('video'), url = URL.createObjectURL(clip);
  el.preload = 'metadata';
  try {
    return await new Promise((ok) => {
      const say = () => ok({ seconds: Number.isFinite(el.duration) ? Math.round(el.duration * 100) / 100 : 0, ratio: el.videoWidth && el.videoHeight ? el.videoWidth / el.videoHeight : 16 / 9 });
      el.onloadedmetadata = () => {
        if (Number.isFinite(el.duration)) { say(); return; }
        // A film recorded as it went only knows its length once it is read to the end.
        el.ondurationchange = () => { if (Number.isFinite(el.duration)) say(); };
        el.currentTime = 1e7;
      };
      el.onerror = say;
      window.setTimeout(say, 5000);
      el.src = url;
    });
  } finally { el.removeAttribute('src'); URL.revokeObjectURL(url); }
}
