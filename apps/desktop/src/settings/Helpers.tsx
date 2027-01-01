import { useState } from 'react';
import { Button, Progress } from '../ui';
import { useHelpers, useSortingModel } from '../common/work/useHelpers';
import { Placeholder, Row } from './primitives';
import { settingPath } from './manifest';
import { Toggle, type SectionProps } from './sections';

/** Settings › What Mobius can do › Sorting and finding (docs/design/small-helpers.md). */
export function HelpersSection({ subpage, highlight, preferences, onGo }: SectionProps) {
  const helpers = useHelpers(), model = useSortingModel(preferences.mailModel);
  const [problem, setProblem] = useState('');
  if (!helpers) return window.mobius.helpers ? <Placeholder /> : <p className="srow-empty">This is not available here.</p>;
  const { words, mail } = helpers, on = mail.on === 'on', learns = mail.learns === 'on';
  const at = (row: string) => ({ path: settingPath('helpers', subpage, row), highlight: highlight === row });
  const turn = (which: 'mail' | 'learn', to: boolean) => { setProblem(''); void window.mobius.helpers!.turn(which, to).then((r) => { if (!r.ok) setProblem(r.message ?? 'That could not be changed.'); }); };
  const size = `${Math.round(words.size / 1e6)} MB`;
  const why = problem || (on && words.state === 'missing' ? words.message : '');
  const reads = `The model for sorting mail reads what the small sorter is unsure of, and what is about money. ${model?.here === false && model.name ? 'It is online, so those emails are sent to it.' : 'One that runs online is sent those emails.'}`;
  return (
    <>
      <Row {...at('sort-mail')} title="Sort email as it arrives" description={`What needs an answer comes first, in Mail and on the Desk. Nothing is archived, answered or deleted.${words.state === 'missing' ? ` A ${size} download.` : ''}`}>
        <Toggle label="Sort email as it arrives" checked={on} onChange={(to) => turn('mail', to)} />
        {on && words.state === 'getting' && <Progress label="Getting it ready" value={words.done ?? 0} max={words.size} />}
        {why && <span className="field-error" role="alert">{why}</span>}
      </Row>
      <Row {...at('sort-reader')} title="Who reads the unsure ones" description={on && mail.problem ? `${reads} They are not being read now: ${mail.problem}` : reads}>
        <Button onClick={() => onGo?.('model', 'jobs', 'mail-model')}>{model?.name || 'Choose a model'}</Button>
      </Row>
      <Row {...at('sort-learn')} title="Learn from what I move" description={`${learns || mail.learned > 0 ? `Learned from ${mail.learned} ${mail.learned === 1 ? 'move' : 'moves'}.` : 'Off.'} What it learns stays on this computer, and is used for email like the one you moved from the same sender.`}>
        <div className="srow-pair">
          {mail.learned > 0 && <Button onClick={() => void window.mobius.helpers!.forget()}>Clear</Button>}
          <Toggle label="Learn from what I move" checked={learns} onChange={(to) => turn('learn', to)} />
        </div>
      </Row>
    </>
  );
}
