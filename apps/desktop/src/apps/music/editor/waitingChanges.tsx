/** What Mobius changed, waiting to be kept or discarded. */
import { parseSong } from '../song-format';
import { CompareCard } from '../StudioCompare';
import { songChanges, listenFrom } from '../studio-compare';
import type { MadeSong } from '@mobius/shared';
import { SongCard } from '../StudioSung';
import { putSong, isEmpty } from '../song-made';
import { notesDiffer } from '../studio-view';
import { ChangeBar } from '../../../review/ReviewBar';
import type { WithRollGestures } from './rollGestures';

export function waitingChanges(w: WithRollGestures) {
  const {
    wasSong, song, marks, setComparing, setSelected, setEditing, setDetail, openNotes, changed, working, review, file,
    names, before, playing, view, comparing, stop, startSession, startAt, keep, discard, change, songIn, made, songs,
    beat, seek, setMade, setView, setWordsReveal, making, counting,
  } = w;
  // What Mobius changed: a card over the song's corner to hear it before and after, the changed stretches lit in place.
  const alsoChanged = wasSong ? songChanges(wasSong, song) : [];
  const hearFrom = listenFrom(song, marks);
  const editChange = () => {
    const first = marks[0], t = first && song.tracks.find((k) => k.id === first.id);
    if (!t) return;
    const at = first.stretches[0]?.from ?? 0, clip = t.clips.find((c) => c.start <= at + 1e-6 && c.start + c.length > at + 1e-6) ?? t.clips[0];
    setComparing('after');
    if (!notesDiffer(wasSong?.tracks.find((w) => w.id === t.id), t) || t.kind === 'audio' || !clip) { setSelected(t.id); setEditing(true); setDetail('device'); } else openNotes(t.id, at, clip.id);
  };
  const proposal = (changed.size > 0 || alsoChanged.length > 0) && !working ? (
    <CompareCard conversation={review?.conversation ?? null} file={file} what={[...names, ...alsoChanged].join('; ')} made={before === null}
      playing={playing} from={view === 'session' ? 'In Session, as it plays' : hearFrom.words} heard={comparing} onHeard={setComparing}
      onPlay={() => { if (playing) stop(); else if (view === 'session') startSession(); else startAt(hearFrom.beat); }}
      onEdit={marks.length ? editChange : undefined} onKeep={keep} onDiscard={discard} />
  ) : null;
  /** The song as it was before Make, with take `at` of the made song in it; without one, as it was. */
  const showTake = (before: string, takes: MadeSong[], at: number, bar: number): string[] => {
    const was = parseSong(before);
    if (!('song' in was)) return [];
    let ids: string[] = [];
    change((s) => {
      for (const k of Object.keys(s)) delete (s as unknown as Record<string, unknown>)[k];
      Object.assign(s, was.song);
      if (takes[at]) ids = putSong(s, takes[at], bar);
    }, `song:${Date.now()}`);
    return ids;
  };
  songIn.current = (got, ask) => {
    const last = made?.song, before = last ? made.before : songs.text;
    const takes = [...(last?.takes ?? []), got], bar = last?.bar ?? (isEmpty(song) ? 0 : beat);
    const ids = showTake(before, takes, takes.length - 1, bar);
    stop();
    seek(0);
    setMade({ before, who: `“${got.name}”`, tracks: ids, song: { takes, at: takes.length - 1, ask, bar } });
    setView('arrange');
    setSelected(ids[0] ?? null);
    // The whole song is what there is to look at now, not one track's notes or sound.
    setEditing(false);
    if (got.sections.some((p) => p.words)) setWordsReveal((n) => n + 1);
  };
  const madeSong = made?.song;
  const songCard = madeSong && !proposal ? (
    <SongCard takes={madeSong.takes} at={madeSong.at} ask={madeSong.ask} making={making} maker={making.who?.makers.find((m) => m.with === madeSong.ask.with)} playing={playing}
      onPlay={() => { if (playing) stop(); else startAt(song.sung?.start ?? 0); }}
      onTake={(i) => { stop(); const ids = showTake(made.before, madeSong.takes, i, madeSong.bar); setMade({ ...made, tracks: ids, song: { ...madeSong, at: i } }); }}
      onWords={() => setWordsReveal((n) => n + 1)} onAnother={() => void making.make(madeSong.ask)}
      onSplit={() => { const of = madeSong.takes[madeSong.at]!; void making.split(of, (stems) => { const takes = madeSong.takes.map((t) => (t === of ? { ...t, stems, splits: true } : t)); const ids = showTake(made.before, takes, madeSong.at, madeSong.bar); setMade({ ...made, tracks: ids, song: { ...madeSong, takes } }); }); }}
      onKeep={() => setMade(null)} onDiscard={() => { stop(); showTake(made.before, [], 0, 0); setMade(null); }} />
  ) : null;
  // What Make put in the arrangement (studio-make.ts): dashed with Keep and Discard, as Mobius's changes are, until one
  // is chosen. Discard puts the tracks back as they were before the first of them.
  const madeBar = songCard ?? (made && !proposal ? (
    <ChangeBar floating who={`Mobius made ${made.who}`} why={<span>Made on this computer with ACE-Step from your words; the take is kept in the song’s Samples, under Made.</span>}
      onKeep={() => setMade(null)}
      onDiscard={() => {
        const was = parseSong(made.before);
        if ('song' in was) change((s) => { s.tracks = was.song.tracks; s.bars = was.song.bars; if (was.song.sung) s.sung = was.song.sung; else delete s.sung; }, 'make:discard');
        setMade(null);
      }} />
  ) : null);
  const floatBar = proposal ?? madeBar;
  const stopOrRewind = () => { if (playing || counting.current) stop(); else seek(0); };
  return {
    proposal, madeSong, songCard, floatBar, stopOrRewind,
  };
}

export type WithWaitingChanges = WithRollGestures & ReturnType<typeof waitingChanges>;
