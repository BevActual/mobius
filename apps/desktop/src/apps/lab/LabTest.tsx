/**
 * Lab's Test: the same job for several models on this computer, side by side. Each square is one made-up mail, in the same
 * place on every row, so where models differ is seen at once.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { LabMail, LabTestNow, LocalEntry } from '@mobius/shared';
import type { NotesState } from '../../common/library/useNotes';
import { Button, Checkbox, PanelTab, ToolbarUndoFrom } from '../../ui';
import { Rows } from './LabCards';
import { SmallerCopies } from './LabCopies';
import { apart, besideBest, copyNames, gb, GROUP_NAMES, headline, inOrder, oneAnswer, writeTest, type TestPage, type TestResult } from './test-format';

const nothing = () => {};

function useTest() {
  const [now, setNow] = useState<LabTestNow | null>(null), [mails, setMails] = useState<LabMail[]>([]), [here, setHere] = useState<LocalEntry[] | null>(null);
  const look = useCallback(() => void window.mobius.lab?.test().then(setNow), []);
  const list = useCallback(() => void window.mobius.models.local().then(setHere, () => setHere([])), []);
  useEffect(() => { look(); list(); void window.mobius.lab?.testMails().then(setMails); return window.mobius.lab?.onTest(look); }, [look, list]);
  // A model fetched in Settings while this page is open is there when the person comes back to it, and the list is there a
  // moment after Mobius starts.
  useEffect(() => { window.addEventListener('focus', list); return () => window.removeEventListener('focus', list); }, [list]);
  const none = here?.length === 0;
  useEffect(() => { if (!none) return; const again = setInterval(list, 3000); return () => clearInterval(again); }, [none, list]);
  return { now, mails, here, look, list };
}

/** Which model sorts mail: `local|<id>`, or '' for the one that talks. What it was before is kept while Lab is open, to go back to. */
function useSorter() {
  const [chosen, setChosen] = useState<string | null>(null), [before, setBefore] = useState<string | null>(null);
  useEffect(() => { void window.mobius.preferences.get().then((p) => setChosen(p.mailModel)); return window.mobius.preferences.onChange((p) => setChosen(p.mailModel)); }, []);
  const choose = async (to: string) => { const was = chosen; const now = await window.mobius.preferences.set({ mailModel: to }); setChosen(now.mailModel); setBefore(to === before ? null : was); };
  return { chosen, before, choose };
}

/** What a model made of each mail; the ones it hasn't read yet stay grey. */
function Squares({ marks, of }: { marks: readonly boolean[]; of: number }) {
  const wrong = marks.filter((m) => !m).length;
  return <span className="lab-squares" role="img" aria-label={`${marks.length - wrong} right, ${wrong} wrong`}>{Array.from({ length: of }, (_, i) => <i key={i} data-mark={marks[i] === undefined ? undefined : marks[i] ? 'right' : 'wrong'} />)}</span>;
}

export function TestView({ notes, page, bar, onModels }: { notes: NotesState; page: TestPage; bar: ReactNode; onModels: () => void }) {
  const { now, mails, here, look, list } = useTest();
  const [again, setAgain] = useState(false), [chosen, setChosen] = useState<string | null>(null), [note, setNote] = useState<string | null>(null);
  const sorter = useSorter(), sorts = (id: string) => sorter.chosen === `local|${id}`;
  const path = notes.page?.path ?? '', running = now?.page === path ? now : null, elsewhere = !!now && !running;
  useEffect(() => { setAgain(false); setChosen(null); setNote(null); }, [path]);
  const choosing = !running && (again || !page.results.length);
  const listed = useMemo(() => inOrder((here ?? []).map((e) => e.model)), [here]), ids = new Set(listed.map((m) => m.id));
  const picked = page.models.filter((id) => ids.has(id));
  const names = useMemo(() => copyNames([...new Set([...listed.map((m) => m.id), ...page.models, ...page.results.map((r) => r.id)])]), [listed, page]);
  const called = (id: string) => names.get(id)?.whole ?? copyNames([id]).get(id)!.whole;
  const calledOf = (chosen: string) => (chosen ? called(chosen.slice('local|'.length)) : 'the model you talk to');
  const results = inOrder(page.results), best = results.filter((r) => !r.message).sort((a, b) => b.right - a.right)[0];
  const one = results.find((r) => r.id === chosen) ?? best ?? results[0];

  const pick = (id: string, on: boolean) => notes.edit(writeTest({ ...page, models: on ? [...picked, id] : picked.filter((p) => p !== id) }));
  const start = async () => {
    setNote(null);
    // The results go into the file, so what was picked has to be in it first.
    if (!(await notes.flush())) return;
    const r = await window.mobius.lab?.startTest(path, picked);
    if (r && !r.ok) setNote(r.message); else setAgain(false);
    look();
  };

  const row = (r: TestResult) => {
    const name = names.get(r.id), marks = mails.map((m, k) => r.said[k] === m.group);
    return (
      <button key={r.id} type="button" className="lab-run" aria-pressed={r.id === one?.id} aria-label={r.message ? `${called(r.id)}: no result` : `${called(r.id)}: ${r.right} of ${mails.length} right`} onClick={() => setChosen(r.id)}>
        <span><b>{name?.name ?? r.id}</b><small>{[name?.copy, sorts(r.id) && 'sorts your mail'].filter(Boolean).join(', ')}</small></span>
        {r.message ? <em>{r.message}</em> : <><Squares marks={marks} of={mails.length} /><strong>{r.right}</strong><span>{Math.round(r.aMinute)}</span><span>{gb(r.memory)}</span></>}
      </button>
    );
  };
  const done = results.filter((r) => !r.message), differ = apart(results, mails);

  const card = running ? (
    <div className="lab-inspector">
      <p role="status">{running.state === 'opening' ? `Opening ${called(running.id)}.` : running.state === 'waiting' ? 'Something else needs the graphics card. The test goes on once it is free.' : `${called(running.id)}: ${running.marks.length} of ${mails.length} mails.`}</p>
      <progress aria-label="The test" max={running.of * mails.length || 1} value={running.at * mails.length + running.marks.length} />
      <div className="lab-acts"><Button onClick={() => void window.mobius.lab?.stopTest()}>Stop</Button></div>
      <p>You can close Lab, and it goes on. It stays on this computer, and gives way to games.</p>
    </div>
  ) : choosing ? (
    <div className="lab-inspector">
      {here && !listed.length ? <><p>No models on this computer yet.</p><div className="lab-acts"><Button onClick={onModels}>Get a model</Button></div></> : <>
        {[...new Set(listed.map((m) => names.get(m.id)!.name))].map((name) => {
          const copies = listed.filter((m) => names.get(m.id)!.name === name);
          return (
            <section key={name} className="lab-picks" aria-label={name}>
              <h3>{name}</h3>
              {copies.map((m) => <div key={m.id}><Checkbox label={names.get(m.id)!.copy || 'As it came'} checked={picked.includes(m.id)} disabled={picked.length >= 8 && !picked.includes(m.id)} onChange={(on) => pick(m.id, on)} /><span>{gb(m.size)}</span></div>)}
              <SmallerCopies model={copies[0]!} name={name} onNew={list} />
            </section>
          );
        })}
        <div className="lab-acts"><Button kind="primary" disabled={!picked.length || elsewhere || !mails.length} onClick={() => void start()}>Start the test</Button>{again && <Button onClick={() => setAgain(false)}>Cancel</Button>}</div>
        <p>{elsewhere ? 'A test is running on another page.' : 'It stays on this computer, and gives way to games.'}</p>
      </>}
    </div>
  ) : one && (
    <div className="lab-inspector">
      {one.message ? <p>{one.message}</p> : <>
        <Rows rows={[['Right group', `${one.right} of ${one.said.length}`], ['Right about a question', `${one.asksRight} of ${one.said.length}`], ['Speed', `${Math.round(one.aMinute)} mails a minute`], ['Memory', gb(one.memory)]]} />
        {(oneAnswer(one) || besideBest(one, results, called)) && <p>{oneAnswer(one) || besideBest(one, results, called)}</p>}
      </>}
      {sorts(one.id) && <p role="status">It sorts your mail now.</p>}
      <div className="lab-acts">
        {!one.message && !sorts(one.id) && ids.has(one.id) && <Button kind="primary" onClick={() => void sorter.choose(`local|${one.id}`)}>Use for sorting mail</Button>}
        {sorts(one.id) && <Button onClick={() => void sorter.choose(sorter.before ?? '')}>Go back to {calledOf(sorter.before ?? '')}</Button>}
        <Button onClick={() => setAgain(true)}>Test again</Button>
      </div>
      {!one.message && !sorts(one.id) && ids.has(one.id) && <p>Only this job changes, and you can go back in one press. Now {calledOf(sorter.chosen ?? '')} does it.</p>}
    </div>
  );

  return (
    <section className="lab-view" aria-label={`Lab: ${notes.page?.title ?? ''}`} aria-busy={!!running || undefined}>
      <ToolbarUndoFrom undo={nothing} redo={nothing} canUndo={false} canRedo={false} />
      {bar}
      <div className="lab-stage">
        <div className="lab-zoom lab-test">
          {choosing ? <div>
            <h2>Which model is best at sorting mail?</h2>
            <p>Every model gets the same {mails.length || ''} made-up mails, and you see what each got right, how fast it was, and the memory it took.</p>
            <table className="lab-table"><thead><tr><th>Mail</th><th>Should be</th></tr></thead><tbody>{mails.map((m, k) => <tr key={k}><td><b>{m.subject}</b><small>{m.from}</small></td><td>{GROUP_NAMES[m.group]}</td></tr>)}</tbody></table>
          </div> : <div>
            <h2>{running ? `Testing ${running.of === 1 ? 'one model' : `${running.of} models`}` : headline(results, called)}</h2>
            <p>Each square is one test mail, in the same place on every row. Red is a wrong answer.</p>
            <div className="lab-runs">
              <div className="lab-run" aria-hidden="true"><span /><span /><span>Right</span><span>Mails a minute</span><span>Memory</span></div>
              {results.filter((r) => r.id !== running?.id).map(row)}
              {running && <div className="lab-run" data-now><span><b>{names.get(running.id)?.name}</b><small>{names.get(running.id)?.copy}</small></span><Squares marks={running.marks} of={mails.length} /><strong>{running.marks.length ? running.marks.filter(Boolean).length : ''}</strong><span /><span /></div>}
            </div>
            {!running && differ.length > 0 && <>
              <h3>{done.length === 1 ? 'What it got wrong' : 'Where they disagree'}</h3>
              <div className="lab-wide"><table className="lab-table"><thead><tr><th>Mail</th><th>Should be</th>{done.map((r) => <th key={r.id}>{called(r.id)}</th>)}</tr></thead>
                <tbody>{differ.map((k) => <tr key={k}><td><b>{mails[k]!.subject}</b><small>{mails[k]!.from}</small></td><td>{GROUP_NAMES[mails[k]!.group]}</td>{done.map((r) => <td key={r.id} data-wrong={r.said[k] !== mails[k]!.group || undefined}>{GROUP_NAMES[r.said[k] ?? '']}</td>)}</tr>)}</tbody></table></div>
            </>}
          </div>}
        </div>
      </div>
      {note && <p className="lab-note" role="alert">{note}</p>}
      <PanelTab id="lab" name="Details" shown beside={running ? 'The test' : choosing ? 'Models to compare' : one ? called(one.id) : 'The test'}>{card}</PanelTab>
    </section>
  );
}
