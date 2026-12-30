import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type ImageModelChoice } from '@mobius/shared';

/** The gateway name of what runs on this computer, as the core gives it (crates/mobius-center/src/making/on_card.rs): free, and nothing is sent. */
export const HERE = 'device';

/** The album pictures made here are kept in as soon as they are made. */
export const MADE_ALBUM = 'Made by Mobius';
export type Shape = 'square' | 'wide' | 'tall';
export const SHAPES: readonly { value: Shape; label: string }[] = [{ value: 'square', label: 'Square' }, { value: 'wide', label: 'Wide' }, { value: 'tall', label: 'Tall' }];
export const COUNTS = [1, 2, 3, 4] as const;
/** How it is made to look: said to the model after the person's own words. */
export const STYLES = [
  { value: '', label: 'Any style', words: '' },
  { value: 'photo', label: 'Photo', words: 'A photograph, with natural light and real detail.' },
  { value: 'illustration', label: 'Illustration', words: 'A clean modern illustration with flat shapes and a few colors.' },
  { value: 'watercolor', label: 'Watercolor', words: 'A watercolor painting with soft edges on textured paper.' },
  { value: 'drawing', label: 'Pencil drawing', words: 'A pencil drawing on white paper.' },
  { value: '3d', label: '3D', words: 'A 3D render with soft studio light.' },
  { value: 'poster', label: 'Poster', words: 'A bold printed poster with strong shapes.' },
] as const;
export type Style = (typeof STYLES)[number]['value'];

/** One picture asked for: on its way, made (and already kept in `path`), or not made and why. */
export interface Take { id: number; words: string; shape: Shape; state: 'making' | 'made' | 'failed'; path?: string; dataUrl?: string; cost?: number | null; message?: string; /** The pictures it was made from. */ from: readonly string[] }
/** A picture to work from, as a `data:` address. */
export interface Reference { id: number; dataUrl: string; name: string }

/** What is sent for the person's words and a style. */
export const promptFor = (words: string, style: Style): string => [words.trim(), STYLES.find((s) => s.value === style)?.words ?? ''].filter(Boolean).join('\n');
/** What is sent for another like a picture already made. */
export const likeThis = (words: string): string => `Make another picture like the one given: the same subject, style, light and mood, seen in a new way.${words ? ` It was made from these words: ${words}` : ''}`;

/** An amount in dollars: "$0.12", and with a third figure where two would say nothing or too little ("$0.014"). */
export function money(usd: number): string {
  if (usd <= 0) return '$0';
  if (usd < 0.001) return 'under $0.001';
  const cents = usd.toFixed(2);
  return usd < 0.1 && Math.abs(Number(cents) - usd) > 0.0005 ? `$${usd.toFixed(3)}` : `$${cents}`;
}
/** What the pictures made here have cost, and whether the service said so for all of them. */
export function spent(takes: readonly Take[]): { usd: number; all: boolean } | null {
  const made = takes.filter((t) => t.state === 'made');
  const known = made.filter((t) => typeof t.cost === 'number');
  return known.length ? { usd: known.reduce((n, t) => n + (t.cost ?? 0), 0), all: known.length === made.length } : null;
}
/** What the pictures made here have cost, in words: nothing for those made on this computer. */
export function spentWords(takes: readonly Take[]): string {
  const cost = spent(takes);
  if (!cost || (!cost.usd && !cost.all)) return '';
  return cost.usd ? `${cost.all ? 'cost' : 'at least'} ${money(cost.usd)}` : 'free';
}
export const modelKey = (m: Pick<ImageModelChoice, 'gateway' | 'model'>): string => `${m.gateway}|${m.model}`;

/** The longest side of a picture given to work from: enough for a face or a thing to be known again. */
const REFERENCE_MAX = 1024;
/** A picture file as a `data:` address. */
export const readPicture = (f: File) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error ?? new Error('That picture could not be read.')); r.readAsDataURL(f); });
/** A picture made small enough to send. */
export async function shrunk(dataUrl: string): Promise<string> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('That picture could not be opened.')); img.src = dataUrl; });
  const k = Math.min(1, REFERENCE_MAX / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = c.getContext('2d')!;
  // See-through parts would turn black as a JPEG.
  g.fillStyle = 'white';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.92);
}

let next = 1;

/**
 * Making pictures from words: what is being asked for and the pictures made since Mobius opened. Kept with Photo's own
 * state, so going to another app while pictures are on their way loses nothing.
 */
export function usePhotoMake(refresh: () => Promise<unknown>) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const [style, setStyle] = useState<Style>('');
  const [shape, setShape] = useState<Shape>('square');
  const [count, setCount] = useState(4);
  const [from, setFrom] = useState<Reference[]>([]);
  const [takes, setTakes] = useState<Take[]>([]);
  const [models, setModels] = useState<ImageModelChoice[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [problem, setProblem] = useState('');
  const asked = useRef(0);

  const loadModels = useCallback(async () => {
    const now = ++asked.current;
    const got = await window.mobius.providers?.imageModels?.().catch(() => null);
    if (now !== asked.current) return;
    setModels(got?.choices ?? []);
    setChosen(got?.chosen ?? '');
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    void loadModels();
    return window.mobius.providers?.onChanged(() => void loadModels());
  }, [open, loadModels]);
  const model = models?.find((m) => modelKey(m) === chosen) ?? null;
  /** The same choice as Settings, AI model, Pictures. */
  const choose = useCallback(async (m: ImageModelChoice) => {
    const done = await window.mobius.providers?.useImages?.(m.gateway, m.model).catch((e: Error) => ({ ok: false as const, error: e.message }));
    if (done?.ok) { setProblem(''); await loadModels(); } else setProblem(done?.error ?? 'That cannot be set here.');
  }, [loadModels]);

  /** Making them on this computer is set up: it is used from now on, unless a service was chosen. */
  const here = useCallback(async () => {
    const got = await window.mobius.providers?.imageModels?.().catch(() => null);
    const free = got?.choices.find((c) => c.gateway === HERE);
    if (free && !got?.chosen) await choose(free); else await loadModels();
  }, [choose, loadModels]);

  /** Asks for `many` pictures at once; each shows as soon as it is there. */
  const ask = useCallback(async (prompt: string, as: Shape, many: number, given: readonly string[]) => {
    const api = window.mobius.photos;
    if (!api?.make) { setProblem('Making pictures needs the Mobius app.'); return; }
    setProblem('');
    const batch = Array.from({ length: many }, (): Take => ({ id: next++, words: prompt, shape: as, state: 'making', from: given }));
    setTakes((all) => [...batch, ...all]);
    await Promise.all(batch.map(async (take) => {
      const change = (to: Partial<Take>) => setTakes((all) => all.map((t) => (t.id === take.id ? { ...t, ...to } : t)));
      const made = await api.make!(prompt, as, [...given]).catch((e: Error) => ({ ok: false as const, message: e.message }));
      if (!made.ok) { change({ state: 'failed', message: made.message }); return; }
      const read = await api.read(made.path).catch(() => null);
      change({ state: 'made', path: made.path, cost: made.cost, ...(read && !isNotesFailure(read) ? { dataUrl: read.dataUrl } : {}) });
    }));
    await refresh();
  }, [refresh]);
  const make = useCallback(() => ask(promptFor(words, style), shape, count, from.map((f) => f.dataUrl)), [ask, words, style, shape, count, from]);
  const again = useCallback((t: Take) => { setTakes((all) => all.filter((x) => x.id !== t.id)); return ask(t.words, t.shape, 1, t.from); }, [ask]);
  const more = useCallback((t: Take, many: number) => (t.dataUrl ? ask(likeThis(t.words), t.shape, many, [t.dataUrl]) : Promise.resolve()), [ask]);
  const addFrom = useCallback((list: readonly Omit<Reference, 'id'>[]) => setFrom((all) => [...all, ...list.map((r) => ({ ...r, id: next++ }))]), []);
  const removeFrom = useCallback((id: number) => setFrom((all) => all.filter((r) => r.id !== id)), []);
  /** A picture moved to another album, or (with null) taken away. */
  const settle = useCallback((id: number, path: string | null) => setTakes((all) => (path === null ? all.filter((t) => t.id !== id) : all.map((t) => (t.id === id ? { ...t, path } : t)))), []);
  return { open, setOpen, here, words, setWords, style, setStyle, shape, setShape, count, setCount, from, addFrom, removeFrom, takes, settle, models, model, choose, problem, setProblem, make, again, more, busy: takes.some((t) => t.state === 'making') };
}
export type PhotoMake = ReturnType<typeof usePhotoMake>;
