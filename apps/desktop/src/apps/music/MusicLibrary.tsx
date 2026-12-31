import type { MakeArrange } from './music-make';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button, Confirm, CONTENT_COLORS, Dot, FilterBar, Menu, PreviewStrip, SidebarSearch, type TagPicks } from '../../ui';
import { ContextMenu } from '../../common/basics/ContextMenu';
import { CATEGORIES, collect, DEVICE_KIND, DEVICES_CHANGED, LIBRARY, loadSavedDevices, previewShape, savedDevices, search, TAG_GROUPS, type Collections, type LibraryCategory, type LibraryItem } from './music-library';
import { previewSound } from './music-engine';
import { SAMPLE_DRAG, sampleName } from './MusicSample';
import { MusicMake } from './MusicMake';
import { Mark, markOfItem, type MarkKind } from './MusicMarks';
import { LIBRARY_DRAG } from './music-device-drops';
import { starterNotes } from './music-clips';
import { KIT_DEFAULTS } from './song-format';
import { isInstrument, isVst3, PLUGIN_DRAG, type FoundPlugin } from './MusicPlugin';

/** Collections' seven colours, as in Live; keys 1 to 7 put the chosen item in one. */
const COLLECTION_COLORS = CONTENT_COLORS.slice(0, 7);
/** Key names as the song's key is written (song-format's KEYS). */
const ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
/** What a row is, shown in grey when several kinds are listed together (as Live's icons do under All). */
const KIND: Record<LibraryItem['category'], string> = { sounds: 'Sound', drums: 'Kit', instruments: 'Instrument', clips: 'Clip', midi: 'MIDI Effect', effects: 'Effect', devices: 'Device' };
/** Collections by name: the first is Favourites, as in Live; the rest go by their colour. */
const collectionName = (i: number) => (i === 0 ? 'Favorites' : `${COLLECTION_COLORS[i]![0]!.toUpperCase()}${COLLECTION_COLORS[i]!.slice(1)}`);
/** The library's places, each with the picture its kind has in the list. */
const PLACE_MARKS: Record<LibraryCategory, MarkKind> = { all: 'all', sounds: 'sound', drums: 'drums', instruments: 'keys', clips: 'clip', midi: 'midi', effects: 'effect', devices: 'device' };
const STORE = 'mobius.music.collections';
const PLACE = 'mobius.music.browser-place';
const INTO = 'mobius.music.library.into';
const PREVIEW = 'mobius.music.preview';

function load<T>(key: string, empty: T): T {
  try { const v = window.localStorage.getItem(key); return v ? (JSON.parse(v) as T) : empty; } catch { return empty; }
}
function keep(key: string, value: unknown) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* not kept */ }
}

/** A short phrase in the song's key on the item's sound: the root, the fifth and the octave (a kit plays a beat). */
function audition(item: LibraryItem, key: string, db: number) {
  const gain = Math.min(1, 0.8 * 10 ** (db / 20));
  if (item.clip) {
    // A clip plays its first bar, in the song's key, at 120 on its own sound.
    const sound = item.clip.sound ? LIBRARY.find((it) => it.id === item.clip!.sound) : undefined;
    const voice = { instrument: item.clip.instrument, sound: sound?.sound, kit: item.clip.instrument === 'drums' ? KIT_DEFAULTS : undefined };
    for (const n of starterNotes(item.clip.id, key).filter((n) => n.start < 4)) {
      window.setTimeout(() => previewSound(voice, n.pitch, gain * n.velocity, Math.min(n.length, 4 - n.start) * 0.5), n.start * 500);
    }
    return;
  }
  if (!item.instrument) return;
  const root = 48 + Math.max(0, ROOTS.indexOf(key.split(' ')[0] ?? 'C'));
  // A recorded instrument is heard where it plays best, each note long enough to know it by.
  const real = item.recorded;
  const low = real ? (real.name === 'tuba' || real.name === 'concert-drums' ? root - 12 : real.name === 'violins' ? root + 12 : root) : root;
  const notes = real?.name === 'concert-drums' ? [36, 41, 49, 53] : real ? [low, low + 7, low + 12] : item.instrument === 'drums' ? [36, 42, 38, 42] : item.instrument === 'bass' ? [root - 12, root - 5, root] : [root, root + 7, root + 12];
  notes.forEach((p, i) => window.setTimeout(() => previewSound({ instrument: item.instrument!, sound: item.sound, kit: item.kit, recorded: real }, p, gain, real ? 0.9 : item.instrument === 'pad' ? 0.6 : 0.3), i * (real ? 420 : 180)));
}

/** Where the Browser is: a Library category, a collection (by its key, 1 to 7), or the Songs place. */
type Place = LibraryCategory | `c${number}` | 'songs' | 'templates' | 'samples' | 'make' | 'plugins';

/** In one column, the kinds of effect are one place, and an instrument saved from the Workbench is among the instruments. */
const slimPlace = (place: Place): Place => (place === 'midi' || place === 'devices' ? 'effects' : place === 'templates' ? 'all' : place);
const inSlim = (it: LibraryItem, category: string) => category === 'all' || category === (it.category === 'midi' || it.category === 'devices' ? (it.device?.for === 'instrument' ? 'instruments' : 'effects') : it.category);

/** A song template the Templates place lists: Mobius's own or one you saved, by its id there. */
export interface BrowserTemplate { id: string; name: string; line: string; own: boolean }

/**
 * Music's Browser, after Live 12's (docs/reference/music-parity.md, "The Library panel"; Live 12 manual, Working with
 * the Browser): search on top, then the sidebar (Collections, Library, Places) beside the results (tag filters, then
 * Name and Type), and the preview strip with Similar sounds at the foot. Songs is a Place, holding the songs list.
 * Enter or a double-click puts the chosen item on the chosen track (a sound replaces its sound, an effect is added), or
 * on a new track when the kinds don't match.
 */
export function MusicLibrary({ songKey, songTime, target, onUse, songs, songPath = '', onUseSample, plugins, onUsePlugin, arrange, makeSong, openMake, onMakeOpened, templates, slim = false }: {
  /** One column at the left of the song, with the Desk on: the places first, then what is in the one pressed. */
  slim?: boolean;
  /** Song templates (Live 12's Templates label), Mobius's and yours: choosing one starts a new song from it. */
  templates?: { items: readonly BrowserTemplate[]; onUse: (id: string) => void };
  /** What Make can do in the arrangement: a part for the time selection, the open audio clip made again or longer. */
  arrange?: MakeArrange;
  /** Make's form for a whole song. */
  makeSong?: ReactNode;
  /** Changed to open Make from outside. */
  openMake?: number;
  /** Told once it has, where this panel comes and goes: the next time it opens as it was left. */
  onMakeOpened?: (() => void) | undefined;
  /** The plug-ins on this computer, listed by the Plug-ins place, with why they couldn't be read and a way to look again. */
  plugins?: { all: FoundPlugin[]; message: string | null; rescan: () => void };
  /** A plug-in put on the chosen track (an instrument in place of its own, an effect at the end of its chain); why not,
   *  or null. */
  onUsePlugin?: (found: FoundPlugin) => Promise<string | null>;
  songKey: string;
  /** The song's tempo and time signature, which the Make place's loops are made in. */
  songTime?: { tempo: number; signature: readonly [number, number] };
  /** The open song's page, whose Samples folder the Samples place lists. */
  songPath?: string;
  /** A sample put on the chosen track (Enter or a double-click); it can also be dragged onto a sampler, pad or audio track. */
  onUseSample?: (file: string) => void;
  /** The chosen track, named for the tooltips; null when the song has none. */
  target: { name: string; drums: boolean } | null;
  onUse: (item: LibraryItem) => void;
  /** The songs list, shown when the Songs place is chosen. */
  songs?: ReactNode;
}) {
  const [place, setPlace] = useState<Place>(() => { const was = load<Place>(PLACE, 'all'); return !slim ? was : localStorage.getItem(INTO) === '1' ? slimPlace(was) : 'all'; });
  const category: LibraryCategory | `c${number}` = place === 'songs' || place === 'templates' || place === 'samples' || place === 'make' || place === 'plugins' ? 'all' : place;
  // The Plug-ins place: the one chosen, and what happened when one was put on a track.
  const [pluginAt, setPluginAt] = useState<string | null>(null);
  const [pluginNote, setPluginNote] = useState<string | null>(null);
  // The song's own samples (its Samples folder, takes included), asked of the engine when the place opens.
  const [samples, setSamples] = useState<string[] | null>(null);
  const [sampleAt, setSampleAt] = useState<string | null>(null);
  const [samplesProblem, setSamplesProblem] = useState<string | null>(null);
  // Asked again after Make saves takes.
  const [madeCount, setMadeCount] = useState(0);
  useEffect(() => {
    if (place !== 'samples' && place !== 'make') return;
    let live = true;
    setSamples(null);
    setSamplesProblem(null);
    const m = typeof window === 'undefined' ? undefined : window.mobius?.music;
    if (!songPath || !m?.samples) { setSamples([]); return; }
    // Asked inside a promise, so a refusal however it comes is shown, not thrown into the page.
    const list = m.samples;
    void Promise.resolve().then(() => list(songPath)).then((r) => { if (!live) return; setSamples(r.ok ? r.files : []); if (!r.ok) setSamplesProblem(r.message); }, (err) => { if (!live) return; setSamples([]); setSamplesProblem(err instanceof Error ? err.message : String(err)); });
    return () => { live = false; };
  }, [place, songPath, madeCount]);
  const [query, setQuery] = useState('');
  // After the search it filters by (read during render, so it must be declared first).
  const shownSamples = (samples ?? []).filter((f) => !query.trim() || f.toLowerCase().includes(query.trim().toLowerCase()));
  const shownPlugins = pluginMatches(plugins?.all ?? [], query);
  const shownTemplates = (templates?.items ?? []).filter((t) => !query.trim() || `${t.name} ${t.line}`.toLowerCase().includes(query.trim().toLowerCase()));
  const [templateAt, setTemplateAt] = useState<string | null>(null);
  const pluginKey = (p: FoundPlugin) => `${p.file}#${p.id}`;
  const usePlugin = (p: FoundPlugin) => {
    if (!onUsePlugin) return;
    setPluginNote(`Starting ${p.name}…`);
    void onUsePlugin(p).then((why) => setPluginNote(why ?? (isInstrument(p) ? `${target && !target.drums ? target.name : 'A new track'} plays ${p.name}` : `Added to ${target?.name ?? 'the track'}`)));
  };
  // In one column a place is gone into and out of again; searching shows what is found wherever it is.
  const [into, setInto] = useState(() => localStorage.getItem(INTO) === '1');
  const root = useRef<HTMLDivElement>(null);
  /** Into a place, or out to all of them; the keyboard follows, as the row it was on is gone. */
  const go = (to: Place | null) => {
    const from = place;
    setInto(to !== null);
    keep(INTO, to ? 1 : 0);
    setPlace(to ?? 'all');
    window.requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(to ? '.studio-browser-back' : `.studio-browser-place[data-place="${from}"]`)?.focus());
  };
  const inside = !slim || into || query.trim() !== '';
  const [picks, setPicks] = useState<TagPicks>({});
  const [collections, setCollections] = useState<Collections>(() => load(STORE, {}));
  const [chosen, setChosen] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ on: boolean; raw: boolean; db: number }>(() => load(PREVIEW, { on: true, raw: false, db: -6 }));
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => keep(STORE, collections), [collections]);
  useEffect(() => keep(PREVIEW, preview), [preview]);
  useEffect(() => keep(PLACE, place), [place]);
  useEffect(() => { if (openMake) { if (slim) go('make'); else setPlace('make'); onMakeOpened?.(); } }, [openMake]); // eslint-disable-line react-hooks/exhaustive-deps
  // The songs have a list of their own with the Desk on.
  useEffect(() => { if (place === 'songs' && !songs) setPlace('all'); }, [place, songs]);

  // Devices saved from the Workbench, read again when one is saved.
  const [saved, setSaved] = useState<readonly LibraryItem[]>(savedDevices);
  useEffect(() => {
    let live = true;
    const read = () => { void loadSavedDevices().then((items) => { if (live) setSaved(items); }, () => undefined); };
    read();
    window.addEventListener(DEVICES_CHANGED, read);
    return () => { live = false; window.removeEventListener(DEVICES_CHANGED, read); };
  }, []);
  // A saved device's menu (Remove from Library), and the one waiting on Remove being confirmed.
  const [deviceMenu, setDeviceMenu] = useState<{ x: number; y: number; it: LibraryItem } | null>(null);
  const [removing, setRemoving] = useState<LibraryItem | null>(null);
  const removeDevice = async (it: LibraryItem) => {
    const api = window.mobius?.songs;
    if (it.file && api?.removeDevice) await api.removeDevice(it.file);
    window.dispatchEvent(new Event(DEVICES_CHANGED));
  };
  const inCollection = category.startsWith('c') ? Number(category.slice(1)) : 0;
  const results = useMemo(() => {
    const found = search([...LIBRARY, ...saved], inCollection || slim ? 'all' : (category as LibraryCategory), query, picks);
    return inCollection ? found.filter((it) => collections[it.id]?.includes(inCollection)) : slim ? found.filter((it) => inSlim(it, category)) : found;
  }, [category, inCollection, query, picks, collections, saved, slim]);
  // In one column only the tags something here has are offered: effects have none.
  const tagGroups = useMemo(() => {
    const groups = TAG_GROUPS.map((g) => ({ id: g.id, name: g.name, tags: g.tags as readonly string[] }));
    if (!slim) return groups;
    const here = [...LIBRARY, ...saved].filter((it) => (inCollection ? collections[it.id]?.includes(inCollection) : inSlim(it, category)));
    return groups.map((g) => ({ ...g, tags: g.tags.filter((t) => here.some((it) => it.tags[g.id]?.includes(t))) })).filter((g) => g.tags.length > 0);
  }, [slim, saved, inCollection, collections, category]);
  const item = results.find((it) => it.id === chosen) ?? null;
  const shape = useMemo(() => (item ? previewShape(item) : null), [item]);
  const seconds = shape ? Math.max(1, Math.round(shape.seconds)) : 0;
  const counts = useMemo(() => COLLECTION_COLORS.map((_, i) => Object.values(collections).filter((ks) => ks.includes(i + 1)).length), [collections]);

  const choose = (it: LibraryItem, play: boolean) => {
    setChosen(it.id);
    if (play) audition(it, songKey, preview.db);
    afterFocus(it.id);
  };
  const afterFocus = (id: string) => window.requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus());
  /** Similar sounds, as in Live 12: the same kind with the same tags, the chosen one first. */
  const similar = (it: LibraryItem) => {
    if (slim) go(slimPlace(it.category)); else setPlace(it.category);
    setQuery('');
    setPicks(Object.fromEntries(Object.entries(it.tags).filter(([, t]) => t.length > 0)));
    afterFocus(it.id);
  };

  const onKey = (e: KeyboardEvent<HTMLLIElement>, it: LibraryItem) => {
    const at = results.findIndex((r) => r.id === it.id);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = results[Math.max(0, Math.min(results.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) choose(next, preview.on);
    } else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); audition(it, songKey, preview.db); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); audition(it, songKey, preview.db); }
    else if (e.key === 'Enter') { e.preventDefault(); onUse(it); }
    else if (/^[0-7]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); setCollections((c) => collect(c, it.id, Number(e.key))); }
    else if (e.key === 'Escape') { e.preventDefault(); setQuery(''); setPicks({}); }
  };

  const row = (id: Place, label: ReactNode, name: string, count?: number) => (
    <li key={id}><button type="button" className="studio-browser-place" aria-current={(!slim && place === id) || undefined} aria-label={name} data-place={id} onClick={() => { if (!slim) { setPlace(id); return; } setPicks({}); go(id); }}>
      {label}{count ? <span className="studio-browser-count">{count}</span> : null}{slim && <svg className="studio-browser-go" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>}
    </button></li>
  );
  const useTitle = (it: LibraryItem) => (it.device ? (it.device.for === 'instrument' ? (target ? `Play ${target.name} with it` : 'Add as a new track') : target ? `Add to ${target.name}` : 'Add on a new track') : it.clip ? (target && (it.clip.instrument === 'drums') === target.drums ? `Add to ${target.name}, after its clips` : 'Add on a new track') : it.effect || it.midiEffect ? (target ? `Add to ${target.name}` : 'Add a track first') : target && (it.instrument === 'drums') === target.drums ? `Put on ${target.name}` : 'Add as a new track');
  const placeName = slim && place === 'effects' ? 'Effects' : place.startsWith('c') && /^c\d$/.test(place) ? collectionName(Number(place.slice(1)) - 1) : CATEGORIES.find((c) => c.id === place)?.name ?? { songs: 'Songs', templates: 'Templates', samples: 'Samples', make: 'Make', plugins: 'Plug-ins' }[place as string] ?? 'All';
  const kept = <>
          <p className="studio-browser-title">Collections</p>
          <ul>{COLLECTION_COLORS.map((c, i) => (slim && !counts[i] ? null : row(`c${i + 1}`, <><Dot color={c} /><span>{collectionName(i)}</span></>, `${collectionName(i)} (collection ${i + 1})`, counts[i])))}</ul>
  </>;
  // Raw and the preview volume live here, so the preview strip stays one line.
  const options = (
    <Menu label="Browser options" entries={[
      { label: 'Raw (its own tempo, once)', checked: preview.raw, run: () => setPreview((p) => ({ ...p, raw: !p.raw })) },
      ...[0, -6, -12, -18].map((db, i) => ({ label: `Preview volume ${db === 0 ? '0' : `−${-db}`} dB`, checked: preview.db === db, separated: i === 0, run: () => setPreview((p) => ({ ...p, db })) })),
    ]} trigger={<button type="button" className="ui-icon-button studio-browser-more" aria-label="Browser options" title="Browser options: Raw, preview volume"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h.01M8 8h.01M12.5 8h.01" /></svg></button>} />
  );
  return (
    <div ref={root} className="studio-library" role="region" aria-label="Library" data-slim={slim || undefined} data-into={(into && !query.trim() && !['all', 'effects'].includes(place)) || undefined}
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); if (place === 'songs') setPlace('all'); e.currentTarget.querySelector<HTMLInputElement>('.studio-library-search input, .studio-library-search')?.focus(); } }}>
      <div className="studio-library-head">
        <span className="studio-library-search"><SidebarSearch label="Search the library" value={query} onChange={(q) => { setQuery(q); if (place === 'songs' && q) setPlace('all'); }} /></span>
        {!slim && options}
      </div>
      {slim && inside && <div className="studio-browser-at"><button type="button" className="studio-browser-back" aria-label={`Back to all places from ${placeName}`} onClick={() => { setQuery(''); setPicks({}); go(null); }}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 4 6 8l4 4" /></svg>{query.trim() && !into ? 'Everything' : placeName}
      </button>{options}</div>}
      <div className="studio-browser-cols">
        {(!slim || !inside) && <nav className="studio-browser-side" aria-label="Places">
          {!slim && kept}
          {!slim && <p className="studio-browser-title">Library</p>}
          <ul>{CATEGORIES.filter((c) => !slim || slimPlace(c.id) === c.id).map((c) => { const name = slim && c.id === 'effects' ? 'Effects' : c.name; return row(c.id, <><Mark kind={PLACE_MARKS[c.id]} /><span>{name}</span></>, name); })}</ul>
          <p className="studio-browser-title">{slim ? 'Yours' : 'Places'}</p>
          <ul>
            {songs && row('songs', <><Mark kind="songs" /><span>Songs</span></>, 'Songs')}
            {templates && !slim && row('templates', <><Mark kind="template" /><span>Templates</span></>, 'Song templates', templates.items.length)}
            {row('samples', <><Mark kind="audio" /><span>Samples</span></>, 'Samples in this song')}
            {row('make', <><Mark kind="make" /><span>Make</span></>, 'Make a sound from words')}
            {plugins && row('plugins', <><Mark kind="plugin" /><span>Plug-ins</span></>, 'Plug-ins on this computer', plugins.all.length)}
          </ul>
          {slim && counts.some(Boolean) && kept}
        </nav>}
        {!inside ? null : place === 'plugins' && plugins ? (
          <div className="studio-browser-main">
            <div className="studio-library-cols" aria-hidden="true"><span>Name</span><span>Type</span></div>
            <ul className="studio-library-results" role="listbox" aria-label="Plug-ins">
              {shownPlugins.length === 0 && <li className="side-empty" role="presentation">{plugins.message ? `Couldn’t look for plug-ins: ${plugins.message}` : plugins.all.length === 0 ? 'No CLAP or VST3 plug-ins found on this computer.' : 'Nothing matches.'}</li>}
              {shownPlugins.map((p, i) => {
                const k = pluginKey(p);
                const instrument = isInstrument(p);
                const where = instrument ? (target && !target.drums ? `Play ${target.name} with it` : 'Add as a new track') : target ? `Add to ${target.name}` : 'Add a track first';
                return (
                  <li key={k} data-id={k} role="option" aria-selected={k === pluginAt} tabIndex={k === (pluginAt ?? pluginKey(shownPlugins[0]!)) || (!pluginAt && i === 0) ? 0 : -1} draggable
                    className="studio-library-row" title={`${p.name}${p.vendor ? ` by ${p.vendor}` : ''}. ${where} (Enter), or drag it onto a track or after the tracks.`}
                    onDragStart={(e) => { e.dataTransfer.setData(PLUGIN_DRAG, JSON.stringify(p)); e.dataTransfer.effectAllowed = 'copy'; }}
                    onClick={() => setPluginAt(k)} onDoubleClick={() => usePlugin(p)}
                    onKeyDown={(e) => {
                      const at = shownPlugins.indexOf(p);
                      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const next = shownPlugins[Math.max(0, Math.min(shownPlugins.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]; if (next) { setPluginAt(pluginKey(next)); window.requestAnimationFrame(() => (e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-id="${CSS.escape(pluginKey(next))}"]`))?.focus()); } }
                      else if (e.key === 'Enter') { e.preventDefault(); usePlugin(p); }
                    }}>
                    <span className="studio-library-name">{p.name}{p.vendor && <span className="studio-library-maker"> {p.vendor}</span>}</span>
                    <span className="studio-library-dots" />
                    <span className="studio-library-kind">{instrument ? 'Instrument' : 'Effect'}{isVst3(p) ? ' · VST3' : ''}</span>
                  </li>
                );
              })}
            </ul>
            <div className="studio-browser-pluginfoot">
              <span className="studio-browser-note" role="status">{pluginNote ?? ''}</span>
              <Button title="Look for plug-ins again, after installing one" onClick={() => { setPluginNote(null); plugins.rescan(); }}>Look again</Button>
            </div>
          </div>
        ) : place === 'templates' && templates ? (
          <div className="studio-browser-main">
            <div className="studio-library-cols" aria-hidden="true"><span>Name</span><span>Type</span></div>
            <ul className="studio-library-results" role="listbox" aria-label="Templates">
              {shownTemplates.length === 0 && <li className="side-empty" role="presentation">Nothing matches.</li>}
              {shownTemplates.map((t, i) => (
                <li key={t.id} data-id={t.id} role="option" aria-selected={t.id === templateAt} tabIndex={t.id === (templateAt ?? shownTemplates[0]?.id) || (!templateAt && i === 0) ? 0 : -1}
                  className="studio-library-row" title={`${t.line}. Start a new song from it (Enter or double-click)`}
                  onClick={() => setTemplateAt(t.id)} onDoubleClick={() => templates.onUse(t.id)}
                  onKeyDown={(e) => {
                    const at = shownTemplates.indexOf(t);
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const next = shownTemplates[Math.max(0, Math.min(shownTemplates.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]; if (next) { setTemplateAt(next.id); window.requestAnimationFrame(() => (e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-id="${CSS.escape(next.id)}"]`))?.focus()); } }
                    else if (e.key === 'Enter') { e.preventDefault(); templates.onUse(t.id); }
                  }}>
                  <span className="studio-library-name">{t.name}<span className="studio-library-maker"> {t.line}</span></span>
                  <span className="studio-library-dots" />
                  <span className="studio-library-kind">{t.own ? 'Yours' : 'Template'}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : place === 'samples' ? (
          <div className="studio-browser-main">
            <div className="studio-library-cols" aria-hidden="true"><span>Name</span><span>Folder</span></div>
            <ul className="studio-library-results" role="listbox" aria-label="Samples">
              {samples === null && <li className="side-empty" role="presentation">Looking…</li>}
              {samples !== null && shownSamples.length === 0 && <li className="side-empty" role="presentation">{samplesProblem ? `Couldn’t list the samples: ${samplesProblem}` : songPath ? 'No samples in this song yet. Drop a WAV on a sampler or pad, or record a take.' : 'Open a song to see its samples.'}</li>}
              {shownSamples.map((f, i) => (
                <li key={f} data-id={f} role="option" aria-selected={f === sampleAt} tabIndex={f === (sampleAt ?? shownSamples[0]) || (!sampleAt && i === 0) ? 0 : -1} draggable
                  className="studio-library-row" title={`${target ? `Put on ${target.name}` : 'Add as a new Sampler track'} (Enter), or drag onto a sampler, pad or audio track`}
                  onDragStart={(e) => { e.dataTransfer.setData(SAMPLE_DRAG, f); e.dataTransfer.effectAllowed = 'copy'; }}
                  onClick={() => setSampleAt(f)} onDoubleClick={() => onUseSample?.(f)}
                  onKeyDown={(e) => {
                    const at = shownSamples.indexOf(f);
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const next = shownSamples[Math.max(0, Math.min(shownSamples.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]; if (next) { setSampleAt(next); window.requestAnimationFrame(() => (e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-id="${CSS.escape(next)}"]`))?.focus()); } }
                    else if (e.key === 'Enter') { e.preventDefault(); onUseSample?.(f); }
                  }}>
                  <span className="studio-library-name">{sampleName(f)}</span>
                  <span className="studio-library-dots" />
                  <span className="studio-library-kind">{f.split('/').slice(1, -1).join('/') || 'Samples'}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : place === 'make' ? (
          <MusicMake songPath={songPath} songTime={{ tempo: songTime?.tempo ?? 120, key: songKey, signature: songTime?.signature ?? [4, 4] }} made={(samples ?? []).filter((f) => f.startsWith('Samples/Made/'))} targetName={target?.name ?? null}
            onMade={() => setMadeCount((n) => n + 1)} onUseSample={onUseSample} arrange={arrange} song={makeSong} />
        ) : place === 'songs' && songs ? <div className="studio-browser-songs">{songs}</div> : (
          <div className="studio-browser-main">
            {tagGroups.length > 0 && <FilterBar groups={tagGroups} value={picks} onChange={setPicks} onClear={() => setQuery('')} />}
            <div className="studio-library-cols" aria-hidden="true"><span>Name</span><span>Type</span></div>
            <ul ref={list} className="studio-library-results" role="listbox" aria-label="Results">
              {results.length === 0 && <li className="side-empty" role="presentation">{category === 'devices' && !query && saved.length === 0 ? 'No devices saved yet. Open a device in the Workbench and choose Save to library.' : 'Nothing matches.'}</li>}
              {results.map((it) => (
                <li key={it.id} data-id={it.id} role="option" aria-selected={it.id === chosen} tabIndex={it.id === (item?.id ?? results[0]?.id) ? 0 : -1}
                  className="studio-library-row" title={`${useTitle(it)} (Enter), or drag it onto a track or after the tracks. 1 to 7 put it in a collection, 0 clears.`} draggable
                  onDragStart={(e) => { e.dataTransfer.setData(LIBRARY_DRAG, it.id); e.dataTransfer.effectAllowed = 'copy'; }}
                  onClick={() => choose(it, preview.on)} onDoubleClick={() => onUse(it)} onKeyDown={(e) => onKey(e, it)}
                  onContextMenu={it.device ? (e) => { e.preventDefault(); setDeviceMenu({ x: e.clientX, y: e.clientY, it }); } : undefined}>
                  {(() => { const m = markOfItem(it); return <span className="studio-library-mark" style={{ '--tc': `var(--c-${m.color})` } as CSSProperties}><Mark kind={m.kind} /></span>; })()}
                  <span className="studio-library-name">{it.name}</span>
                  <span className="studio-library-dots">{(collections[it.id] ?? []).slice(0, 3).map((k) => <Dot key={k} color={COLLECTION_COLORS[k - 1]!} />)}</span>
                  <span className="studio-library-kind" data-own={(slim && !!it.device) || undefined}>{it.device ? (slim ? 'Yours' : DEVICE_KIND(it.device)) : KIND[it.category]}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {deviceMenu && createPortal(<ContextMenu x={deviceMenu.x} y={deviceMenu.y} label={deviceMenu.it.name} items={[{ action: 'delete', label: 'Remove from Library', danger: true, run: () => setRemoving(deviceMenu.it) }]} onClose={() => setDeviceMenu(null)} />, document.body)}
      <Confirm open={removing !== null} title={`Remove “${removing?.name ?? ''}” from the library?`} description="Its file goes from Devices. Songs that use it keep their own copy." action="Remove"
        onConfirm={() => { const it = removing; setRemoving(null); if (it) void removeDevice(it); }} onCancel={() => setRemoving(null)} />
      {(!slim || (inside && item)) && <div className="studio-browser-foot">
        <PreviewStrip compact on={preview.on} onToggle={(on) => setPreview((p) => ({ ...p, on }))} raw={preview.raw} onRaw={(raw) => setPreview((p) => ({ ...p, raw }))}
          name={item?.name} {...(shape ? { peaks: shape.peaks, time: `0:${String(seconds).padStart(2, '0')}` } : {})} volume={preview.db} onVolume={(db) => setPreview((p) => ({ ...p, db }))} />
        <Button disabled={!item || item.category === 'effects' || item.category === 'midi' || item.category === 'devices'} title={item ? `Sounds like ${item.name}: the same kind, with the same tags` : 'Choose a sound first'} onClick={() => { if (item) similar(item); }}>Similar sounds</Button>
      </div>}
    </div>
  );
}

/** The plug-ins a search finds: by name, maker or kind, every word somewhere; instruments first, then by maker. */
export function pluginMatches(all: readonly FoundPlugin[], query: string): FoundPlugin[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (p: FoundPlugin) => `${p.name} ${p.vendor} ${isInstrument(p) ? 'instrument' : 'effect'} ${p.features.join(' ')}`.toLowerCase();
  return all.filter((p) => words.every((w) => hay(p).includes(w)))
    .sort((a, b) => Number(isInstrument(b)) - Number(isInstrument(a)) || a.vendor.localeCompare(b.vendor) || a.name.localeCompare(b.name));
}
