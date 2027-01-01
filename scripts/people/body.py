"""Makes apps/desktop/src/assets/people/ from MakeHuman's own files, all released as CC0.

    python3 scripts/people/body.py <mpfb2>/src/mpfb/data <packs> [only these things worn]

`mpfb2` is https://github.com/makehumancommunity/mpfb2: the body, its shapes, its bones and what each holds. `packs` is
a folder with the CC0 packs from https://static.makehumancommunity.org/assets/assetpacks.html unpacked in it. A thing
whose own file does not say CC0 stops the script: some files in those packs still carry an older licence.

body.bin: a length, a JSON head, then the parts the head lists. The scene's axes: metres, z up, facing -y.
Each thing worn is a file like it, hung on the body's corners, with a picture beside it.
"""
import glob, gzip, json, re, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

DATA, PACKS = Path(sys.argv[1]), Path(sys.argv[2])
OUT = Path(__file__).parents[2] / 'apps/desktop/src/assets/people'
SYS = 'makehuman_system_assets'
WORN = {
    # name: (file, kind, as it is called)
    'tee': ('shirts01/clothes/elvs_crude_t-shirt_male', 'top', 'T-shirt'),
    'tee-fitted': ('shirts01/clothes/joepal_crude_t-shirt_female', 'top', 'Fitted T-shirt'),
    'polo': ('shirts01/clothes/namuhekam_male_polo_shirt', 'top', 'Polo shirt'),
    'sweater': ('shirts01/clothes/toigo_fisherman_sweater', 'top', 'Sweater'),
    'trousers': ('pants01/clothes/toigo_wool_pants', 'bottom', 'Trousers'),
    'cargo': ('pants01/clothes/cortu_cargo_pants', 'bottom', 'Cargo trousers'),
    'skirt': ('skirts01/clothes/toigo_long_full_skirt', 'bottom', 'Long skirt'),
    'jacket': (f'{SYS}/clothes/male_casualsuit05', 'outfit', 'Jacket and jeans'),
    'shirt': (f'{SYS}/clothes/male_casualsuit03', 'outfit', 'Shirt and jeans'),
    'denim': (f'{SYS}/clothes/male_casualsuit01', 'outfit', 'Denim'),
    'overalls': (f'{SYS}/clothes/male_worksuit01', 'outfit', 'Overalls'),
    'suit': (f'{SYS}/clothes/male_elegantsuit01', 'outfit', 'Suit'),
    'blouse': (f'{SYS}/clothes/female_elegantsuit01', 'outfit', 'Blouse and skirt'),
    'loafers': (f'{SYS}/clothes/shoes01', 'shoes', 'Loafers'),
    'dress-shoes': (f'{SYS}/clothes/shoes03', 'shoes', 'Dress shoes'),
    'trainers': (f'{SYS}/clothes/shoes05', 'shoes', 'Trainers'),
    'ankle-boots': ('shoes01/clothes/toigo_ankle_boots_male', 'shoes', 'Ankle boots'),
    'flats': ('shoes01/clothes/toigo_ballet_flats', 'shoes', 'Flats'),
    'fedora': (f'{SYS}/clothes/fedora01', 'hat', 'Fedora'),
    'short': (f'{SYS}/hair/short02', 'hair', 'Short'), 'cropped': (f'{SYS}/hair/short01', 'hair', 'Cropped'), 'swept': (f'{SYS}/hair/short04', 'hair', 'Swept'),
    'pixie': (f'{SYS}/hair/short03', 'hair', 'Pixie'), 'afro': (f'{SYS}/hair/afro01', 'hair', 'Afro'), 'bob': (f'{SYS}/hair/bob01', 'hair', 'Bob'),
    'long': (f'{SYS}/hair/long01', 'hair', 'Long'), 'ponytail': (f'{SYS}/hair/ponytail01', 'hair', 'Ponytail'), 'braid': (f'{SYS}/hair/braid01', 'hair', 'Braid'),
    'eyes': (f'{SYS}/eyes/high-poly', 'eyes', 'Eyes'), 'brows': (f'{SYS}/eyebrows/eyebrow001', 'brows', 'Brows'), 'lashes': (f'{SYS}/eyelashes/eyelashes01', 'lashes', 'Lashes'),
}
SKINS = {f'{tone}-{sex}-{age}': f'{SYS}/skins/{a}_{t}_{s}' for tone, t in (('light', 'caucasian'), ('tan', 'asian'), ('dark', 'african')) for sex, s in (('m', 'male'), ('f', 'female')) for age, a in (('young', 'young'), ('middle', 'middleage'), ('old', 'old'))}
FACE = {
    'noseWide': 'nose/nose-scale-horiz', 'noseLong': 'nose/nose-scale-vert', 'noseOut': 'nose/nose-scale-depth', 'noseHump': 'nose/nose-hump',
    'mouthWide': 'mouth/mouth-scale-horiz', 'lips': 'mouth/mouth-scale-vert', 'chinLong': 'chin/chin-height', 'chinWide': 'chin/chin-width', 'jaw': 'chin/chin-bones',
    'headWide': 'head/head-scale-horiz', 'headLong': 'head/head-scale-vert', 'cheeks': 'cheek/*-cheek-volume', 'eyesBig': 'eyes/*-eye-scale', 'eyesTurn': 'eyes/*-eye-corner1', 'eyesApart': 'eyes/*-eye-trans', 'ears': 'ears/*-ear-scale',
}

obj = lambda p: open(p, errors='ignore').read().split('\n')
def shape_of(path):
    """An obj's corners, its uvs, and its faces as (corner, uv) pairs, by group."""
    V, T, faces, group = [], [], {}, ''
    for l in obj(path):
        w = l.split()
        if not w: continue
        if w[0] == 'v': V.append([float(x) for x in w[1:4]])
        elif w[0] == 'vt': T.append([float(x) for x in w[1:3]])
        elif w[0] == 'g': group = w[1] if len(w) > 1 else ''
        elif w[0] == 'f': faces.setdefault(group, []).append([(int(c.split('/')[0]) - 1, int(c.split('/')[1]) - 1 if '/' in c and c.split('/')[1] else 0) for c in w[1:]])
    return np.array(V), np.array(T or [[0, 0]]), faces
def drawn(faces, T):
    """Corners as they are drawn: one for each corner and uv that go together; triangles over them."""
    seen, of, uv, tri = {}, [], [], []
    for f in faces:
        k = []
        for c in f:
            if c not in seen: seen[c] = len(of); of.append(c[0]); uv.append([T[c[1]][0], 1 - T[c[1]][1]])
            k.append(seen[c])
        for i in range(1, len(k) - 1): tri.append([k[0], k[i], k[i + 1]])
    return np.array(of), np.array(uv), np.array(tri)
ours = lambda v: np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1) * 0.1

class File:
    def __init__(self): self.head, self.parts, self.size = {}, [], 0
    def add(self, name, a, kind):
        b = np.ascontiguousarray(a).astype(kind).tobytes(); b += b'\0' * (-len(b) % 4)
        self.head.setdefault('parts', {})[name] = [{'<f4': 'f32', '<u2': 'u16', '<i2': 'i16', '<u4': 'u32', 'u1': 'u8'}[kind], self.size, int(np.size(a))]
        self.parts.append(b); self.size += len(b)
    def write(self, path):
        h = json.dumps(self.head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
        path.write_bytes(struct.pack('<I', len(h)) + h + b''.join(self.parts)); return path.stat().st_size

base, uv, faces = shape_of(DATA / '3dobjs/base.obj'); N = len(base)
def target(path):
    path = DATA / 'targets' / path
    rows = [l.split() for l in gzip.open(str(path) + '.target.gz', 'rt') if l.strip() and l[0] != '#']
    return np.array([int(r[0]) for r in rows], int), ours(np.array([[float(x) for x in r[1:4]] for r in rows]).reshape(-1, 3))
f = File()
f.add('base', ours(base), '<f4')
of, t, tri = drawn(faces['body'], uv)
f.add('of', of, '<u2'); f.add('uv', t, '<f4'); f.add('tri', tri, '<u4')
f.head['shapes'] = {}
def shape(name, sets):
    all_ = np.zeros((N, 3))
    for s in sets: i, d = target(s); all_[i] += d
    i = np.nonzero(np.abs(all_).max(1) > 1.5e-4)[0]; most = float(np.abs(all_[i]).max()) if len(i) else 1
    f.head['shapes'][name] = round(most, 7)
    f.add(f'{name}.i', i, '<u2'); f.add(f'{name}.d', np.round(all_[i] / most * 32767), '<i2')
for sex in ('male', 'female'):
    for age in ('young', 'old'):
        for tone, t_ in (('light', 'caucasian'), ('tan', 'asian'), ('dark', 'african')): shape(f'{sex}-{age}-{tone}', [f'macrodetails/{t_}-{sex}-{age}'])
        for m in ('min', 'average', 'max'):
            for w in ('min', 'average', 'max'): shape(f'{sex}-{age}-{m}-{w}', [f'macrodetails/universal-{sex}-{age}-{m}muscle-{w}weight'])
        for h in ('min', 'max'): shape(f'{sex}-{age}-{h}height', [f'macrodetails/height/{sex}-{age}-averagemuscle-averageweight-{h}height'])
def pair(stem):
    """The two ways a slider goes, by the names MakeHuman gives them."""
    got = sorted(x[:-len('.target.gz')] for x in glob.glob(str(DATA / 'targets' / (stem + '-*.target.gz'))))
    ends = [('decr', 'incr'), ('in', 'out'), ('down', 'up'), ('narrow', 'wide'), ('less', 'more')]
    for a, b in ends:
        lo, hi = [x for x in got if x.endswith('-' + a)], [x for x in got if x.endswith('-' + b)]
        if lo and hi and len(lo) == len(hi): return [[str(Path(x).relative_to(DATA / 'targets')) for x in k] for k in (lo, hi)]
    raise SystemExit(f'{stem}: {got}')
for name, stem in FACE.items():
    lo, hi = pair(stem); shape(f'{name}-', lo); shape(f'{name}+', hi)
f.head['units'] = sorted(Path(x).name[:-len('.target.gz')] for x in glob.glob(str(DATA / 'targets/expression/units/caucasian/*.target.gz')))
for u in f.head['units']: shape(f'face:{u}', [f'expression/units/caucasian/{u}'])

# The bones: where each starts and ends, from the corners round its joints; and the four that hold each corner most.
rig, hold = json.load(open(DATA / 'rigs/standard/rig.game_engine.json')), json.load(open(DATA / 'rigs/standard/weights.game_engine.json'))['weights']
groups = json.load(open(DATA / 'mesh_metadata/basemesh_vertex_groups.json'))
def cube(end):
    assert end['strategy'] in ('CUBE', 'MEAN', 'VERTEX', 'XYZ'), end
    if end['strategy'] == 'CUBE': return [i for a, b in groups[end['cube_name']] for i in range(a, b + 1)]
    return end.get('vertex_indices') or [end['vertex_index']]
names = list(rig); f.head['bones'] = [{'name': n, 'on': names.index(rig[n]['parent']) if rig[n]['parent'] else -1, 'from': cube(rig[n]['head']), 'to': cube(rig[n]['tail'])} for n in names]
W = np.zeros((N, len(names)))
for n, l in hold.items():
    for i, w in l: W[i, names.index(n)] = w
def four(W):
    top = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, top, 1); s = w.sum(1, keepdims=True); w = np.where(s > 0, w / np.maximum(s, 1e-9), [[1, 0, 0, 0]]); return top, np.round(w * 255)
top, w = four(W); f.add('bone', top, 'u1'); f.add('hold', w, 'u1')
f.head['skins'] = list(SKINS)
print('body', f.write(OUT / 'body.bin'))

def material(path):
    d = {}
    for l in obj(path):
        w_ = l.split()
        if len(w_) > 1: d[w_[0]] = w_[1]
    return d
lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)
PLAIN = {}
def picture(src, name, size, grey=False, clear=False, over=None, plain=False):
    im = Image.open(src); im = im.convert('RGBA' if clear else 'RGB')
    if over is not None and not clear:
        # Beyond the edges of its pieces the picture goes on as it is at the edge, so no seam shows what lies between them.
        if max(im.size) > 2048: im = im.resize((round(im.width * 2048 / max(im.size)), round(im.height * 2048 / max(im.size))), Image.LANCZOS)
        uv, tri = over; mask = Image.new('L', im.size); d = ImageDraw.Draw(mask)
        for t in tri.reshape(-1, 3): d.polygon([(float(uv[i][0] % 1.0000001) * im.width, float(uv[i][1] % 1.0000001) * im.height) for i in t], fill=255)
        a, on = np.asarray(im), np.asarray(mask) > 0
        near = ndimage.distance_transform_edt(~on, return_distances=False, return_indices=True); a = a[near[0], near[1]]
        if plain:
            # Cloth of one color takes any other: the picture keeps the weave, and the color it was is given beside it.
            c = lin(a / 255.); mean = c[on].mean(0); light = c @ [.2126, .7152, .0722]; light = light / light[on].mean(); bright = min(.62, .95 / np.percentile(light[on], 99)); k = np.clip(light * bright, 0, 1)
            PLAIN[name] = '#%02x%02x%02x' % tuple(int(round(v)) for v in srgb(np.clip(mean / bright, 0, 1)) * 255); a = np.repeat((srgb(k) * 255)[..., None], 3, -1).astype('uint8')
        im = Image.fromarray(a)
    if grey:
        # Hair takes any color: its picture keeps only how light each strand is.
        a = np.asarray(im).astype(float); k = a[..., :3].max(-1); on = a[..., 3] > 40; lo, hi = np.percentile(k[on], [2, 98]); k = np.clip((k - lo) / max(1, hi - lo), 0, 1) * 175 + 70
        # Fine hairs, as the brows', are drawn whole or not at all.
        if name in ('brows', 'lashes'): a[..., 3] = np.clip(a[..., 3] * 2.2, 0, 255)
        im = Image.fromarray(np.dstack([k, k, k, a[..., 3]]).astype('uint8'), 'RGBA')
    if max(im.size) > size: im = im.resize((round(im.width * size / max(im.size)), round(im.height * size / max(im.size))), Image.LANCZOS)
    im.save(OUT / f'{name}.webp', quality=82, method=6); return (OUT / f'{name}.webp').stat().st_size
# Of one color all over, so another can be chosen.
ONE_COLOUR = {'tee', 'tee-fitted', 'polo', 'sweater', 'trousers', 'cargo', 'skirt', 'loafers', 'dress-shoes', 'ankle-boots', 'flats', 'fedora'}
BODY, SKIN = ours(base), of[tri].reshape(-1, 3)
def covered(V, tris, far=.045):
    n = np.zeros_like(BODY); a, b, c = (BODY[SKIN[:, k]] for k in range(3)); x = np.cross(b - a, c - a)
    for k in range(3): np.add.at(n, SKIN[:, k], x)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    p0 = V[tris[:, 0]]; e1, e2 = V[tris[:, 1]] - p0, V[tris[:, 2]] - p0; mid = p0 + (e1 + e2) / 3; wide = np.linalg.norm(np.stack([p0, p0 + e1, p0 + e2]) - mid, axis=2).max(0)
    under = np.zeros(len(BODY), bool); lo, hi = V.min(0) - far, V.max(0) + far
    for i in np.unique(SKIN):
        if (BODY[i] < lo).any() or (BODY[i] > hi).any(): continue
        near = np.linalg.norm(mid - BODY[i], axis=1) < wide + far; o, d = BODY[i] - n[i] * .004, n[i]
        q, a1, a2 = p0[near], e1[near], e2[near]; h = np.cross(d, a2); det = (a1 * h).sum(1); ok = abs(det) > 1e-14; f_ = 1 / np.where(ok, det, 1); s_ = o - q
        u = f_ * (s_ * h).sum(1); w_ = np.cross(s_, a1); v = f_ * (w_ @ d); t_ = f_ * (a2 * w_).sum(1)
        under[i] = (ok & (u > -.02) & (v > -.02) & (u + v < 1.02) & (t_ > 0) & (t_ < far)).any()
    edge = {int(i) for t3 in SKIN if not under[t3].all() for i in t3}
    return [int(i) for i in np.nonzero(under)[0] if int(i) not in edge]
SKIN_UV = (t, np.asarray(tri))
total, wear = 0, {}
if sys.argv[3:]: wear = json.loads((OUT / 'worn.json').read_text())
for name, (path, kind, called) in WORN.items():
    if sys.argv[3:] and name not in sys.argv[3:]: continue
    folder = PACKS / path; clo = next(folder.glob('*.mhclo')); text = clo.read_text(errors='ignore'); top_ = text[:text.index('\nverts ')]
    if not re.search(r'released as CC0|licen[sc]e:?\s+CC-?0|- CC0', top_) or 'AGPL' in top_ and 'released as CC0' not in top_: raise SystemExit(f'{clo} does not say CC0')
    V, T, fs = shape_of(next(folder.glob('*.obj')))
    of, t, tri = drawn([x for g in fs.values() for x in g], T)
    rows, hide, part = [], [], None
    for l in text.split('\n'):
        k = l.split()
        if not k: continue
        if k[0] == 'verts': part = 'verts'
        elif k[0] == 'delete_verts': part = 'hide'
        elif re.match(r'^[a-z]', k[0]): part = part if part == 'verts' and not rows else None
        elif part == 'verts': rows.append([float(x) for x in k])
        elif part == 'hide':
            i = 0
            while i < len(k):
                if i + 2 < len(k) and k[i + 1] == '-': hide += range(int(k[i]), int(k[i + 2]) + 1); i += 3
                else: hide.append(int(k[i])); i += 1
    rows = [r[:9] if len(r) >= 9 else [r[0], r[0], r[0], 1, 0, 0, 0, 0, 0] for r in rows]; R = np.array(rows); assert len(R) == len(V), (name, len(R), len(V))
    refs = R[:, :3].astype(int)
    # How its offsets grow with the body: along each axis, the way between two corners against what it was.
    scale = [re.search(rf'^{a}_scale (\d+) (\d+) ([\d.]+)', text, re.M) for a in 'xyz']
    g = File(); g.head = {'kind': kind, 'name': called, 'scale': [[int(m[1]), int(m[2]), round(float(m[3]) * .1, 6)] if m else [0, 0, 0] for m in (scale[0], scale[2], scale[1])]}
    g.add('ref', refs, '<u2'); g.add('part', R[:, 3:6], '<f4'); g.add('off', ours(R[:, 6:9]), '<f4')
    g.add('of', of, '<u2'); g.add('uv', t, '<f4'); g.add('tri', tri, '<u2')
    b, w = four(sum(W[refs[:, k]] * np.clip(R[:, 3 + k:4 + k], 0, 1) for k in range(3))); g.add('bone', b, 'u1'); g.add('hold', w, 'u1')
    # The skin right under the cloth is left out as well, up to one corner short of its edge.
    if kind in ('top', 'bottom', 'outfit', 'shoes') and name != 'skirt':
        s = np.array([abs(BODY[a, k] - BODY[b_, k]) / w0 if w0 else 1 for k, (a, b_, w0) in enumerate(g.head['scale'])])
        hide += covered((BODY[refs] * R[:, 3:6, None]).sum(1) + ours(R[:, 6:9]) * s, of[tri].reshape(-1, 3))
    if hide: g.add('hide', sorted({i for i in hide if i < N}), '<u2')
    m = material(next(folder.glob('*.mhmat'))) if kind != 'eyes' else {}
    size = g.write(OUT / f'{name}.bin'); src = folder / m['diffuseTexture'] if m else None
    if kind == 'eyes': pics = [picture(PACKS / SYS / f'eyes/materials/{c}_eye.png', f'eyes-{c}', 512, clear=True) for c in ('blue', 'brown', 'green', 'grey')]
    else: pics = [picture(src, name, 1024 if kind != 'brows' else 512, kind in ('hair', 'brows', 'lashes'), kind in ('hair', 'brows', 'lashes'), (t, np.asarray(tri)), name in ONE_COLOUR)]
    total += size + sum(pics); wear[name] = {'kind': kind, 'name': called, **({'colour': PLAIN[name]} if name in PLAIN else {})}; print(name, len(V), size, pics, len(hide))
for name, path in ({} if sys.argv[3:] else SKINS).items():
    src = [x for x in (PACKS / path).glob('*.png')][0]; total += picture(src, f'skin-{name}', 1024, over=SKIN_UV)
(OUT / 'worn.json').write_text(json.dumps(wear, indent=1) + '\n')
print('things and pictures', total)
