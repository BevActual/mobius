import { useEffect, useRef, useState } from 'react';
import type { CloseInMeaning, HelperModel, HelpersState } from '@mobius/shared';
import { appName, type AppId } from '../apps';
import { useHelpers } from '../common/work/useHelpers';
import type { LauncherItem } from './Launcher';

/**
 * What is close in meaning to what was typed (docs/design/small-helpers.md, "Finding"): documents and notes with the
 * line that fits, and photos by what is in them, under what the words themselves found. Found by small models on this
 * computer, once the person turned that on; before that, one row offers it where it would have helped.
 */
export interface MeaningFound { text: string; found: CloseInMeaning }
type What = 'documents' | 'photos';
type State = Pick<HelpersState, 'words' | 'photos' | 'find'>;

/** How long after the last letter it looks. */
const WAIT_MS = 250;
const APPS: Record<string, AppId> = { notes: 'notes', docs: 'docs', slides: 'slides' };
const words = (typed: string) => typed.trim().split(/\s+/).filter(Boolean);
/** Whether the words say it is a picture that is looked for. */
export const asksForPhotos = (typed: string) => /\b(photos?|pictures?|images?|pics?)\b/i.test(typed);
/** Without "photos of": what should be in them. */
export const inThem = (typed: string) => typed.replace(/\b((find|show|me|my|the|any|some)\s+)*(photos?|pictures?|images?|pics?)\b(\s+(of|with|from|showing|where))?/gi, ' ').replace(/\s+/g, ' ').trim();

/** What was found for these words, a moment after typing stops; null while there is nothing for them yet. */
export function useMeaning(typed: string, looks: boolean): { state: HelpersState | null; found: MeaningFound | null } {
  const state = useHelpers();
  const [found, setFound] = useState<MeaningFound | null>(null);
  const text = typed.trim();
  const on = state?.find.documents.on === 'on' || state?.find.photos.on === 'on';
  // Asked again when reading moves on, so what is read while the words stand is found too.
  const read = state ? state.find.documents.done + state.find.photos.done : 0;
  const asked = useRef(0);
  useEffect(() => {
    const api = window.mobius.helpers;
    if (!api || !on || !looks || text.length < 3 || text.length > 300) return undefined;
    const mine = ++asked.current;
    const timer = setTimeout(() => {
      const forPhotos = asksForPhotos(text) ? inThem(text) : '';
      void api.find(forPhotos || text).then((got) => { if (mine === asked.current) setFound({ text, found: 'documents' in got ? got : { documents: [], photos: [] } }); }, () => {});
    }, WAIT_MS);
    return () => { asked.current += 1; clearTimeout(timer); };
  }, [text, on, looks, read]);
  return { state, found: found?.text === text ? found : null };
}

const megabytes = (bytes: number) => Math.round(bytes / 1e6);
const ROWS: Record<What, { label: string; reading: string }> = {
  documents: { label: 'Find documents and notes by meaning', reading: 'Reading your documents and notes' },
  photos: { label: 'Find photos by what is in them', reading: 'Looking through your photos' },
};

/** The offer, or how far getting it ready is; nothing once it is ready, and where the person said no. */
function helpRow(what: What, state: State, typed: string, turnOn: (what: What) => void): LauncherItem[] {
  const model: HelperModel = what === 'photos' ? state.photos : state.words, finding = state.find[what];
  const row = { id: `meaning-${what}`, kind: 'offer' as const, label: ROWS[what].label, app: (what === 'photos' ? 'photo' : 'docs') as AppId };
  if (finding.on === 'off' || !typed) return [];
  const offer = (detail: string, press: string): LauncherItem[] => [{ ...row, detail, press, run: () => turnOn(what) }];
  if (finding.on === '') return offer(`On this computer.${model.state === 'ready' ? '' : ` A ${megabytes(model.size)} MB download.`}`, 'Turn on');
  const going = (label: string, detail: string): LauncherItem[] => [{ ...row, label, detail, disabled: true, run: () => {} }];
  if (model.state === 'getting') return going('Getting it ready', `${megabytes(model.done ?? 0)} of ${megabytes(model.size)} MB`);
  if (model.state === 'missing') return offer(model.message ?? 'It is not on this computer yet.', 'Try again');
  if (finding.done < finding.of) return going(ROWS[what].reading, `${finding.done.toLocaleString()} of ${finding.of.toLocaleString()}`);
  return [];
}

export interface MeaningAsk {
  typed: string;
  /** What the words themselves found, in the order shown. */
  list: readonly LauncherItem[];
  /** Narrowed to one app. */
  scope: AppId | null;
  open: (path: string, says?: string) => void;
  turnOn: (what: What) => void;
}

/** The rows for under what the words found. A file found by its words is not said twice. */
export function meaningRows({ typed, list, scope, open, turnOn }: MeaningAsk, state: State | null, found: MeaningFound | null): LauncherItem[] {
  if (!state) return [];
  const got = found?.text === typed.trim() ? found.found : { documents: [], photos: [] };
  const inside = (path: string) => path.slice(path.indexOf('/') + 1);
  const there = (app: AppId, path: string) => list.some((item) => item.app === app && (item.id.endsWith(`:${inside(path)}`) || item.id.endsWith(`-${inside(path)}`)));
  const documents = got.documents.flatMap<LauncherItem>((d) => {
    const app = APPS[d.path.split('/')[0] ?? ''];
    if (!app || (scope && scope !== app) || there(app, d.path)) return [];
    return [{ id: `near-${d.path}`, kind: 'meaning', app, label: d.title, detail: appName(app), says: d.text, run: () => open(d.path, d.text) }];
  });
  const photos = scope && scope !== 'photo' ? [] : got.photos.map<LauncherItem>((p) => ({ id: `near-${p.path}`, kind: 'photo', app: 'photo', label: p.title, path: p.path, run: () => open(p.path) }));
  const many = words(typed).length, nothing = list.every((item) => item.kind === 'ask' || item.kind === 'fallback');
  const wantsPhotos = scope === 'photo' || (!scope && asksForPhotos(typed));
  const wantsDocuments = scope ? Boolean(APPS[scope]) && many > 1 : !wantsPhotos && many > 2;
  return [
    ...documents,
    ...photos,
    ...(wantsPhotos && !photos.length ? helpRow('photos', state, typed.trim(), turnOn) : []),
    ...(wantsDocuments && nothing && !documents.length ? helpRow('documents', state, typed.trim(), turnOn) : []),
  ];
}

/** Photos shown once stay at hand while the window is open, the latest few dozen. */
const SEEN = new Map<string, string>();
const MOST_SEEN = 40;

/** A photo found by what is in it. */
export function FoundPhoto({ path, name }: { path: string; name: string }) {
  const [shown, setShown] = useState(() => SEEN.get(path) ?? '');
  useEffect(() => {
    if (SEEN.has(path)) { setShown(SEEN.get(path)!); return undefined; }
    let live = true;
    void window.mobius.photos?.read(path.slice(path.indexOf('/') + 1), true).then(async (got) => {
      if (!live || !('dataUrl' in got)) return;
      const small = await smaller(got.dataUrl);
      SEEN.set(path, small);
      if (SEEN.size > MOST_SEEN) SEEN.delete(SEEN.keys().next().value!);
      if (live) setShown(small);
    }, () => {});
    return () => { live = false; };
  }, [path]);
  return shown ? <img src={shown} alt="" draggable={false} /> : <span className="launcher-photo-wait" aria-hidden="true">{name}</span>;
}

/** A large photo drawn at the size it is shown. */
async function smaller(dataUrl: string): Promise<string> {
  const side = 320, img = new Image();
  img.src = dataUrl;
  try { await img.decode(); } catch { return dataUrl; }
  const by = side / Math.min(img.naturalWidth, img.naturalHeight);
  if (!(by < 1)) return dataUrl;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * by); canvas.height = Math.round(img.naturalHeight * by);
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}
