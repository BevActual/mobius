/**
 * Lab (docs/design/lab.md): looking inside a small language model that runs on this computer, and changing what it says. One
 * sentence at a time, from the whole model down to its single numbers. A page is a recipe (docs/agent/lab.md): what is
 * changed is worked out while the sentence is read, and the model's own file is never touched.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { EmptyState } from '../../common/basics/EmptyState';
import { useUndoKeys } from '../../common/basics/undo-keys';
import { useWideWindow } from '../../common/basics/wide-window';
import { NotesSidebar, type SidebarWords } from '../../common/library/NotesSidebar';
import type { NotesState } from '../../common/library/useNotes';
import { Button, FootField, OneBarTools, OverViews, PanelTab, Segmented, ToolbarControls, ToolbarUndoFrom, type MenuEntry } from '../../ui';
import { changeWords, NUDGE_LAYER, nudgeOf, numberAt, parseLab, withHead, withNudge, withNumber, withText, wordsOf, writeLab, type LabPage, type Nudge, type Place } from './lab-format';
import { HeadsCard, ModelCard, NextCard, NumberCard } from './LabCards';
import { LayerView, ModelView, NumbersView, SentenceView } from './LabViews';
import { useAnswer, useLabModel } from './useLab';
import { TestView } from './LabTest';
import { NEW_TEST, parseTest } from './test-format';
import './lab.css';

export const LAB_WORDS: SidebarWords = {
  app: 'Lab', group: 'folder', groups: 'Folders', item: 'page', items: 'pages', defaultGroup: 'Lab',
  about: 'A page is a sentence, and what is changed in the model while it reads it. The model itself stays as it came.',
};
export function LabSidebar(props: { lab: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { lab, ...rest } = props;
  return <NotesSidebar notes={lab} words={LAB_WORDS} {...rest} />;
}

export type Zoom = 'model' | 'sentence' | 'layer' | 'numbers';
const ZOOMS: readonly Zoom[] = ['model', 'sentence', 'layer', 'numbers'];
const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

/** A page of its own, in the folder there is or a first one. Whether it was made. */
async function makePage(notes: NotesState, title: string, text: string): Promise<boolean> {
  const folder = notes.notebooks[0]?.name ?? (await notes.createNotebook('Lab'));
  return !!folder && !!(await notes.createPage(folder, title.replace(/[“”"\\/:*?<>|]/g, '').slice(0, 60), text));
}
const FRANCE = 'The capital of France is';
const newPages = (notes: NotesState) => [
  { label: 'Look inside a model', run: () => void makePage(notes, FRANCE, writeLab({ text: FRANCE, changes: [], rest: {} })) },
  { label: 'Test models on a job', run: () => void makePage(notes, 'Sorting mail', NEW_TEST) },
];

/** A page looks inside one model, or tests several: its file says which. */
export function LabView({ lab, onModels }: { lab: NotesState; /** Settings, where models are fetched. */ onModels: () => void }) {
  const test = useMemo(() => parseTest(lab.text), [lab.text]);
  return test && lab.page ? <TestView notes={lab} page={test} bar={<OneBarTools app="lab" add={newPages(lab)} />} onModels={onModels} /> : <LookView lab={lab} />;
}

function LookView({ lab: notes }: { lab: NotesState }) {
  const { model, get, stop, remove } = useLabModel();
  const parsed = useMemo(() => parseLab(notes.text), [notes.text]), path = notes.page?.path ?? null;
  const [zoom, setZoom] = useState<Zoom>('sentence'), [inward, setInward] = useState(true);
  const [layer, setLayer] = useState(21), [head, setHead] = useState(14), [cell, setCell] = useState<{ row: number; column: number }>({ row: 18, column: 25 });
  /** Which word a nudge is about, and toward what, before there is one. */
  const [aim, setAim] = useState<Omit<Nudge, 'by' | 'kind'> | null>(null);
  const [draft, setDraft] = useState<LabPage | null>(null), [typed, setTyped] = useState<string | null>(null), [note, setNote] = useState<string | null>(null);
  const roomy = useWideWindow(900), ready = model?.state === 'ready';

  // Every change is one step that can be taken back.
  const steps = useRef<{ undo: string[]; redo: string[] }>({ undo: [], redo: [] }), text = useRef(notes.text);
  text.current = notes.text;
  useEffect(() => { steps.current = { undo: [], redo: [] }; setDraft(null); setTyped(null); setAim(null); setNote(null); }, [path]);
  const put = (next: string) => { text.current = next; setDraft(null); notes.edit(next); };
  const change = (next: LabPage) => { const words = writeLab(next); if (words === text.current) { setDraft(null); return; } steps.current.undo.push(text.current); steps.current.redo = []; put(words); };
  const undo = () => { const was = steps.current.undo.pop(); if (was !== undefined) { steps.current.redo.push(text.current); put(was); } };
  const redo = () => { const next = steps.current.redo.pop(); if (next !== undefined) { steps.current.undo.push(text.current); put(next); } };
  useUndoKeys('.lab-view', undo, redo);

  const kept = parsed?.page ?? null, page = draft ?? kept, asking = ready && kept !== null && !!page?.text.trim();
  const sentence = page?.text.trim() ?? '', changes = page?.changes ?? [];
  // While something is dragged only the next word is worked out again; the rest follows once it is let go.
  const quick = useAnswer<'see'>(asking && page ? { ask: 'see', text: sentence, changes } : null);
  const full = useAnswer<'see'>(asking && !draft && zoom === 'sentence' && quick.answer && !quick.busy ? { ask: 'see', text: sentence, changes, whole: true } : null);
  const matter = useAnswer<'matter'>(asking && !draft && (zoom === 'model' || zoom === 'layer') ? { ask: 'matter', text: sentence, changes } : null);
  const heads = useAnswer<'heads'>(asking && !draft && zoom === 'layer' ? { ask: 'heads', text: sentence, changes, layer } : null);
  const numbers = useAnswer<'numbers'>(ready && kept && zoom === 'numbers' ? { ask: 'numbers', layer, head, row: 1, rows: 40, column: 1, columns: 60 } : null);
  const about = useAnswer<'about'>(ready && kept && zoom === 'model' ? { ask: 'about' } : null);

  const seen = quick.answer, pieces = seen?.pieces ?? [], words = useMemo(() => wordsOf(seen?.pieces ?? []), [seen]);
  // The grid is of the sentence shown: an old one is never left standing under new words.
  const grid = full.answer && full.answer.pieces.length === pieces.length && full.answer.pieces.every((p, i) => p.text === pieces[i]!.text) ? full.answer.layers : null;
  const nudge = page ? nudgeOf(page) : undefined, target = nudge ?? aim ?? (words.length ? { layer: NUDGE_LAYER, word: sentence === FRANCE ? 3 : Math.max(0, words.length - 2), toward: sentence === FRANCE ? 'Italy' : '' } : null);

  const go = useCallback((to: Zoom) => setZoom((was) => { setInward(ZOOMS.indexOf(to) >= ZOOMS.indexOf(was)); return to; }), []);
  const aimAt = (next: Partial<Omit<Nudge, 'by' | 'kind'>>) => {
    if (!target || !page) return;
    const to = { layer: target.layer, word: target.word, toward: target.toward, ...next };
    setAim(to);
    if (nudge) change(withNudge(page, to.toward && to.word === nudge.word ? { kind: 'nudge', ...to, by: nudge.by } : null));
  };
  const newPage = (sentenceOf = FRANCE, given?: LabPage) => makePage(notes, given?.changes[0] ? changeWords(given.changes[0], words) : sentenceOf, writeLab(given ?? { text: sentenceOf, changes: [], rest: {} }));
  /** What is changed here on a page of its own, and this one put back as it came. */
  const keepAsCopy = async () => {
    if (!kept?.changes.length) return;
    const copy = kept;
    change({ ...kept, changes: [] });
    if (!(await newPage(copy.text, copy))) { undo(); setNote('The copy could not be made.'); }
  };
  const enter = () => { const said = typed?.trim(); if (!kept || !said || said === kept.text) { setTyped(null); return; } setAim(null); change(withText(kept, said)); setTyped(null); };
  const place: Place = { layer, head, ...cell }, shownNumbers = numbers.busy ? null : numbers.answer?.values ?? null, given = shownNumbers?.[cell.row - 1]?.[cell.column - 1];

  const more: MenuEntry[] = ready ? [{ label: 'Remove the model from this computer', run: () => void remove().then((r) => { if (!r.ok) setNote(r.message); }) }] : [];
  const bar = <OneBarTools app="lab" add={newPages(notes)} name={more} />;
  const problem = quick.problem ?? matter.problem ?? heads.problem ?? numbers.problem ?? about.problem;

  if (!model) return <section className="lab-view" aria-label="Lab" />;
  if (!ready) return (
    <section className="lab-view" aria-label="Lab">
      {bar}
      {model.state === 'getting' ? (
        <div className="lab-getting">
          <h2>Getting {model.name}</h2>
          <progress aria-label={`Getting ${model.name}`} max={model.size} value={model.done ?? 0} />
          <p>{gigabytes(model.done ?? 0)} of {gigabytes(model.size)}. You can close Lab, and it goes on.</p>
          <Button onClick={stop}>Stop</Button>
        </div>
      ) : <EmptyState app="lab" label="No model in Lab yet" title="Look inside a small model" line={model.message ?? `See how it picks each word, and change its mind. It is ${gigabytes(model.size)} from Hugging Face, and then runs on this computer alone.`} action={{ label: model.message ? 'Try again' : `Get ${model.name}`, run: get }} />}
    </section>
  );
  if (!notes.page) return <section className="lab-view" aria-label="Lab">{bar}<EmptyState waiting={!notes.arrived} app="lab" label="No page in Lab yet" title="Look inside a small model" line="Give it a sentence to finish, and see how it picks the next word." action={{ label: 'Start', run: () => void newPage() }} /></section>;
  if (!kept || !page) return <section className="lab-view" aria-label="Lab"><p className="lab-problem" role="alert">This page could not be read. What is in its file isn’t a page of Lab’s.</p></section>;

  const views = <Segmented<Zoom> label="Zoom" value={zoom} onChange={go} choices={[{ value: 'model', label: 'Model' }, { value: 'sentence', label: 'Sentence' }, { value: 'layer', label: 'Layer' }, { value: 'numbers', label: 'Numbers' }]} />;
  const into = (l: number) => { setLayer(l); go('layer'); };
  return (
    <section className="lab-view" aria-label={`Lab: ${notes.page.title}`} aria-busy={quick.busy || full.busy || undefined}>
      <ToolbarUndoFrom undo={undo} redo={redo} canUndo={steps.current.undo.length > 0} canRedo={steps.current.redo.length > 0} />
      {bar}
      {roomy && <ToolbarControls label="Zoom"><div className="one-bar-field lab-bar-views">{views}</div></ToolbarControls>}
      <div className="lab-stage">
        {!roomy && <OverViews>{views}</OverViews>}
        <div key={zoom} className="lab-zoom" data-inward={inward || undefined}>
          {!seen ? <p className="lab-wait" role="status">{problem ?? `Opening ${model.name}…`}</p>
            : zoom === 'sentence' ? <SentenceView pieces={pieces} layers={seen.layers} grid={grid} nudge={nudge} target={target} onWord={(word) => aimAt({ word, ...(nudge || word === target?.word ? {} : { toward: '' }) })} onCell={(l, word) => aimAt({ layer: l, word, ...(word === target?.word ? {} : { toward: '' }) })} onLayer={into} />
              : zoom === 'model' ? <ModelView about={about.answer} matter={matter.answer} sentence={sentence} page={page} onLayer={into} />
                : zoom === 'layer' ? <LayerView layer={layer} head={head} pieces={pieces} heads={heads.answer && heads.of?.includes(`"layer":${layer}}`) ? heads.answer.heads : null} matter={matter.answer} page={page} onLayer={setLayer} onNumbers={() => go('numbers')} />
                  : <NumbersView layer={layer} head={head} values={shownNumbers} page={page} cell={cell} onCell={setCell} />}
        </div>
        {seen && problem && <p className="lab-problem" role="alert">{problem}</p>}
      </div>
      <FootField label="A sentence to finish" example="The opposite of hot is" icon="find" value={typed ?? kept.text} onChange={setTyped} onEnter={enter} onEscape={() => setTyped(null)} />
      {(note || (parsed?.left ?? 0) > 0) && <p className="lab-note" role="status">{note ?? 'A change in this page can’t be made, so it is left out.'}</p>}
      <PanelTab id="lab" name="Details" shown beside={zoom === 'sentence' ? 'Next word' : zoom === 'model' ? model.name : zoom === 'layer' ? '16 heads' : 'One number'}>
        {zoom === 'sentence' ? <NextCard next={seen?.next ?? []} before={seen?.before ?? []} words={words} page={kept} target={target} by={nudge?.by ?? 0} onToward={(toward) => aimAt({ toward })} onDrag={(by) => { if (target?.toward) setDraft(withNudge(page, { kind: 'nudge', layer: target.layer, word: target.word, toward: target.toward, by })); }} onLetGo={() => { if (draft) { if (target) setAim({ layer: target.layer, word: target.word, toward: target.toward }); change(draft); } }} onTakeOut={(c) => change({ ...kept, changes: kept.changes.filter((x) => x !== c) })} onPutBack={() => { if (nudge) setAim({ layer: nudge.layer, word: nudge.word, toward: nudge.toward }); change({ ...kept, changes: [] }); }} onKeep={() => void keepAsCopy()} />
          : zoom === 'model' ? <ModelCard about={about.answer} size={gigabytes(model.size)} />
            : zoom === 'layer' ? <HeadsCard layer={layer} head={head} heads={heads.answer?.heads ?? null} page={page} onHead={setHead} onOff={(off) => change(withHead(kept, layer, head, off))} next={seen?.next[0]} />
              : <NumberCard key={`${layer}.${head}.${cell.row}.${cell.column}`} place={place} given={given} now={numberAt(page, place)} next={seen?.next[0]} before={seen?.before[0]} onDrag={(to) => setDraft(withNumber(page, place, to))} onLetGo={() => { if (draft) change(draft); }} onPutBack={() => change(withNumber(kept, place, null))} />}
      </PanelTab>
    </section>
  );
}
