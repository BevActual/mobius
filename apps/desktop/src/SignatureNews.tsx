import { useEffect, useState } from 'react';
import { isNotesFailure, type Contact, type MailContent } from '@mobius/shared';
import { Face } from './Face';
import { newNumber } from './signature-news';
import { Button } from './ui';
import './signature-news.css';

const KEPT = 'mobius.signature.not-now';
/** The numbers put aside with Not now, on this computer. */
const aside = (): string[] => { try { const got: unknown = JSON.parse(localStorage.getItem(KEPT) ?? '[]'); return Array.isArray(got) ? got.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };

/**
 * Under an email whose signature has a phone number that is not on the sender's card: one press adds it, and Undo takes
 * it off. Nothing is changed by itself, and the numbers already there stay.
 */
export function SignatureNews({ content }: { content: MailContent }) {
  const api = window.mobius.contacts;
  const email = content.from.email;
  const [card, setCard] = useState<Contact | null>(null);
  const [added, setAdded] = useState<{ value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [put, setPut] = useState(aside);
  useEffect(() => {
    if (!api || !email || content.id.split('/')[1] === 'sent') return undefined;
    let live = true;
    const read = () => void api.byEmail(email).then((c) => { if (live) setCard(c && !isNotesFailure(c) ? c : null); }).catch(() => undefined);
    read();
    const off = api.onChanged(read);
    return () => { live = false; off(); };
  }, [api, email, content.id]);
  if (!api || !card) return null;
  const found = added ? null : newNumber(content.text, card);
  const key = found ? `${email.toLowerCase()} ${found.value.replace(/\D/g, '')}` : '';
  if (!added && (!found || put.includes(key))) return null;
  const save = async (phones: Contact['phones'], from: Contact): Promise<Contact | null> => {
    setBusy(true);
    setProblem('');
    const saved = await api.save(from.book, from.id, { phones }, from.version).catch(() => null);
    setBusy(false);
    if (saved && !isNotesFailure(saved)) { setCard(saved); return saved; }
    setProblem(saved ? saved.message : 'The card could not be changed.');
    return null;
  };
  const add = async () => {
    if (!found) return;
    const done = await save([...card.phones, found], card);
    if (done) setAdded({ value: found.value });
  };
  const undo = async () => { if (added && await save(card.phones.filter((p) => p.value !== added.value), card)) setAdded(null); };
  const notNow = () => {
    const next = [...put, key].slice(-200);
    setPut(next);
    try { localStorage.setItem(KEPT, JSON.stringify(next)); } catch { /* It is asked again next time. */ }
  };
  return (
    <section className="signature-news" aria-label={`A new number for ${card.name}`}>
      <Face name={card.name} photo={card.photo} size={34} />
      <div className="signature-news-words" role="status">
        <b>{added ? added.value : found!.value}</b>
        <span>{added ? `On ${card.name}’s card` : `Not on ${card.name}’s card yet`}</span>
        {problem && <span role="alert">{problem}</span>}
      </div>
      {added ? <Button disabled={busy} onClick={() => void undo()}>Undo</Button>
        : <><Button disabled={busy} onClick={() => void add()}>Add to card</Button><Button kind="quiet" onClick={notNow}>Not now</Button></>}
    </section>
  );
}
