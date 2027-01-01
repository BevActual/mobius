import { useState } from 'react';
import { Button, Progress } from '../ui';
import type { HelpersState } from '@mobius/shared';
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
  if (subpage === 'finding') return <Finding helpers={helpers} subpage={subpage} highlight={highlight} />;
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

const size = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
const FINDS = [
  { what: 'documents', row: 'find-meaning', title: 'Documents and notes by meaning', model: 'words', says: 'Notes, documents and decks are found when they say it in other words, under what the words themselves find. Locked notes are left out.', one: 'file' },
  { what: 'photos', row: 'find-photos', title: 'Photos by what is in them', model: 'photos', says: 'Type what is in a photo, such as boats on the water. It knows things and places, not who somebody is, and reads JPEG and PNG files.', one: 'photo' },
] as const;

/** Finding by meaning: each turned on apart, as each has a model of its own. */
function Finding({ helpers, subpage, highlight }: { helpers: HelpersState; subpage: string; highlight: string | null | undefined }) {
  const [problem, setProblem] = useState<Partial<Record<'documents' | 'photos', string>>>({});
  const turn = (what: 'documents' | 'photos', to: boolean) => { setProblem({}); void window.mobius.helpers!.turn(what, to).then((r) => { if (!r.ok) setProblem({ [what]: r.message ?? 'That could not be changed.' }); }); };
  return (
    <>
      {FINDS.map(({ what, row, title, model: of, says, one }) => {
        const model = helpers[of], finding = helpers.find[what], on = finding.on === 'on';
        const needs = model.state !== 'missing' ? '' : ` A ${size(model.size)} download${of === 'words' ? ', the same one that sorts email' : ''}.`;
        const read = !on || model.state !== 'ready' || !finding.of ? '' : finding.done < finding.of ? ` Reading them: ${finding.done.toLocaleString()} of ${finding.of.toLocaleString()}.` : ` ${finding.of.toLocaleString()} ${finding.of === 1 ? one : `${one}s`} read.`;
        const why = problem[what] ?? (on ? finding.problem ?? (model.state === 'missing' ? model.message : '') : '');
        return (
          <Row key={what} path={settingPath('helpers', subpage, row)} highlight={highlight === row} title={title} description={`${says}${needs}${read}`}>
            <Toggle label={title} checked={on} onChange={(to) => turn(what, to)} />
            {on && model.state === 'getting' && <Progress label="Getting it ready" value={model.done ?? 0} max={model.size} />}
            {on && model.state === 'ready' && finding.done < finding.of && <Progress label="Reading" value={finding.done} max={finding.of} />}
            {why && <span className="field-error" role="alert">{why}</span>}
          </Row>
        );
      })}
    </>
  );
}
