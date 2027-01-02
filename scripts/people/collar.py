"""
Necklines that sit where a neck begins: a shirt cut wide at the neck is drawn in over the shoulders, all its layers
together, and the line its edge makes is smoothed. Each corner goes round the middle of the chest, as high over the skin
as it was, so nothing folds over. Once for a garment: what is done is written into its file.

    python collar.py            # needs numpy; body.py first, drape.py before or after
"""
import json, struct
import numpy as np
from drape import HERE, KINDS, normals, read

MIDDLE = np.array([0., 0., .48])
#: How high on the skin each edge is to lie: in front, at the sides, behind (metres, on the body as it is kept); how close it keeps.
NECK = {'polo': (.535, .586, .600, .6), 'tee': (.545, .583, .594, .8), 'tee-fitted': (.535, .580, .592, .8)}
FAR = np.radians(86)

def hits(way, P, tri, E1, E2):
    """Where a line from the middle first meets the skin: how far, which triangle, and where on it."""
    o = MIDDLE - P[tri[:, 0]]; out = []
    for d in way:
        c = np.cross(d, E2); det = (E1 * c).sum(1); det = np.where(np.abs(det) < 1e-14, np.nan, det); u = (o * c).sum(1) / det; q = np.cross(o, E1); v = q @ d / det; t = (E2 * q).sum(1) / det
        ok = (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & (t > .01); i = np.where(ok, t, np.inf).argmin(); out.append((t[i], i, u[i], v[i]))
    return np.array([(a, c, d) for a, _, c, d in out]), np.array([b for _, b, _, _ in out])

def fit(name):
    path = HERE / f'{name}.bin'; raw = bytearray(path.read_bytes()); n = struct.unpack('<I', raw[:4])[0]; head = json.loads(raw[4:4 + n])
    if head.get('neck'): print(name, 'is done already'); return
    _, B = read('body'); _, G = read(name); skin = B['base'].reshape(-1, 3).astype(float); ref, part, off = (G[k].reshape(-1, 3) for k in ('ref', 'part', 'off')); P = (skin[ref] * part[..., None]).sum(1) + off
    global MIDDLE; neck = skin[(skin[:, 2] > .57) & (skin[:, 2] < .6) & (np.abs(skin[:, 0]) < .07)]; MIDDLE = np.array([0, neck[:, 1].mean(), .48])
    tri = B['of'][B['tri']].reshape(-1, 3); near = np.linalg.norm(skin[tri].mean(1) - MIDDLE, axis=1) < .36; tri = tri[near]; E1, E2 = skin[tri[:, 1]] - skin[tri[:, 0]], skin[tri[:, 2]] - skin[tri[:, 0]]
    d = P - MIDDLE; r = np.linalg.norm(d, axis=1); up = np.arccos(d[:, 2] / r); round_ = np.arctan2(d[:, 0], -d[:, 1])   # 0 in front
    way = lambda up, a: np.stack([np.sin(up) * np.sin(a), -np.sin(up) * np.cos(a), np.cos(up)], -1)
    T = G['of'][G['tri']].reshape(-1, 3); es = np.sort(T[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2), 1); eu, c = np.unique(es, axis=0, return_counts=True); beside = {}
    for a_, b_ in eu[c == 1]: beside.setdefault(a_, []).append(b_); beside.setdefault(b_, []).append(a_)
    # The edge as it is, and where it is to be, all round.
    A = np.linspace(-np.pi, np.pi, 181)[:-1]; edge = np.array([up[np.abs((round_ - a + np.pi) % (2 * np.pi) - np.pi) < .2].min() for a in A]); ease = lambda v: sum(np.roll(v, k) * w for k, w in ((-2, .1), (-1, .2), (0, .4), (1, .2), (2, .1)))
    if name != 'polo':
        # One plain edge: the highest of those where the cloth ends.
        left, loops = set(beside), []
        while left:
            go, l = [left.pop()], []
            while go: v = go.pop(); l.append(v); go += [w for w in beside[v] if w in left]; left -= set(beside[v])
            loops.append(l)
        top = max(loops, key=lambda l: P[l, 2].mean()); o = np.argsort(round_[top]); ring = np.array(top)[o]; edge = np.interp(A, np.r_[round_[ring] - 2 * np.pi, round_[ring], round_[ring] + 2 * np.pi], np.tile(up[ring], 3))
    else: edge = ease(ease(edge))
    front, side, back, close = NECK[name]; steps = np.radians(np.arange(8, 88, 1.)); want = []
    for a in A:
        c = np.cos(a); z = side + (front - side) * max(c, 0) ** 1.6 + (back - side) * max(-c, 0) ** 1.6
        far, _ = hits(way(steps, np.full(len(steps), a)), skin, tri, E1, E2); high = MIDDLE[2] + far[:, 0] * np.cos(steps); low = np.nonzero(high < z)[0]; want.append(steps[low[0]] if len(low) else steps[-1])
    want = np.array(want)
    for _ in range(60): want = ease(want)
    want = np.minimum(want, edge); at = lambda v, a: np.interp(a, np.r_[A, np.pi], np.r_[v, v[0]])
    mine = up < FAR; e, w, u = at(edge, round_[mine]), at(want, round_[mine]), up[mine]; s = np.clip((u - e) / (FAR - e), -.3, 1); now = u - (e - w) * (1 - np.maximum(s, 0)) ** 1.6
    print(name, 'edge', np.degrees(edge[::22]).round(), 'to', np.degrees(want[::22]).round())
    high = r[mine] - hits(way(u, round_[mine]), skin, tri, E1, E2)[0][:, 0]; (to, _), a = (hits(way(now, round_[mine]), skin, tri, E1, E2), round_[mine])
    hug = 1 - (1 - close) * (1 - np.clip(s, 0, 1)) ** 2; P2 = P.copy(); P2[mine] = MIDDLE + way(now, a) * (to[:, 0] + np.maximum(high * hug, .0065))[:, None]
    # The line of the edge, smoothed where it is no corner that was cut.
    line = [v for v, l in beside.items() if len(l) == 2 and mine[v]]
    for share in (.5, -.52) * 6:
        was = P2.copy()
        for v in line:
            a_, b_ = was[beside[v][0]], was[beside[v][1]]; x, y = a_ - was[v], b_ - was[v]; cos = x @ y / (np.linalg.norm(x) * np.linalg.norm(y) + 1e-12)
            if cos < -.35: P2[v] = was[v] + share * ((a_ + b_) / 2 - was[v])
    # Kept by the nearest triangle of the skin, as it was before.
    mid = skin[tri].mean(1); R, Q, O, bone, hold = ref.copy(), part.copy(), off.copy(), G['bone'].reshape(-1, 4).copy(), G['hold'].reshape(-1, 4).copy(); bb, bh = B['bone'].reshape(-1, 4), B['hold'].reshape(-1, 4)
    for v in np.nonzero(np.linalg.norm(P2 - P, axis=1) > 1e-5)[0]:
        best = None
        for t in np.argsort(((mid - P2[v]) ** 2).sum(1))[:24]:
            a_, e1, e2 = skin[tri[t, 0]], E1[t], E2[t]; m = np.array([[e1 @ e1, e1 @ e2], [e1 @ e2, e2 @ e2]]); g = np.linalg.solve(m, [e1 @ (P2[v] - a_), e2 @ (P2[v] - a_)]); b = np.clip([1 - g.sum(), *g], 0, 1); b /= b.sum(); q = b @ skin[tri[t]]; l = np.linalg.norm(P2[v] - q)
            if best is None or l < best[0]: best = (l, t, b, q)
        _, t, b, q = best; R[v], Q[v], O[v] = tri[t], b, P2[v] - q; by = {}
        for c_, share in zip(tri[t], b):
            for k in range(4): by[bb[c_, k]] = by.get(bb[c_, k], 0) + share * bh[c_, k]
        four = sorted(by.items(), key=lambda x: -x[1])[:4]; four += [(0, 0)] * (4 - len(four)); bone[v] = [x for x, _ in four]; hold[v] = [round(x) for _, x in four]
    for key, v in (('ref', R), ('part', Q), ('off', O), ('bone', bone), ('hold', hold)):
        kind, start, _ = head['parts'][key]; data = v.astype(KINDS[kind]).tobytes(); raw[4 + n + start:4 + n + start + len(data)] = data
    # Its head, with room kept so that what follows stands where it stood.
    head['neck'] = 1; text = json.dumps(head, separators=(',', ':')).encode(); more = len(text); text += b' ' * (-(4 + more) % 4); path.write_bytes(struct.pack('<I', len(text)) + text + raw[4 + n:]); print(' moved', int(mine.sum()), 'most', round(float(np.linalg.norm(P2 - P, axis=1).max() * 1000)), 'mm')

if __name__ == '__main__':
    for g in NECK: fit(g)
