"""
The folds of a person's clothes: each is laid on a body a little larger than it was cut, and let fall until it rests.
What stands up from the cloth as it was is kept as a picture of heights (gray; the middle is none), which scene-weave.ts
makes into bumps, with the weave on them. Ours, worked out here: nothing is taken from a photograph.

    python drape.py [name ...]      # needs numpy, scipy, pillow
"""
import json, struct, sys, pathlib
import numpy as np
from scipy import ndimage, sparse
from scipy.spatial import cKDTree
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parents[2] / 'apps/desktop/src/assets/people'
KINDS = dict(f32='<f4', u16='<u2', i16='<i2', u32='<u4', u8='u1', i8='i1')
#: How much larger than the body's shape each is, along and across, and how stiff: wool and denim fold wide, a shirt fine.
LOOSE = dict(default=(1.05, .25), tee=(1.05, .22), polo=(1.05, .25), sweater=(1.06, .5), trousers=(1.05, .45), cargo=(1.07, .5), denim=(1.05, .55), jacket=(1.05, .6), suit=(1.03, .6))
SIZE, MOST = 1024, .007   # dots across; the height white stands for, in metres
FALL = .00004             # metres a step, every step: next to how the cloth holds, and not how fast things fall

def read(name):
    b = (HERE / f'{name}.bin').read_bytes(); n = struct.unpack('<I', b[:4])[0]; head = json.loads(b[4:4 + n])
    return head, {k: np.frombuffer(b, KINDS[t], c, 4 + n + at) for k, (t, at, c) in head['parts'].items()}

def normals(x, t):
    f = np.cross(x[t[:, 1]] - x[t[:, 0]], x[t[:, 2]] - x[t[:, 0]]); n = np.stack([np.bincount(t.ravel(), np.repeat(f[:, k], 3), len(x)) for k in range(3)], 1)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)

def halved(x, uv, of, t, more):
    """Four triangles for each: corners in the middle of the edges, of the cloth and of its picture."""
    def mids(t, n):
        e = np.sort(t[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2), 1); u, i = np.unique(e, axis=0, return_inverse=True); return u, n + i.reshape(-1, 3)
    ev, _ = mids(of[t], len(x)); key = {tuple(p): i for i, p in enumerate(ev)}; eu, m = mids(t, len(uv))
    nx = np.concatenate([x, x[ev].mean(1)]); nm = [np.concatenate([a, a[ev].mean(1)]) for a in more]; nuv = np.concatenate([uv, uv[eu].mean(1)])
    nof = np.concatenate([of, [len(x) + key[tuple(sorted(p))] for p in of[eu]]])
    a, b, c = t.T; p, q, r = m.T
    return nx, nuv, nof, np.concatenate([np.stack(s, 1) for s in ((a, p, r), (p, b, q), (r, q, c), (p, q, r))]), nm

def drape(name, steps=1400, seed=3):
    bh, B = read('body'); ch, C = read(name); base = B['base'].reshape(-1, 3).astype(float).copy()
    for w in (f'{s}-young-{k}' for s in ('male', 'female') for k in ('tan', 'average-average')): base[B[w + '.i']] += B[w + '.d'].reshape(-1, 3) * (.5 * bh['shapes'][w] / 32767)
    ref, part, off = C['ref'].reshape(-1, 3), C['part'].reshape(-1, 3), C['off'].reshape(-1, 3)
    grown = np.array([abs(base[a, k] - base[b, k]) / w if w else 1 for k, (a, b, w) in enumerate(ch['scale'])])
    x = (base[ref] * part[..., None]).sum(1) + off * grown; of, uv, t = C['of'].astype(int), C['uv'].reshape(-1, 2).astype(float), C['tri'].reshape(-1, 3).astype(int)
    bt = B['of'][B['tri']].reshape(-1, 3).astype(int); used = np.unique(bt); bn = normals(base, bt)
    # Small pieces of their own are buttons and buckles: they lie where they are.
    N = len(x); tv = of[t]; g = sparse.coo_matrix((np.ones(len(tv) * 2), (tv[:, [0, 1]].ravel(), tv[:, [1, 2]].ravel())), (N, N)); _, piece = sparse.csgraph.connected_components(g, False); big = np.bincount(piece) > 120
    loose = big[piece].astype(float)
    while len(t) < 8000: x, uv, of, t, (loose,) = halved(x, uv, of, t, [loose])
    tv = of[t]; N = len(x); rest = x.copy(); rn = normals(rest, tv)
    e = np.sort(tv[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2), 1); opp = tv[:, [2, 0, 1]].ravel(); E, i, often = np.unique(e, axis=0, return_inverse=True, return_counts=True); i = i.ravel()
    o = np.argsort(i, kind='stable'); start = np.searchsorted(i[o], np.arange(len(E))); two = often == 2; bend = np.stack([opp[o[start[two]]], opp[o[start[two] + 1]]], 1)
    larger, stiff = LOOSE.get(name, LOOSE['default']); rng = np.random.default_rng(seed)
    L = np.linalg.norm(rest[E[:, 0]] - rest[E[:, 1]], axis=1); LB = np.linalg.norm(rest[bend[:, 0]] - rest[bend[:, 1]], axis=1)
    # There is more of it in some places than in others, and hardly any over the shoulders, which carry it.
    spread = ndimage.gaussian_filter(rng.standard_normal((48, 48, 48)), 1.6, mode='wrap'); spread = (spread - spread.min()) / np.ptp(spread); q = (rest - rest.min(0)) / .035
    much = np.clip(ndimage.map_coordinates(spread, q.T, order=1, mode='grid-wrap') * 3 - 1, 0, 1) * (1 - .85 * np.clip((rn[:, 2] - .25) / .4, 0, 1))
    links = np.concatenate([E, bend]); long = np.concatenate([L, LB]); long = long * (1 + (larger - 1) * 1.5 * much[links].mean(1)); k = np.concatenate([np.ones(len(E)), np.full(len(bend), stiff)])
    weigh = np.maximum(np.bincount(links.ravel(), np.repeat(k, 2), N), 1e-9); I, J = links.T
    tree = cKDTree(base[used]); cell = np.median(L)
    # Something has to begin the folds: lumps a few centimetres wide, never more than a millimetre.
    lump = ndimage.gaussian_filter(rng.standard_normal((64, 64, 64)), 1.2); lump /= np.abs(lump).max(); q = (rest - rest.min(0)) / .02
    x = rest + rn * (ndimage.map_coordinates(lump, q.T, order=1, mode='grid-wrap') * .0012)[:, None]; was = x.copy(); free = loose[:, None] > .5
    near = None
    for s in range(steps):
        v = (x - was) * (.97 if s < steps * .8 else .9); was = x.copy(); x = x + v; x[:, 2] -= FALL
        for _ in range(4):
            d = x[J] - x[I]; l = np.linalg.norm(d, axis=1); by = (k * .5 * (1 - long / np.maximum(l, 1e-9)))[:, None] * d
            go = np.stack([np.bincount(I, by[:, c], N) - np.bincount(J, by[:, c], N) for c in range(3)], 1); x = x + go / weigh[:, None] * 1.5
        # It lies on the skin, a little off it, and holds there; and it stays about where it is worn.
        if s % 8 == 0: near = used[tree.query(x, workers=-1)[1]]
        h = ((x - base[near]) * bn[near]).sum(1); low = h < .003; x[low] += bn[near][low] * (.003 - h[low])[:, None]; was[low] += (x[low] - was[low]) * .6
        x += (rest - x) * .004; x = np.where(free, x, rest); was = np.where(free, was, rest)
        if s % 200 == 199: print(name, s + 1, f'{np.linalg.norm(x - was, axis=1).mean() * 1e3:.3f} mm a step, folds {((x - rest) * rn).sum(1).std() * 1e3:.2f} mm', flush=True)
    return rest, rn, x, uv, of, t

def painted(uv, t, v, size):
    """Values of the corners spread over the picture, and a little past its edges."""
    out, had = np.zeros((size, size)), np.zeros((size, size), bool); P = uv * size - .5
    for a, b, c in t:
        p = P[[a, b, c]]; lo = np.maximum(np.floor(p.min(0)).astype(int), 0); hi = np.minimum(np.ceil(p.max(0)).astype(int), size - 1)
        if (hi < lo).any(): continue
        X, Y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1)); (ax, ay), (bx, by), (cx, cy) = p; d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
        if abs(d) < 1e-9: continue
        u = ((X - ax) * (cy - ay) - (cx - ax) * (Y - ay)) / d; w = ((bx - ax) * (Y - ay) - (X - ax) * (by - ay)) / d; on = (u > -.02) & (w > -.02) & (u + w < 1.02)
        out[Y[on], X[on]] = (v[a] * (1 - u - w) + v[b] * u + v[c] * w)[on]; had[Y[on], X[on]] = True
    i = ndimage.distance_transform_edt(~had, return_distances=False, return_indices=True); return out[tuple(i)], had

if __name__ == '__main__':
    worn = json.loads((HERE / 'worn.json').read_text())
    for name in sys.argv[1:] or [n for n, w in worn.items() if w['kind'] in ('top', 'bottom', 'outfit')]:
        rest, rn, x, uv, of, t = drape(name); h = ((x - rest) * rn).sum(1)
        pic, had = painted(uv, t, h[of], SIZE); wide = ndimage.gaussian_filter(pic, 60) / 1; pic = pic - np.where(had, wide, 0)
        pic = ndimage.gaussian_filter(pic, 1.2); got = np.clip(pic / MOST * 127.5 + 127.5, 0, 255).round().astype(np.uint8)
        # How many metres of cloth the picture is across.
        a, b = rest[of[t]], uv[t]; area = np.linalg.norm(np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]), axis=1).sum(); p, q = b[:, 1] - b[:, 0], b[:, 2] - b[:, 0]; flat = np.abs(p[:, 0] * q[:, 1] - p[:, 1] * q[:, 0]).sum(); across = round(float(np.sqrt(area / flat)), 2)
        out = HERE / f'{name}-folds.webp'; Image.fromarray(got).save(out, quality=88, method=6); print(name, out.stat().st_size // 1000, 'kB', f'{pic[had].std() * 1e3:.2f} mm')
        now = json.loads((HERE / 'worn.json').read_text()); now[name]['across'] = across; (HERE / 'worn.json').write_text(json.dumps(now, indent=1) + '\n')
