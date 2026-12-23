import type { ReactNode } from 'react';
import { FORESIGHT_LOOKS, type ForesightLook } from '@mobius/shared';
import { Select } from '../ui';
import { appName } from '../apps';
import { dateTimeLabel, formatWith } from '../dates';
import { LOOK_NOW_EVENT, changeForesight, unleave, useForesightState, type LastLook } from '../foresight';
import { chosenOf, dollars, useForesightChoices, usualOf } from '../foresight-models';
import { useLooking } from '../useForesight';
import { Placeholder, Row } from './primitives';
import { settingPath } from './manifest';
import { Toggle, type SectionProps } from './sections';

const LOOKS: Record<ForesightLook, { label: string; description: string }> = {
  mail: { label: appName('mail'), description: 'Promises you made, and questions waiting for you' },
  calendar: { label: appName('calendar'), description: 'Meetings with nothing prepared' },
  money: { label: appName('money'), description: 'Bills that went up or were charged twice' },
  messages: { label: appName('messages'), description: 'Questions people asked you directly' },
  pages: { label: 'Notes, Docs and Tasks', description: 'Read only to get something ready' },
};
const STOPS = [1, 2, 5, 10, 20, 50];
const things = (n: number) => (n === 1 ? '1 thing' : `${n} things`);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Read 14 emails, 3 events and 6 payments. Got 3 things ready." */
export function lookSays(l: LastLook): string {
  const read = [...(l.emails ? [count(l.emails, 'email')] : []), ...(l.events ? [count(l.events, 'event')] : []), ...(l.payments ? [count(l.payments, 'payment')] : []), ...(l.messages ? [count(l.messages, 'message')] : [])];
  const what = read.length === 0 ? 'Nothing new to read.' : `Read ${read.length < 2 ? read[0] : `${read.slice(0, -1).join(', ')} and ${read.at(-1)}`}.`;
  return [what, l.problem ?? (l.ready > 0 ? `Got ${things(l.ready)} ready.` : 'Nothing was worth your time.')].join(' ');
}
export const costSays = (usd: number | null): string => (usd === null || usd === 0 ? '' : usd < 0.01 ? 'Less than 1 cent' : usd < 1 ? `About ${count(Math.round(usd * 100), 'cent')}` : `About ${dollars(usd)}`);

/** Settings › What Mobius can do › Foresight (docs/design/foresight.md). */
export function ForesightSection(props: SectionProps) {
  const { subpage } = props;
  if (subpage === 'looks') return <Looks {...props} />;
  if (subpage === 'model') return <Models {...props} />;
  if (subpage === 'learned') return <Learned {...props} />;
  if (subpage === 'last') return <Last {...props} />;
  return <Main {...props} />;
}

function Main({ subpage, highlight, preferences, onPreferences }: SectionProps) {
  const choices = useForesightChoices();
  // Turned on from here for the first time, it starts with the usual model.
  const turn = (on: boolean) => {
    const usual = on && !preferences.foresightModel && choices ? usualOf(choices) : null;
    void onPreferences({ foresight: on ? 'on' : 'off', ...(usual ? { foresightModel: usual.look, foresightWriter: usual.write } : {}) });
  };
  return (
    <>
      <Row path={settingPath('foresight', subpage, 'foresight')} title="Get things ready" description="Looks each morning and when new mail comes, while Mobius is open. Never sends, pays or deletes." highlight={highlight === 'foresight'}>
        <Toggle label="Get things ready" checked={preferences.foresight === 'on'} disabled={!choices} onChange={turn} />
      </Row>
      <Row path={settingPath('foresight', subpage, 'foresight-most')} title="At most each day" description="Fewer when there is little worth it" highlight={highlight === 'foresight-most'}>
        <Select label="At most each day" hideLabel value={String(preferences.foresightMost)} choices={[1, 2, 3].map((n) => ({ value: String(n), label: things(n) }))} onChange={(n) => void onPreferences({ foresightMost: Number(n) })} />
      </Row>
    </>
  );
}

function Looks({ subpage, highlight, preferences, onPreferences }: SectionProps) {
  const { foresightLooks: looks } = preferences;
  return (
    <>
      {FORESIGHT_LOOKS.map((id) => (
        <Row key={id} path={settingPath('foresight', subpage, `foresight-${id}`)} title={LOOKS[id].label} description={LOOKS[id].description} highlight={highlight === `foresight-${id}`}>
          <Toggle label={LOOKS[id].label} checked={looks[id]} onChange={(on) => void onPreferences({ foresightLooks: { ...looks, [id]: on } })} />
        </Row>
      ))}
    </>
  );
}

function Models({ subpage, highlight, preferences, onPreferences, onGo }: SectionProps) {
  const choices = useForesightChoices();
  if (!choices) return <Placeholder rows={4} />;
  const chosen = chosenOf(choices, preferences) ?? (preferences.foresightModel ? null : usualOf(choices)), stop = preferences.foresightStop;
  const soon = chosen?.usd && chosen.usd > stop ? ` ${chosen.label} may reach it before the month ends.` : '';
  return (
    <>
      <div className="fs-models" role="radiogroup" aria-label="Which model" data-setting={settingPath('foresight', subpage, 'foresight-model')} {...(highlight === 'foresight-model' ? { 'data-highlight': 'true' } : {})}>
        {choices.map((c) => (
          <label key={c.id} className="fs-model" data-off={!c.look || undefined}>
            <input type="radio" name="foresight-model" checked={chosen === c} disabled={!c.look} onChange={() => void onPreferences({ foresightModel: c.look, foresightWriter: c.write })} />
            <span className="fs-model-words"><span className="srow-title">{c.label}</span><span className="srow-desc">{c.needs ?? c.hint}</span></span>
            <span className="fs-model-cost">{c.cost}</span>
          </label>
        ))}
      </div>
      {choices.some((c) => c.needs) && onGo && <Row path={settingPath('foresight', subpage, 'foresight-add')} title="More models" description="Add a plan or a key, or start a model on this computer."><button type="button" className="btn" onClick={() => onGo('providers')}>AI services</button></Row>}
      <Row path={settingPath('foresight', subpage, 'foresight-stop')} title="Stop for the month at" description={`It starts again on the 1st. The months above are estimates.${soon}`} highlight={highlight === 'foresight-stop'}>
        <Select label="Stop for the month at" hideLabel value={String(stop)} choices={[...new Set([...STOPS, stop])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: dollars(n) }))} onChange={(n) => void onPreferences({ foresightStop: Number(n) })} />
      </Row>
    </>
  );
}

function Learned({ subpage, highlight }: SectionProps) {
  const { leaves, rewrites } = useForesightState();
  const path = (row: string) => settingPath('foresight', subpage, row);
  const rows: ReactNode[] = [...leaves].reverse().map((l) => (
    <Row key={`${l.by}:${l.kind ?? l.app}:${l.about ?? ''}`} path={path(`leave-${l.label}`)} title={l.label} description={`${l.why} on ${formatWith(l.at, { month: 'long', day: 'numeric' })}`}>
      <button type="button" className="btn" aria-label={`Remove ${l.label}`} onClick={() => changeForesight((s) => unleave(s, l))}>Remove</button>
    </Row>
  ));
  if (rewrites.length > 0) rows.push(
    <Row key="rewrites" path={path('foresight-writing')} title="How you write" description={rewrites.length === 1 ? 'From something you changed before keeping it. Mobius writes closer to that.' : `From the last ${rewrites.length} things you changed before keeping them. Mobius writes closer to those.`}>
      <button type="button" className="btn" aria-label="Remove how you write" onClick={() => changeForesight((s) => ({ ...s, rewrites: [] }))}>Remove</button>
    </Row>,
  );
  return rows.length > 0 ? <>{rows}</> : <Row path={path('foresight-learned')} title="Nothing yet" description="Discard something on Home and say why, or change it before you keep it, and Mobius learns from that." highlight={highlight === 'foresight-learned'} />;
}

function Last({ subpage, highlight, preferences }: SectionProps) {
  const { last, ready } = useForesightState(), looking = useLooking(), on = preferences.foresight === 'on';
  const full = ready.length >= preferences.foresightMost;
  const cost = last ? costSays(last.usd) : '';
  return (
    <Row path={settingPath('foresight', subpage, 'foresight-last')} title={looking ? 'Looking now' : last ? dateTimeLabel(last.at) : 'Not yet'} description={[last ? lookSays(last) : 'It has not looked at anything.', cost && `${cost}.`, on && full ? 'Home has all it may show for now.' : ''].filter(Boolean).join(' ')} highlight={highlight === 'foresight-last'}>
      <button type="button" className="btn" disabled={!on || looking || full} onClick={() => window.dispatchEvent(new Event(LOOK_NOW_EVENT))}>Look now</button>
    </Row>
  );
}
