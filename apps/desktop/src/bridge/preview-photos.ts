/** The preview's Photo app: two albums of pictures drawn when first asked for, with edits kept in memory while it is open. */
type Scene = { sky: [string, string]; ground: [string, string]; sun: string; sunAt: [number, number]; hills: number; water?: boolean };
const SCENES: Record<string, Scene> = {
  'Lisbon/Coastline.jpg': { sky: ['#5d8fd6', '#cfe3f5'], ground: ['#2f6f8f', '#173f55'], sun: '#fff4c2', sunAt: [0.72, 0.25], hills: 0.62, water: true },
  'Lisbon/Alfama at dusk.jpg': { sky: ['#3b2a63', '#f09a5b'], ground: ['#5a3b4c', '#24161f'], sun: '#ffd27a', sunAt: [0.3, 0.55], hills: 0.66 },
  'Lisbon/Belém.jpg': { sky: ['#8fb8e8', '#e8f1fb'], ground: ['#c8b28a', '#8a7552'], sun: '#ffffff', sunAt: [0.2, 0.2], hills: 0.7 },
  'Lisbon/Sintra hills.jpg': { sky: ['#9cc1df', '#dfeaf3'], ground: ['#4e7a3c', '#22401b'], sun: '#fffbe0', sunAt: [0.82, 0.18], hills: 0.5 },
  'Lisbon/Tram 28.jpg': { sky: ['#6aa0d8', '#bcd8f0'], ground: ['#d9a62e', '#7b5a12'], sun: '#fff7d6', sunAt: [0.5, 0.15], hills: 0.74 },
  'Kestrel P2/Workshop.jpg': { sky: ['#30343b', '#5b616b'], ground: ['#43474e', '#1d2024'], sun: '#ffe9b0', sunAt: [0.5, 0.2], hills: 0.68 },
  'Kestrel P2/Test track.jpg': { sky: ['#7fa7cf', '#d5e4f1'], ground: ['#5c6168', '#2b2e33'], sun: '#ffffff', sunAt: [0.15, 0.3], hills: 0.58 },
};
const MODIFIED = Date.now() - 3 * 86_400_000;
/** When each was taken and with what, as a camera writes it (the preview's stand-in for EXIF). */
const TAKEN: Record<string, string> = {
  'Lisbon/Coastline.jpg': '2025-07-14T18:22:05', 'Lisbon/Alfama at dusk.jpg': '2025-07-13T20:41:10', 'Lisbon/Belém.jpg': '2025-07-15T11:02:44',
  'Lisbon/Sintra hills.jpg': '2025-07-16T09:15:00', 'Lisbon/Tram 28.jpg': '2025-07-15T16:30:21', 'Kestrel P2/Workshop.jpg': '2025-11-03T10:05:00', 'Kestrel P2/Test track.jpg': '2025-11-04T14:48:12',
};
const CAMERA = { camera: 'FUJIFILM X-T5', lens: 'XF35mmF1.4 R', fNumber: 5.6, exposure: 0.002, iso: 160, focal: 35 };
const EDITS: Record<string, string> = {
  'Lisbon/Alfama at dusk.jpg': '{\n  "version": 1,\n  "adjustments": [\n    {"id":"a1","name":"Warm the roofs","warmth":30,"saturation":12,"area":{"kind":"below","at":0.6,"soft":0.2}}\n  ]\n}\n',
};
const EDITED: Record<string, number> = { 'Lisbon/Alfama at dusk.jpg': MODIFIED };
const PICTURES: Record<string, string> = {};
/** Pictures added while the preview is open (fills, dropped files), by the key `SHOWS` gives them. */
const ADDED: Record<string, string> = {};

function paint(s: Scene): string {
  const c = document.createElement('canvas');
  c.width = 1200; c.height = 800;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, c.height * s.hills);
  sky.addColorStop(0, s.sky[0]); sky.addColorStop(1, s.sky[1]);
  g.fillStyle = sky; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = s.sun; g.beginPath(); g.arc(c.width * s.sunAt[0], c.height * s.sunAt[1], 60, 0, Math.PI * 2); g.fill();
  const ground = g.createLinearGradient(0, c.height * s.hills, 0, c.height);
  ground.addColorStop(0, s.ground[0]); ground.addColorStop(1, s.ground[1]);
  g.fillStyle = ground;
  g.beginPath(); g.moveTo(0, c.height);
  for (let x = 0; x <= c.width; x += 20) g.lineTo(x, c.height * s.hills + Math.sin(x / 140) * 34 + Math.sin(x / 47) * 9);
  g.lineTo(c.width, c.height); g.fill();
  if (s.water) { g.fillStyle = 'rgba(255,255,255,0.18)'; for (let y = c.height * 0.75; y < c.height; y += 18) g.fillRect(0, y, c.width, 2); }
  return c.toDataURL('image/jpeg', 0.9);
}

/** The library as the preview keeps it: each album's photos (their paths), and what each path shows. */
const SHOWS: Record<string, string> = Object.fromEntries(Object.keys(SCENES).map((p) => [p, p]));
const ALBUMS = new Map<string, string[]>();
for (const p of Object.keys(SCENES)) { const a = p.split('/')[0]!; ALBUMS.set(a, [...(ALBUMS.get(a) ?? []), p]); }
const BIN = new Map<string, { from: string; shows: string }>();
const nameOf = (p: string) => p.slice(p.indexOf('/') + 1);
/** A copy of a photo is `album/photo.jpg~N`: the same picture with edits of its own. */
const copyOf = (p: string): [string, number | null] => { const m = /^(.*\.(?:jpe?g|png|webp|gif))~([1-9]\d?)$/i.exec(p); return m ? [m[1]!, Number(m[2])] : [p, null]; };
const shownName = (p: string) => { const [base, n] = copyOf(p); return n ? `${nameOf(base)} (copy ${n})` : nameOf(p); };
const NOT_A_COPY = { ok: false, message: "a copy keeps its photo's name and album: change the photo and its copies go with it" };
function free(album: string, name: string, taken: (p: string) => boolean): string {
  const dot = name.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  let chosen = name;
  for (let n = 2; taken(`${album}/${chosen}`); n++) chosen = `${stem} ${n}${ext}`;
  return `${album}/${chosen}`;
}
const inAlbum = (p: string) => ALBUMS.get(p.split('/')[0]!)?.includes(p) ?? false;
function moveTo(path: string, to: string) {
  for (const c of ALBUMS.get(path.split('/')[0]!) ?? []) if (copyOf(c)[0] === path) moveOne(c, `${to}~${copyOf(c)[1]}`);
  moveOne(path, to);
}
function moveOne(path: string, to: string) {
  const from = path.split('/')[0]!;
  ALBUMS.set(from, (ALBUMS.get(from) ?? []).filter((p) => p !== path));
  const album = to.split('/')[0]!;
  ALBUMS.set(album, [...(ALBUMS.get(album) ?? []), to].sort((a, b) => a.localeCompare(b)));
  SHOWS[to] = SHOWS[path]!;
  if (path in EDITS) { EDITS[to] = EDITS[path]!; EDITED[to] = EDITED[path]!; delete EDITS[path]; delete EDITED[path]; }
  if (to !== path) delete SHOWS[path];
}
const read = (path: string, shows: string | undefined) => {
  if (shows && shows in ADDED) return { path, dataUrl: ADDED[shows], edits: EDITS[path] ?? null, modified: MODIFIED, editsModified: EDITED[path] ?? null };
  const scene = shows ? SCENES[shows] : undefined;
  if (!scene || !shows) return { ok: false, message: 'that photo is not there' };
  PICTURES[shows] ??= paint(scene);
  return { path, dataUrl: PICTURES[shows], edits: EDITS[path] ?? null, modified: MODIFIED, editsModified: EDITED[path] ?? null, info: TAKEN[shows] ? { taken: TAKEN[shows], ...CAMERA } : {} };
};

/** The person's own filters, by file. */
/** The person's smart albums, as the file keeps them: one to start with. */
const SMART = { text: '[{"name":"Summer 2025","match":"all","rules":[{"field":"year","value":"2025"},{"field":"album","value":"Lisbon"}]},{"name":"Picks","match":"all","rules":[{"field":"flag","value":"pick"}]}]' };
const PRESETS: Record<string, Record<string, unknown>> = { 'Golden hour.json': { name: 'Golden hour', exposure: 6, warmth: 35, saturation: 15, grain: 15 } };

const albums = () => [...ALBUMS.keys()].sort((a, b) => a.localeCompare(b)).map((name) => ({ name, photos: (ALBUMS.get(name) ?? []).map((path) => ({ path, name: shownName(path), modified: MODIFIED, edited: path in EDITS, ...(copyOf(path)[1] ? { copy: copyOf(path)[1] } : {}), ...(TAKEN[SHOWS[path] ?? path] ? { taken: TAKEN[SHOWS[path] ?? path] } : {}) })) }));

export const PREVIEW_PHOTOS: Record<string, (...args: never[]) => unknown> = {
  'photos.albums': () => albums(),
  'photos.createAlbum': ((name: string) => { let n = name || 'Album'; for (let i = 2; ALBUMS.has(n); i++) n = `${name} ${i}`; ALBUMS.set(n, []); return { name: n }; }) as never,
  'photos.read': ((path: string) => read(path, inAlbum(path) ? SHOWS[path] : path in ADDED ? path : undefined)) as never,
  'photos.addLayer': ((album: string, name: string, data: string) => {
    if (!ALBUMS.has(album)) return { ok: false, message: 'that album is not there' };
    const to = free(album, `.layers/${name}`, (p) => p in ADDED);
    ADDED[to] = `data:image/png;base64,${data}`;
    return { path: to, file: to.slice(album.length + 1) };
  }) as never,
  'photos.deleteLayer': ((path: string) => { delete ADDED[path]; return { path }; }) as never,
  // One face, high in the middle of the picture, so People has something to show.
  'photos.faces': () => ({ ok: true, faces: [{ x: 0.56, y: 0.12, w: 0.1, h: 0.16, score: 0.93 }] }),
  // The subject: a soft upright oval in the middle of the picture.
  'photos.subject': ((_rgb: string, width: number, height: number) => {
    const mask = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const d = Math.hypot((x / width - 0.5) / 0.22, (y / height - 0.55) / 0.4);
      mask[y * width + x] = Math.round(255 * Math.min(1, Math.max(0, (1.1 - d) / 0.2)));
    }
    let s = '';
    for (const b of mask) s += String.fromCharCode(b);
    return { ok: true, mask: btoa(s) };
  }) as never,
  'photos.presets': () => ({ ok: true, presets: Object.entries(PRESETS).map(([file, look]) => ({ file, look })).sort((a, b) => String(a.look.name).localeCompare(String(b.look.name))) }),
  'photos.savePreset': ((text: string) => {
    const look = JSON.parse(text) as Record<string, unknown>;
    delete look.id; delete look.area; delete look.hidden;
    let file = `${String(look.name)}.json`;
    for (let n = 2; file in PRESETS; n++) file = `${String(look.name)} ${n}.json`;
    PRESETS[file] = look;
    return { file, look };
  }) as never,
  'photos.smartAlbums': () => ({ text: SMART.text }),
  'photos.saveSmartAlbums': ((text: string) => { SMART.text = text; return { saved: true }; }) as never,
  'photos.removePreset': ((file: string) => { delete PRESETS[file]; return { file }; }) as never,
  'photos.saveEdits': ((path: string, text: string) => { EDITS[path] = text; EDITED[path] = Date.now(); (window as unknown as { savedEdits?: string }).savedEdits = text; return { path, editsModified: EDITED[path] }; }) as never,
  'photos.add': ((album: string, name: string, data: string) => {
    if (!ALBUMS.has(album)) return { ok: false, message: 'that album is not there' };
    const to = free(album, name, inAlbum);
    ADDED[to] = `data:image/${name.endsWith('.png') ? 'png' : 'jpeg'};base64,${data}`;
    SHOWS[to] = to;
    ALBUMS.set(album, [...ALBUMS.get(album)!, to].sort((a, b) => a.localeCompare(b)));
    return { path: to };
  }) as never,
  // Make pictures: the preview's "model" paints one of its own scenes, a little later each time, and says what it cost.
  'photos.make': ((prompt: string) => new Promise((resolve) => {
    const n = Object.keys(ADDED).length, scenes = Object.values(SCENES);
    const album = 'Made by Mobius';
    if (!ALBUMS.has(album)) ALBUMS.set(album, []);
    const to = free(album, `${prompt.split(/[\n,.]/)[0]!.slice(0, 40).trim()}.jpg`, inAlbum);
    ADDED[to] = paint(scenes[(n * 3 + 1) % scenes.length]!);
    SHOWS[to] = to;
    ALBUMS.set(album, [...ALBUMS.get(album)!, to]);
    window.setTimeout(() => resolve({ ok: true, path: to, cost: 0.067 }), 300 + (n % 4) * 250);
  })) as never,
  // Generative fill: the preview's "model" paints a small red boat across the middle of the picture it was sent.
  'photos.fill': ((picture: string, _mask: string, _marked: string, prompt: string) => new Promise((resolve) => {
    (window as unknown as { filled?: string[] }).filled = [...((window as unknown as { filled?: string[] }).filled ?? []), prompt];
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 1024; c.height = 1024;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0, c.width, c.height);
      g.fillStyle = '#c0392b'; g.beginPath(); g.moveTo(380, 560); g.lineTo(660, 560); g.lineTo(610, 620); g.lineTo(420, 620); g.fill();
      g.fillStyle = '#f5f0e6'; g.beginPath(); g.moveTo(515, 330); g.lineTo(515, 550); g.lineTo(640, 550); g.fill();
      g.fillStyle = '#3a2a20'; g.fillRect(509, 320, 6, 240);
      resolve({ ok: true, data: c.toDataURL('image/png').replace(/^data:[^,]*,/, '') });
    };
    img.onerror = () => resolve({ ok: false, message: 'the picture could not be read' });
    img.src = `data:image/png;base64,${picture}`;
  })) as never,
  'photos.export': ((path: string, _data: string, ext?: string | null) => ({ path: path.replace(/\.[^.]+$/, ` edited.${ext ?? 'jpg'}`) })) as never,
  'photos.rename': ((path: string, name: string) => {
    if (!inAlbum(path)) return { ok: false, message: 'that photo is not there' };
    if (copyOf(path)[1]) return NOT_A_COPY;
    const ext = path.slice(path.lastIndexOf('.'));
    const wanted = /\.(jpe?g|png|webp|gif)$/i.test(name) ? name.trim() : `${name.trim()}${ext}`;
    if (wanted === nameOf(path)) return { path };
    const to = free(path.split('/')[0]!, wanted, inAlbum);
    moveTo(path, to);
    return { path: to };
  }) as never,
  'photos.move': ((path: string, album: string) => {
    if (!inAlbum(path) || !ALBUMS.has(album)) return { ok: false, message: 'that album is not there' };
    if (copyOf(path)[1]) return NOT_A_COPY;
    if (path.startsWith(`${album}/`)) return { path };
    const to = free(album, nameOf(path), inAlbum);
    moveTo(path, to);
    return { path: to };
  }) as never,
  'photos.duplicate': ((path: string) => {
    if (!inAlbum(path)) return { ok: false, message: 'that photo is not there' };
    const base = copyOf(path)[0];
    const album = base.split('/')[0]!;
    let n = 1;
    while (inAlbum(`${base}~${n}`)) n++;
    const to = `${base}~${n}`;
    SHOWS[to] = SHOWS[base]!;
    EDITS[to] = EDITS[path] ?? '{\n  "version": 1,\n  "adjustments": []\n}\n';
    EDITED[to] = Date.now();
    const list = ALBUMS.get(album)!;
    const after = list.reduce((at, p, i) => (copyOf(p)[0] === base ? i : at), -1);
    ALBUMS.set(album, [...list.slice(0, after + 1), to, ...list.slice(after + 1)]);
    return { path: to };
  }) as never,
  'photos.delete': ((path: string) => {
    if (!inAlbum(path)) return { ok: false, message: 'that photo is not there' };
    const album = path.split('/')[0]!;
    if (!copyOf(path)[1]) for (const c of [...(ALBUMS.get(album) ?? [])]) if (copyOf(c)[0] === path) PREVIEW_PHOTOS['photos.delete']!(c as never);
    const [base, n] = copyOf(path);
    const to = free(album, n ? nameOf(base).replace(/(\.[^.]+)$/, ` copy ${n}$1`) : nameOf(path), (p) => BIN.has(p));
    BIN.set(to, { from: path, shows: SHOWS[path]! });
    ALBUMS.set(album, (ALBUMS.get(album) ?? []).filter((p) => p !== path));
    if (path in EDITS) { EDITS[`.deleted/${to}`] = EDITS[path]!; delete EDITS[path]; delete EDITED[path]; }
    return { path, deleted: to };
  }) as never,
  'photos.deleted': () => [...BIN.keys()].map((path) => ({ path, name: nameOf(path), album: path.split('/')[0], modified: MODIFIED, edited: `.deleted/${path}` in EDITS })),
  'photos.readDeleted': ((path: string) => { const r = read(path, BIN.get(path)?.shows); return 'dataUrl' in r ? { ...r, edits: EDITS[`.deleted/${path}`] ?? null } : r; }) as never,
  'photos.recover': ((path: string) => {
    const got = BIN.get(path);
    if (!got) return { ok: false, message: 'that photo is not in Recently Deleted' };
    const album = path.split('/')[0]!;
    if (!ALBUMS.has(album)) ALBUMS.set(album, []);
    const to = free(album, nameOf(path), inAlbum);
    BIN.delete(path);
    SHOWS[to] = got.shows;
    ALBUMS.set(album, [...ALBUMS.get(album)!, to].sort((a, b) => a.localeCompare(b)));
    if (`.deleted/${path}` in EDITS) { EDITS[to] = EDITS[`.deleted/${path}`]!; EDITED[to] = Date.now(); delete EDITS[`.deleted/${path}`]; }
    return { path: to };
  }) as never,
  'photos.emptyDeleted': () => { BIN.clear(); return { emptied: true }; },
  'photos.renameAlbum': ((album: string, name: string) => {
    if (!ALBUMS.has(album)) return { ok: false, message: 'that album is not there' };
    let n = name.trim() || album;
    if (n === album) return { name: album };
    for (let i = 2; ALBUMS.has(n); i++) n = `${name.trim()} ${i}`;
    for (const p of [...ALBUMS.get(album)!]) moveTo(p, `${n}/${nameOf(p)}`);
    ALBUMS.delete(album);
    return { name: n };
  }) as never,
  'photos.deleteAlbum': ((album: string) => {
    const list = ALBUMS.get(album);
    if (!list) return { ok: false, message: 'that album is not there' };
    for (const p of [...list]) PREVIEW_PHOTOS['photos.delete']!(p as never);
    ALBUMS.delete(album);
    return { name: album, deleted: list.length };
  }) as never,
};
