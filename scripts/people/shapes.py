"""Makes shapes.bin in apps/desktop/src/assets/people/: what every part of a person can be given by hand, from MakeHuman's own shapes (CC0).

    python3 scripts/people/shapes.py <mpfb2>/src/mpfb/data

A file like body.bin: for each name, `name-` and `name+`, the corners that move and by how much. `*` is the left and the
right; each side is kept too, as `name-l`, `name+r` and so on, where the two can differ.
"""
import glob, gzip, json, struct, sys
from pathlib import Path
import numpy as np

TARGETS = Path(sys.argv[1]) / 'targets'; OUT = Path(__file__).parents[2] / 'apps/desktop/src/assets/people'
SHAPES = {
    # Shoulders, chest and back
    'shoulders': 'torso/measure-shoulder-dist', 'chest': 'torso/measure-bust-circ', 'chestDeep': 'torso/torso-scale-depth', 'pecs': 'torso/torso-muscle-pectoral', 'back': 'torso/torso-muscle-dorsi', 'taper': 'torso/torso-vshape', 'torsoLong': 'torso/torso-scale-vert', 'bust': ('breast/female-young-averagemuscle-averageweight-mincup-averagefirmness', 'breast/female-young-averagemuscle-averageweight-maxcup-averagefirmness'),
    # Waist and hips
    'waist': 'torso/measure-waist-circ', 'belly': ('stomach/stomach-tone-incr', 'stomach/stomach-tone-decr'), 'pregnant': (None, 'stomach/stomach-pregnant-incr'), 'waistHigh': 'hip/hip-waist', 'hips': 'torso/measure-hips-circ', 'hipsWide': 'hip/hip-scale-horiz', 'seat': 'buttocks/buttocks-volume',
    # Neck
    'neckLong': 'neck/measure-neck-height', 'neckThick': 'neck/measure-neck-circ', 'doubleChin': 'neck/neck-double',
    # Arms and hands
    'upperArmLong': 'arms/measure-upperarm-length', 'foreArmLong': 'arms/measure-lowerarm-length', 'deltoids': 'arms/*-upperarm-shoulder-muscle', 'upperArmMuscle': 'arms/*-upperarm-muscle', 'upperArmThick': 'arms/*-upperarm-fat', 'foreArmMuscle': 'arms/*-lowerarm-muscle', 'foreArmThick': 'arms/*-lowerarm-fat',
    'wrists': 'hands/measure-wrist-circ', 'handsBig': 'hands/*-hand-scale', 'fingersLong': 'hands/*-hand-fingers-length', 'fingersThick': 'hands/*-hand-fingers-diameter',
    # Legs and feet
    'thighLong': 'legs/measure-upperleg-height', 'shinLong': 'legs/measure-lowerleg-height', 'thighMuscle': 'legs/*-upperleg-muscle', 'thighThick': 'legs/*-upperleg-fat', 'knees': 'legs/measure-knee-circ', 'calfMuscle': 'legs/*-lowerleg-muscle', 'calfThick': 'legs/*-lowerleg-fat', 'legsBow': 'legs/*-leg-valgus',
    'ankles': 'feet/measure-ankle-circ', 'feetBig': 'feet/*-foot-scale', 'feetWide': 'feet/*-foot-scale-horiz',
    # The face, finer than the features the body has
    'foreheadHigh': 'forehead/forehead-scale-vert', 'foreheadOut': 'forehead/forehead-trans', 'temples': 'forehead/forehead-temple', 'headDeep': 'head/head-scale-depth', 'faceFull': 'head/head-fat',
    'browsHigh': 'eyebrows/eyebrows-trans', 'browsTilt': 'eyebrows/eyebrows-angle', 'browsOut': ('eyebrows/eyebrows-trans-backward', 'eyebrows/eyebrows-trans-forward'),
    'eyesOpen': 'eyes/*-eye-height2', 'eyesHigh': ('eyes/*-eye-trans-down', 'eyes/*-eye-trans-up'), 'eyesInner': 'eyes/*-eye-corner2', 'lidFold': ('eyes/*-eye-eyefold-up', 'eyes/*-eye-eyefold-down'), 'eyeBags': 'eyes/*-eye-bag',
    'cheekBones': 'cheek/*-cheek-bones', 'cheeksHigh': 'cheek/*-cheek-trans', 'cheeksHollow': ('cheek/*-cheek-inner-incr', 'cheek/*-cheek-inner-decr'),
    'noseTip': 'nose/nose-point', 'noseTipWide': 'nose/nose-point-width', 'nostrils': 'nose/nose-flaring', 'noseCurve': 'nose/nose-curve', 'bridgeWide': 'nose/nose-width1', 'noseHigh': ('nose/nose-trans-down', 'nose/nose-trans-up'),
    'upperLip': 'mouth/mouth-upperlip-volume', 'lowerLip': 'mouth/mouth-lowerlip-volume', 'cupidsBow': 'mouth/mouth-cupidsbow', 'mouthCorners': 'mouth/mouth-angles', 'mouthHigh': ('mouth/mouth-trans-down', 'mouth/mouth-trans-up'), 'mouthOut': ('mouth/mouth-trans-backward', 'mouth/mouth-trans-forward'), 'laughLines': 'mouth/mouth-laugh-lines',
    'chinOut': 'chin/chin-prominent', 'chinCleft': 'chin/chin-cleft', 'jawOut': 'chin/chin-prognathism', 'jawDrop': 'chin/chin-jaw-drop',
    'earsOut': 'ears/*-ear-wing', 'earLobes': 'ears/*-ear-lobe', 'earsHigh': ('ears/*-ear-trans-down', 'ears/*-ear-trans-up'), 'earsPointed': (None, 'ears/*-ear-shape-pointed'),
}
ENDS = [('decr', 'incr'), ('out', 'in'), ('down', 'up'), ('concave', 'convex'), ('backward', 'forward')]
def find(stem):
    if isinstance(stem, tuple): return stem
    for a, b in ENDS:
        if all((TARGETS / (f'{stem}-{x}'.replace('*', 'l') + '.target.gz')).exists() for x in (a, b)): return f'{stem}-{a}', f'{stem}-{b}'
    return None
def target(path):
    rows = [l.split() for l in gzip.open(TARGETS / (path + '.target.gz'), 'rt') if l.strip() and l[0] != '#']
    d = np.array([[float(x) for x in r[1:4]] for r in rows]); return np.array([int(r[0]) for r in rows]), np.stack([d[:, 0], -d[:, 2], d[:, 1]], 1) * .1
head, parts, size = {'parts': {}, 'shapes': {}}, [], 0
def add(name, a, kind):
    global size
    b = np.ascontiguousarray(a).astype({'u16': '<u2', 'i16': '<i2', 'i8': 'i1'}[kind]).tobytes(); b += b'\0' * (-len(b) % 4); head['parts'][name] = [kind, size, int(np.size(a))]; parts.append(b); size += len(b)
def shape(name, paths):
    sum_ = {}
    for p in paths:
        for i, d in zip(*target(p)): sum_[int(i)] = sum_.get(int(i), 0) + d
    i = np.array(sorted(k for k, v in sum_.items() if np.abs(v).max() > 1.5e-4)); d = np.array([sum_[k] for k in i]); most = float(np.abs(d).max()); head['shapes'][name] = round(most, 7); add(name + '.i', i, 'u16'); add(name + '.d', np.round(d / most * 32767), 'i16')
wrong = []
for name, stem in SHAPES.items():
    ends = find(stem)
    if not ends: wrong.append((name, stem, sorted(Path(x).name for x in glob.glob(str(TARGETS / (stem.replace('*', 'l') + '*')))))); continue
    for sign, path in zip('-+', ends):
        if path is None: continue
        if '*' in path:
            for side in 'lr': shape(f'{name}{sign}{side}', [path.replace('*', side)])
        else: shape(name + sign, [path])
if wrong: raise SystemExit(f'not found: {wrong}')
h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); (OUT / 'shapes.bin').write_bytes(struct.pack('<I', len(h)) + h + b''.join(parts)); print('shapes.bin', (OUT / 'shapes.bin').stat().st_size, len(head['shapes']))
