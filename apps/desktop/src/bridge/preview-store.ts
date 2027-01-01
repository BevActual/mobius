/**
 * The preview's stores for the apps kept "like notes" (Money, Forms, Cards, Type, Notebook, Publish, Board, Rooms,
 * Motion, Scene, CAD, PDF), plus Contacts, Passwords and Media, filled from preview-samples.ts. Everything is kept in
 * memory for as long as the preview is open, so the apps can be used, not only looked at. Nothing is saved.
 */
import { sampleContacts, sampleFiles, sampleMedia, samplePdfs, SAMPLE_CHECKS, SAMPLE_ENTRIES, SAMPLE_GROUPS, SAMPLE_MEDIA_FOLDERS, SAMPLE_SECRETS, SAMPLE_VAULT } from './preview-samples';
import type { Contact, ContactDraft, ContactValue, ModelTake, ShotTake } from '@mobius/shared';

type Answers = Record<string, (...args: never[]) => unknown>;
const now = Date.now();
const nope = (message: string) => ({ ok: false, message });

/** One app's files: pages with `ext` in folders, and each page's `<name> files/` beside it. */
function folderStore(kind: string, ext: string, text: Record<string, string>, blank: () => string): Answers {
  const modified: Record<string, number> = {};
  const folders = new Set<string>();
  Object.keys(text).forEach((p, i) => { modified[p] = now - (i + 1) * 3_600_000; if (isPage(p)) folders.add(p.split('/')[0]!); });
  function isPage(p: string) { return p.endsWith(`.${ext}`) && p.split('/').length === 2; }
  const title = (p: string) => p.slice(p.indexOf('/') + 1, -(ext.length + 1));
  const filesOf = (p: string) => `${p.slice(0, -(ext.length + 1))} files/`;
  const list = () => [...folders].sort().map((name) => ({ name, pages: Object.keys(text).filter((p) => isPage(p) && p.startsWith(`${name}/`)).map((path) => ({ path, title: title(path), modified: modified[path] ?? now })) }));
  const fresh = (folder: string, name: string) => { let n = 1, path = `${folder}/${name}.${ext}`; while (path in text) path = `${folder}/${name} ${++n}.${ext}`; return path; };
  const side = (path: string, file: string) => `${filesOf(path)}${file}`;
  return {
    [`${kind}.list`]: list,
    [`${kind}.read`]: ((path: string) => (path in text ? { path, content: text[path], modified: modified[path] ?? now } : nope('that is not there'))) as never,
    [`${kind}.save`]: ((path: string, content: string) => { text[path] = content; modified[path] = Date.now(); folders.add(path.split('/')[0]!); return { path, modified: modified[path] }; }) as never,
    [`${kind}.createNotebook`]: ((name: string) => { const n = name.trim() || 'Untitled'; folders.add(n); return { name: n }; }) as never,
    [`${kind}.createPage`]: ((folder: string, name: string) => { const path = fresh(folder, name.trim() || 'Untitled'); text[path] = blank(); modified[path] = Date.now(); folders.add(folder); return { path, content: text[path], modified: modified[path] }; }) as never,
    [`${kind}.remove`]: ((path: string) => { delete text[path]; return { ok: true }; }) as never,
    [`${kind}.trash`]: ((path: string) => { delete text[path]; return { id: String(Date.now()), path }; }) as never,
    [`${kind}.deleted`]: () => [],
    [`${kind}.search`]: ((q: string) => Object.entries(text).filter(([p, t]) => isPage(p) && (t.toLowerCase().includes(q.toLowerCase()) || title(p).toLowerCase().includes(q.toLowerCase()))).map(([path]) => ({ path, title: title(path), notebook: path.split('/')[0], line: '' }))) as never,
    [`${kind}.versions`]: () => [],
    [`${kind}.comments`]: () => [],
    [`${kind}.move`]: ((path: string, to: string) => { const dest = `${to}/${path.slice(path.indexOf('/') + 1)}`; text[dest] = text[path]!; delete text[path]; folders.add(to); return { path: dest, relinked: [] }; }) as never,
    // Files kept beside a page: a picture, an export, a form's attached file.
    [`${kind}.keep`]: ((path: string, file: string, base64: string) => { text[side(path, file)] = base64; return { path, ref: `${title(path)} files/${file}`.replace(/ /g, '%20'), name: file, image: /\.(png|jpe?g|webp)$/i.test(file) }; }) as never,
    [`${kind}.attach`]: ((path: string, file: string, base64: string) => { text[side(path, file)] = base64; return { path, ref: `${title(path)} files/${file}`.replace(/ /g, '%20'), name: file, image: /\.(png|jpe?g|webp)$/i.test(file) }; }) as never,
    // Money's years, Forms' answers and Cards' reviews, each a CSV beside its page.
    [`${kind}.years`]: ((path: string) => Object.keys(text).filter((p) => p.startsWith(filesOf(path)) && /\/\d{4}\.csv$/.test(p)).sort().map((p) => ({ year: p.slice(-8, -4), text: text[p]! }))) as never,
    [`${kind}.setYear`]: ((path: string, year: string, csv: string) => { text[side(path, `${year}.csv`)] = csv; return { ok: true }; }) as never,
    // The host reads a receipt's own words; the preview says a hardware shop's, from yesterday.
    [`${kind}.readReceipt`]: (() => ({ lines: ['HILLTOP HARDWARE', '12 Mill Lane', 'Hinges x4    12.50', 'Wood stain    18.40', 'Sandpaper    3.85', 'TOTAL    34.75', new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)] })) as never,
    [`${kind}.answers`]: ((path: string) => ({ text: text[side(path, 'answers.csv')] ?? '' })) as never,
    [`${kind}.setAnswers`]: ((path: string, csv: string) => { text[side(path, 'answers.csv')] = csv; return { ok: true }; }) as never,
    [`${kind}.reviews`]: ((path: string) => ({ text: text[side(path, 'reviews.csv')] ?? '' })) as never,
    [`${kind}.setReviews`]: ((path: string, csv: string) => { text[side(path, 'reviews.csv')] = csv; return { ok: true }; }) as never,
  };
}

/** The samples of one workspace folder, with the folder's name taken off their paths. */
function samplesIn(all: Record<string, string>, folder: string): Record<string, string> {
  return Object.fromEntries(Object.entries(all).filter(([p]) => p.startsWith(`${folder}/`)).map(([p, t]) => [p.slice(folder.length + 1), t]));
}

const ALL = sampleFiles();
const json = (v: unknown) => JSON.stringify(v, null, 2);
const STORES: Answers = {
  ...folderStore('lab', 'json', samplesIn(ALL, 'lab'), () => json({ version: 1, model: 'qwen3-0.6b', text: 'The capital of France is', changes: [] })),
  ...folderStore('maps', 'json', samplesIn(ALL, 'maps'), () => json({ version: 1, places: [] })),
  ...folderStore('health', 'json', samplesIn(ALL, 'health'), () => json({ version: 1, units: 'us', goals: {}, meals: [], routines: [], exercises: [], numbers: [] })),
  ...folderStore('money', 'json', samplesIn(ALL, 'money'), () => json({ version: 1, currency: 'USD', accounts: [{ id: 'a1', name: 'Everyday account', kind: 'checking', opening: 0 }], categories: [], rules: [] })),
  ...folderStore('forms', 'json', samplesIn(ALL, 'forms'), () => json({ version: 1, questions: [{ id: 'q1', kind: 'text', title: 'Your name' }] })),
  ...folderStore('cards', 'json', samplesIn(ALL, 'cards'), () => json({ version: 1, cards: [] })),
  ...folderStore('type', 'json', samplesIn(ALL, 'type'), () => json({ version: 1, unitsPerEm: 1000, ascender: 800, descender: -200, xHeight: 500, capHeight: 700, glyphs: [], kerning: [] })),
  ...folderStore('notebooks', 'ipynb', samplesIn(ALL, 'notebooks'), () => json({ cells: [], metadata: {}, nbformat: 4, nbformat_minor: 5 })),
  ...folderStore('publish', 'json', samplesIn(ALL, 'publish'), () => ''),
  ...folderStore('boards', 'json', samplesIn(ALL, 'boards'), () => json({ version: 1, items: [] })),
  ...folderStore('rooms', 'json', samplesIn(ALL, 'rooms'), () => ''),
  ...folderStore('circuits', 'json', samplesIn(ALL, 'circuits'), () => ''),
  ...folderStore('play', 'json', samplesIn(ALL, 'play'), () => ''),
  ...folderStore('motion', 'json', samplesIn(ALL, 'motion'), () => ''),
  ...folderStore('scene', 'json', samplesIn(ALL, 'scene'), () => ''),
};

// ---- PDF: the files are bytes, made once when first asked for ------------------------------------------------------

const PDFS: Record<string, { base64: string; modified: number }> = {};
let pdfsMade: Promise<void> | null = null;
const toBase64 = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const makePdfs = () => (pdfsMade ??= samplePdfs().then((made) => { Object.entries(made).forEach(([path, bytes], i) => { PDFS[path] ??= { base64: toBase64(bytes), modified: now - (i + 2) * 86_400_000 }; }); }));
const PDF_ANSWERS: Answers = {
  'pdf.list': (async () => { await makePdfs(); const folders = [...new Set(Object.keys(PDFS).map((p) => p.split('/')[0]!))].sort(); return folders.map((name) => ({ name, pages: Object.keys(PDFS).filter((p) => p.startsWith(`${name}/`)).map((path) => ({ path, title: path.slice(path.indexOf('/') + 1, -4), modified: PDFS[path]!.modified })) })); }) as never,
  'pdf.read': (async (path: string) => { await makePdfs(); return PDFS[path] ? { path, content: '', modified: PDFS[path]!.modified } : nope('that PDF is not there'); }) as never,
  'pdf.readBytes': (async (path: string) => { await makePdfs(); return PDFS[path] ? { path, ...PDFS[path]! } : nope('that PDF is not there'); }) as never,
  'pdf.saveBytes': ((path: string, base64: string) => { PDFS[path] = { base64, modified: Date.now() }; return { path, modified: PDFS[path]!.modified }; }) as never,
  'pdf.addBytes': ((folder: string, name: string, base64: string) => { const path = `${folder}/${name.replace(/\.pdf$/i, '')}.pdf`; PDFS[path] = { base64, modified: Date.now() }; return { path, modified: PDFS[path]!.modified }; }) as never,
  'pdf.remove': ((path: string) => { delete PDFS[path]; return { ok: true }; }) as never,
  'pdf.trash': ((path: string) => { delete PDFS[path]; return { id: String(Date.now()), path }; }) as never,
  // Mobius's waiting answers for a form: none in the preview.
  'pdf.takeFill': (() => null) as never,
};

// ---- Contacts ------------------------------------------------------------------------------------------------------

const PEOPLE: Contact[] = sampleContacts();
const values = (v: (ContactValue | string)[] | undefined, label: string): ContactValue[] | undefined => v?.map((x) => (typeof x === 'string' ? { value: x, label } : x));
const sorted = () => [...PEOPLE].sort((a, b) => a.name.localeCompare(b.name));
const CONTACTS: Answers = {
  'contacts.books': () => ['Contacts'],
  'contacts.list': ((book?: string) => sorted().filter((c) => !book || c.book === book)) as never,
  'contacts.get': ((book: string, id: string) => PEOPLE.find((c) => c.book === book && c.id === id) ?? nope('that card is not there')) as never,
  'contacts.search': ((q: string, limit = 20) => { const w = q.trim().toLowerCase(); return sorted().filter((c) => [c.name, c.org, ...c.emails.map((e) => e.value)].some((s) => s.toLowerCase().includes(w))).slice(0, limit); }) as never,
  'contacts.byEmail': ((email: string) => PEOPLE.find((c) => c.emails.some((e) => e.value.toLowerCase() === email.toLowerCase())) ?? null) as never,
  'contacts.save': ((book: string, id: string | null, d: ContactDraft) => {
    const was = id ? PEOPLE.find((c) => c.id === id) : undefined;
    const c: Contact = was ?? { book: book || 'Contacts', id: `p${Date.now()}`, name: '', emails: [], phones: [], org: '', title: '', note: '', birthday: '', addresses: [], urls: [], groups: [], photo: '', version: '' };
    const draft = d as Record<string, unknown>;
    for (const key of ['name', 'org', 'title', 'note', 'birthday', 'photo', 'nickname', 'anniversary'] as const) if (typeof draft[key] === 'string') (c as unknown as Record<string, unknown>)[key] = draft[key];
    c.emails = values(d.emails, 'home') ?? c.emails; c.phones = values(d.phones, 'cell') ?? c.phones;
    if (Array.isArray(draft.groups)) c.groups = draft.groups as string[];
    c.version = `v${Date.now()}`;
    if (!was) PEOPLE.push(c);
    return { ...c };
  }) as never,
  'contacts.remove': ((book: string, id: string) => { const at = PEOPLE.findIndex((c) => c.id === id); if (at >= 0) PEOPLE.splice(at, 1); return { book, removed: id, text: '' }; }) as never,
  'contacts.card': ((_book: string, id: string) => ({ text: '', version: PEOPLE.find((c) => c.id === id)?.version ?? '' })) as never,
  'contacts.call': (() => ({ ok: true })) as never,
  'contacts.accounts': () => [],
};

// ---- Passwords: a made-up vault, opened with any main password ------------------------------------------------------

let vaultOpen = false;
let lockMinutes = 10;
const vaults = () => ({ vaults: [{ name: SAMPLE_VAULT, path: `Passwords/${SAMPLE_VAULT}.kdbx`, there: true }], open: vaultOpen ? 0 : null, lockMinutes });
const ENTRIES = SAMPLE_ENTRIES.map((e) => ({ ...e }));
const PASSWORDS: Answers = {
  'passwords.vaults': vaults,
  'passwords.unlock': ((_i: number, password: string) => { if (!password) return { ok: false, message: 'Type the main password.' }; vaultOpen = true; return vaults(); }) as never,
  'passwords.lock': () => { vaultOpen = false; return { ok: true }; },
  'passwords.list': () => (vaultOpen ? { name: SAMPLE_VAULT, groups: SAMPLE_GROUPS, entries: ENTRIES } : { ok: false, message: 'The vault is locked.' }),
  'passwords.reveal': ((id: string) => ({ password: SAMPLE_SECRETS[id] ?? '' })) as never,
  'passwords.otp': (() => { const left = 30 - Math.floor(Date.now() / 1000) % 30; return { code: String(100_000 + (Math.floor(Date.now() / 30_000) * 7919) % 900_000), left, period: 30 }; }) as never,
  'passwords.copy': () => ({ ok: true, clearsIn: 30 }),
  'passwords.check': ((breaches: boolean) => ({ ok: true, breaches, entries: SAMPLE_CHECKS.map((c) => ({ ...c, breached: breaches ? (c.weak ? 3 : 0) : null })) })) as never,
  'passwords.bin': () => ({ entries: [] }),
  'passwords.setLockMinutes': ((m: number) => { lockMinutes = m; return { ok: true }; }) as never,
  'passwords.forPage': () => ({ ok: true, entries: [] }),
  'passwords.save': ((entry: Record<string, unknown>) => {
    const id = typeof entry.id === 'string' && entry.id ? entry.id : `e${Date.now()}`;
    const had = ENTRIES.find((e) => e.id === id);
    const next = { ...(had ?? { id, group: 'g-web', title: '', username: '', url: '', notes: '', tags: [], hasPassword: false, hasOtp: false, modified: null, expires: null }), ...entry, id } as (typeof ENTRIES)[number];
    if (typeof entry.password === 'string') { SAMPLE_SECRETS[id] = entry.password; next.hasPassword = !!entry.password; }
    if (had) Object.assign(had, next); else ENTRIES.push(next);
    return { ok: true, id };
  }) as never,
  'passwords.remove': ((id: string) => { const at = ENTRIES.findIndex((e) => e.id === id); if (at >= 0) ENTRIES.splice(at, 1); return { ok: true, binned: true }; }) as never,
};

// ---- Media: a library of made-up films, shows, albums, a book and a podcast (nothing plays in the preview) ----------

const MEDIA_NOW = sampleMedia(new Date());
let mediaLibrary = MEDIA_NOW.library;
const MEDIA: Answers = {
  'media.library': () => ({ text: mediaLibrary, folders: SAMPLE_MEDIA_FOLDERS }),
  'media.setLibrary': ((text: string) => { mediaLibrary = text; return { ok: true }; }) as never,
  'media.scan': () => ({ items: MEDIA_NOW.items, truncated: false, missing: [] }),
  'media.cover': () => ({ dataUrl: null }),
  'media.subtitles': () => ({ tracks: [] }),
  'media.chapters': (() => ({ chapters: [] })) as never,
};

// ---- 3D's Finish this shot: the preview's "model" films the scene itself in warmer light, and says it is done --------

const SCENE_TAKES = new Map<string, { takes: (ShotTake | ModelTake)[]; film: Map<string, Blob> }>();
let tellScene: (change: { path: string }) => void = () => undefined;
const takesOf = (path: string) => { let got = SCENE_TAKES.get(path); if (!got) { got = { takes: [], film: new Map() }; SCENE_TAKES.set(path, got); } return got; };
async function filmWarm(text: string): Promise<Blob> {
  const [{ parseScene }, { recordScene }, { shapeOf }, { geometryCache }] = await Promise.all([import('../apps/3d/scene-format'), import('../apps/3d/scene-film'), import('../apps/3d/scene-modifiers'), import('../apps/3d/scene-view')]);
  const doc = parseScene(text);
  doc.world = { colour: '#e9b98a', strength: 1.4 };
  for (const o of doc.objects) { if (o.name === 'Floor' && o.material) o.material.colour = '#c98f5f'; if (o.light?.type === 'sun') o.light.colour = '#ffb46b'; }
  const camera = doc.objects.find((o) => o.kind === 'camera')!;
  const film = await recordScene(doc, doc.animation ?? { fps: 24, start: 1, end: 48 }, camera, geometryCache(shapeOf), () => undefined, new AbortController().signal, () => null, 'lit', [960, 540]);
  return film.blob;
}
const FINISHING: Answers = {
  'scene.onShots': ((listener: typeof tellScene) => { tellScene = listener; return () => { tellScene = () => undefined; }; }) as never,
  'scene.takes': ((path: string) => ({ ok: true, takes: takesOf(path).takes.map((t) => ({ ...t })) })) as never,
  'scene.finish': ((path: string, model: string, ask: { words: string; seconds: number; camera: string }) => {
    const kept = takesOf(path), n = kept.takes.length + 1;
    const take: ShotTake = { id: `t${n}`, state: 'making', words: ask.words, label: 'Gemini Omni 1.2 Flash', service: 'gemini', model: model.split('|')[1]!, seconds: ask.seconds, shape: '16:9', sound: false, about: ask.seconds * 0.07, at: Date.now(), from: { scene: path, camera: ask.camera } };
    kept.takes.unshift(take);
    void Promise.resolve((STORES['scene.read'] as (p: string) => { content: string })(path)).then((page) => filmWarm(page.content)).then((film) => { take.state = 'made'; take.clip = `Finished ${n}.mp4`; kept.film.set(take.clip, film); tellScene({ path }); })
      .catch((e: Error) => { take.state = 'failed'; take.message = e.message; tellScene({ path }); });
    return { ok: true, take };
  }) as never,
  // A model made from a picture: 3D's own explorer, a moment later.
  'scene.makeModel': ((path: string, ask: { name: string; detail: string; few: boolean; bones: boolean }) => {
    const kept = takesOf(path), n = kept.takes.length + 1;
    const take: ModelTake = { kind: 'model', id: `t${n}`, state: 'making', words: ask.name, label: 'TRELLIS.2', detail: ask.detail, few: ask.few, bones: ask.bones, at: Date.now() };
    kept.takes.unshift(take);
    window.setTimeout(() => { take.state = 'made'; take.clip = `Model ${n}.glb`; tellScene({ path }); }, 1500);
    return { ok: true, take };
  }) as never,
  'scene.modelFile': (async () => {
    const [{ newFigure }, { toGlb }, { shapeOf }, { geometryCache }] = await Promise.all([import('../apps/3d/scene-figure'), import('../apps/3d/scene-gltf'), import('../apps/3d/scene-modifiers'), import('../apps/3d/scene-view')]);
    const bytes = toGlb({ version: 1, world: { colour: '#30343c', strength: 1 }, objects: newFigure([]).objects }, geometryCache(shapeOf), 'Model');
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { ok: true, base64: btoa(bin) };
  }) as never,
  'scene.forgetTake': ((path: string, id: string) => { const kept = takesOf(path); kept.takes = kept.takes.filter((t) => t.id !== id); return { ok: true }; }) as never,
  'scene.clipUrl': ((path: string, clip: string) => { const film = takesOf(path).film.get(clip); return film ? URL.createObjectURL(film) : null; }) as never,
};

export const PREVIEW_STORES: Answers = { ...STORES, ...FINISHING, ...PDF_ANSWERS, ...CONTACTS, ...PASSWORDS, ...MEDIA };
