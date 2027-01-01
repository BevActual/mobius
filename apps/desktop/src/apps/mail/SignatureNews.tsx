import { useState } from 'react';
import type { MailContent } from '@mobius/shared';
import { addPerson, type Added } from '../../common/people/add-person';
import { useKnownPerson } from '../../common/people/ContactPanel';
import { Face } from '../../common/people/Face';
import { newNumber } from './signature-news';
import { Button } from '../../ui';
import './signature-news.css';

const KEPT = 'mobius.signature.not-now';
/** The numbers put aside with Not now, on this computer. */
const aside = (): string[] => { try { const got: unknown = JSON.parse(localStorage.getItem(KEPT) ?? '[]'); return Array.isArray(got) ? got.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };

/** Mail that no person signs: lists and machines. */
const fromMachine = (content: MailContent) => !!content.unsubscribe || /^(?:no-?reply|do-?not-?reply|notifications?|mailer-daemon)\b/i.test(content.from.email);

/**
 * Under an email whose signature has a phone number that is not on the sender's card: one press adds it, and Undo takes
 * it off. A sender on no card yet is offered whole, address and number together. Nothing is changed by itself.
 */
export function SignatureNews({ content }: { content: MailContent }) {
  const { name, email } = content.from;
  const mine = content.id.split('/')[1] === 'sent';
  const [known, look] = useKnownPerson(mine || !email ? null : { name, email });
  const [added, setAdded] = useState<(Added & { value: string; whole: boolean }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [put, setPut] = useState(aside);
  const card = known.state === 'known' || known.state === 'namesake' ? known.contact : null;
  // Someone new needs a name of their own to be known by. A namesake may be someone else, so their name asks (Mail's From).
  const fresh = known.state === 'unknown' && !!name.trim() && !name.includes('@') && !fromMachine(content);
  const who = added?.contact.name ?? card?.name ?? name.trim();
  const found = added ? null : known.state === 'known' ? newNumber(content.text, known.contact) : fresh ? newNumber(content.text, { name, phones: [] }) : null;
  const key = found ? `${email.toLowerCase()} ${found.value.replace(/\D/g, '')}` : '';
  if (!added && (!found || put.includes(key))) return null;
  const add = async () => {
    if (!found) return;
    setBusy(true);
    setProblem('');
    const done = await addPerson({ name, email, phone: found }, known.state === 'known' ? known.contact : undefined);
    setBusy(false);
    if (typeof done === 'string') setProblem(done); else { setAdded({ ...done, value: found.value, whole: !card }); look(); }
  };
  const undo = async () => {
    if (!added) return;
    setBusy(true);
    const no = await added.undo();
    setBusy(false);
    setProblem(no ?? '');
    if (!no) { setAdded(null); look(); }
  };
  const notNow = () => {
    const next = [...put, key].slice(-200);
    setPut(next);
    try { localStorage.setItem(KEPT, JSON.stringify(next)); } catch { /* It is asked again next time. */ }
  };
  const whole = added ? added.whole : !card;
  return (
    <section className="signature-news" aria-label={whole ? `Add ${who} to contacts` : `A new number for ${who}`}>
      <Face name={who} photo={(added?.contact ?? card)?.photo ?? ''} size={34} />
      <div className="signature-news-words" role="status">
        <b>{whole ? who : added ? added.value : found!.value}</b>
        <span>{whole ? (added ? `In your contacts with ${added.value}` : `Not in your contacts yet · ${found!.value}`) : added ? `On ${who}’s card` : `Not on ${who}’s card yet`}</span>
        {problem && <span role="alert">{problem}</span>}
      </div>
      {added ? <Button disabled={busy} onClick={() => void undo()}>Undo</Button>
        : <><Button disabled={busy} onClick={() => void add()}>{whole ? 'Add to contacts' : 'Add to card'}</Button><Button kind="quiet" onClick={notNow}>Not now</Button></>}
    </section>
  );
}
