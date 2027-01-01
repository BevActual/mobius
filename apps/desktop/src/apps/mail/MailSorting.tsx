import { useEffect, useState, type ReactNode } from 'react';
import type { MailGroup, MailMessage } from '@mobius/shared';
import { usePreferences } from '../../common/basics/usePreferences';
import { useHelpers, useSortingModel, type SortingModel } from '../../common/work/useHelpers';
import { Button, Menu, Progress } from '../../ui';
import type { MailState } from './useMail';

/** Email sorted as it arrives (docs/design/mail.md, Sorted as it arrives): the offer, where an email stands, and putting one right. */
export const GROUPS: Record<MailGroup, string> = { reply: 'Needs an answer', later: 'Other mail', archive: 'Nothing to do' };

/** "Qwen3.5 4B on this computer", or a model online by its name. */
export const readBy = (m: SortingModel | null): string => (!m?.name ? 'the model for sorting mail' : m.here ? `${m.name} on this computer` : m.name);

/** Over the list, once: turn it on, or not. While what it needs is on its way, how far that is. */
export function SortOffer() {
  const helpers = useHelpers(), { value: prefs } = usePreferences(), model = useSortingModel(prefs.mailModel);
  const [asked, setAsked] = useState(false), [problem, setProblem] = useState('');
  if (!helpers || helpers.mail.on === 'off' || (helpers.mail.on === 'on' && helpers.words.state === 'ready')) return null;
  const { words } = helpers, getting = words.state === 'getting' || (asked && !problem && !words.message);
  const turn = (on: boolean) => {
    setAsked(on);
    setProblem('');
    void window.mobius.helpers?.turn('mail', on).then((r) => { if (!r.ok) setProblem(r.message ?? 'It could not be turned on.'); });
  };
  const said = problem || words.message;
  return (
    <section className="mail-sort-offer" aria-label="Sort email as it arrives">
      <h3>Sort email as it arrives</h3>
      {getting ? <>
        <p role="status">Getting it ready</p>
        <Progress label="Getting it ready" value={words.done ?? 0} max={words.size} />
        <div><Button onClick={() => turn(false)}>Stop</Button></div>
      </> : <>
        <p>What needs an answer comes first. Done on this computer, with a {Math.round(words.size / 1e6)} MB download.</p>
        {model?.name && <p>The few it is unsure of, and those about money, are read by {model.here ? readBy(model) : `${model.name}, which is online`}.</p>}
        {said && <p role="alert">{said}</p>}
        <div><Button kind="primary" onClick={() => turn(true)}>{said ? 'Try again' : 'Turn on'}</Button><Button onClick={() => turn(false)}>Not now</Button></div>
      </>}
    </section>
  );
}

/** Where the open email stands and who put it there, with the other places it can go. After the first move, asks whether to learn from it. */
export function SortedAs({ mail, m, group }: { mail: MailState; m: MailMessage; group: MailGroup }) {
  const { value: prefs } = usePreferences(), model = useSortingModel(prefs.mailModel);
  const [moved, setMoved] = useState('');
  useEffect(() => setMoved(''), [m.id]);
  const by = m.sorted?.by;
  const said = m.reading ? 'Mobius is reading it' : by === 'you' ? 'You moved it here' : by === 'model' ? `Sorted by ${readBy(model)}` : by === 'here' ? 'Sorted on this computer' : '';
  const put = async (to: MailGroup) => {
    if (to === group && by) return;
    const went = await mail.place(m.id, to);
    if (went && to === 'archive') mail.setNothingOpen(true);
    if (went) setMoved(m.id);
  };
  const learn = (on: boolean) => void window.mobius.helpers?.turn('learn', on).then(async (r) => {
    // The move that led here is the first one learned from.
    if (on && r.ok && m.sorted) await window.mobius.helpers?.place(m.id, m.sorted.group);
  });
  return <>
    <div className="mail-sorted">
      <Menu label="Where it belongs" trigger={<Button>{GROUPS[group]}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.500 3 3 3-3" /></svg></Button>}
        entries={(Object.keys(GROUPS) as MailGroup[]).map((id) => ({ label: GROUPS[id], checked: id === group, run: () => void put(id) }))} />
      {said && <span role="status">{said}</span>}
    </div>
    {moved === m.id && prefs.sortLearns === '' && (
      <section className="mail-learn" aria-label="Learn from what you move">
        <p>Mobius can learn from what you move. What it learns stays on this computer, and you can clear it in Settings.</p>
        <div><Button kind="primary" onClick={() => learn(true)}>Learn from my moves</Button><Button onClick={() => learn(false)}>No</Button></div>
      </section>
    )}
  </>;
}

/** What holds nothing to do, as one row among the rest that unfolds where it is. */
export function NothingToDo({ mail, rows }: { mail: MailState; rows: ReactNode }) {
  if (mail.nothing.length === 0) return null;
  return <>
    <button type="button" className="mail-fold" aria-expanded={mail.nothingOpen} onClick={() => mail.setNothingOpen(!mail.nothingOpen)}>
      <span className="mail-fold-tick" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="m3.5 8.5 3 3 6-7" /></svg></span>
      <span className="mail-fold-name">{GROUPS.archive}</span><span className="mail-fold-count">{mail.nothing.length}</span>
    </button>
    {mail.nothingOpen && <div role="listbox" aria-label={GROUPS.archive} className="mail-list">{rows}</div>}
  </>;
}
