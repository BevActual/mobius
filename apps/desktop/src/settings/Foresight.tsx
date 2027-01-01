import { useState, type ReactNode } from 'react';
import { FORESIGHT_LOOKS, type ForesightLook } from '@mobius/shared';
import { Select } from '../ui';
import { appName } from '../apps';
import { dateTimeLabel, formatWith } from '../common/time/dates';
import { LOOK_NOW_EVENT, changeForesight, unleave, useForesightState, type LastLook } from '../apps/home/foresight';
import { dollars, keyOf, nameOf, useForesightModels, usualOf } from '../apps/home/foresight-models';
import { useLooking } from '../apps/home/useForesight';
import { changeOnceOn, setChangeOnceOn } from '../common/work/change-once';
import { secondLookOn, setSecondLookOn } from '../mobius/second-look';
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
  if (subpage === 'once') return <Once {...props} />;
  if (subpage === 'second') return <Second {...props} />;
  return <Main {...props} />;
}

function Main({ subpage, highlight, preferences, onPreferences }: SectionProps) {
  const models = useForesightModels(preferences);
  // Turned on from here for the first time, it starts with the usual model.
  const turn = (on: boolean) => {
    const usual = on && !preferences.foresightModel && models ? usualOf(models.choices) : null;
    void onPreferences({ foresight: on ? 'on' : 'off', ...(usual ? { foresightModel: usual.look, foresightWriter: usual.write } : {}) });
  };
  return (
    <>
      <Row path={settingPath('foresight', subpage, 'foresight')} title="Get things ready" description="Looks each morning and when new mail comes, while Mobius is open. Never sends, pays or deletes." highlight={highlight === 'foresight'}>
        <Toggle label="Get things ready" checked={preferences.foresight === 'on'} disabled={!models} onChange={turn} />
      </Row>
      <Row path={settingPath('foresight', subpage, 'foresight-most')} title="At most each day" description="Fewer when there is little worth it" highlight={highlight === 'foresight-most'}>
        <Select label="At most each day" hideLabel value={String(preferences.foresightMost)} choices={[1, 2, 3].map((n) => ({ value: String(n), label: things(n) }))} onChange={(n) => void onPreferences({ foresightMost: Number(n) })} />
      </Row>
    </>
  );
}

/** Change it once (change-once.ts): on whether or not Foresight is, since no model reads anything for it. */
function Once({ subpage, highlight }: SectionProps) {
  const [once, setOnce] = useState(changeOnceOn);
  return (
    <Row path={settingPath('foresight', subpage, 'change-once')} title="Change it once" description="When you change a date, a price or a name in Docs, Notes or Slides, Mobius offers the other places that still have the old one. It looks on this computer, without a model, and changes nothing until you keep it." highlight={highlight === 'change-once'}>
      <Toggle label="Change it once" checked={once} onChange={(on) => { setChangeOnceOn(on); setOnce(on); }} />
    </Row>
  );
}

/** Second look (second-look.ts): no model reads anything for it either. */
function Second({ subpage, highlight }: SectionProps) {
  const [second, setSecond] = useState(secondLookOn);
  return (
    <Row path={settingPath('foresight', subpage, 'second-look')} title="Second look" description="Before a message is sent or a document is exported or printed, Mobius says what does not add up: a day, a number or an amount your own files have differently, a time you are busy, a missing attachment. It looks on this computer, without a model, and changes nothing until you press it." highlight={highlight === 'second-look'}>
      <Toggle label="Second look" checked={second} onChange={(on) => { setSecondLookOn(on); setSecond(on); }} />
    </Row>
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
  const models = useForesightModels(preferences);
  if (!models) return <Placeholder rows={4} />;
  const { groups, choices } = models, stop = preferences.foresightStop;
  const chosen = models.chosen(preferences) ?? usualOf(choices);
  const choose = (look: string, write: string) => void onPreferences({ foresightModel: look, foresightWriter: write === look ? '' : write });
  const add = onGo && <button type="button" className="btn" onClick={() => onGo('providers')}>AI services</button>;
  if (groups.length === 0) return <Row path={settingPath('foresight', subpage, 'foresight-model')} title="No model yet" description="Add any service, sign in to a plan, or start a model on this computer." highlight={highlight === 'foresight-model'}>{add}</Row>;
  // Every model of every service, each under its service's name; one that is chosen but not listed now stays shown.
  const all = groups.flatMap((g) => g.models.map((m) => ({ value: keyOf(g, m.id), label: nameOf(m.label), group: g.name })));
  const withOne = (key: string) => (key === '' || all.some((c) => c.value === key) ? all : [{ value: key, label: `${nameOf(key.split('|').slice(1).join('|'))} (not available now)` }, ...all]);
  const look = chosen?.look ?? '', write = chosen?.write ?? '';
  const soon = chosen?.usd && chosen.usd > stop ? ` ${chosen.label} may reach it before the month ends.` : '';
  return (
    <>
      <div className="fs-models" role="radiogroup" aria-label="Which model" data-setting={settingPath('foresight', subpage, 'foresight-model')} {...(highlight === 'foresight-model' ? { 'data-highlight': 'true' } : {})}>
        {[...choices, ...(chosen?.id === 'own' ? [chosen] : [])].map((c) => (
          <label key={c.id} className="fs-model">
            <input type="radio" name="foresight-model" checked={chosen?.look === c.look && chosen.write === c.write} onChange={() => choose(c.look, c.write)} />
            <span className="fs-model-words"><span className="srow-title">{c.label}</span><span className="srow-desc">{c.hint}</span></span>
            <span className="fs-model-cost">{c.cost}</span>
          </label>
        ))}
      </div>
      <Row path={settingPath('foresight', subpage, 'foresight-reads')} title="Reads what comes in" description="Any model from any service you have. A small one is enough." highlight={highlight === 'foresight-reads'}>
        <Select label="Reads what comes in" hideLabel value={look} choices={[...(look ? [] : [{ value: '', label: 'Choose a model', disabled: true }]), ...withOne(look)]} onChange={(v) => choose(v, write)} />
      </Row>
      <Row path={settingPath('foresight', subpage, 'foresight-writes')} title="Writes what is ready" description="A stronger one writes better" highlight={highlight === 'foresight-writes'}>
        <Select label="Writes what is ready" hideLabel value={write} disabled={!look} choices={[{ value: '', label: 'Same as the one that reads' }, ...withOne(write).filter((c) => c.value !== look)]} onChange={(v) => choose(look, v)} />
      </Row>
      {add && <Row path={settingPath('foresight', subpage, 'foresight-add')} title="More models" description="Add a service, a plan or a model on this computer, and it is listed here.">{add}</Row>}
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
  return rows.length > 0 ? <>{rows}</> : <Row path={path('foresight-learned')} title="Nothing yet" description="Discard something on the Desk and say why, or change it before you keep it, and Mobius learns from that." highlight={highlight === 'foresight-learned'} />;
}

function Last({ subpage, highlight, preferences }: SectionProps) {
  const { last, ready } = useForesightState(), looking = useLooking(), on = preferences.foresight === 'on';
  const full = ready.length >= preferences.foresightMost;
  const cost = last ? costSays(last.usd) : '';
  return (
    <Row path={settingPath('foresight', subpage, 'foresight-last')} title={looking ? 'Looking now' : last ? dateTimeLabel(last.at) : 'Not yet'} description={[last ? lookSays(last) : 'It has not looked at anything.', cost && `${cost}.`, on && full ? 'The Desk has all it may show for now.' : ''].filter(Boolean).join(' ')} highlight={highlight === 'foresight-last'}>
      <button type="button" className="btn" disabled={!on || looking || full} onClick={() => window.dispatchEvent(new Event(LOOK_NOW_EVENT))}>Look now</button>
    </Row>
  );
}
