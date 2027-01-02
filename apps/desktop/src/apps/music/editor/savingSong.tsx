/** Exports, templates, and finishing a song. */
import { EXPORT_FORMATS, EXPORT_FORMAT } from '../music-export';
import { parseSong, writeSong } from '../song-format';
import { MAX_MIDI_BYTES, readMidiFile, addMidiTracks, songToMidi } from '../music-midi-file';
import { engineReady } from '../music-engine';
import { balanceParts, applyBalance, FINISHES, readyToFinish, FINISH_PEAK, FINISH_RELEASE, applyFinish, lufsText } from '../music-mix';
import { type SongSize, cannotBuild, buildSong, songBars } from '../music-build';
import { type OwnTemplate, OWN_TEMPLATES_KEY, saveOwnTemplate, applyOwnTemplate, applyTemplate, TEMPLATES } from '../music-templates';
import { useInEntry } from '../../../common/between/handing';
import { songSound } from '../music-give';
import type { MenuEntry } from '../../../ui';
import type { RenderStems } from './parts';
import type { WithRecordingKeys } from './recordingKeys';

export function savingSong(w: WithRecordingKeys) {
  const {
    exporting, songs, setExported, setExporting, song, exportFormat, change, setSelected, setOwnTemplates,
    ownTemplates, setExportFormat, playing, stop, setView, setZoom, finishing, setFinishing, exportStop,
  } = w;
  /** Renders the whole song, every track through its devices and volume line plus a short tail, and saves it as a WAV in the song's Exports folder. */
  /** Renders every heard track, return and Main into its own WAV, all the same length, in the song's Exports folder
   *  (Live 12 manual 5.1.3.1, Rendered Track: All Individual Tracks); a silent track gets no file. */
  const exportStems = async () => {
    if (exporting || !songs.page) return;
    const engine = (await engineReady()) ? (window.mobius?.music as (NonNullable<typeof window.mobius>['music'] & { renderStems?: RenderStems }) | undefined) : undefined;
    if (!engine?.renderStems) { setExported({ text: engine ? 'Exporting stems needs a newer Mobius desktop app.' : 'Export needs the Mobius desktop app.', kind: 'note' }); return; }
    setExporting(true);
    const name = songs.page.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Song';
    setExported({ text: `Exporting the tracks of “${name}”…`, kind: 'busy', progress: 0 });
    try {
      const done = await engine.renderStems(songs.page.path, name, song, exportFormat);
      if (!done.ok) { setExported({ text: `Couldn’t export: ${done.message}`, kind: 'note' }); return; }
      const over = done.files.filter((f) => f.over).length;
      const loud = !over ? '' : exportFormat === 'wav32' ? ` ${over === 1 ? 'One peaks' : `${over} peak`} over 0 dB, so ${over === 1 ? 'it' : 'they'} will clip if made 16 or 24-bit or MP3.` : ` ${over === 1 ? 'One went' : `${over} went`} over 0 dB and clipped: turn ${over === 1 ? 'it' : 'them'} down, or export as 32-bit float.`;
      setExported({ text: `Exported ${done.files.length} ${done.files.length === 1 ? 'track' : 'tracks'} to ${done.saved}.${loud}`, kind: 'done' });
    } catch (err) {
      setExported({ text: `Couldn’t export: ${err instanceof Error ? err.message : String(err)}`, kind: 'note' });
    } finally { setExporting(false); }
  };
  /** Brings in a MIDI file (.mid) from another app: its tracks join the song as MIDI tracks; an empty song takes its tempo and time signature. */
  const importMidi = async (file: File) => {
    if (file.size > MAX_MIDI_BYTES) { setExported({ text: 'That MIDI file is too big.', kind: 'note' }); return; }
    const midi = readMidiFile(new Uint8Array(await file.arrayBuffer()));
    if (typeof midi === 'string') { setExported({ text: midi, kind: 'note' }); return; }
    if (midi.tracks.length === 0) { setExported({ text: 'That MIDI file has no notes.', kind: 'note' }); return; }
    let added = 0;
    let took = false;
    change((s) => { const got = addMidiTracks(s, midi); added = got.ids.length; took = got.tookTempo; if (got.ids[0]) setSelected(got.ids[0]); });
    const tempo = took && midi.tempo ? ` at ${Math.round(midi.tempo)} bpm` : '';
    const changes = midi.tempoChanges > 0 ? ` Its ${midi.tempoChanges === 1 ? 'tempo change was' : `${midi.tempoChanges} tempo changes were`} left out.` : '';
    setExported({ text: `Brought in ${added === 1 ? '1 track' : `${added} tracks`} from “${file.name}”${tempo}.${changes}`, kind: 'note' });
  };
  /** Saves the song's MIDI tracks as a MIDI file in its Exports folder, to open in another app. */
  const exportMidi = async () => {
    if (!songs.page) return;
    const save = window.mobius?.songs?.saveExport;
    if (!save) { setExported({ text: 'Export needs the Mobius desktop app.', kind: 'note' }); return; }
    const name = songs.page.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Song';
    const bytes = songToMidi(song, name);
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const done = await save(songs.page.path, `${name}.mid`, btoa(text));
    setExported('saved' in done ? { text: `Exported the notes to ${done.saved}.`, kind: 'done' } : { text: `Couldn’t export: ${done.message}`, kind: 'note' });
  };
  /** Your own templates (Live 12's Save Live Set As Template), kept on this computer. */
  const keepTemplates = (next: OwnTemplate[]) => { setOwnTemplates(next); try { window.localStorage.setItem(OWN_TEMPLATES_KEY, JSON.stringify(next)); } catch { /* not kept */ } };
  const saveTemplate = () => {
    const name = songs.page?.title.trim() || 'Template';
    const next = saveOwnTemplate(ownTemplates, name, song);
    if (next === 'too big') { setExported({ text: 'This song is too big to keep as a template.', kind: 'note' }); return; }
    keepTemplates(next);
    setExported({ text: `Saved “${name.slice(0, 60)}” as a template. New songs offer it.`, kind: 'note' });
  };
  /** A new song from a template, in this song's key, beside it in its folder; this one stays as it is. */
  const startFromTemplate = (id: string) => {
    const made = parseSong('');
    if (!('song' in made)) return;
    const fresh = made.song;
    fresh.key = song.key;
    const own = id.startsWith('own:') ? ownTemplates.find((t) => `own:${t.name}` === id) : undefined;
    const filled = own ? applyOwnTemplate(fresh, own) : applyTemplate(fresh, id);
    if (!filled) return;
    const folder = songs.page?.path.split('/')[0] ?? songs.notebooks[0]?.name;
    void songs.createPage(folder ?? 'Songs', own ? own.name : TEMPLATES.find((t) => t.id === id)?.name ?? 'Untitled', writeSong(fresh));
  };
  const browserTemplates = [...TEMPLATES.map((t) => ({ id: t.id, name: t.name, line: `${t.line}`, own: false })), ...ownTemplates.map((t) => ({ id: `own:${t.name}`, name: t.name, line: 'Your template: its tracks, devices, notes and mix', own: true }))];
  const format = EXPORT_FORMATS.find((f) => f.id === exportFormat)!;
  const exportEntries: MenuEntry[] = [
    useInEntry(() => { const page = songs.page; return page && { from: { title: page.title, path: `studio/${page.path}` }, sound: () => songSound(page.path, song, page.title) }; }, { detail: 'The song as one sound: under a film, in another song or a note', disabled: exporting || song.tracks.length === 0 }),
    { label: `Export Main as ${format.word}`, keys: 'Ctrl+Shift+E', disabled: exporting || song.tracks.length === 0, run: () => void exportWav() },
    { label: `Export all tracks as ${format.word}s (stems)`, disabled: exporting || song.tracks.length === 0, run: () => void exportStems() },
    { label: 'Export as a loop', detail: 'An Ogg that goes round with no gap, for a game or a web page', disabled: exporting || song.tracks.length === 0, run: () => void exportWav('loop') },
    { label: 'Export song as MIDI file', disabled: !song.tracks.some((t) => t.kind !== 'audio' && t.clips.some((c) => c.notes.length > 0)), run: () => void exportMidi() },
    ...EXPORT_FORMATS.map((f, i) => ({ label: f.label, checked: f.id === exportFormat, separated: i === 0, run: () => { setExportFormat(f.id); try { window.localStorage.setItem(EXPORT_FORMAT, f.id); } catch { /* not kept */ } } })),
    // Sounds from files stay with the song: a template keeps its tracks, devices, notes and mix.
    { label: 'Save song as template', separated: true, disabled: song.tracks.length === 0, run: saveTemplate },
  ];
  /** Lays the loop out as a whole song, in Arrange, from its start. */
  const build = (size: SongSize) => {
    const why = cannotBuild(song);
    if (why) { setExported({ text: why, kind: 'note' }); return; }
    if (playing) stop();
    change((s) => { buildSong(s, size); });
    setView('arrange');
    setZoom(1);
    setExported({ text: `Built a song of ${songBars(size)} bars from the loop. Undo puts the loop back.`, kind: 'done' });
  };
  /** Has the engine listen to the song (`doing`, said meanwhile), then does what it found. */
  const listenTo = async (doing: string, ask: (music: NonNullable<typeof window.mobius>['music'] & object, path: string) => Promise<string>) => {
    if (finishing || !songs.page) return;
    const music = (await engineReady()) ? window.mobius?.music : undefined;
    if (!music?.balance || !music.finish) { setExported({ text: music ? 'This needs a newer Mobius desktop app.' : 'This needs the Mobius desktop app.', kind: 'note' }); return; }
    setFinishing(true);
    setExported({ text: doing, kind: 'busy' });
    try {
      setExported({ text: await ask(music, songs.page.path), kind: 'done' });
    } catch (err) {
      setExported({ text: err instanceof Error ? err.message : String(err), kind: 'note' });
    } finally { setFinishing(false); }
  };
  const balanceMix = () => listenTo('Listening to each track…', async (music, path) => {
    const got = await music.balance!(path, song, balanceParts(song));
    if (!got.ok) throw new Error(got.message);
    let moved = 0;
    change((s) => { moved = applyBalance(s, got.tracks); });
    return moved ? `Balanced the tracks: ${moved} ${moved === 1 ? 'fader' : 'faders'} moved.` : 'The tracks were balanced already.';
  });
  const finishSong = (to: (typeof FINISHES)[number]) => listenTo('Listening to the whole song…', async (music, path) => {
    const got = await music.finish!(path, readyToFinish(song), to.lufs, FINISH_PEAK, FINISH_RELEASE, (song.locators ?? []).map((l) => l.beat));
    if (!got.ok) throw new Error(got.message);
    change((s) => { applyFinish(s, got.made); });
    const short = got.made.lufs < to.lufs - 0.5 ? ' That is as loud as it goes without being flattened.' : '';
    return `Finished: ${lufsText(got.made.lufs)}, its highest peak ${got.made.true_peak.toFixed(1).replace('-', '−')} dB.${short}`;
  });
  const nothingYet = song.tracks.length === 0;
  const finishEntries: MenuEntry[] = [
    { label: 'Build a short song from the loop', detail: `${songBars('short')} bars: an intro, a rise, a drop, a break and a bigger drop`, disabled: nothingYet, run: () => build('short') },
    { label: 'Build a full song from the loop', detail: `${songBars('full')} bars, with room for each part`, disabled: nothingYet, run: () => build('full') },
    { label: 'Balance the tracks', detail: 'Sets every fader by listening to each track', separated: true, disabled: nothingYet, run: () => void balanceMix() },
    ...FINISHES.map((f, i): MenuEntry => ({ label: f.name, detail: f.line, separated: i === 0, disabled: nothingYet, run: () => void finishSong(f) })),
  ];
  const exportWav = async (shape?: 'loop') => {
    if (exporting || !songs.page) return;
    const engine = (await engineReady()) ? window.mobius?.music : undefined;
    if (!engine) { setExported({ text: 'Export needs the Mobius desktop app.', kind: 'note' }); return; }
    setExporting(true);
    const name = `${songs.page.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Song'}${shape ? ' loop.ogg' : `.${format.ext}`}`;
    setExported({ text: `Exporting “${name}”…`, kind: 'busy', progress: 0 });
    const stop = new AbortController();
    exportStop.current = stop;
    try {
      // The engine renders and saves in one step, at 32-bit float (as Live renders).
      const done = await engine.render(songs.page.path, name, song, shape ? 'ogg' : exportFormat, shape);
      if (stop.signal.aborted) throw new Error('stopped');
      // A 32-bit float file keeps anything over 0 dB; say so, as it clips once made into 16 or 24-bit. A 16 or 24-bit
      // file has clipped already.
      const peak = done && 'saved' in done && (done.over ?? 0) > 0 ? (done.peakDb ?? 0).toFixed(1) : null;
      const loud = peak === null ? '' : exportFormat === 'wav32' ? ` It peaks at +${peak} dB, so it will clip if made 16 or 24-bit or MP3.` : ` It peaked at +${peak} dB and clipped: turn it down, or export as 32-bit float.`;
      if (done && 'saved' in done) setExported({ text: `Exported “${done.name}” to ${done.saved.split('/')[0]}.${loud}`, kind: 'done' });
      else setExported({ text: done && 'message' in done ? `Couldn’t export: ${done.message}` : 'Couldn’t export the song.', kind: 'note' });
    } catch (err) {
      if (stop.signal.aborted) setExported({ text: `Didn’t export “${name}”`, kind: 'note' });
      else setExported({ text: `Couldn’t export: ${err instanceof Error ? err.message : String(err)}`, kind: 'note' });
    } finally { setExporting(false); exportStop.current = null; }
  };
  return {
    importMidi, keepTemplates, startFromTemplate, browserTemplates, format, exportEntries, finishEntries, exportWav,
  };
}

export type WithSavingSong = WithRecordingKeys & ReturnType<typeof savingSong>;
