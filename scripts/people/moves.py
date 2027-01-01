"""Makes apps/desktop/src/assets/people/moves.bin from Quaternius' Universal Animation Library (Standard, CC0).

    python3 scripts/people/moves.py AnimationLibrary_Godot_Standard.glb

Get the kit at https://quaternius.com/packs/universalanimationlibrary.html. Each bone is kept as its turn from how the
figure stands at rest (arms straight out), in the scene's axes (z up, facing -y), 30 frames a second. The file is a
length, a JSON head, then 16-bit numbers: for each frame the hips' place (in leg lengths), how high the lowest foot
is, and four numbers a bone.
"""
import json, struct, sys
from pathlib import Path
import numpy as np

FPS = 30
OUT = Path(__file__).parents[2] / 'apps/desktop/src/assets/people/moves.bin'
LEAVE = {'A_TPose', 'Roll_RM', 'Sword_Attack_RM', 'Pistol_Aim_Down', 'Pistol_Aim_Neutral', 'Pistol_Aim_Up'}
WIDTH = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

blob = Path(sys.argv[1]).read_bytes()
size = struct.unpack('<I', blob[12:16])[0]
gltf, data = json.loads(blob[20:20 + size]), blob[28 + size:]
def read(i):
    a = gltf['accessors'][i]; v = gltf['bufferViews'][a['bufferView']]
    assert a['componentType'] == 5126 and 'byteStride' not in v
    n = WIDTH[a['type']]
    return np.frombuffer(data, '<f4', a['count'] * n, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, n).astype(float)

def mul(a, b):
    x, y, z, w = np.moveaxis(a, -1, 0); p, q, r, s = np.moveaxis(b, -1, 0)
    return np.stack([w*p + x*s + y*r - z*q, w*q - x*r + y*s + z*p, w*r + x*q - y*p + z*s, w*s - x*p - y*q - z*r], -1)
back = lambda q: q * np.array([-1, -1, -1, 1])
def turn(q, v):
    u, w = q[..., :3], q[..., 3:]; t = 2 * np.cross(u, v)
    return v + w * t + np.cross(u, t)
def at(times, values, t, turns):
    i = np.clip(np.searchsorted(times, t, 'right') - 1, 0, len(times) - 1); j = np.minimum(i + 1, len(times) - 1)
    u = np.where(j > i, (t - times[i]) / np.maximum(times[j] - times[i], 1e-9), 0).clip(0, 1)[:, None]
    a, b = values[i], values[j]
    if not turns: return a + (b - a) * u
    b = np.where((a * b).sum(-1, keepdims=True) < 0, -b, b); q = a + (b - a) * u
    return q / np.linalg.norm(q, axis=-1, keepdims=True)

nodes, joints = gltf['nodes'], gltf['skins'][0]['joints']
parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
names = [nodes[j]['name'].removeprefix('DEF-') for j in joints]
order = []
def visit(n):
    if n in parent and parent[n] not in order: visit(parent[n])
    if n not in order: order.append(n)
for j in joints: visit(j)
def pose(tracks, t):
    """Every node's turn and place in the scene's axes, at the times t."""
    Q, P = {}, {}
    for n in order:
        node = nodes[n]; assert 'matrix' not in node and np.allclose(node.get('scale', 1), 1, atol=1e-3)
        q = at(*tracks[n, 'rotation'], t, True) if (n, 'rotation') in tracks else np.tile(node.get('rotation', [0, 0, 0, 1]), (len(t), 1)).astype(float)
        p = at(*tracks[n, 'translation'], t, False) if (n, 'translation') in tracks else np.tile(node.get('translation', [0, 0, 0]), (len(t), 1)).astype(float)
        up = parent.get(n)
        Q[n], P[n] = (mul(Q[up], q), P[up] + turn(Q[up], p)) if up is not None else (q, p)
    # glTF's y up, facing z, to z up, facing -y: a turn about x by a quarter.
    r = np.array([np.sqrt(.5), 0, 0, np.sqrt(.5)])
    return ({n: mul(mul(r, q), back(r)) for n, q in Q.items()}, {n: turn(np.tile(r, (len(t), 1)), p) for n, p in P.items()})

# At rest, as its skin was bound to it.
bind = read(gltf['skins'][0]['inverseBindMatrices']).reshape(-1, 4, 4)
def quat(m):
    w = np.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    if w > 1e-3: return np.array([(m[2, 1] - m[1, 2]) / 4 / w, (m[0, 2] - m[2, 0]) / 4 / w, (m[1, 0] - m[0, 1]) / 4 / w, w])
    val, vec = np.linalg.eigh((m + m.T) / 2); return np.append(vec[:, 2], 0)
r = np.array([np.sqrt(.5), 0, 0, np.sqrt(.5)])
rest_q, rest_p = {}, {}
for j, m in zip(joints, bind):
    g = np.linalg.inv(m.T); k = np.linalg.norm(g[:3, 0]); rest_q[j] = mul(mul(r, quat(g[:3, :3] / k)), back(r)); rest_p[j] = turn(r, g[:3, 3])
of = dict(zip(names, joints)); R = lambda n: rest_p[of[n]]
leg = np.linalg.norm(R('shin.L') - R('thigh.L')) + np.linalg.norm(R('foot.L') - R('shin.L'))
low_bones = ['foot.L', 'foot.R', 'toe.L', 'toe.R']

moves, rows, total = [], [], 0
for a in gltf['animations']:
    if a['name'] in LEAVE: continue
    tracks = {(c['target']['node'], c['target']['path']): (read(s['input'])[:, 0], read(s['output'])) for c in a['channels'] for s in [a['samplers'][c['sampler']]]}
    end = max(t[-1] for t, _ in tracks.values()); n = int(round(end * FPS)) + 1; t = np.arange(n) / FPS
    Q, P = pose(tracks, t)
    turns = np.stack([mul(Q[j], back(np.tile(rest_q[j], (n, 1)))) for j in joints], 1)
    # One frame's numbers next to the last one's: a turn and its opposite are the same turn.
    for f in range(1, n): turns[f] *= np.where((turns[f] * turns[f - 1]).sum(-1, keepdims=True) < 0, -1, 1)
    hips = (P[of['hips']] - R('hips')) / leg
    lows = np.stack([P[of[b]][:, 2] - R(b)[2] for b in low_bones], 1) / leg
    # How fast the ground goes by: the foot that is down goes back under the body at just that speed.
    feet = np.stack([P[of[b]][:, 1] for b in ('toe.L', 'toe.R')], 1); v = np.gradient(feet, 1 / FPS, axis=0) / leg; z = np.stack([P[of[b]][:, 2] for b in ('toe.L', 'toe.R')], 1)
    down = z < z.min() + 0.02
    pace = float(np.median(v[down])) if a['name'] in ('Walk_Loop', 'Walk_Formal_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Fwd_Loop') else 0
    moves.append({'name': a['name'], 'at': total, 'frames': n, **({'pace': round(pace, 4)} if pace else {})}); total += n
    rows.append(np.concatenate([hips * 8192, lows.min(1, keepdims=True) * 8192, (turns * 32767).reshape(n, -1)], 1))
head = json.dumps({'fps': FPS, 'bones': names, 'rest': {n: [round(float(x), 4) for x in R(n)] for n in names}, 'moves': moves}, separators=(',', ':')).encode()
head += b' ' * (-len(head) % 4)
OUT.write_bytes(struct.pack('<I', len(head)) + head + np.round(np.concatenate(rows)).clip(-32768, 32767).astype('<i2').tobytes())
print(OUT, OUT.stat().st_size, total, 'frames;', leg, [(m['name'], m['pace']) for m in moves if 'pace' in m])
print({n: R(n).round(2).tolist() for n in ('hips', 'spine.003', 'upper_arm.L', 'hand.L', 'foot.L', 'toe.L')})
