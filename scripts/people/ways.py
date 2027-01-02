"""Makes crates/mobius-play/ways/<name>.way, the ways people move in Play, from the 100STYLE dataset (Ian Mason, CC BY
4.0), and for running faster than it was filmed, from the run among 3D's own moves (Quaternius, CC0).

    python3 -I scripts/people/ways.py <folder with Neutral_FW.npz …> [relaxed …]

The .npz are 100STYLE as https://huggingface.co/datasets/seu-zuxing/100STYLE-SOMA has it (CC BY 4.0): each bone's turn
from a figure with its arms straight out, y up, facing +z, 30 a second. A .way is a length, a JSON head, then 16-bit
numbers, for each frame: three for how the ground under it moves (across and ahead, in leg lengths a second, and turning,
in radians a second), three for where the hips are over it (in leg lengths), which feet are down, and three for each
bone: its turn from how it stands at rest, as the ground under it faces. Each number is how far it is from the same one a
frame before, and all the low bytes come before all the high ones, which packs to a third.
"""
import json, struct, sys
from pathlib import Path
import numpy as np

FPS = 30
ROOT = Path(__file__).parents[2]
OUT = ROOT / 'crates/mobius-play/ways'
BONES = ['Hips', 'Spine1', 'Spine2', 'Chest', 'Neck1', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftLeg', 'LeftShin', 'LeftFoot', 'LeftToeBase', 'RightLeg', 'RightShin', 'RightFoot', 'RightToeBase']
UP = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20]
OURS = ['hips', 'spine.001', 'spine.002', 'spine.003', 'neck', 'head'] + [f'{b}.{s}' for s in 'LR' for b in ('shoulder', 'upper_arm', 'forearm', 'hand')] + [f'{b}.{s}' for s in 'LR' for b in ('thigh', 'shin', 'foot', 'toe')]
LF, LT, RF, RT, LL, RL = 16, 17, 20, 21, 14, 18
# How many frames of each kind a way keeps at most.
KEEP = {'TR1': 2100, 'FW': 900, 'FR': 750, 'SW': 600, 'SR': 450, 'BW': 450, 'ID': 240}
PIECE = 75

def mul(a, b):
    x, y, z, w = np.moveaxis(a, -1, 0); p, q, r, s = np.moveaxis(b, -1, 0)
    return np.stack([w*p + x*s + y*r - z*q, w*q - x*r + y*s + z*p, w*r + x*q - y*p + z*s, w*s - x*p - y*q - z*r], -1)
back = lambda q: q * np.array([-1, -1, -1, 1])
def turn(q, v):
    u, w = q[..., :3], q[..., 3:]; t = 2 * np.cross(u, v)
    return v + w * t + np.cross(u, t)
unit = lambda q: q / np.linalg.norm(q, axis=-1, keepdims=True)
def about(axis, a):
    a = np.asarray(a, float) / 2
    return np.concatenate([np.sin(a)[..., None] * np.array(axis, float), np.cos(a)[..., None]], -1)
def smooth(v, seconds):
    r = int(seconds * FPS * 3) + 1; k = np.exp(-.5 * (np.arange(-r, r + 1) / (seconds * FPS)) ** 2); k /= k.sum()
    pad = np.concatenate([2 * v[:1] - v[r:0:-1], v, 2 * v[-1:] - v[-2:-r - 2:-1]]) if len(v) > r + 1 else np.pad(v, [(r, r)] + [(0, 0)] * (v.ndim - 1), 'edge')
    return np.stack([np.convolve(c, k, 'valid') for c in pad.reshape(len(pad), -1).T], -1).reshape(v.shape)
def near(a, b): return np.where((a * b).sum(-1, keepdims=True) < 0, -a, a)
def mix(a, b, w): return unit(a * (1 - w) + near(b, a) * w)

class Shape:
    """The figure's own size, in leg lengths."""
    def __init__(self, rest):
        leg = np.linalg.norm(rest[15] - rest[14]) + np.linalg.norm(rest[16] - rest[15])
        self.leg, self.at = leg, rest / leg
    def joints(self, hips, D):
        P = [hips]
        for j in range(1, len(BONES)): P.append(P[UP[j]] + turn(D[:, UP[j]], self.at[j] - self.at[UP[j]]))
        return np.stack(P, 1)

def grounded(shape, hips, D, face=None):
    """A film's frames as they stand on the ground under them: how it moves, the hips over it, the turns and the feet."""
    J = shape.joints(hips, D)
    if face is None:
        ahead = turn(D[:, 0], np.array([0, 0, 1.])) + turn(D[:, 3], np.array([0, 0, 1.]))
        face = smooth(np.unwrap(np.arctan2(ahead[:, 0], ahead[:, 2])), .3)
    at = smooth(hips[:, [0, 2]], .22)
    off = about([0, 1, 0], -face)
    v = np.gradient(at, axis=0) * FPS
    v = turn(off, np.stack([v[:, 0], 0 * face, v[:, 1]], 1))
    w = np.gradient(face) * FPS
    own = turn(off, np.stack([hips[:, 0] - at[:, 0], hips[:, 1], hips[:, 2] - at[:, 1]], 1))
    toes = J[:, [LT, RT]]; floor = np.percentile(toes[..., 1].min(1), 10)
    own[:, 1] += shape.at[LT][1] - floor
    fast = np.linalg.norm(np.gradient(smooth(toes, .03), axis=0) * FPS, axis=-1)
    down = (fast < .55) & (toes[..., 1] < floor + .09)
    return {'ground': np.stack([v[:, 0], v[:, 2], w], 1), 'hips': own, 'turns': mul(off[:, None], D), 'down': down}

def film(path, rest=[None]):
    d = np.load(path, allow_pickle=False); names = d['joint_names'].tolist(); par = d['joint_parents']
    a = d['poses'].astype(float); n = np.linalg.norm(a, axis=-1, keepdims=True); q = np.concatenate([a / np.maximum(n, 1e-9) * np.sin(n / 2), np.cos(n / 2)], -1)
    G = [q[:, 0]]
    for j in range(1, len(names)): G.append(mul(G[par[j]], q[:, j]))
    i = [names.index(b) for b in BONES]; low = float(d['rest_ground_y'])
    shape = Shape(d['rest_joints'][i].astype(float) - [0, low, 0])
    return shape, d['transl'].astype(float) / shape.leg, np.stack([G[k] for k in i], 1)

def ready(name):
    b = (ROOT / 'apps/desktop/src/assets/people/moves.bin').read_bytes(); n = struct.unpack('<I', b[:4])[0]; h = json.loads(b[4:4 + n])
    m = next(m for m in h['moves'] if m['name'] == name); wide = 4 + 4 * len(h['bones'])
    rows = np.frombuffer(b, '<i2', offset=4 + n).reshape(-1, wide)[m['at']:m['at'] + m['frames']].astype(float)
    flip = lambda v: np.stack([v[..., 0], v[..., 2], -v[..., 1]], -1)
    T = (rows[:, 4:] / 32767).reshape(len(rows), -1, 4)[:, [h['bones'].index(o) for o in OURS]]
    return flip(rows[:, :3] / 8192), unit(np.concatenate([flip(T[..., :3]), T[..., 3:]], -1)), m.get('pace', 0)

def round_(Q, H, count=32):
    """One round of a step, `count` moments of it, from where the left foot comes past the right."""
    t = np.linspace(0, len(H) - 1, count, endpoint=False); i = t.astype(int); u = (t - i)[:, None]
    return mix(Q[i], Q[i + 1], u[..., None]), H[i] * (1 - u) + H[i + 1] * u
def passes(shape, hips, D):
    J = shape.joints(hips, D); s = smooth(J[:, LF, 2] - J[:, RF, 2], .04)
    return np.where((s[:-1] < 0) & (s[1:] >= 0))[0] + 1

def own_run(shape, g):
    """The way's own run straight ahead, as one round of it."""
    v = g['ground']; cut = passes(shape, g['hips'], g['turns']); rounds = []
    for a, b in zip(cut, cut[1:]):
        if not 12 <= b - a <= 36 or b >= len(v): continue
        s = v[a:b]
        if abs(s[:, 2]).mean() < .7 and abs(s[:, 0]).mean() < .35 and s[:, 1].std() < .4: rounds.append((s[:, 1].mean(), b - a, round_(g['turns'][a:b + 1], g['hips'][a:b + 1])))
    if not rounds: return None
    rounds.sort(key=lambda r: -r[0]); rounds = rounds[:max(3, len(rounds) // 2)]
    Q = sum(near(r[2][0], rounds[0][2][0]) for r in rounds); H = sum(r[2][1] for r in rounds) / len(rounds)
    return float(np.mean([r[0] for r in rounds])), float(np.mean([r[1] for r in rounds])) / FPS, unit(Q), H

def made_runs(shape, mine):
    """Running faster than was filmed, and round bends: between the way's own run and a full one, leaning in."""
    H, Q, pace = ready('Jog_Fwd_Loop')
    H = H + [0, shape.at[0][1], 0]
    cut = passes(shape, np.tile(H[:-1], (3, 1)), np.tile(Q[:-1], (3, 1, 1)))[0] % (len(H) - 1)
    Q, H = np.roll(Q[:-1], -cut, 0), np.roll(H[:-1], -cut, 0); Q, H = round_(np.concatenate([Q, Q[:1]]), np.concatenate([H, H[:1]]))
    slow, long, q, h = mine; fast, quick = pace, .62
    out = []
    for w in (.25, .5, .75, 1.):
        v, secs = slow + (fast - slow) * w, long + (quick - long) * w
        b = h + (H - h) * w
        # The legs come to run as anyone's do; above them they stay who they are.
        part = np.full((len(BONES), 1), w); part[1:14] *= .5
        a = mix(q, Q, part)
        for bend in (0., .8, -.8, 1.8, -1.8):
            n = int(round(secs * FPS * 2)); t = (np.arange(n) / FPS / secs * 32) % 32; i = t.astype(int); u = (t - i)[:, None]
            T = mix(a[i], a[(i + 1) % 32], u[..., None]); P = b[i] * (1 - u) + b[(i + 1) % 32] * u
            lean = about([0, 0, 1], np.full(n, -np.arctan(v * shape.leg * bend / 9.81) * .36))
            # The head stays more upright, and looks into the bend.
            D = mul(lean[:, None], T); look = mul(about([0, 1, 0], np.full(n, bend * .12)), about([0, 0, 1], np.full(n, np.arctan(v * shape.leg * bend / 9.81) * .2)))
            D[:, 5] = mul(look, D[:, 5]); D[:, 4] = mix(D[:, 4], mul(look, D[:, 4]), .5)
            hip = turn(lean, P)
            # Leaning lifts one foot and sinks the other: whichever is the lower still stands on the ground.
            lower = lambda hip, D: shape.joints(hip, D)[:, [LT, RT], 1].min(1)
            hip[:, 1] -= smooth(np.tile(lower(hip, D) - lower(P, T), 3)[:, None], .05)[n:2 * n, 0]
            at = shape.joints(hip, D)[:, [LT, RT]]; toes = at[..., 1]
            # Down while it goes back under the body about as fast as the ground does.
            slips = abs((np.roll(at, -1, 0) - np.roll(at, 1, 0))[..., 2] * FPS / 2 + v)
            hip[:, 1] += shape.at[LT][1] - toes.min()
            out.append({'ground': np.tile([0., v, bend], (n, 1)), 'hips': hip, 'turns': D, 'down': (toes < toes.min() + .08) & (slips < .6 * v), 'round': True})
    return out

def pieces(g, most):
    """The parts of a film that are least like each other, whole seconds of it."""
    n = len(g['hips']); m = n // PIECE
    if n <= most: return [(0, n)]
    at = np.cumsum(g['ground'][:, 2]) / FPS
    F = []
    for k in range(m):
        s = slice(k * PIECE, (k + 1) * PIECE); v = g['ground'][s]
        F.append(np.concatenate([v[::15, 0], v[::15, 1], v[::15, 2] * .5]))
    F = np.array(F); took = [int(np.argmax(np.linalg.norm(F - F.mean(0), axis=1)))]; far = np.linalg.norm(F - F[took[0]], axis=1)
    while len(took) * PIECE < most: k = int(far.argmax()); took.append(k); far = np.minimum(far, np.linalg.norm(F - F[k], axis=1))
    took.sort(); runs = []
    for k in took:
        if runs and runs[-1][1] == k * PIECE: runs[-1][1] += PIECE
        else: runs.append([k * PIECE, (k + 1) * PIECE])
    return [tuple(r) for r in runs]

def way(folder, name):
    took, mine = [], None
    for kind, most in KEEP.items():
        p = Path(folder) / f'{name}_{kind}.npz'
        if not p.exists(): continue
        shape, hips, D = film(p); g = grounded(shape, hips, D)
        if kind == 'FR' or kind == 'FW': mine = own_run(shape, g) or mine
        for a, b in pieces(g, most): took.append({**{k: v[a:b] for k, v in g.items()}, 'kind': kind})
    made = made_runs(shape, mine) if mine else []
    return shape, took + made

def packed(rows):
    r = np.round(rows).clip(-32768, 32767).astype('<i2')
    d = np.diff(r, axis=0, prepend=np.zeros((1, r.shape[1]), '<i2')).astype('<i2').T.reshape(-1).view('u1')
    return d[::2].tobytes() + d[1::2].tobytes()

def write(name, shape, clips):
    rows, parts, at = [], [], 0
    for c in clips:
        n = len(c['hips']); q = np.where(c['turns'][..., 3:] < 0, -1, 1) * c['turns']
        rows.append(np.concatenate([c['ground'] * 2048, c['hips'] * 16384, (c['down'] @ [1, 2])[:, None], (q[..., :3] * 8191).reshape(n, -1)], 1)); parts.append([at, n, int(c.get('round', False))]); at += n
    head = json.dumps({'fps': FPS, 'bones': BONES, 'up': UP, 'rest': [[round(float(x), 4) for x in r] for r in shape.at], 'parts': parts}, separators=(',', ':')).encode(); head += b' ' * (-len(head) % 4)
    OUT.mkdir(exist_ok=True); f = OUT / f'{name}.way'
    f.write_bytes(struct.pack('<I', len(head)) + head + packed(np.concatenate(rows)))
    return f.stat().st_size, at

WAYS = [('relaxed', 'Neutral', 'Relaxed'), ('hurried', 'Rushed', 'In a hurry'), ('proud', 'Proud', 'Proud'), ('swagger', 'Strutting', 'With a swagger'), ('joyful', 'Elated', 'Joyful'), ('angry', 'Angry', 'Angry'), ('downcast', 'Depressed', 'Downcast'), ('old', 'Old', 'Old'), ('heavy', 'Heavyset', 'Heavy'), ('stiff', 'Stiff', 'Stiff'), ('limping', 'LimpLeft', 'Limping'), ('unsteady', 'Drunk', 'Unsteady'), ('careful', 'InTheDark', 'Feeling their way'), ('crouching', 'Crouched', 'Crouching'), ('tiptoe', 'Tiptoe', 'On tiptoe'), ('hands-in-pockets', 'HandsInPockets', 'Hands in pockets'), ('on-the-phone', 'OnPhoneRight', 'On the phone'), ('marching', 'March', 'Marching'), ('robot', 'Robot', 'Like a robot'), ('zombie', 'Zombie', 'Like a zombie')]

if __name__ == '__main__':
    for id, film_, name in WAYS:
        if sys.argv[2:] and id not in sys.argv[2:]: continue
        shape, clips = way(sys.argv[1], film_); mine = [c['ground'][0, 1] * shape.leg for c in clips if c.get('round')][::5]
        print(id, write(id, shape, clips), 'made runs m/s', np.round(mine, 1), flush=True)
    (OUT / 'ways.json').write_text('[\n' + ',\n'.join(json.dumps({'id': i, 'name': n, 'from': f}) for i, f, n in WAYS) + '\n]\n')
