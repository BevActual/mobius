"""Makes face.bin and the skin's pictures in apps/desktop/src/assets/people/ from Google's GNM v4 head (Apache-2.0).

    python3 scripts/people/face.py gnm_openxr_head.npz [only the pictures]

The head is https://huggingface.co/google/gnm-v4, v4_0/gnm_openxr_head.npz. It is laid over the head of the body that
body.py made, so that what the body does (older, heavier, a wider nose) the face does too, and what the body wears
(hair, hats) follows the face. Its skin has no picture of its own: what is here is worked out from rules, by where on a
face each place is.
"""
import json, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage, sparse
from scipy.interpolate import RBFInterpolator
from scipy.spatial import cKDTree

OUT = Path(__file__).parents[2] / 'apps/desktop/src/assets/people'
Z = np.load(sys.argv[1]); PICTURES = len(sys.argv) > 2
KINDS = {'f32': '<f4', 'u16': '<u2', 'i16': '<i2', 'i8': 'i1', 'u32': '<u4', 'u8': 'u1'}
class Read:
    def __init__(self, name):
        b = (OUT / f'{name}.bin').read_bytes(); n = struct.unpack('<I', b[:4])[0]; self.head, self.data = json.loads(b[4:4 + n]), b[4 + n:]
    def __call__(self, k): t, at, n = self.head['parts'][k]; return np.frombuffer(self.data, KINDS[t], n, at)
class Write:
    def __init__(self): self.head, self.parts, self.size = {'parts': {}}, [], 0
    def add(self, name, a, kind):
        b = np.ascontiguousarray(a).astype(KINDS[kind]).tobytes(); b += b'\0' * (-len(b) % 4)
        self.head['parts'][name] = [kind, self.size, int(np.size(a))]; self.parts.append(b); self.size += len(b)
    def write(self, path):
        h = json.dumps(self.head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
        path.write_bytes(struct.pack('<I', len(h)) + h + b''.join(self.parts)); print(path.name, path.stat().st_size)
ss = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))

# ---- The scanned head. Its own space: metres, y up, facing z. ----
T, Q, UV = Z['template_vertex_positions'].astype(float), Z['quads'], Z['quad_uvs'].astype(float)
NAMES, G = Z['vertex_group_names'].tolist(), Z['vertex_groups']; group = lambda n: G[NAMES.index(n)]
turned = lambda a: np.stack([a[..., 0], -a[..., 2], a[..., 1]], -1)
X = turned(T); skin = group('skin') > .5; out = group('skin_exterior') > .5

# ---- The body made from no numbers in particular, as scene-people.ts makes it. ----
body = Read('body'); base = body('base').reshape(-1, 3).astype(float)
def shape(name):
    d = np.zeros_like(base); d[body(name + '.i')] = body(name + '.d').reshape(-1, 3) * (body.head['shapes'][name] / 32767); return d
REF = base + sum(.5 * (shape(f'{s}-young-tan') + shape(f'{s}-young-average-average')) for s in ('male', 'female'))
def worn(name):
    f = Read(name); ref, part, off = (f(k).reshape(-1, 3) for k in ('ref', 'part', 'off')); return (REF[ref] * part[..., None]).sum(1) + off * [abs(REF[a, k] - REF[b, k]) / w if w else 1 for k, (a, b, w) in enumerate(f.head['scale'])]
MT = body('of')[body('tri').reshape(-1, 3)]; used = np.unique(MT)

# ---- Places both heads have, to lay one over the other. ----
L, R = [], []
def mark(p, q, both=True):
    for s in ((1, -1) if both else (1,)): L.append(np.array(p) * [s, 1, 1]); R.append(np.array(q) * [s, 1, 1])
eyes = worn('eyes'); eM, eG = eyes[eyes[:, 0] > 0].mean(0), X[group('left_eye') > .5].mean(0)
mark(eM, eG)
def middle(V, idx, wide):
    """A face's outline from the front, down its middle: how far forward at each height."""
    i = idx[np.abs(V[idx, 0]) < wide]; i = i[V[i, 1] < V[i, 1].min() + .09]; h = np.arange(V[i, 2].min(), V[i, 2].max(), .0008)
    y = np.array([V[i[np.abs(V[i, 2] - z) < .004], 1].min(initial=9) for z in h]); return h, y
top = used[REF[used, 2] > .40]; gi = np.where(out)[0]
def front(V, idx, wide, z): i = idx[np.abs(V[idx, 0]) < wide]; i = i[np.abs(V[i, 2] - z) < .0035]; return V[i[np.argmin(V[i, 1])]] * [0, 1, 1]
# Heights in millimetres down both middles: bridge, tip, under the nose, upper lip, where the lips meet, lower lip, under it, chin.
sG, mG = .8958639, lambda z: eG[2] + (z / 1000 - eM[2]) / .8958639
for zb, zs in ((638.8, 641.2), (604.4, 606.5), (593.5, 595), (580.7, 582), (572.3, 576.5), (565.2, 571), (554.5, 559.5), (544, 548)):
    mark(front(REF, top, .002, zb / 1000), front(X, gi, .0012, mG(zs)), False)
half = np.intersect1d(np.where(REF[:, 0] > .01)[0], used)
corner = half[np.argmax(np.linalg.norm(shape('face:mouth-corner-puller')[half], axis=1))]; lip = np.where((group('upper_lip') + group('lower_lip') > .5) & out)[0]; mark(REF[corner], X[lip[np.argmax(X[lip, 0])]])
wing = half[np.argmax(shape('noseWide+')[half, 0])]; tip = X[gi[np.argmin(X[gi, 1])]]; ng = np.where(out & (np.abs(X[:, 2] - tip[2] + .006) < .008) & (X[:, 1] < tip[1] + .03) & (X[:, 0] > 0) & (group('nose_region') > .5))[0]; mark(REF[wing], X[ng[np.argmax(X[ng, 0])]])
ear = top[np.abs(REF[top, 2] - eM[2] + .01) < .05]; mark(REF[ear[np.argmax(REF[ear, 0])]], X[np.argmax(np.where(group('ears') > .5, X[:, 0], -9))])
def lids(V, i, e): j = i[np.linalg.norm(V[i] - e, axis=1) < .0165]; return V[j[np.argmin(V[j, 0])]], V[j[np.argmax(V[j, 0])]]
for p, q in zip(lids(REF, top, eM), lids(X, gi, eG)): mark(p, q)
mark(REF[top[np.argmax(REF[top, 2])]] * [0, 1, 1], X[gi[np.argmax(X[gi, 2])]] * [0, 1, 1], False)
L, R = np.array(L), np.array(R)
ma, mb = R.mean(0), L.mean(0); U, S, Vt = np.linalg.svd((L - mb).T @ (R - ma)); D = np.diag([1, 1, np.sign(np.linalg.det(U @ Vt))]); TURN = U @ D @ Vt; SIZE = (S * np.diag(D)).sum() / ((R - ma) ** 2).sum(); laid = lambda a: SIZE * a @ TURN.T
AT = laid(X) + mb - SIZE * TURN @ ma
print('laid over within', np.round(1000 * np.linalg.norm(laid(R) + mb - SIZE * TURN @ ma - L, axis=1).max(), 1), 'mm, size', round(SIZE, 4))

# ---- Each corner of the face, and the place on the body it goes with. ----
W = AT + RBFInterpolator(laid(R) + mb - SIZE * TURN @ ma, L - (laid(R) + mb - SIZE * TURN @ ma), kernel='linear', smoothing=1e-3)(AT)
def normals(V, tri):
    n = np.cross(V[tri[:, 1]] - V[tri[:, 0]], V[tri[:, 2]] - V[tri[:, 0]]); o = np.zeros_like(V)
    for k in range(3): np.add.at(o, tri[:, k], n)
    return o / np.maximum(np.linalg.norm(o, axis=1, keepdims=True), 1e-12)
tris = lambda q: np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
nW, nM = normals(W, tris(Q[skin[Q].all(1)])), normals(REF, MT)
MH = MT[REF[MT][:, :, 2].min(1) > .36]; mid = REF[MH].mean(1); mid_n = nM[MH].mean(1); near = cKDTree(mid)
# The body's head has an inside too (its mouth, behind its eyes): only what faces the same way counts.
def onto(p, n):
    """The nearest place on the body's skin: which triangle's corners, and how much of each."""
    _, c = near.query(p, k=48); best, ref, part = np.full(len(p), 9.), np.zeros((len(p), 3), int), np.zeros((len(p), 3))
    for k in range(c.shape[1]):
        t = MH[c[:, k]]; a, b, d = REF[t[:, 0]], REF[t[:, 1]], REF[t[:, 2]]; e, f, g_ = b - a, d - a, p - a
        ee, ef, ff, eg, fg = (e * e).sum(1), (e * f).sum(1), (f * f).sum(1), (e * g_).sum(1), (f * g_).sum(1); det = np.maximum(ee * ff - ef * ef, 1e-18)
        u, v = (ff * eg - ef * fg) / det, (ee * fg - ef * eg) / det; w = np.clip(np.stack([1 - u - v, u, v], 1), 0, None); w /= w.sum(1, keepdims=True)
        gap = np.linalg.norm((REF[t] * w[..., None]).sum(1) - p, axis=1) + np.where((mid_n[c[:, k]] * n).sum(1) < .2, .05, 0)
        now = gap < best; best[now], ref[now], part[now] = gap[now], t[now], w[now]
    return best, ref, part
gap, ref, part = onto(W, nW)
# What is inside (the mouth, behind the lids, the eyes) goes with the skin next to it.
inner = ~out; near_out = cKDTree(W[out]).query(W[inner])[1]; ref[inner], part[inner] = ref[out][near_out], part[out][near_out]
EDGE = np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]]); N = len(X)
def even(a, times):
    """Evened out over the face's own corners."""
    n = np.zeros(N); np.add.at(n, EDGE[:, 0], 1); np.add.at(n, EDGE[:, 1], 1)
    for _ in range(times):
        s = np.zeros_like(a); np.add.at(s, EDGE[:, 0], a[EDGE[:, 1]]); np.add.at(s, EDGE[:, 1], a[EDGE[:, 0]]); a = .5 * a + .5 * s / n.reshape(-1, *([1] * (a.ndim - 1)))
    return a
# How each corner moves with the body: evened out, so that no crease shows where the nearest place jumps; the six that matter most.
HELD = 6
link = sparse.csr_matrix((np.ones(2 * len(EDGE)), (EDGE.T.ravel(), EDGE[:, ::-1].T.ravel())), (N, N)); link.data[:] = 1; link = sparse.diags(1 / np.maximum(np.asarray(link.sum(1)).ravel(), 1)) @ link
goes = sparse.csr_matrix((part.ravel(), (np.repeat(np.arange(N), 3), ref.ravel())), (N, len(base)))
surface = np.stack([np.asarray(goes @ REF[:, k]) for k in range(3)], 1)
for _ in range(8): goes = .5 * goes + .5 * link @ goes
def most(rows):
    r_, p_ = np.zeros((N, HELD), int), np.zeros((N, HELD))
    for i in range(N):
        a, b = rows.indptr[i], rows.indptr[i + 1]; o = np.argsort(-rows.data[a:b])[:HELD]; r_[i, :len(o)], p_[i, :len(o)] = rows.indices[a:b][o], rows.data[a:b][o]
    return r_, p_ / p_.sum(1, keepdims=True)
held, share = most(goes)
# An eye keeps its roundness and the teeth theirs: each goes as the skin round it does on the whole.
WHOLE = [(group(a) > .5, np.where(out & (np.linalg.norm(X - X[group(a) > .5].mean(0), axis=1) < .019))[0]) for a in ('left_eye', 'right_eye')]
WHOLE.append(((group('teeth') > .5) | (group('gums') > .5) | (group('tongue') > .5), np.where((group('upper_lip') + group('lower_lip') > .5) & out)[0]))
# The neck: from its own at the jaw to the body's own further down; below that, the body's skin is what is seen.
NECK = (.462, .505)
back = ss(-.10, .02, AT[:, 1]); line = .012 * back
own = ss(NECK[0] + line, NECK[1] + line, AT[:, 2]); own[~out] = 1
keep = skin & (AT[:, 2] > NECK[0] + line - .012)
# Which of the body's corners are under the face, and the places of the face each of those goes with.
go_i = np.where((base[:, 2] > -9) & (REF[:, 2] > NECK[0] - .01) & (np.linalg.norm(REF[:, :2] - [0, -.045], axis=1) < .24))[0]
d, k = cKDTree(W[out]).query(REF[go_i], k=6); w = 1 / (d + .002) ** 2; w /= w.sum(1, keepdims=True); oi = np.where(out)[0]
cover = np.zeros(len(base)); cover[go_i] = (own[oi][k] * w).sum(1)
hide = used[(cover[used] > .25) & (REF[used, 2] > NECK[0])]
# Where both are there, the body goes in a little under the face, so that only one of them is seen: from the face's own edge up.
kept = Q[keep[Q].all(1)]; edges, often = np.unique(np.sort(np.concatenate([kept[:, [a, (a + 1) % 4]] for a in range(4)]), 1), axis=0, return_counts=True); rim = np.unique(edges[often == 1]); rim = rim[AT[rim, 2] < .55]
sink = used[(REF[used, 2] > NECK[0] - .03) & (cKDTree(AT[np.unique(kept)]).query(REF[used])[0] < .016)]; sink = np.union1d(hide, sink[REF[sink, 2] > AT[rim[cKDTree(AT[rim, :2]).query(REF[sink, :2])[1]], 2] + .002])

if not PICTURES:
    f = Write()
    f.head.update(from_='Google GNM v4, Apache-2.0', size=round(float(SIZE), 5))
    f.add('at', AT, 'f32'); f.add('ref', held, 'u16'); f.add('part', share, 'f32'); f.add('near', ref, 'u16'); f.add('nearPart', part, 'f32')
    for i, (who, by) in enumerate(WHOLE): f.add(f'whole{i}', np.where(who)[0], 'u16'); f.add(f'by{i}', by, 'u16')
    f.add('own', np.round(own * 255), 'u8')
    f.add('go', go_i, 'u16'); f.add('goRef', oi[k[:, :3]], 'u16'); f.add('goPart', (w[:, :3] / w[:, :3].sum(1, keepdims=True)) * cover[go_i][:, None], 'f32'); f.add('hide', hide, 'u16'); f.add('sink', sink, 'u16')
    # Who it is: 126 numbers, the first matter most. The small ones are kept in bytes.
    I = Z['vertex_identity_basis']; f.head['who'] = []
    for i in range(100):
        d_ = laid(turned(I[i].astype(float))); most = float(np.abs(d_).max()); small = most < .0016; f.head['who'].append(round(most, 7)); f.add(f'who{i}', np.round(d_ / most * (127 if small else 32767)), 'i8' if small else 'i16')
    f.head['moves'] = {}
    for n, d_ in zip(Z['expression_names'].tolist(), Z['expression_basis']):
        d_ = laid(turned(d_.astype(float))); i = np.where(np.abs(d_).max(1) > 6e-5)[0]; most = float(np.abs(d_).max()); f.head['moves'][n] = round(most, 7); f.add(f'{n}.i', i, 'u16'); f.add(f'{n}.d', np.round(d_[i] / most * 32767), 'i16')
    def part_of(name, quads, uv):
        seen, of, uvs, tri = {}, [], [], []
        for q, u in zip(quads, uv):
            c = []
            for a, b in zip(q, u):
                key = (int(a), round(float(b[0]), 5), round(float(b[1]), 5))
                if key not in seen: seen[key] = len(of); of.append(key[0]); uvs.append([b[0], 1 - b[1]])
                c.append(seen[key])
            tri += [[c[0], c[1], c[2]], [c[0], c[2], c[3]]]
        f.add(f'{name}.of', of, 'u16'); f.add(f'{name}.uv', uvs, 'f32'); f.add(f'{name}.tri', tri, 'u32'); print(name, len(of), len(tri))
    sock = (group('mouth_sock') > .5)[Q].all(1); pick = keep[Q].all(1) & ~sock; part_of('face', Q[pick], UV[pick])
    # The eyes: the clear outside, with the picture laid on it from the front, the iris where the iris is.
    ex = (group('eye_exteriors') > .5)[Q].all(1); eye = np.zeros((N, 2)); iris = group('irises') > .5; f.head['eyes'] = []
    for s in ('left_eye', 'right_eye'):
        m = group(s) > .5; c = T[m & iris].mean(0); r = np.abs(T[m & iris] - c)[:, 0].max() / 1.13; eye[m] = (T[m] - c)[:, :2] * (5.55 / 26 / r) + .5
        e = W[m & (group('scleras') > .5)]; f.head['eyes'].append([int(np.where(m)[0][np.argmin(X[m, 1])]), [int(v) for v in np.where(m)[0][[0, -1]]]])
    part_of('eyes', Q[ex], eye[Q[ex]])
    # Inside the mouth one picture of three colors: teeth, gums, tongue. Darker the further in, where the lips keep the light out.
    deep = np.clip((T[group('teeth') > .5][:, 2].max() - T[:, 2]) * 1000 / 40, .02, .98)
    of_ = np.select([group(n)[Q].mean(1) > .5 for n in ('teeth', 'gums', 'tongue')], [0, 1, 2], -1); of_[skin[Q].all(1)] = -1; of_[sock] = 1; inside = of_ >= 0
    part_of('mouth', Q[inside], np.stack([np.repeat((of_[inside, None] + .5) / 3, 4, 1), deep[Q[inside]]], 2))

# ---- Places on a face, in millimetres of the head's own space. ----
mm = T * 1000; ax = np.abs(mm[:, 0]); tx, ty, tz = mm.T
blob = lambda c, r: np.exp(-(((mm - c) / r) ** 2).sum(1)); both = lambda c, r: blob(c, r) + blob([-c[0], *c[1:]], r)
lips = np.clip(group('upper_lip') + group('lower_lip'), 0, 1).astype(float); lips = .35 * lips + .65 * even(lips, 1); ears = (group('ears') > .5).astype(float)
hairline = np.interp(tz, [-90, -40, -15, 0, 18, 34, 46, 56, 70, 90, 112], [200, 207, 225, 290, 300, 268, 276, 300, 330, 350, 362]); scalp = ss(-4, 6, ty - hairline) * out * (1 - ears)
brow = lambda k: np.interp(ax if k is None else k, [8, 14, 30, 44, 58], [316, 318, 322.5, 324, 317.5])
if not PICTURES:
    f.add('scalp', np.round(even(scalp, 1) * 255), 'u8')
    # Brows, lashes: strands, each hung on a triangle of the face as clothes are on the body's.
    rng = np.random.default_rng(7); ET = tris(Q[out[Q].all(1)]); en = normals(X, ET)
    def roots(n, w):
        a = np.linalg.norm(np.cross(X[ET[:, 1]] - X[ET[:, 0]], X[ET[:, 2]] - X[ET[:, 0]]), axis=1) * w[ET].mean(1); t = rng.choice(len(ET), n, p=a / a.sum()); b = rng.random((n, 2)); b[b.sum(1) > 1] = 1 - b[b.sum(1) > 1]; b = np.c_[1 - b.sum(1), b]; at = lambda V: (V[ET[t]] * b[..., None]).sum(1); return t, b, at(X), at(en), at(mm)
    strands = {'ref': [], 'part': [], 'off': [], 'along': []}; ROWS = 5
    def grow(t, b, root, way, long, thick):
        K = np.linspace(0, 1, ROWS); p = np.zeros((len(root), ROWS, 3)); p[:, 0] = root
        for i in range(1, ROWS): d = way(K[i]); p[:, i] = p[:, i - 1] + d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9) * (long / (ROWS - 1))[:, None]
        d = np.gradient(p, axis=1); side = np.cross(d, np.array([0, -1, 0]) * 1. + rng.normal(size=(len(root), 1, 3)) * .25); side /= np.maximum(np.linalg.norm(side, axis=2, keepdims=True), 1e-12); w = thick[:, None, None] * (1 - .85 * K ** 2)[None, :, None]
        off = np.stack([p - side * w, p + side * w], 2) - root[:, None, None]
        strands['ref'].append(ET[t]); strands['part'].append(b); strands['off'].append(off.reshape(len(root), -1)); return len(root)
    wide = np.interp(ax, [8, 13, 30, 46, 59], [2.5, 4.2, 4.0, 2.8, 1.0]) * .95; thick_ = np.exp(-np.abs((ty - brow(None)) / wide) ** 2.6) * ss(8, 12, ax) * (1 - ss(56, 61, ax)) * (tz > 60)
    t, b, r, n_, m = roots(2700, thick_ * out); a0, s_ = np.abs(m[:, 0]), np.sign(m[:, 0]); up = np.interp(a0, [9, 18, 40, 58], [1.1, .55, .1, -.35]) + (brow(a0) - m[:, 1]) * .13; j = rng.normal(size=(len(r), 3)) * .16; edge = np.exp(-np.abs((m[:, 1] - brow(a0)) / np.interp(a0, [8, 13, 30, 46, 59], [2.5, 4.2, 4.0, 2.8, 1.0])) ** 2)   # shorter and finer where the brow ends
    brows = grow(t, b, r, lambda u: n_ * (.3 - .22 * u) + np.c_[s_ * .9, .15 + 0 * s_, up] + j, rng.uniform(.0045, .0085, len(r)) * (.6 + .4 * edge), rng.uniform(.00003, .00005, len(r)) * (.7 + .3 * edge))
    # Lashes: along the lids' edge, where the skin turns in to the eye. They grow from its front, or they would come out through the lid.
    so = group('eye_sockets') > .5; rim = np.unique(Q[(so[Q].sum(1) > 0) & (so[Q].sum(1) < 4)]); rim = rim[so[rim] & (tz[rim] > 95)]; tree = cKDTree(X[ET].mean(1)); lash = 0
    face_ = np.unique(Q[out[Q].all(1)]); face_ = face_[~so[face_]]
    def front(u, upper):
        c = face_[np.linalg.norm(X[face_] - X[u], axis=1) < .0034]; c = c[np.abs(X[c, 0] - X[u, 0]) < .0012]
        return c[np.argmin(X[c, 1] * .35 + X[c, 2] * (1 if upper else -1))] if len(c) else u
    for s in (1, -1):
        v = rim[np.sign(tx[rim]) == s]; e = X[group('left_eye' if s > 0 else 'right_eye') > .5].mean(0); v = v[np.argsort(X[v, 0])]; lo, hi = X[v[0]], X[v[-1]]; cut = np.interp(X[v, 0], [lo[0], hi[0]], [lo[2], hi[2]])
        for upper in (True, False):
            u = v[X[v, 2] > cut + .0006] if upper else v[X[v, 2] < cut - .0006]; bins = np.round(X[u, 0] / .0012); u = np.array([u[bins == q][np.argmin(X[u[bins == q], 1])] for q in np.unique(bins)]); u = np.array([front(q, upper) for q in u]); u = u[np.argsort(X[u, 0])]
            n = 190 if upper else 90; c = np.sort(.08 + .84 * rng.random(n)) * (len(u) - 1); c += (np.round(c * 2.2) / 2.2 - c) * .45;   # they stand a few together
            i0 = np.minimum(c.astype(int), len(u) - 2); r = X[u[i0]] * (1 - (c - i0))[:, None] + X[u[i0 + 1]] * (c - i0)[:, None]; r[:, 1] += .0001
            fan = (r[:, 0] - e[0]) / .014; d0 = np.c_[fan * .75, np.full(n, -1.), np.full(n, -.25 if upper else -.35)] + rng.normal(size=(n, 3)) * .09; bend = np.array([0, .35, 1.9 if upper else -.7]); long = (rng.uniform(.0065, .0095, n) if upper else rng.uniform(.003, .005, n)) * (1 - .35 * (1 - np.abs(fan).clip(0, 1)))
            t = tree.query(r)[1]; A = X[ET[t]]; w3 = 1 / (np.linalg.norm(A - r[:, None], axis=2) + 1e-4); w3 /= w3.sum(1, keepdims=True); at0 = (A * w3[..., None]).sum(1)
            lash += grow(t, w3, r, lambda q: d0 + bend * q, long, np.full(n, .00004)); strands['off'][-1] = (strands['off'][-1].reshape(n, -1, 3) + (r - at0)[:, None]).reshape(n, -1)
    f.head['strands'] = {'rows': ROWS, 'brows': brows, 'lashes': lash}
    for k_, kind in (('ref', 'u16'), ('part', 'f32')): f.add(f'strand.{k_}', np.concatenate(strands[k_]), kind)
    f.add('strand.off', laid(np.concatenate(strands['off']).reshape(-1, 3)), 'f32')
    f.write(OUT / 'face.bin')

# ---- The skin's pictures. ----
S = 2048
pick = keep[Q].all(1); q, u = Q[pick], UV[pick]; ft = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); fu = np.concatenate([u[:, [0, 1, 2]], u[:, [0, 2, 3]]]); fu = np.stack([fu[..., 0], 1 - fu[..., 1]], -1) * S - .5
WHERE, PART = np.full((S, S), -1), np.zeros((S, S, 3), np.float32)
for t, p in enumerate(fu):
    x0, y0 = np.maximum(np.floor(p.min(0)).astype(int) - 1, 0); x1, y1 = np.minimum(np.ceil(p.max(0)).astype(int) + 1, S - 1)
    a, b, c = p; det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
    if abs(det) < 1e-9: continue
    gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); k1 = ((gx - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (gy - a[1])) / det; k2 = ((b[0] - a[0]) * (gy - a[1]) - (gx - a[0]) * (b[1] - a[1])) / det; k0 = 1 - k1 - k2
    ok = (k0 > -.002) & (k1 > -.002) & (k2 > -.002); WHERE[gy[ok], gx[ok]] = t; PART[gy[ok], gx[ok]] = np.stack([k0, k1, k2], -1)[ok]
here = WHERE >= 0; print('of the picture', round(here.mean(), 3))
to = lambda v: (v[ft[WHERE[here]]] * (PART[here] if v.ndim == 1 else PART[here][..., None])).sum(1)
P = to(mm).astype(np.float32)
# Noise over the head itself, so no seam shows.
_r = np.random.default_rng(11); GRID = _r.random((64, 64, 64)).astype(np.float32)
def noise(p, size, detail=3, rough=.5):
    """0 to 1, lumps `size` millimetres across."""
    tot, amp, s = 0, 1, 0
    for o in range(detail): tot = tot + amp * ndimage.map_coordinates(GRID, (p / size * 2 ** o + 17.3 * o).T, order=1, mode='grid-wrap'); s += amp; amp *= rough
    return np.clip((tot / s - .5) * 1.9 + .5, 0, 1)
def spots(p, size):
    """How far the nearest of many scattered dots is, by how far apart they are; the next one too; which one."""
    lo, hi = p.min(0) - size, p.max(0) + size; g = np.stack(np.meshgrid(*[np.arange(a, b, size) for a, b in zip(lo, hi)], indexing='ij'), -1).reshape(-1, 3); g = g + _r.uniform(-.5, .5, g.shape) * size
    g = g[cKDTree(p[::7]).query(g, distance_upper_bound=size * 1.5)[0] < size * 1.5]; d, i = cKDTree(g).query(p, k=2, workers=-1); return d[:, 0] / size, d[:, 1] / size, i[:, 0]
warp = P + 4 * (np.stack([noise(P + 31 * k, 17) for k in range(3)], 1) - .5)
ramp = lambda v, a, b, c=0., d=1.: c + (d - c) * np.clip((v - a) / (b - a), 0, 1)
def save(name, chans, quality, size=S):
    a = np.zeros((S, S, 3), np.float32)
    for k, c in enumerate(chans):
        m = np.zeros((S, S), np.float32); m[here] = c; a[..., k] = m
    far = ndimage.distance_transform_edt(~here, return_distances=False, return_indices=True); a = a[far[0], far[1]]
    im = Image.fromarray((np.clip(a, 0, 1) * 255).round().astype(np.uint8)); im = im.resize((size, size), Image.LANCZOS) if size != S else im; im.save(OUT / f'{name}.webp', quality=quality, method=6); print(name, (OUT / f'{name}.webp').stat().st_size)
red = np.clip(.9 * blob([0, 262, 140], [16, 13, 20]) + .75 * both([42, 262, 105], [20, 18, 30]) + .35 * blob([0, 200, 118], [16, 12, 20]) + ears + .4 * both([14, 256, 120], [7, 10, 20]) + .3 * blob([0, 330, 115], [40, 20, 30]), 0, 1)
under = np.clip(both([30, 287, 112], [14, 5.5, 20]) + .8 * both([12, 300, 112], [5, 8, 12]), 0, 1)
beard = np.clip(blob([0, 214, 110], [34, 26, 50]) + blob([0, 249, 125], [26, 6, 20]) + both([45, 222, 80], [22, 30, 50]), 0, 1) * (1 - lips)
sun = np.clip(blob([0, 275, 140], [26, 16, 40]) + both([38, 272, 105], [24, 16, 40]) + .5 * blob([0, 335, 115], [50, 22, 40]), 0, 1) * (1 - lips)
deep = ((~out) & (group('eye_sockets') < .5) & (tz > 50) & (ty > 230)).astype(float)
near1, _, which = spots(warp, 3.0); big = _r.random(which.max() + 1)[which]; mole1, _, mw = spots(P, 21.); mole_r = _r.uniform(.02, .055, mw.max() + 1)[mw]
# Blood under it, its blotches, redder places; then what darkens it; then lips, freckles and marks; scalp, beard and hollows.
save('face-blood', [ramp(noise(warp, 26, 4, .65), .35, .72, 0, .6), to(red) * ramp(noise(warp, 11, 4, .7), .25, .7, .45, 1), ramp(noise(warp, 4.7, 4, .6), .42, .75, 0, .5)], 82, 1024)
save('face-marks', [to(lips), to(sun) * ramp(near1, .12, .30, 1, 0) * ramp(big, .35, .8), ramp(mole1 / mole_r, .8, 1.15, 1, 0)], 88)
save('face-dark', [np.clip(to(under), 0, 1), to(beard), np.maximum(to(scalp) * .5, to(deep))], 82, 1024)
# How high it stands, in millimetres: pores, the fine lines between them, lumps, the lips' creases; and the lines of age.
pores = to(np.clip(.35 + .9 * blob([0, 262, 140], [16, 16, 25]) + .8 * both([26, 262, 118], [16, 16, 25]), 0, 1.2) * (1 - .9 * lips)); oil = to(np.clip(blob([0, 262, 140], [14, 22, 25]) + .8 * blob([0, 335, 118], [30, 16, 30]) + .4 * blob([0, 200, 122], [12, 10, 20]), 0, 1))
p1, _, _ = spots(warp, 1.05); c1, c2, _ = spots(P, .62)
young = .055 * pores * ramp(p1, .08, .5) + .022 * ramp(c2 - c1, 0, .22) + .10 * noise(P, 4.4, 4, .6) + .05 * to(lips) ** 2 * ramp(noise(warp * [1, .13, 1], 1.15, 2), .3, .65)
fore, crow = to(blob([0, 338, 110], [52, 16, 60])), to(both([56, 298, 95], [11, 12, 30]) + .6 * both([30, 286, 115], [16, 5, 20]))
aged = young + .42 * fore * ramp(noise(warp * [.16, 1, .3], 6, 2), .44, .54) + .30 * crow * ramp(noise(warp * [.3, 1, .3], 3, 2), .42, .56) + .06 * ramp(noise(warp * [1, .8, 1], 2.2, 3), .4, .6)
def faced(h, name):
    """Which way each place faces, from how high it stands and where it is: red along u, green up the picture."""
    H, X3 = np.zeros((S, S), np.float32), np.zeros((S, S, 3), np.float32); H[here] = h; X3[here] = P
    far = ndimage.distance_transform_edt(~here, return_distances=False, return_indices=True); H, X3 = H[far[0], far[1]], X3[far[0], far[1]]
    dx = lambda a: (np.roll(a, -1, 1) - np.roll(a, 1, 1)) / 2; dy = lambda a: (np.roll(a, -1, 0) - np.roll(a, 1, 0)) / 2
    lu, lv = np.maximum(np.linalg.norm(dx(X3), axis=2), .03), np.maximum(np.linalg.norm(dy(X3), axis=2), .03); gu, gv = np.clip(dx(H) / lu, -.8, .8), np.clip(dy(H) / lv, -.8, .8); l = np.sqrt(1 + gu ** 2 + gv ** 2)
    save(name, [(-gu / l)[here] * .5 + .5, (gv / l)[here] * .5 + .5, (1 / l)[here] * .5 + .5], 86)
faced(young, 'face-bumps'); faced(aged, 'face-bumps-old')
save('face-shine', [np.ones(len(P)), ramp(noise(P, 2.4, 3), .3, .7, .42, .58) - .11 * oil - .10 * to(lips), np.zeros(len(P))], 80, 1024)

# ---- Where makeup goes: the lids, a line along the lashes, the cheeks. And where hair may grow, face and body, corner by corner. ----
sock = group('eye_sockets') > .5; edge = np.unique(np.concatenate([EDGE[out[EDGE[:, 0]] & sock[EDGE[:, 1]], 0], EDGE[out[EDGE[:, 1]] & sock[EDGE[:, 0]], 1]])); line, lids_ = np.zeros(N), np.zeros(N)
for s in (-1, 1):
    e = edge[tx[edge] * s > 0]; o = np.argsort(ax[e]); e = e[o]; mid = np.interp(ax, [ax[e].min(), ax[e].max()], [ty[e[0]], ty[e[-1]]]); d_ = cKDTree(mm[e]).query(mm)[0]; here_ = (tx * s > 0) & out & (tz > 40); high = ss(-1.5, 1.5, ty - mid)
    line = np.maximum(line, here_ * np.clip(1.25 - d_ / 1.9, 0, 1) * (.35 + .65 * high)); lids_ = np.maximum(lids_, here_ * high * ss(17, 2, d_) * ss(4, -3, ty - brow(None) + 4))
save('face-paint', [to(lids_), to(line), to(np.clip(both([47, 268, 90], [17, 11, 34]) + .8 * both([60, 280, 70], [14, 11, 34]), 0, 1))], 84, 1024)
side = np.clip(both([69, 268, 30], [14, 26, 15]), 0, 1); f = Write(); lip_gap = np.clip(1 - 1.6 * even(lips, 1), 0, 1)
f.add('beard', np.round(np.clip(ss(.28, .62, beard + .9 * side) * (1 - .97 * both([13, 222, 118], [5, 6, 20])), 0, 1) * lip_gap * out * (1 - ears) * ss(188, 200, ty + .25 * np.clip(tz - 40, -60, 40)) * 255), 'u8')
f.add('moustache', np.round(ss(.3, .6, np.clip(blob([0, 249, 125], [28, 7, 22]), 0, 1)) * lip_gap * out * 255), 'u8')
b = REF; bx = np.abs(b[:, 0]); bone = [x['name'] for x in body.head['bones']]; B_, H_ = body('bone').reshape(-1, 4), body('hold').reshape(-1, 4).astype(float); H_ /= np.maximum(H_.sum(1, keepdims=True), 1e-9)
on = lambda *names: (H_ * np.isin(B_, [bone.index(f'{n}_{s}') for n in names for s in 'lr'])).sum(1)
bn = normals(b, MT)
f.add('arms', np.round(np.clip(on('lowerarm') * (.45 + .55 * ss(-.5, .5, bn[:, 1] + bn[:, 2])) + .35 * on('upperarm') * ss(-.2, .6, bn[:, 1] + bn[:, 2]) + .25 * on('hand') * ss(.1, .7, bn[:, 2]), 0, 1) * 255), 'u8')
f.add('legs', np.round(np.clip(on('calf') + .6 * on('thigh') * ss(.05, -.25, b[:, 2] - .08), 0, 1) * 255), 'u8')
f.add('chest', np.round(np.clip(np.exp(-((bx - .07) / .055) ** 2 - ((b[:, 2] - .27) / .07) ** 2) + .8 * np.exp(-(bx / .03) ** 2) * ss(-.10, 0, b[:, 2]) * ss(.30, .2, b[:, 2]), 0, 1) * (bn[:, 1] < -.2) * 255), 'u8')
f.write(OUT / 'grows.bin')
far = np.linspace(40, 0, 64)[:, None, None]; reach_ = .06 + .94 / (1 + (np.maximum(far - 3, 0) / 11) ** 2)
Image.fromarray(np.round(np.repeat(np.array([[205, 196, 180], [176, 104, 96], [178, 108, 100]], float), 8, 0)[None] * reach_ ** (1 / 2.2)).astype(np.uint8)).save(OUT / 'face-mouth.webp', lossless=True)
dull = np.clip(.36 + .64 * (far[:, 0] - 4) / 14, .36, 1); Image.fromarray(np.round(np.stack([np.full_like(dull, 255), dull * 255, dull * 0], 2)).astype(np.uint8).repeat(8, 1)).save(OUT / 'face-mouth-shine.webp', lossless=True)

# ---- The eyes' pictures, 26 mm across, from the front: the iris in its colors, the white and its veins. ----
import random
from PIL import ImageDraw
E = 1024; yy, xx = np.mgrid[0:E, 0:E]; x, y = (xx / E - .5) * 26, (.5 - yy / E) * 26; r, th = np.hypot(x, y), np.arctan2(y, x); ri, rp = 5.55, 1.75
def round_(a, f, seed):
    v = np.random.default_rng(seed).random(f); t = (a / (2 * np.pi) % 1) * f; i = t.astype(int); u = t - i; u = u * u * (3 - 2 * u); return v[i % f] * (1 - u) + v[(i + 1) % f] * u
fib = (.5 * round_(th + .05 * np.sin(r * 3), 150, 1) + .3 * round_(th - .04 * r, 310, 2) + .2 * round_(th, 70, 3))[..., None]; q = np.clip((r - rp) / (ri - rp), 0, 1)
im, rr = Image.new('L', (E * 2, E * 2)), random.Random(3); d = ImageDraw.Draw(im); on = lambda R_, a: ((R_ * np.cos(a) / 26 + .5) * 2 * E, (.5 - R_ * np.sin(a) / 26) * 2 * E)
for _ in range(46):
    a, far, wd = rr.choice([0, np.pi]) + rr.gauss(0, .55), 13, rr.choice([1, 1, 2, 3])
    while far > 7.2: b, to_ = a + rr.gauss(0, .05), far - rr.uniform(.3, .7); d.line([on(far, a), on(to_, b)], fill=int(40 + 50 * rr.random()), width=wd); a, far = b, to_
white = (np.array([.50, .44, .41]) - np.array([0, .13, .13]) * ss(7, 13, r)[..., None]) * (1 - np.asarray(im.resize((E, E), Image.LANCZOS))[..., None] / 255 * np.array([.15, 1.1, 1]))
for name, c in {'brown': (.095, .048, .02), 'blue': (.13, .22, .33), 'green': (.13, .17, .07), 'grey': (.17, .20, .22)}.items():
    iris = np.array(c) * (.18 + .8 * fib) * (1.25 - .45 * q[..., None]) + (np.exp(-((q - .16) / .16) ** 2) * round_(th, 40, 5))[..., None] * np.array([.12, .06, .015])
    iris = iris * ((1 - .8 * ss(.8, 1, q)) * ss(-.05, .06, (r - rp) / (ri - rp)))[..., None]; edge = ss(ri - .25, ri + .35, r)[..., None]; v = np.clip(iris * (1 - edge) + white * edge, 0, 1)
    Image.fromarray((np.where(v < .0031308, v * 12.92, 1.055 * np.maximum(v, 1e-9) ** (1 / 2.4) - .055) * 255).round().astype(np.uint8)).resize((512, 512), Image.LANCZOS).save(OUT / f'face-eyes-{name}.webp', quality=90, method=6)
