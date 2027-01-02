/**
 * Play (docs/design/play.md): games made by describing them, changed while they run, and shared as a web page. The game
 * is drawn and run by the engine (crates/mobius-play) in a page of its own, PlayGame.tsx; its files are play-format.ts,
 * the panels beside it PlayPanels.tsx.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { onCommand } from '../../common/basics/commands';
import { pickFromMobius } from '../../common/between/PickFromMobius';
import { NotesSidebar, newItemIn, type SidebarWords } from '../../common/library/NotesSidebar';
import { KEPT_EVENT, fileKept, keepFiles, keptTurns, turnId } from '../../review/ReviewStrip';
import { WorkWall, hasWork, useWall } from '../../common/library/WorkWall';
import type { NotesState } from '../../common/library/useNotes';
import { BAR_ICONS, Button, FootField, FootTools, OneBarEnd, OneBarTools, OneTool, PanelLayout, PointMenu, PanelTab, ToolbarUndoFrom, Menu, barHeight, barIcon, useListAside, useShowPanelTab, type BarTool, type MenuEntry, type PanelSpec } from '../../ui';
import { sunAt } from './play-skies';
import { undrawn } from './play-surfaces';
import { addThing, apply, between, changeFile, changePrompt, changeRules, changeThing, differences, makePrompt, nameOf, ofKind, listed, paper, readGame, removeThing, everyDo, freeName, ruleWords, setMeets, setMind, shapeGround, scatter, scattered, tidy, undoing, viewOf, wins, written, FIRST, GROUND, type Game, type Kind, type Lens, type Patch, type Texts, type Thing, type Do, type Rule, type V3 } from './play-format';
import { fileAsBase64 } from '../../common/between/file-out';
import { freeKindName } from './play-pieces';
import { usePlayGame } from './PlayGame';
import { canDrive, paveRoad, playAs, readyCar, roadOf, setDrive, setWeight, setWho, type Drive, type RoadAt, type Who } from './play-drive';
import { PlayBack } from './PlayBack';
import { beside, farToNear, grounds, isFlat, paintSquares, setMoves, setStrip } from './play-flat';
import { usePlayDrawn } from './usePlayDrawn';
import { Drawings, FlatPanel, GroundPanel, LayerPanel, gameSheet, isSolid, kindLook, oneOf, type From } from './PlayFlat';
import { LensPanel } from './PlayLens';
import { PlayBring } from './PlayBring';
import { pictureFor, pictureHere } from './play-picture';
import { CarPanel, RoadPanel } from './PlayDrive';
import { PlayLevels } from './PlayLevels';
import { PlaySteps, type Depth } from './PlaySteps';
import type { Made } from './PlayMaker';
import { Surfaces } from './PlaySurfaces';
import { Light } from './PlayLight';
import { skyOf } from './play-skies';
import { GamePanel, InThisGame, RulesPanel, colourOf, type GamePart } from './PlayPanels';
import { KindCard, ThingCard, type Part } from './PlayThing';
import { VoicePanel, useVoices } from './PlayVoice';
import { Look, OwnPanel, Pieces, SeveralPanel } from './PlayPieces';
import { CanPanel, FeelsPanel, HeartsPanel } from './PlayFight';
import { MovesPanel } from './PlayMoves';
import { HoldPanel } from './PlayHold';
import { drag, type Box } from './play-hold';
import { PiecePanel, PlayScreen, ScreenHelp } from './PlayScreen';
import { lookOf } from './play-look';
import { canBeHurt, momentsOf, removeKind, screenOf, setScreen } from './play-fight';
import { makePiece, ownKind } from './play-pieces';
import { newMade, setMade } from './play-make';
import { MadePanel } from './PlayMake';
import { colourPart, copyAll, madeOf, measure, order, placeAll, reach, removeAll, rename, setSolid, withHolder } from './play-own';
import type { AskedAt } from './PlayGame';
import islandPicture from '../../assets/play-lantern-island.jpg';
import woodPicture from '../../assets/play-acorn-wood.jpg';
import coastPicture from '../../assets/play-coast-road.jpg';
import courtPicture from '../../assets/play-ember-court.jpg';
import trailPicture from '../../assets/play-lantern-trail.jpg';
import millPicture from '../../assets/play-windmill-run.jpg';
import kilnPicture from '../../assets/play-kiln-yard.jpg';
import openPicture from '../../assets/play-open-ground.jpg';
import type { Brought } from './play-model';
import { codeOf, scriptOf, stepsOf } from './play-code';
import './play-app.css';

const PlayMaker = lazy(() => import('./PlayMaker'));
const PlayPerson = lazy(() => import('./PlayPerson'));

export const PLAY_WORDS: SidebarWords = {
  app: 'Play', group: 'folder', groups: 'Folders', item: 'game', items: 'games', defaultGroup: 'Games',
  about: 'Games are kept as small text files in your workspace: what there is, where it stands and what happens when, so Mobius can read and change them too.',
};
export function PlaySidebar(props: { games: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { games, ...rest } = props;
  return <NotesSidebar notes={games} words={PLAY_WORDS} {...rest} />;
}

type ViewProps = {
  games: NotesState;
  /** The list of games, from the shell. */
  listPanels: readonly PanelSpec[];
  /** Opens a painting in Paint, by its name. */
  onPaint: (name: string) => void;
  /** Asks Mobius; `about` sends the open game along. */
  onAsk?: (prompt: string, about: boolean) => void;
  /** The conversation whose last turn may have changed the game, and whether it is still at work. */
  review: string | null;
  busy: boolean;
};

const STARTS = [
  { id: 'lantern-island', name: 'Lantern Island', line: 'Run and jump, and light every lantern', picture: islandPicture },
  { id: 'ember-court', name: 'Ember Court', line: 'Throw sparks at slimes, and mind your hearts', picture: courtPicture },
  { id: 'windmill-run', name: 'Windmill Run', line: 'Doors, swinging balls and a seesaw in the way', picture: millPicture },
  { id: 'lantern-trail', name: 'Lantern Trail', line: 'Three levels, and shades that chase you', picture: trailPicture },
  { id: 'acorn-wood', name: 'Acorn Wood', line: 'Flat and drawn: jump, climb, and find acorns', picture: woodPicture },
  { id: 'coast-road', name: 'Coast Road', line: 'Three laps by the sea, against two others', picture: coastPicture },
  { id: 'kiln-yard', name: 'Kiln Yard', line: 'True to life: find six blue pots and light the kiln', picture: kilnPicture },
  { id: 'open-ground', name: 'Open ground', line: 'One island, ready to build on', picture: openPicture },
] as const;

export function PlayView(props: ViewProps) {
  const { games: notes } = props;
  const wall = useWall(notes.page?.path);
  const [fresh, setFresh] = useState(false);
  if (notes.page && !wall.open) return <OpenGame key={notes.page.path} {...props} onAll={wall.show} />;
  const start = async (id: string, name: string) => {
    const got = await window.mobius.play?.start(notes.notebooks[0]?.name ?? 'Games', name, id);
    if (!got || isNotesFailure(got)) return;
    setFresh(false);
    wall.hide();
    await notes.refresh();
    await notes.open(got.path, name);
  };
  const work = hasWork(notes) && !fresh;
  return (
    <PanelLayout app="play" panels={props.listPanels}>
      <section className="play-view play-empty empty" data-wall={work || undefined} aria-label="Play">
        {work ? <WorkWall notes={notes} app="play" item="game" items="games" onNew={() => setFresh(true)} onOpen={(f) => { wall.hide(); void notes.open(f.path, f.title); }} cover={(f) => <Cover path={f.path} modified={f.modified} />} />
          : notes.loaded && <NewGame onStart={start} onMake={props.onAsk && ((words) => props.onAsk!(makePrompt(words), false))} onBack={fresh ? () => setFresh(false) : undefined} />}
      </section>
    </PanelLayout>
  );
}
/** A new game: said in words, or from one that plays. */
function NewGame({ onStart, onMake, onBack }: { onStart: (id: string, name: string) => Promise<void>; onMake: ((words: string) => void) | undefined; onBack: (() => void) | undefined }) {
  const [words, setWords] = useState('');
  const make = () => { if (words.trim()) onMake?.(words); };
  return (
    <div className="play-new">
      <h2>What do you want to play?</h2>
      {onMake && <div className="play-say">
        <input type="text" aria-label="What do you want to play?" placeholder="A fox who collects acorns before the snow comes" value={words} maxLength={1000} onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') make(); }} />
        <Button kind="primary" disabled={!words.trim()} onClick={make}>Make it</Button>
      </div>}
      <h3>{onMake ? 'Or start from one that plays' : 'Start from one that plays'}</h3>
      <div className="play-starts">{STARTS.map((s) => (
        <button key={s.id} type="button" className="play-start" onClick={() => void onStart(s.id, s.name)}><img src={s.picture} alt="" draggable={false} /><strong>{s.name}</strong><span>{s.line}</span></button>
      ))}</div>
      {onBack && <Button kind="quiet" onClick={onBack}>Back to your games</Button>}
    </div>
  );
}
/** The game as it was last seen. */
function Cover({ path, modified }: { path: string; modified: number }) {
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void window.mobius.play?.cover(path).then((got) => { if (live && !isNotesFailure(got)) setPicture(got.base64); }).catch(() => undefined);
    return () => { live = false; };
  }, [path, modified]);
  return <span className="wall-cover play-cover" data-app="play">{picture && <img src={`data:image/jpeg;base64,${picture}`} alt="" draggable={false} />}</span>;
}

const withLens = (texts: Texts, lens: Lens | undefined, level: string): Patch => changeFile(texts, (f) => { if (lens) f.lens = lens; else delete f.lens; }, level);
const LIMIT = 100;
const NO_DATA: Readonly<Record<string, string>> = {};

/** The files of the open game, together with those beside its page: read, changed and put back as one. */
function useGameFiles(notes: NotesState) {
  const path = notes.page?.path ?? null;
  const [side, setSide] = useState<{ texts: Texts; data: Readonly<Record<string, string>> } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [steps, setSteps] = useState({ back: 0, ahead: 0 });
  const texts = useMemo<Texts | null>(() => (side ? { ...side.texts, 'game.json': notes.text } : null), [side, notes.text]);
  const now = useRef({ side, notes });
  now.current = { side, notes };
  const history = useRef<{ back: Patch[]; ahead: Patch[] }>({ back: [], ahead: [] });
  const count = () => setSteps({ back: history.current.back.length, ahead: history.current.ahead.length });
  /** Undo never puts back what someone else has changed since. */
  const forget = useCallback((paths: readonly string[]) => {
    const touched = (steps: readonly Patch[]) => steps.some((p) => paths.some((x) => x in p));
    if (touched(history.current.back) || touched(history.current.ahead)) { history.current = { back: [], ahead: [] }; count(); }
  }, []);

  /** Writes and reads of what is beside the page go one after another, so that a reading never puts back an older one. */
  const line = useRef<Promise<void>>(Promise.resolve());
  const writes = useRef(0);
  const read = useCallback(() => {
    if (!path) return;
    line.current = line.current.then(async () => {
      const seen = writes.current, got = await window.mobius.play?.files(path).catch(() => null);
      if (!got || now.current.notes.page?.path !== path) return;
      if (isNotesFailure(got)) { setProblem(got.message); return; }
      // Changed here while it was read: what is here is newer, and the writing of it is followed by its own reading.
      if (seen !== writes.current) return;
      const { 'game.json': _page, ...texts } = got.texts, was = now.current.side;
      const other = was ? Object.keys(between(was.texts, texts)) : [];
      if (was && !other.length && Object.keys(between(was.data, got.data)).length === 0) return;
      forget(other);
      setSide({ texts, data: was && Object.keys(between(was.data, got.data)).length === 0 ? was.data : got.data });
      setProblem(null);
    });
  }, [path, forget]);
  useEffect(() => { read(); }, [read]);
  useEffect(() => window.mobius.play?.onChanged((c) => {
    const beside = path?.replace(/\.json$/, ' files/');
    if (!c.path || !beside || c.path === path || c.path.startsWith(beside)) read();
  }), [path, read]);

  /** The page's text as this editor last wrote it: any other is someone else's change. */
  const mine = useRef(notes.text);
  useEffect(() => { if (notes.text !== mine.current) { mine.current = notes.text; forget(['game.json']); } }, [notes.text, forget]);

  const write = useCallback((patch: Patch) => {
    const { side: was, notes: n } = now.current;
    if (!was || !path) return;
    const { 'game.json': page, ...rest } = patch;
    if (typeof page === 'string') { mine.current = page; n.edit(page); }
    if (!Object.keys(rest).length) return;
    writes.current++;
    const next = { ...was, texts: apply(was.texts, rest) };
    now.current.side = next;
    setSide(next);
    line.current = line.current.then(async () => {
      const got = await window.mobius.play?.put(path, rest).catch(() => null);
      if (!got || isNotesFailure(got)) setProblem(got ? got.message : 'The change could not be saved.');
    });
  }, [path]);
  const change = useCallback((patch: Patch) => {
    const { side: was, notes: n } = now.current;
    if (!was) return;
    const texts = { ...was.texts, 'game.json': n.text }, real = Object.fromEntries(Object.entries(patch).filter(([p, t]) => (texts[p as keyof typeof texts] ?? null) !== t));
    if (!Object.keys(real).length) return;
    history.current = { back: [...history.current.back, undoing(texts, real)].slice(-LIMIT), ahead: [] };
    count();
    write(real);
  }, [write]);
  const step = useCallback((from: 'back' | 'ahead', to: 'back' | 'ahead') => {
    const { side: was, notes: n } = now.current, patch = history.current[from].at(-1);
    if (!was || !patch) return;
    history.current = { ...history.current, [from]: history.current[from].slice(0, -1), [to]: [...history.current[to], undoing({ ...was.texts, 'game.json': n.text }, patch)] };
    count();
    write(patch);
  }, [write]);
  /** A model, a picture or a voice is kept beside the page before anything says it is there; null takes one away. */
  const keep = useCallback(async (file: string, base64: string | null): Promise<string | null> => {
    writes.current++;
    const got = await window.mobius.play?.put(path ?? '', { [file]: base64 }).catch(() => null), { side: was } = now.current;
    if (!got || isNotesFailure(got) || !was) return got && isNotesFailure(got) ? got.message : 'The file could not be saved.';
    const { [file]: _, ...others } = was.data, next = { ...was, data: base64 === null ? others : { ...others, [file]: base64 } };
    now.current.side = next;
    setSide(next);
    return null;
  }, [path]);
  const undo = useCallback(() => step('back', 'ahead'), [step]), redo = useCallback(() => step('ahead', 'back'), [step]);
  return { texts, data: side?.data ?? NO_DATA, problem, change, keep, undo, redo, canUndo: steps.back > 0, canRedo: steps.ahead > 0 };
}

/** What Mobius changed in the game in its last turn, until it is kept or put back. */
function useWaiting(conversation: string | null, busy: boolean, path: string, texts: Texts | null, now: Game | null) {
  const [turn, setTurn] = useState<{ id: string; files: string[]; before: Texts } | null>(null);
  const again = JSON.stringify(texts ? Object.keys(texts).length : 0);
  useEffect(() => {
    let live = true;
    const look = async () => {
      if (!conversation || busy) { if (live) setTurn(null); return; }
      const last = await window.mobius.changes?.lastTurn(conversation).catch(() => null);
      const id = last && 'checkpoint' in last ? turnId(conversation, last.checkpoint) : null, beside = `play/${path.replace(/\.json$/, ' files/')}`;
      const files = id && last && 'files' in last && !keptTurns('play').includes(id) ? last.files.map((f) => f.replace(/\\/g, '/')).filter((f) => (f === `play/${path}` || f.startsWith(beside)) && !fileKept(id, f)) : [];
      if (!id || !files.length) { if (live) setTurn(null); return; }
      const before: Record<string, string> = {};
      const gone: string[] = [];
      for (const f of files) {
        const was = await window.mobius.changes.before(conversation, f).catch(() => null), name = f === `play/${path}` ? 'game.json' : f.slice(beside.length);
        if (was?.ok && was.text !== null) before[name] = was.text; else gone.push(name);
      }
      if (live) setTurn({ id, files, before: { ...before, ...Object.fromEntries(gone.map((g) => [g, ''])) } });
    };
    void look();
    window.addEventListener(KEPT_EVENT, look);
    return () => { live = false; window.removeEventListener(KEPT_EVENT, look); };
  }, [conversation, busy, path, again]);
  const words = useMemo(() => {
    if (!turn || !texts || !now) return null;
    // Made in this turn: there is nothing to compare it with.
    if (turn.before['game.json'] === '') return ['A new game'];
    const was = readGame(apply(texts, Object.fromEntries(Object.entries(turn.before).map(([p, t]) => [p, t === '' ? null : t]))));
    return 'problem' in was ? ['Changed'] : differences(was, now);
  }, [turn, texts, now]);
  if (!turn || !words?.length || !conversation) return null;
  return {
    words: words.length > 2 ? `${words.slice(0, 2).join('. ')}, and ${words.length - 2} more` : words.join('. '),
    fresh: turn.before['game.json'] === '',
    keep: () => { keepFiles(turn.id, turn.files); setTurn(null); },
    discard: async (): Promise<string | null> => {
      const all = await window.mobius.changes.undoFiles?.(conversation, turn.files).catch(() => null);
      if (!all) for (const f of turn.files) { const one = await window.mobius.changes.undoFile(conversation, f).catch(() => null); if (!one?.ok) return one ? one.error : 'It could not be put back. Try once more.'; }
      else if (!all.ok) return all.error;
      setTurn(null);
      return null;
    },
  };
}

/** How far one has come in a game, kept on this computer: its files are for everybody who plays it. */
const savedKey = (path: string) => `mobius-play-saved:${path}`;
const savedIn = (path: string): string | null => { try { return window.localStorage.getItem(savedKey(path)); } catch { return null; } };
const keepSaved = (path: string, how: string | null) => { try { if (how) window.localStorage.setItem(savedKey(path), how); else window.localStorage.removeItem(savedKey(path)); } catch { /* Not kept. */ } };

/** How many kinds of thing stand at the foot before the rest go under More. */
const FOOT = 6;
/** The squares of the grid things can come to rest on, in metres. */
const GRID = [0, 0.25, 0.5, 1, 2];
const likeIt = ({ kind, at, turn, size, travels, round, held }: Thing): Omit<Thing, 'id'> => ({ kind, at, ...(round && { round }), ...(turn && { turn }), ...(size && { size }), ...(travels && { travels }), ...(held && { held }) });

type Mode = 'build' | 'rules' | 'play';
const MODES = [
  { id: 'build', label: 'Build', title: 'Build: look round, and move and add things (1)' }, { id: 'rules', label: 'Rules', title: 'Rules: what happens when (2)' },
  { id: 'play', label: 'Play', title: 'Play it (3)' },
] as const;
const ICONS = {
  more: barIcon('M5 10h.01M10 10h.01M15 10h.01'),
  back: barIcon('M9.500 5.500 4 10l5.500 4.500zM16 5.500 10.500 10l5.500 4.500z'),
  levels: barIcon('M3.500 11.500h4v4h-4zM12.500 4.500h4v4h-4zM7.500 13.500h2c3 0 0-7 3-7'),
  depths: barIcon('M3 5.500 8.500 4v12L3 14.500zM10.500 4.500 13 4v12l-2.500-.500M15 4.500l2-.500v12l-2-.500'),
  you: barIcon('M10 3.500a2.700 2.700 0 1 0 0 5.400 2.700 2.700 0 0 0 0-5.400M4.500 16.500c0-3.500 2.200-5.300 5.500-5.300s5.500 1.800 5.500 5.300'),
  grid: barIcon('M3.500 7.500h13M3.500 12.500h13M7.500 3.500v13M12.500 3.500v13'),
  screen: barIcon('M3.500 4.500h13v11h-13zM6 7.500h3M14 7.500h-1.500M6 12.800h8'),
  ground: barIcon('M2.500 15.500c3 0 4-7.500 7-7.500 2.500 0 2.500 4 4.500 4 1.500 0 2-1.500 3.500-1.500'),
  again: barIcon('M4.500 10a5.500 5.500 0 1 0 1.700-4M4.500 3.500v3h3'), fill: barIcon('M4 7.500V4h3.500M12.500 4H16v3.500M16 12.500V16h-3.500M7.500 16H4v-3.500'),
};

/** What the brush does to the ground, in the order of the foot. */
type Shaping = 'raise' | 'lower' | 'smooth' | 'path' | 'road' | 'grass' | 'trees' | 'rocks' | 'water';
const SHAPING: readonly { id: Shaping; label: string; title: string; icon: ReactNode }[] = [
  { id: 'raise', label: 'Raise', title: 'Raise: drag over the ground, or hold still to go higher', icon: barIcon('M3 14.500c4 0 4.500-8.500 7-8.500s3 8.500 7 8.500') },
  { id: 'lower', label: 'Lower', title: 'Lower: drag over the ground, or hold still to go deeper', icon: barIcon('M3 5.500c4 0 4.500 8.500 7 8.500s3-8.500 7-8.500') },
  { id: 'smooth', label: 'Smooth', title: 'Smooth: softens hills and hollows', icon: barIcon('M3.500 11c2.200-3 4.300-3 6.500-1s4.300 2 6.500-1') },
  { id: 'path', label: 'Path', title: 'Path: trodden earth, with no grass on it', icon: barIcon('M11.500 3.500c-2 2-1 3.500.300 5.200 1.700 2.300-.800 4.800-3.300 7.800') },
  { id: 'road', label: 'Road', title: 'Road: drag to draw one, and drag its points to bend it', icon: barIcon('M7.500 3.500 4.500 16.500M12.500 3.500l3 13M10 4v2.500M10 9v2.500M10 14v2.500') },
  { id: 'grass', label: 'Grass', title: 'Grass: grows where you drag, and over paths', icon: barIcon('M10 15.500v-9M6.500 15.500c0-3-.800-5-2.500-7M13.500 15.500c0-3 .800-5 2.500-7') },
  { id: 'trees', label: 'Trees', title: 'Trees: this game’s own, scattered where you drag', icon: barIcon('M10 3 5.500 12h9zM10 12v5') },
  { id: 'rocks', label: 'Rocks', title: 'Rocks: this game’s own, scattered where you drag', icon: barIcon('M3.500 15.500 5 9.500l4.500-4 4.500 2 2.500 8z') },
  { id: 'water', label: 'Water', title: 'Water: a pond or a stream in a bed of its own', icon: barIcon('M10 3.500c2.500 3.500 4.500 6 4.500 8.500a4.500 4.500 0 0 1-9 0c0-2.500 2-5 4.500-8.500z') },
];

function OpenGame({ games: notes, listPanels, onAsk, onPaint: openPaint, review, busy, onAll }: ViewProps & { onAll: () => void }) {
  const aside = useListAside(listPanels), showPanel = useShowPanelTab();
  const path = notes.page!.path, title = notes.page!.title;
  const files = useGameFiles(notes), latest = useRef({ ...files, path });
  latest.current = { ...files, path };
  const { texts, data, change } = files;
  /** The level that is shown: what is added, moved and lit is in it. */
  const [level, setLevel] = useState(FIRST);
  const read = useMemo(() => (texts ? readGame(texts, Object.keys(data), level) : null), [texts, data, level]);
  const wrong = read && 'problem' in read ? read.problem : null;
  // While one of its files cannot be read (Mobius is half way through writing it), the panels keep what they had.
  const last = useRef<Game | null>(null);
  if (read && !('problem' in read)) last.current = read;
  const game = last.current;
  const [mode, setMode] = useState<Mode>('play');
  const [chosen, setChosen] = useState<{ kind: string; id: string } | null>(null);
  /** What is chosen besides, and the parts of the cards that were last looked at. */
  const [also, setAlso] = useState<readonly string[]>([]), [part, setPart] = useState<Part | null>(null), [gamePart, setGamePart] = useState<GamePart>('you');
  /** A kind of which none stands here, whose card is shown. */
  const [kindShown, setKindShown] = useState<string | null>(null);
  /** How large the chosen thing is. */
  const [box, setBox] = useState<Box | null>(null);
  const [snap, setSnap] = useState(0), [asked, setAsked] = useState<AskedAt | null>(null);
  /** What is on the screen while one plays is laid out, with the piece that is chosen. */
  const [screen, setScreenOn] = useState<{ n: number | null } | null>(null);
  /** What was copied, to be put in again; and where the next new thing goes, when that was said. */
  const [copied, setCopied] = useState<readonly Thing[]>([]), spot = useRef<{ at: V3; way: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [bringing, setBringing] = useState(false);
  /** Someone being made: new ones have no kind yet. */
  const [somebody, setSomebody] = useState<{ kind: string | null; from: number; was: unknown; name: string } | null>(null);
  const [making, setMaking] = useState<{ kind: string; part: string; was: string | null } | null>(null);
  /** The rule that is shown in full at the foot, by its number, and how. It stays while the game is played, to see it happen. */
  const [rule, setRule] = useState<number | null>(null), [depth, setDepth] = useState<Depth>('steps');
  /** The map of its levels is over it. */
  const [map, setMap] = useState(false);
  /** What the brush does to the ground, while it is being shaped. */
  const [shaping, setShaping] = useState<Shaping | null>(null);
  /** The road whose points are shown, while roads are drawn. */
  const [road, setRoad] = useState<RoadAt | null>(null);
  /** The ground a flat game is being painted with; and its layers looked at from aside, with the one that is chosen. */
  const [ground, setGround] = useState<string | null>(null), [depths, setDepths] = useState<{ layer: number | null } | null>(null);
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  /** How much of the game lies under the bar. */
  const [bar, setBar] = useState(0);
  useEffect(() => setBar(barHeight(stage.current)), []);
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 9000); return () => window.clearTimeout(t); }, [note]);

  // ---- The game itself ----
  const [away, setAway] = useState(document.hidden);
  useEffect(() => {
    let gone = false;
    const look = () => setAway(gone || document.hidden), off = window.mobius?.window.onState((s) => { gone = s.away ?? false; look(); });
    document.addEventListener('visibilitychange', look);
    return () => { off?.(); document.removeEventListener('visibilitychange', look); };
  }, []);
  const [filled, setFilled] = useState(false);
  useEffect(() => { const look = () => setFilled(document.fullscreenElement !== null && document.fullscreenElement === stage.current); document.addEventListener('fullscreenchange', look); return () => document.removeEventListener('fullscreenchange', look); }, []);
  const textsNow = useRef(texts), modeNow = useRef<Mode>(mode), levelShown = useRef<((id: string) => void) | null>(null);
  textsNow.current = texts;
  modeNow.current = mode;
  const chosenNow = useRef({ chosen, also });
  chosenNow.current = { chosen, also };
  const gameNow = useRef(game);
  gameNow.current = game;
  /** What is only looked at, on the thing itself, before it is taken. */
  const [sunHeld, setSunHeld] = useState(false), [lensHeld, setLensHeld] = useState(false);
  const [tried, setTried] = useState<Patch | null>(null), seen = useMemo(() => (texts && tried ? apply(texts, tried) : texts), [texts, tried]);
  const play = usePlayGame({
    name: title, texts: wrong && !last.current ? null : seen, data, building: mode !== 'play', brush: mode === 'build' && !map ? shaping : null, paint: mode === 'build' && !map ? ground : null, depths: mode === 'build' && !map ? depths : null, snap, sun: sunHeld && mode === 'build' && !map, lens: lensHeld, resting: away, covered: filled ? 0 : bar,
    hears: {
      chosen: (id, more) => { const t = gameNow.current?.things.find((x) => x.id === id); setChosen(t ? { kind: t.kind, id: t.id } : null); setAlso(t ? more : []); setKindShown(null); },
      placed: (all) => { const g = gameNow.current; if (g) change(placeAll(g, all)); },
      menu: (at) => {
        const t = gameNow.current?.things.find((x) => x.id === at.id), is = [chosenNow.current.chosen?.id, ...chosenNow.current.also];
        if (modeNow.current !== 'build') return;
        // The ground is where something goes, unless it is what was chosen already.
        if (!t || (GROUND.test(t.kind) && !is.includes(t.id))) { setAsked({ ...at, id: null }); return; }
        if (!is.includes(t.id)) { setChosen({ kind: t.kind, id: t.id }); setAlso([]); setKindShown(null); ask({ do: 'choose', id: t.id }); }
        setAsked(at);
      },
      you: () => showPanel('inspector'),
      moved: (id, at) => { const g = gameNow.current; if (g) change(changeThing(g, id, { at: tidy(at) })); },
      box: setBox,
      pulled: ({ id, set, to, done }) => {
        const g = gameNow.current, t = textsNow.current, kind = g?.things.find((x) => x.id === id)?.kind;
        if (!t || !kind) return;
        const patch = setMade(t, kind, set, to);
        if (!done) { setTried(patch); return; }
        setTried(null);
        if (patch[`kinds/${kind}.json`] !== t[`kinds/${kind}.json`]) change(patch);
      },
      held: (what) => { const g = gameNow.current; if (g) change(drag(g, what)); },
      sun: (to) => { const g = gameNow.current, t = textsNow.current; if (g && t) change(changeFile(t, (f) => { f.sky = sunAt(f.sky, to.from, to.height); }, g.level)); },
      sees: (kind, to) => { const g = gameNow.current, t = textsNow.current; if (g && t) change(setMind(t, g, kind, { sees: to })); },
      round: (id, to) => { const g = gameNow.current; if (g) change(changeThing(g, id, { round: to.map(tidy) })); },
      shaped: (what) => { const g = gameNow.current, t = textsNow.current; if (g && t) change(shapeGround(g, t, what)); },
      road: setRoad,
      paved: (what) => { const g = gameNow.current, t = textsNow.current; if (g && t) change(paveRoad(g, t, what)); },
      painted: (what) => { const t = textsNow.current; if (gameNow.current && t) change(paintSquares(t, gameNow.current.level, what)); },
      layer: (n) => setDepths((was) => was && { layer: n }),
      scattered: (what, at) => { const g = gameNow.current; if (g) change(scatter(g, scattered(g, what), at)); },
      level: (id) => { levelShown.current?.(id); setLevel(id); setDepths((was) => was && { layer: null }); },
      saved: (how) => { if (modeNow.current === 'play') keepSaved(path, how); },
    },
  });
  const { ask, focus, state, picture, back } = play;
  /** Puts away what the pointer does besides choosing and moving things. */
  const justBuild = useCallback(() => { setShaping(null); setGround(null); setDepths(null); setScreenOn(null); setAlso([]); setKindShown(null); }, []);
  const chooseMode = useCallback((m: Mode) => { setMode(m); setMap(false); justBuild(); if (m === 'play') { setChosen(null); ask({ do: 'choose', id: null }); focus(); } else root.current?.focus({ preventScroll: true }); }, [ask, focus, justBuild]);
  const showKind = (kind: string) => { if (mode !== 'build') chooseMode('build'); chooseNothing(); justBuild(); setKindShown(kind); showPanel('inspector'); };
  const choose = (kind: string, id?: string) => {
    const all = game ? ofKind(game, kind) : [];
    // The same again goes on to the next of them.
    const next = id ?? (chosen?.kind === kind ? all[(all.findIndex((t) => t.id === chosen.id) + 1) % all.length] : all[0])?.id;
    if (!next) { showKind(kind); return; }
    if (mode === 'play') setMode('build');
    justBuild();
    setChosen({ kind, id: next });
    ask({ do: 'choose', id: next, see: true });
  };
  const chooseNothing = () => { setChosen(null); setAlso([]); setKindShown(null); ask({ do: 'choose', id: null }); };
  // Where one left off another day. It is asked once the game goes, and not again after building in it.
  const wentOn = useRef(false);
  useEffect(() => {
    if (state !== 'going' || wentOn.current) return;
    wentOn.current = true;
    const how = mode === 'play' ? savedIn(path) : null;
    if (how) { ask({ do: 'go_on', saved: how }); setNote('You go on from where you were. Start again is at the top.'); }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  // Trying one that moves: playing begins just out of its sight, once the game is no longer being built in.
  const near = useRef<string | { at: V3; way: number } | null>(null);
  useEffect(() => { const to = near.current; if (mode === 'play' && to) { ask(typeof to === 'string' ? { do: 'near', id: to } : { do: 'here', ...to }); near.current = null; } }, [mode, ask]);
  const again = () => { keepSaved(path, null); ask({ do: 'again' }); setLevel(FIRST); };
  /** Shows a level behind the map, all of it, until it has been drawn, and gives its picture. */
  const levelNow = useRef(level);
  levelNow.current = level;
  const showLevel = useCallback(async (id: string) => {
    if (levelNow.current !== id) {
      const there = new Promise<void>((done) => { const t = window.setTimeout(done, 3000); levelShown.current = (now) => { if (now === id) { window.clearTimeout(t); done(); } }; });
      ask({ do: 'level', id });
      await there;
      levelShown.current = null;
    }
    ask({ do: 'over' });
    // Its models and its light take a moment to come.
    await new Promise((done) => window.setTimeout(done, 900));
    return picture(640);
  }, [ask, picture]);
  /** Stands it still as it was just before what last went wrong; asked again, it goes on. */
  const goBack = () => { setAsking(false); if (back) playOn(true); else ask({ do: 'back' }); };
  const playOn = (now: boolean) => { ask({ do: 'play_on', now }); focus(); };
  const openMap = () => { setMode('build'); justBuild(); chooseNothing(); setMap(true); };
  const openLevel = (id: string) => { setMap(false); setLevel(id); ask({ do: 'level', id }); root.current?.focus({ preventScroll: true }); };
  // Started, it has the keyboard, unless something is being typed.
  useEffect(() => { if (state === 'going' && mode === 'play' && (document.activeElement === document.body || root.current?.contains(document.activeElement))) focus(); }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  // Its picture, for the wall of games: once it has stood still for a moment.
  useEffect(() => {
    if (state !== 'going' || mode !== 'play') return undefined;
    const t = window.setTimeout(() => { void picture(640).then((got) => { if (got) void window.mobius.play?.cover(path, got).catch(() => undefined); }); }, 3000);
    return () => window.clearTimeout(t);
  }, [state, mode, texts, path, picture]);

  // The small pictures of it from each view are taken again once something that is seen is other.
  const looksLike = useMemo(() => (texts && game ? JSON.stringify([game.level, game.file.sky, game.file.start, game.file.facing, Object.entries(texts).filter(([p]) => !/^(game\.json|rules\.json|scripts\/)/.test(p))]) : ''), [texts, game]);
  const pictured = useRef('');
  const takeViews = useCallback(() => { if (state === 'going' && looksLike && pictured.current !== looksLike) { pictured.current = looksLike; ask({ do: 'views' }); } }, [state, looksLike, ask]);

  // ---- Changing it ----
  const thing = chosen && game?.things.find((t) => t.id === chosen.id) ? game.things.find((t) => t.id === chosen.id)! : null;
  useEffect(() => { if (chosen && game && !game.things.some((t) => t.id === chosen.id)) setChosen(null); }, [game, chosen]);
  const filesNow = useRef(files);
  filesNow.current = files;
  useEffect(() => {
    const offUndo = onCommand('undo', () => filesNow.current.undo()), offRedo = onCommand('redo', () => filesNow.current.redo());
    return () => { offUndo(); offRedo(); };
  }, []);
  const set = (id: string, to: Partial<Omit<Thing, 'id' | 'kind'>>) => { if (game) change(changeThing(game, id, to)); };
  const mind = (to: Parameters<typeof setMind>[3]) => { if (game && texts && thing) change(setMind(texts, game, thing.kind, to)); };
  /** What is new is chosen once it is in, and has the next one put beside it. */
  const show = (kind: string, id: string, see = false) => {
    if (mode === 'play') setMode('build');
    justBuild();
    setChosen({ kind, id });
    ask({ do: 'choose', id, see });
  };
  /** Where something that reaches so far is put: where that was said, beside what is chosen, or where one looks. */
  const where = async (far: number): Promise<{ at: V3; way: number; see: boolean }> => {
    const said = spot.current, g = gameNow.current!, facing = g.file.facing ?? 0;
    spot.current = null;
    if (said) return { ...said, see: false };
    const got = mode === 'build' && state === 'going' ? await play.place() : null, aside = (((got?.way ?? 90) - 90) * Math.PI) / 180;
    if (thing) { const by = reach(g.kinds.get(thing.kind)) * (thing.size ?? 1) + far + 0.25; return { at: [thing.at[0] + Math.cos(aside) * by, thing.at[1] + Math.sin(aside) * by, thing.at[2]], way: got?.way ?? facing, see: false }; }
    if (got) {
      // Not on the one who is played, who stands where the game starts: to their right, as it is seen.
      const by = Math.hypot(got.at[0] - g.file.start[0], got.at[1] - g.file.start[1]), past = by < far + 0.8 ? far + 0.8 : 0;
      return { at: past ? [g.file.start[0] + Math.cos(aside) * past, g.file.start[1] + Math.sin(aside) * past, Math.max(0, g.file.start[2] - 0.05)] : got.at, way: got.way, see: false };
    }
    const way = (facing * Math.PI) / 180, from = g.file.start;
    return { at: [from[0] + Math.cos(way) * (far + 1.5), from[1] + Math.sin(way) * (far + 1.5), Math.max(0, from[2] - 0.05)], way: facing, see: true };
  };
  const put = async (kind: string) => {
    if (!game) return;
    const like = thing?.kind === kind ? thing : null;
    if (isFlat(game)) {
      const { id, patch } = addThing(game, { ...(like ? likeIt(like) : { kind }), at: beside(thing?.at ?? game.file.start, 1.5) });
      change(patch);
      show(kind, id, !thing);
      return;
    }
    // What hangs or turns comes with what holds it, and as another of its kind does.
    const held = like ?? game.things.find((t) => t.kind === kind && t.held), all = held ? withHolder(game, held) : [];
    const to = await where(Math.max(...[kind, ...all.map((t) => t.kind)].map((k) => reach(game.kinds.get(k))))), g = gameNow.current;
    if (!g) return;
    if (held && all.length > 1) { more([held], to.at, to.see); return; }
    // Another of the chosen one is as it is, beside it.
    const { id, patch } = addThing(g, { ...(like ? likeIt(like) : { kind }), at: to.at });
    change(patch);
    show(kind, id, to.see);
  };
  /** One of what comes with Play. */
  const putPiece = async (piece: string) => {
    setAsking(false);
    const ready = game && texts && makePiece(texts, game, piece, null);
    if (!ready) return;
    const made = readGame(apply(texts, ready.patch), Object.keys(data), level), to = await where('problem' in made ? 1 : reach(made.kinds.get(ready.kind))), g = gameNow.current, t = textsNow.current;
    if (!g || !t) return;
    const { kind, id, patch } = makePiece(t, g, piece, to.at, (to.way * Math.PI) / 180);
    change(patch);
    if (id) show(kind, id, to.see);
  };
  /** One that is made by rule, with its settings beside it. */
  const putMade = async (what: string) => {
    setAsking(false);
    const ready = game && texts && newMade(texts, game, what, null), made = ready && readGame(apply(texts, ready.patch), Object.keys(data), level);
    if (!made) return;
    const to = await where('problem' in made ? 1 : reach(made.kinds.get(ready.kind))), g = gameNow.current, t = textsNow.current;
    if (!g || !t) return;
    const { kind, id, patch } = newMade(t, g, what, to.at, (to.way * Math.PI) / 180);
    change(patch);
    if (id) { setPart('looks'); show(kind, id, to.see); showPanel('inspector'); }
  };
  const withPerson = async (kind: string | null, person: unknown, name: string) => {
    setSomebody(null); setNote(`Making ${name}…`);
    try {
      const { fileOf, isNow, makePerson } = await import('./play-people'), made = await makePerson(person, name);
      if (latest.current.path !== path) return;
      const wrong = await latest.current.keep(made.file, await fileAsBase64(new File([made.bytes as Uint8Array<ArrayBuffer>], made.file)));
      if (wrong) throw new Error(wrong);
      const to = kind ? null : await where(1), g = gameNow.current, t = textsNow.current;
      if (latest.current.path !== path || !g || !t) return;
      if (kind) { if (t[`kinds/${kind}.json`] && (JSON.parse(t[`kinds/${kind}.json`]!) as Kind).look?.model !== fileOf(person)) change(isNow(t, kind, made)); setNote(null); return; }
      const own = freeName(name, (n) => g.kinds.has(n)), more = addThing(g, { kind: own, at: to!.at, turn: [0, 0, Math.round(to!.way + 180) % 360] });
      change({ ...isNow({ ...t, [`kinds/${own}.json`]: written({ version: 1, name }) }, own, made), ...more.patch });
      setNote(null); setPart('looks'); show(own, more.id, to!.see); showPanel('inspector');
    } catch (e) { setNote(e instanceof Error ? e.message : `${name} could not be made.`); }
  };
  const chosenAll = (): Thing[] => (game ? [...(chosen ? [chosen.id] : []), ...also].flatMap((id) => game.things.filter((t) => t.id === id)) : []);
  /** More of some things, as they stand to each other: round a place, or beside them. All of the new ones are chosen. */
  const more = (these: readonly Thing[], to: V3 | null, see = false) => {
    const game = gameNow.current, texts = textsNow.current;
    if (!game || !texts || !these.length) return;
    const all = [...new Set(these.flatMap((t) => withHolder(game, t)))], { ids, own, patch } = copyAll(texts, game, all, to), one = all[0]!, first = own.get(one.id);
    if (!first) { setNote('What was copied is not in this game any more.'); return; }
    change(patch);
    show(one.kind, first, see);
    // One more of a door is a door, though its frame came too.
    const rest = these.length > 1 ? ids.filter((id) => id !== first) : [];
    setAlso(rest);
    if (rest.length) ask({ do: 'choose', id: first, also: rest });
  };
  const paste = async (to: V3 | null) => more(copied, to ?? (await play.place())?.at ?? null);
  const playFrom = (at: V3, way: number) => { near.current = { at, way }; chooseMode('play'); };
  const bring = async (b: Brought, base64: string): Promise<string | null> => {
    const wrong = await files.keep(b.file, base64);
    if (wrong || !game) return wrong ?? 'The game is not open any more.';
    const from = thing?.at ?? game.file.start, way = ((game.file.facing ?? 0) * Math.PI) / 180, far = 1.5 + Math.min(b.reach, 30);
    const { id, patch } = addThing(game, { kind: b.kind, at: [from[0] + Math.cos(way) * far, from[1] + Math.sin(way) * far, Math.max(0, from[2] - (thing ? 0 : 0.05))] });
    change({ ...b.patch, ...patch });
    setBringing(false); setAsking(false); setNote(b.said);
    chooseMode('build');
    setChosen({ kind: b.kind, id });
    return null;
  };
  const onMade = async (kind: string, part: string, making: Promise<Made>, name: string) => {
    setMaking(null); setNote(`Making ${name.toLowerCase()}…`);
    try {
      const made = await making;
      // Another game, or none, may be open by now.
      if (latest.current.path !== path) return;
      for (const [file, base64] of Object.entries(made.pictures)) { const wrong = await latest.current.keep(file, base64); if (wrong) throw new Error(wrong); }
      const { texts: then } = latest.current;
      if (then?.[`kinds/${kind}.json`]) latest.current.change(madeOf(then, kind, part, made));
      setNote(null);
    } catch (e) { setNote(e instanceof Error ? e.message : 'That surface could not be made.'); }
  };
  // Mobius writes who someone is; their model is made here, once each time the game is open.
  const met = useRef(new Set<string>());
  useEffect(() => {
    if (!texts || !Object.values(texts).some((t) => t.includes('"person"'))) return;
    void import('./play-people').then(({ fileOf, unmade }) => { for (const kind of unmade(texts)) {
      const { name, look } = JSON.parse(texts[`kinds/${kind}.json`]!) as Kind, key = `${path} ${kind} ${fileOf(look!.person)}`;
      if (met.current.has(key)) continue;
      met.current.add(key);
      void withPerson(kind, look!.person, name);
    } });
  }, [texts]); // eslint-disable-line react-hooks/exhaustive-deps
  // Mobius writes what a surface is made of; its pictures are made here, once each time the game is open.
  const drawn = useRef(new Set<string>());
  useEffect(() => {
    if (!texts) return;
    for (const id of undrawn(Object.keys(files.data), texts)) {
      const key = `${path} ${id}`;
      if (drawn.current.has(key)) continue;
      drawn.current.add(key);
      void import('./PlayMaker').then((m) => m.draw(texts, id)).then(async (all) => { for (const [file, base64] of Object.entries(all)) { const wrong = latest.current.path === path ? await latest.current.keep(file, base64) : null; if (wrong) throw new Error(wrong); } })
        .catch((e: unknown) => setNote(e instanceof Error ? e.message : 'That surface could not be made.'));
    }
  }, [texts, files.data, path]);
  const onPicture = async (kind: string, part: string, from: 'mobius' | 'computer') => {
    const file = from === 'mobius' ? (await pickFromMobius({ accept: 'picture' }))[0] : await pictureHere();
    if (!file) return;
    try {
      const { path: at, base64 } = await pictureFor(file, Object.keys(latest.current.data));
      // Another game, or none, may be open by now.
      if (latest.current.path !== path) return;
      const wrong = await latest.current.keep(at, base64), { texts: then } = latest.current;
      if (wrong) throw new Error(wrong);
      if (then?.[`kinds/${kind}.json`]) latest.current.change(paper(then, kind, part, { picture: at }));
    } catch (e) { setNote(e instanceof Error ? e.message : 'That picture could not be read.'); }
  };
  const { layers, layer, setLayer, onDrawn, onGround, onLayer, newLayer, newDrawn } = usePlayDrawn({ path, title, game, texts, thing, latest, depths, away, openPaint, onLayers: (n) => setDepths({ layer: n }), onAdded: (made) => { setAsking(false); chooseMode('build'); setChosen(made); }, onSaid: setNote });
  const drawings = (kind: string) => game && texts && <Drawings game={game} data={data} kind={kind} onFrom={(move, from) => void onDrawn(kind, move, from)} onStrip={(move, to) => change(setStrip(texts, kind, move, to))} />;
  const surfaces = (kind: string) => game && texts && (game.kinds.get(kind)?.look?.drawn ? drawings(kind) : <Surfaces key={kind} game={game} kind={kind} texts={texts} data={files.data} onMake={(part, was) => setMaking({ kind, part, was })} onTry={(part, to) => setTried(to && paper(texts, kind, part, to))} onPicture={(part, from) => void onPicture(kind, part, from)} onPaper={(part, to) => { setTried(null); change(paper(texts, kind, part, to)); }} onColour={(part, colour) => change(colourPart(texts, kind, part, colour))} />);
  /** What all of a kind look like and are, with what makes one of them another. */
  const looks = (kind: string, id?: string) => game && texts && <><OwnPanel key={kind} game={game} kind={kind} onName={(name) => change(rename(texts, kind, name))} onSolid={(as) => change(setSolid(texts, kind, as))} onMeasure={(axis, long) => change(measure(texts, kind, axis, long))}
    {...(id && { onOwn: () => { const own = ownKind(texts, game, id); if (own) { change(own.patch); setChosen({ kind: own.kind, id }); } } })} onAway={() => deleteKind(kind)} />{game.kinds.get(kind)?.look?.made && <MadePanel key={`made ${kind}`} texts={texts} kind={kind} is={game.kinds.get(kind)!} onTry={setTried} onChange={change} />}{game.kinds.get(kind)?.look?.person !== undefined && <div className="play-group"><h3>Who they are</h3><div className="play-buttons"><Button onClick={() => setSomebody({ kind, from: 0, was: game.kinds.get(kind)!.look!.person, name: nameOf(game, kind) })}>Change how they look…</Button></div></div>}{surfaces(kind)}</>;
  const deleteKind = (kind: string) => { if (game && texts) { change(removeKind(texts, game, kind)); chooseNothing(); } };
  const moves = (kind: string, id: string) => game && texts && <MovesPanel key={kind} game={game} texts={texts} data={data} kind={kind} onChange={change} onSee={(move) => ask({ do: 'show', id, move })} />;
  const voices = useVoices(path, game, texts, files), voice = (kind: string) => game && texts && <VoicePanel key={`voice ${kind}`} game={game} texts={texts} kind={kind} data={data} ready={voices.ready} left={voices.left} onChange={change} />;
  const feels = (kind: string) => game && texts && momentsOf(game, kind).length > 0 && <FeelsPanel key={kind} game={game} texts={texts} kind={kind} onChange={change} onHear={(sound) => ask({ do: 'hear', sound })} onTry={() => { if (thing && kind === thing.kind) near.current = thing.id; chooseMode('play'); }} />;
  /** What is at the wheel, and how it goes: for the one you play, and for any that stands there. */
  const car = (kind: string, id?: string) => game && texts && <CarPanel game={game} kind={kind} onWho={(who: Who) => { change(setWho(texts, game, kind, who, id)); if (who === 'you' || kind === game.file.play) chooseNothing(); }}
    onDrive={(to: Partial<Drive>) => change(setDrive(texts, kind, to))} onWeight={(kg) => change(setWeight(texts, kind, kg))} />;
  const laidRoad = game && shaping === 'road' ? roadOf(game, road) : null;
  const takeAway = () => { if (game && thing) { change(also.length ? removeAll(game, [thing.id, ...also]) : removeThing(game, thing.id)); chooseNothing(); } };
  // The engine marks what is chosen once it has the thing, which for a new one is after the change.
  useEffect(() => { if (chosen && mode !== 'play') ask({ do: 'choose', id: chosen.id, also }); }, [texts]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- What Mobius changed ----
  const waiting = useWaiting(review, busy, path, texts, game);
  const say = onAsk && ((words: string) => { if (game) onAsk(changePrompt(words, path, game, chosen && !map ? `${nameOf(game, chosen.kind)} (${mode === 'rules' ? `kind ${chosen.kind}` : chosen.id})` : null), true); });

  const opened = rule !== null && mode !== 'build' && !back && !asking && state !== 'stopped' ? game?.rules[rule] : undefined;

  /** Another in the place of a piece of the screen, or none. */
  const setPieces = (n: number, to: ReturnType<typeof screenOf>[number] | null) => { if (!game || !texts) return; change(setScreen(texts, screenOf(game).flatMap((p, i) => (i !== n ? [p] : to ? [to] : [])))); if (!to) setScreenOn({ n: null }); };
  // ---- Keys ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (!root.current?.isConnected || e.defaultPrevented) return;
      // Undo is the game's on a slider too, which has nothing of its own to undo.
      const undoes = (e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key) && (el as HTMLInputElement | null)?.type === 'range';
      if (!undoes && el?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="slider"]')) return;
      if (el && el !== document.body && !root.current.contains(el) && !el.closest('.play-inspector, .play-list')) return;
      const k = e.key.toLowerCase(), does = (fn: () => void) => { e.preventDefault(); fn(); };
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (k === 'z' || k === 'y') does(() => (k === 'y' || e.shiftKey ? files.redo() : files.undo()));
        else if (k === 'd' && thing) does(() => { if (also.length) more(chosenAll(), null); else void put(thing.kind); });
        else if (mode === 'build' && (k === 'c' || k === 'x') && thing) does(() => { setCopied(chosenAll()); if (k === 'x') takeAway(); });
        else if (mode === 'build' && k === 'v' && copied.length) does(() => void paste(null));
        return;
      }
      if (e.altKey) return;
      const at = '123'.indexOf(k);
      if (at >= 0 && k) does(() => chooseMode(MODES[at]!.id));
      else if (e.key === 'Backspace' && mode === 'play' && !e.repeat) does(goBack);
      else if (e.key === 'Escape' && !e.repeat) does(() => { if (back) playOn(true); else if (map) setMap(false); else if (shaping || ground || depths || screen) justBuild(); else if (opened && mode === 'rules') setRule(null); else if (mode === 'play') chooseMode('build'); else if (chosen) chooseNothing(); });
      else if ((e.key === 'Delete' || e.key === 'Backspace') && shaping === 'road') does(() => ask({ do: 'less_road' }));
      else if ((e.key === 'Delete' || e.key === 'Backspace') && screen?.n != null) does(() => setPieces(screen.n!, null));
      else if ((e.key === 'Delete' || e.key === 'Backspace') && thing) does(takeAway);
      else if (k === 'f' && mode === 'build' && thing) does(() => ask({ do: 'choose', id: thing.id, also, see: true }));
      else if (k === 'g' && mode === 'build' && !flat) does(() => setSnap((was) => (was ? 0 : 0.5)));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- Sharing ----
  const savePage = async () => {
    const got = await window.mobius.play?.sharePage(path);
    return !got || isNotesFailure(got) ? got?.message ?? 'The page could not be saved.' : `Saved as ${got.name} in your workspace’s Exports.`;
  };
  const tryIt = async () => {
    const got = await window.mobius.play?.try(path);
    if (!got || isNotesFailure(got)) return got?.message ?? 'It could not be played.';
    if (!got.won) return `Mobius could not win it: ${got.stuck ?? 'it ran out of time'}`;
    const time = got.seconds < 90 ? `${Math.round(got.seconds)} seconds` : `${Math.round(got.seconds / 60)} minutes`;
    return `Yes. Mobius won it in ${time}, and ${got.falls === 0 ? 'never fell' : got.falls === 1 ? 'fell once' : `fell ${got.falls} times`}.`;
  };

  if (files.problem || (wrong && !game)) return (
    <PanelLayout app="play" panels={listPanels}><section className="play-view" aria-label="Play"><p className="play-problem" role="alert">{files.problem ?? wrong}</p></section></PanelLayout>
  );

  // ---- What is drawn ----
  // What there is to add, at the foot while building: what the game is about first, then the world, the rest under More.
  const there = game ? listed(game) : null;
  // Cars can be added before any stands in it: those one only races against do not.
  const cars = game && there ? [...game.kinds.keys()].filter((k) => game.kinds.get(k)?.drive && k !== game.file.play && ![...there.who, ...there.find, ...there.world].includes(k)) : [];
  const stands = there ? [...there.who, ...cars, ...there.find, ...there.world] : [];
  // What the game has and none of which stands here yet comes after those.
  const all = game ? [...stands, ...[...game.kinds.keys()].filter((k) => k !== game.file.play && !stands.includes(k) && !isFlat(game) && !/spark|cloud/i.test(k))] : [];
  const flat = !!game && isFlat(game), paints = game && flat ? grounds(game) : [], solid = paints.find((k) => k === ground && game && isSolid(game, k)) ?? paints[0], room = flat ? FOOT - 2 : FOOT;
  const dot = (kind: string) => (game && kindLook(game, data, kind)) || (game && lookOf(game.kinds.get(kind)?.look?.objects) ? <Look objects={game.kinds.get(kind)!.look!.objects} /> : <span className="play-dot" style={{ background: (game && colourOf(game, kind)) ?? undefined }} />);
  const paint = (kind: string) => { const on = ground !== kind; chooseNothing(); justBuild(); if (on) setGround(kind); };
  const deep: BarTool[] = game && depths ? [
    { label: 'New…', name: 'A new layer', title: 'A new layer, from a picture', icon: BAR_ICONS.add, menu: [...(onAsk ? [{ label: 'Say what Mobius should make…', run: () => setAsking(true) }] : []), { label: 'From Mobius…', run: () => void newLayer('mobius') }, { label: 'From this computer…', run: () => void newLayer('computer') }] },
    ...farToNear(layers).map(({ n, layer: l }) => ({ of: l.away, tool: { label: l.name, icon: <span className="play-dot play-far" style={oneOf(data, { picture: l.picture })} />, pressed: depths.layer === n, run: () => setDepths({ layer: n }) } as BarTool })).concat({ of: -0.5, tool: { label: 'The game', icon: dot(game.file.play), pressed: depths.layer === null, run: () => setDepths({ layer: null }) } }).sort((a, b) => b.of - a.of).map((x) => x.tool),
  ] : [];
  const foot: BarTool[] = game ? [
    { label: 'New…', name: 'Something new', title: flat ? 'Something new: from a picture, or say what' : 'Something new: shapes, and things that are ready to put in', icon: BAR_ICONS.add, run: () => { spot.current = null; setAsking(true); } },
    ...(flat && solid ? [{ label: 'Ground', title: 'Ground: drag to build it, and over it again to take it away', icon: dot(solid), pressed: ground === solid, run: () => paint(solid) }, ...paints.filter((k) => game && !isSolid(game, k)).slice(0, 2).map((k) => ({ label: nameOf(game, k), title: `${nameOf(game, k)}: drag to build it`, icon: dot(k), pressed: ground === k, run: () => paint(k) }))] : []),
    ...all.slice(0, room).map((k) => ({ label: nameOf(game, k), name: `Add: ${nameOf(game, k)}`, icon: dot(k), run: () => void put(k) })),
    ...(all.length > room ? [{ label: 'More', name: 'More to add', icon: ICONS.more, menu: all.slice(room).map((k) => ({ label: nameOf(game, k), run: () => void put(k) })) }] : []),
  ] : [];
  const shape = () => { setMap(false); if (shaping) setShaping(null); else { chooseNothing(); setShaping('path'); } };
  const brushes: BarTool[] = game ? SHAPING.map(({ id, icon, label, title }) => {
    const none = (id === 'trees' || id === 'rocks') && !scattered(game, id).length;
    return { label, name: label, title: none ? `This game has no ${id} yet. Ask Mobius for some.` : title, icon, pressed: shaping === id, disabled: none, run: () => setShaping(id) };
  }) : [];
  const fill = () => { void stage.current?.requestFullscreen?.().then(focus).catch(() => undefined); };
  const groups: BarTool[][] = mode === 'play' ? [[
    { label: 'Go back', title: 'Go back: to just before you fell, and play on from there (Backspace)', icon: ICONS.back, pressed: !!back, run: goBack },
    { label: 'Start again', title: 'Start again: from the beginning', icon: ICONS.again, run: () => { again(); focus(); } },
    { label: 'Fill the screen', title: 'Fill the screen', icon: ICONS.fill, run: fill },
    ...(onAsk ? [{ label: 'Change it', title: 'Change it: say what should be different, and go on playing', icon: BAR_ICONS.write, run: () => setAsking(true) }] : []),
  ]] : mode === 'build' && game ? [[{ label: 'You', title: 'You: who you play, what you can do, and how the game is seen', icon: ICONS.you, run: () => { setMap(false); chooseNothing(); justBuild(); showPanel('inspector'); } }, { label: 'Levels', title: 'Levels: all of them, and how one gets from one to the next', icon: ICONS.levels, pressed: map, run: () => (map ? setMap(false) : openMap()) },
    flat ? { label: 'Near and far', title: 'Near and far: what lies behind the game and before it', icon: ICONS.depths, pressed: !!depths, run: () => { const on = !depths; setMap(false); chooseNothing(); justBuild(); if (on) setDepths({ layer: null }); } }
      : { label: 'Ground', title: 'Ground: shape it with a brush, and put paths, roads, grass, trees, rocks and water on it', icon: ICONS.ground, pressed: !!shaping, run: shape },
    { label: 'On the screen', title: 'On the screen: hearts, bars, counts and buttons while it is played', icon: ICONS.screen, pressed: !!screen, run: () => { const on = !screen; setMap(false); chooseNothing(); justBuild(); if (on) setScreenOn({ n: null }); } },
    ...(flat ? [] : [{ label: 'Grid', title: `Grid: ${snap ? `things come to rest every ${snap} m` : 'things stand anywhere'} (G)`, icon: ICONS.grid, pressed: snap > 0, menu: GRID.map((to) => ({ label: to ? `Every ${to} m` : 'Anywhere', checked: snap === to, run: () => setSnap(to) })) }])]] : [];
  const menu: MenuEntry[] = [
    ...(onAsk ? [{ label: 'Change it with Mobius…', run: () => setAsking(true) }] : []),
    ...(mode === 'build' ? [{ label: flat ? 'How it plays' : 'How it plays and is lit', run: () => { chooseNothing(); justBuild(); showPanel('inspector'); } }] : []),
    ...(game ? [{ label: 'Bring in from 3D…', run: () => setBringing(true) }] : []),
    { label: 'New game', run: () => newItemIn(notes, null, PLAY_WORDS.defaultGroup) }, { label: 'All games', run: onAll }, { label: 'Show the list of games', run: aside.show },
    { label: 'Start again', separated: true, run: again }, { label: 'Fill the screen', run: fill },
  ];
  /** What the right button offers: about what was pressed, and about the place. */
  const here = ({ id, place, way }: AskedAt): MenuEntry[] => {
    const all = chosenAll(), many = all.length > 1, on = id && thing;
    const at = place && { at: place, way };
    return [
      ...(on ? [{ label: 'Copy', keys: 'Ctrl+C', run: () => setCopied(all) }, { label: many ? 'One more of each' : 'One more', keys: 'Ctrl+D', run: () => { if (many) more(all, null); else void put(thing.kind); } }, { label: 'Look at it', keys: 'F', run: () => ask({ do: 'choose', id: thing.id, also, see: true }) }, ...(many ? [] : [{ label: 'What happens with it', run: () => { chooseMode('rules'); } }])] : []),
      ...(at && !flat ? [{ label: 'Something new here…', separated: !!on, run: () => { spot.current = at; setAsking(true); } }] : []),
      ...(at && copied.length ? [{ label: 'Paste here', keys: 'Ctrl+V', run: () => void paste(at.at) }] : []),
      ...(at && !flat ? [{ label: 'Play from here', separated: true, run: () => playFrom(at.at, way) }, { label: 'The game starts here', run: () => { if (texts) change(changeFile(texts, (f) => { f.start = tidy([at.at[0], at.at[1], at.at[2] + 0.05]); f.facing = way; }, level)); } }] : []),
      ...(on ? [{ label: many ? `Delete all ${all.length}` : 'Delete', danger: true, separated: true, run: takeAway }] : []),
    ];
  };
  const script = opened ? scriptOf(opened.do) : null;
  /** Other rules; a script no rule runs any more goes with the last that did. */
  const withRules = (rules: readonly Rule[], more: Patch = {}) => {
    const used = new Set(rules.flatMap((r) => everyDo(r.do)).map((d) => scriptOf([d])));
    change({ ...Object.fromEntries((game?.rules ?? []).flatMap((r) => everyDo(r.do)).map((d) => scriptOf([d])).filter((s) => s && !used.has(s)).map((s) => [`scripts/${s}.js`, null])), ...changeRules(rules), ...more });
  };
  /** What one rule does, from its code: as steps where it says no more than they can, or else as a script of its own. */
  const writeCode = (text: string) => {
    if (!game || !opened) return;
    const steps = stepsOf(text), name = script ?? freeName(ruleWords(game, opened), (n) => texts?.[`scripts/${n}.js`] !== undefined), now_: Do[] = steps ?? [{ run: name }];
    withRules(game.rules.map((r, i) => (i !== rule ? r : { ...r, do: script ? r.do.flatMap((d) => (scriptOf([d]) ? now_ : [d])) : now_ })), steps ? {} : { [`scripts/${name}.js`]: text });
  };
  const partsPanel: PanelSpec = { id: 'parts', name: 'In this game', dock: 'left', group: 'side', over: '', render: () => game && <InThisGame game={game} look={(k) => kindLook(game, data, k) || (lookOf(game.kinds.get(k)?.look?.objects) && <Look objects={game.kinds.get(k)!.look!.objects} />)} chosen={chosen?.kind ?? null} onChoose={choose} onGame={() => { chooseNothing(); justBuild(); if (mode !== 'build') chooseMode('build'); showPanel('inspector'); }} /> };
  const share: MenuEntry[] = [
    { label: 'Save as a web page', run: () => { setNote('Saving the page…'); void savePage().then(setNote); } },
    ...(game?.rules.some(wins) ? [{ label: 'Can it be won? Let Mobius play it', run: () => { setNote('Mobius is playing it…'); void tryIt().then(setNote); } }] : []),
  ];
  const sky = game?.file.sky;
  const several = also.length > 0 && thing ? [thing.id, ...also] : null;
  const besideIt = kindShown && game ? nameOf(game, kindShown) : screen ? 'On the screen' : several ? `${several.length} things` : laidRoad ? 'Road' : ground ? 'Ground' : depths ? layer?.name ?? 'The game' : mode === 'rules' ? (chosen && game ? nameOf(game, chosen.kind) : 'What happens when') : thing && game ? nameOf(game, thing.kind) : null;
  // Said once it has not been put right in a moment: a change of several files comes one by one.
  const refused = !busy && (wrong ?? play.refused);
  return (
    <PanelLayout app="play" mode="edit" panels={mode === 'play' ? aside.panels : [...aside.panels, partsPanel]}>
      <section ref={root} className="play-view" aria-label={`Game: ${title}`} tabIndex={-1} data-under={state === 'stopped' ? undefined : 'dark'} data-to-edge>
        <ToolbarUndoFrom undo={files.undo} redo={files.redo} canUndo={files.canUndo} canRedo={files.canRedo} />
        <OneBarTools app="play" name={menu} modes={{ label: 'Work on', now: mode, items: MODES, choose: (id) => chooseMode(id as Mode) }} groups={groups} tools={[{ label: 'Add', entries: all.map((k) => ({ label: nameOf(game!, k), run: () => void put(k) })) }]} />
        <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: one file that plays in a web browser', icon: BAR_ICONS.share, menu: share }} /></OneBarEnd>
        <div ref={stage} className="play-stage" data-mode={mode} data-state={state} style={{ background: skyOf(sky).top }}>
          {state === 'stopped' ? <div className="play-stopped" role="alert">
            <p>{play.why === 'no-webgpu' ? 'This computer’s graphics can’t draw games here. You can still change it, and share it as a page for a browser that can.' : play.why === 'graphics' ? 'This computer’s graphics started again, and the game stopped.' : 'The game stopped.'}</p>
            {play.why !== 'no-webgpu' && <Button onClick={play.restart}>Start it again</Button>}
          </div> : play.frame}
          {waiting && <div className="play-kept" role="status">
            <span>{waiting.words}</span>
            <Button onClick={() => void waiting.discard().then((why) => { if (why) setNote(why); else if (waiting.fresh) onAll(); })}>Discard</Button>
            <Button kind="primary" onClick={waiting.keep}>Keep</Button>
          </div>}
          {!waiting && !back && (note || refused || play.wrong) && !(opened && !note) && <p className="play-word" role="status">{note ?? (refused ? `The game can’t take the last change: ${refused}` : play.wrong)}</p>}
        </div>
        {asking && (say || mode === 'build') ? <ChangeField onAsk={say && ((words) => { setAsking(false); say(words); })} onPiece={mode === 'build' && !flat ? (id) => void putPiece(id) : undefined} onMake={(what) => void putMade(what)} onPerson={(from) => { setAsking(false); if (game) setSomebody({ kind: null, from, was: null, name: freeKindName(game, 'Person') }); }} onBring={() => setBringing(true)} onPicture={flat ? (from) => void newDrawn(from) : undefined} onClose={() => { setAsking(false); if (mode === 'play') focus(); }} />
          : mode === 'build' && !map && game && state !== 'stopped' && !waiting && (shaping ? <FootTools label="Shape the ground" words tools={brushes} /> : depths ? <FootTools label="Near and far" words tools={deep} /> : screen ? null : <FootTools label="Add to the game" words tools={foot} />)}
        {game && texts && screen && mode === 'build' && !map && state !== 'stopped' && <PlayScreen game={game} top={bar} chosen={screen.n} onChoose={(n) => setScreenOn({ n })} onPieces={(all) => change(setScreen(texts, all))} onSaid={setNote} />}
        {game && asked && mode === 'build' && <PointMenu x={asked.at[0] + (stage.current?.getBoundingClientRect().left ?? 0)} y={asked.at[1] + (stage.current?.getBoundingClientRect().top ?? 0)} label="What can be done here" entries={here(asked)} onClose={() => setAsked(null)} />}
        {somebody && <Suspense fallback={null}><PlayPerson from={somebody.from} was={somebody.was} name={somebody.name} onDone={(person) => void withPerson(somebody.kind, JSON.parse(JSON.stringify(person)), somebody.name)} onClose={() => setSomebody(null)} /></Suspense>}
        {making && texts && <Suspense fallback={null}><PlayMaker texts={texts} files={[...Object.keys(texts), ...Object.keys(files.data)]} change={making.was} onUse={(made, name) => void onMade(making.kind, making.part, made, name)} onSay={say && ((words) => { setMaking(null); say(`${making.part ? `Its ${making.part.toLowerCase()}` : 'It'} should be made of a surface made by rule: ${words}`); })} onClose={() => setMaking(null)} /></Suspense>}
        {game && bringing && <PlayBring game={game} files={Object.keys(files.data)} onBring={bring} onClose={() => setBringing(false)} />}
        {game && back && mode === 'play' && !asking && state !== 'stopped' && <PlayBack game={game} past={back.past} at={back.at} spots={back.spots} onLook={(to) => ask({ do: 'back', to })} onPlay={playOn} onChange={change} />}
        {game && texts && map && state !== 'stopped' && <PlayLevels path={path} title={title} game={game} texts={texts} onOpen={openLevel} onChange={change} onShow={showLevel} onAll={() => { setNote('Mobius is playing it…'); void tryIt().then(setNote); }} />}
        {game && opened && <PlaySteps key={rule} game={game} rule={opened} ran={play.ran.get(rule!) ?? null} depth={depth} onDepth={setDepth} onClose={() => { setRule(null); if (mode === 'play') focus(); }}
          onRule={(to) => withRules(game.rules.map((r, i) => (i === rule ? to : r)))} code={script ? texts?.[`scripts/${script}.js`] ?? '' : codeOf(opened.do)} onCode={writeCode}
          problem={play.wrong && script && play.wrong.startsWith(`scripts/${script}.js`) ? play.wrong : script && refused && refused.startsWith(`scripts/${script}.js`) ? refused : null} onHear={(sound) => ask({ do: 'hear', sound })} {...(onAsk && { onSay: (words: string) => onAsk(changePrompt(words, path, game, `rule ${rule! + 1} in rules.json: ${ruleWords(game, opened)}`), true) })} />}
        {game && mode !== 'play' && !map && !opened && <PanelTab id="inspector" name={mode === 'rules' ? 'Rules' : 'How it plays'} shown beside={besideIt}
          onSay={say && (mode === 'rules' || thing) ? say : undefined} {...(mode === 'rules' ? { sayHint: 'Say what should happen' } : thing && game.kinds.get(thing.kind)?.mind ? { sayHint: 'Say what it should do' } : {})}>
          {mode === 'rules' ? <RulesPanel game={game} kind={chosen?.kind ?? null} onRules={withRules} onAll={chooseNothing} onHear={(sound) => ask({ do: 'hear', sound })} onOpen={setRule} />
            : screen ? (screen.n !== null && screenOf(game)[screen.n] ? <PiecePanel key={screen.n} game={game} piece={screenOf(game)[screen.n]!} onPiece={(to) => setPieces(screen.n!, to)} /> : <ScreenHelp />)
            : ground && game.kinds.get(ground)?.look?.ground ? <GroundPanel game={game} data={data} kind={ground} onKind={setGround} onFrom={(from) => void onGround(ground, from)} />
            : depths ? (layer && texts ? <LayerPanel key={depths.layer} game={game} layer={layer} onFrom={(from) => void onLayer(from)} onSet={(to) => { const next = { ...layer, ...to }; if (!next.once) { delete next.once; delete next.along; } change(setLayer(next, depths.layer!)(texts)); }} onDelete={() => { change(setLayer(null, depths.layer!)(texts)); setDepths({ layer: null }); }} /> : gameSheet(game))
            : laidRoad && road ? <RoadPanel key={`${road.id} ${road.n}`} game={game} at={road} road={laidRoad} onChange={change} onCar={() => { if (texts) change(readyCar(texts, game)); }} />
            : kindShown && game.kinds.has(kindShown) ? <KindCard key={kindShown} name={nameOf(game, kindShown)} looks={looks(kindShown)} feels={feels(kindShown)} onPut={() => void put(kindShown)} onAway={() => deleteKind(kindShown)} />
            : several ? <SeveralPanel game={game} ids={several} onOrder={(how) => change(order(game, several, how))} onCopy={() => more(chosenAll(), null)} onDelete={takeAway} />
            : thing && texts ? <ThingCard key={thing.id} game={game} thing={thing} part={part} onPart={setPart} voice={voice(thing.kind)} car={canDrive(game, thing.kind) && car(thing.kind, thing.id)}
                mind={game.kinds.get(thing.kind)?.mind ? { onMind: mind, onMeets: (kind, id) => change(setMeets(texts, game, kind, id)) } : null} onTry={() => { near.current = thing.id; chooseMode('play'); }}
                hold={texts && <HoldPanel key={thing.id} game={game} thing={thing} box={box} onChange={change} onWeight={(kg) => change(setWeight(texts, thing.kind, kg))} onMeets={(id) => change(setMeets(texts, game, thing.kind, id))} />}
                health={canBeHurt(game, thing.kind) && <HeartsPanel game={game} texts={texts} kind={thing.kind} onChange={change} onYou={() => { setGamePart('you'); chooseNothing(); showPanel('inspector'); }} />} feels={feels(thing.kind)}
                looks={<>{looks(thing.kind, thing.id)}{moves(thing.kind, thing.id)}</>}
                onSet={(to) => set(thing.id, to)} onMore={() => void put(thing.kind)} onDelete={takeAway} onGo={(id) => choose(thing.kind, id)} onMoves={(on) => mind(on ? {} : null)} />
             : flat && texts ? <FlatPanel game={game} drawings={drawings(game.file.play)} onPlayAs={(kind) => change(playAs(texts, game, kind))} onMoves={(to) => change(setMoves(texts, to))}
                onCamera={(back) => change(changeFile(texts, (f) => { f.camera = { ...f.camera, back }; }, game.level))} onMusic={(music) => change(changeFile(texts, (f) => { if (music) f.music = music; else delete f.music; }, game.level))} />
             : <GamePanel game={game} part={gamePart} onPart={setGamePart} can={texts && !game.kinds.get(game.file.play)?.drive && <><CanPanel game={game} texts={texts} onChange={change} onKind={showKind} />{voice(game.file.play)}{moves(game.file.play, 'you')}</>} light={texts && <Light sky={game.file.sky} facing={game.file.facing} onHandle={setSunHeld} onSky={(sky) => { setTried(null); change(changeFile(texts, (f) => { f.sky = sky; }, game.level)); }} onTry={(sky) => setTried(sky && changeFile(texts, (f) => { f.sky = sky; }, game.level))} />} lens={texts && <LensPanel game={game} looks={play.looks} now={play.views[viewOf(game.file).id]} onHandle={setLensHeld} onLens={(lens) => { setTried(null); change(withLens(texts, lens, game.level)); }} onTry={(lens) => setTried(lens === null ? null : withLens(texts, lens, game.level))} />} feels={feels(game.file.play)} car={car(game.file.play)} onPlayAs={(kind) => { if (texts) change(kind ? playAs(texts, game, kind) : readyCar(texts, game)); }} views={play.views} onViews={takeViews} onChange={(fn) => { if (texts) change(changeFile(texts, fn, game.level)); }} />}
        </PanelTab>}
      </section>
    </PanelLayout>
  );
}

const IDEAS = ['Make the jump higher', 'Three more islands to reach', 'Make it night, with stars', 'A door that opens once every lantern is lit'];
/** What should be different, said over the game, which goes on while Mobius changes it. */
function ChangeField({ onAsk, onPiece, onMake, onPerson, onBring, onPicture, onClose }: { /** Says it to Mobius; without it, only what is made by hand is offered. */ onAsk: ((words: string) => void) | undefined; /** Puts in one of what comes with Play. */ onPiece: ((id: string) => void) | undefined; /** Puts in an object that is made by rule. */ onPerson: (from: number) => void; onMake: (what: string) => void; onBring: () => void; /** In a flat game: a new thing from a picture. */ onPicture: ((from: From) => void) | undefined; onClose: () => void }) {
  const [words, setWords] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  return <FootField label={onAsk ? 'What should be different?' : 'Something new'} example={onAsk ? (onPiece ? 'Or say what Mobius should make: a fox who runs away' : 'A fox who runs away when you come near') : 'Find something to put in'} value={words} onChange={setWords} inputRef={field} onEscape={onClose} onEnter={() => { if (words.trim()) onAsk?.(words); }}
    end={!words && (onPicture ? <Menu label="From a picture" entries={[{ label: 'From Mobius…', run: () => onPicture('mobius') }, { label: 'From this computer…', run: () => onPicture('computer') }]} trigger={<Button kind="quiet">From a picture…</Button>} /> : <Button kind="quiet" onClick={onBring}>From 3D…</Button>)}
    above={onPiece ? <Pieces find={words} onPiece={onPiece} onMake={onMake} onPerson={onPerson} /> : !words && onAsk && <div className="play-ideas" role="group" aria-label="Ideas">{IDEAS.map((idea) => <button key={idea} type="button" onClick={() => { setWords(idea); field.current?.focus(); }}>{idea}</button>)}</div>} />;
}
