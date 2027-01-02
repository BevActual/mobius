"""The picture a lock of hair is drawn with: each ribbon that grows out of a head shows a few fine hairs side by side, some ending sooner.

Eight across: 0 to 4 are full locks, 5 is a thin one (a hairline, brows, a beard), 6 is one fine hair that stands off a head,
7 one thick one (a lash). Down is from the root to the tip. Run: python3 -I scripts/people/hair.py
"""
from pathlib import Path
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'apps/desktop/src/assets/people/hair-lock.webp'
W, H, FINE = 128, 512, 4
rng = np.random.default_rng(5); t = (np.arange(H) + .5) / H; x = (np.arange(W * FINE) + .5) / FINE; parts = []
for kind, (many, thick) in enumerate([(20, 3.6), (18, 3.9), (21, 3.3), (17, 4.1), (19, 3.6), (8, 4.2), (1, 6), (1, 46)]):
    cover, shade = np.zeros((H, W * FINE)), np.full((H, W * FINE), .85); room = W * .5 - 9
    for k in rng.permutation(many):
        at = W / 2 + (0 if many == 1 else ((k + rng.uniform(.15, .85)) / many * 2 - 1) * room); ends = 1. if many == 1 else rng.uniform(.55, 1.0)
        bend = rng.uniform(-1, 1) * 11 * t ** 1.5 + rng.uniform(.5, 2.5) * np.sin(t * rng.uniform(2, 4) + rng.uniform(0, 6)) * t
        centre = at + (0 if many == 1 else bend + (W / 2 - at) * .22 * t ** 2); centre = np.clip(np.broadcast_to(centre, H), 8, W - 8)
        half = thick / 2 * rng.uniform(.8, 1.15) * (1 - .25 * t) * np.sqrt(np.clip((ends - t) / .22, 0, 1))
        on = np.abs(x[None] - centre[:, None]) < half[:, None]; cover[on] = 1
        # A hair is round: lighter along its middle; and no two are the same.
        shade[on] = (rng.uniform(.6, 1.) * (1 - .22 * (np.abs(x[None] - centre[:, None]) / np.maximum(half[:, None], 1e-3)) ** 2))[on]
    a = cover.reshape(H, W, FINE); n = np.maximum(a.sum(2), 1e-6); s = np.where(a.sum(2) > 0, (shade.reshape(H, W, FINE) * a).sum(2) / n, .85); parts.append((a.mean(2), s))
a, s = (np.concatenate([p[k] for p in parts], 1) for k in (0, 1)); s = np.round(np.clip(s, 0, 1) * 255)
Image.fromarray(np.stack([s, s, s, np.round(a * 255)], 2).astype(np.uint8), 'RGBA').save(OUT, lossless=True, exact=True); print(OUT.stat().st_size, [round(float(p[0].mean()), 2) for p in parts])
