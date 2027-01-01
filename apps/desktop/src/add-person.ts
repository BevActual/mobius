/**
 * Adding someone to Contacts from where you meet them (an email, a chat, an invitation), without making a second card
 * for someone who has one. The button and the card are ContactPanel.tsx.
 */
import { isNotesFailure, type Contact, type ContactDraft, type ContactValue } from '@mobius/shared';
import { nameFromEmail } from './apps/contacts/contacts-logic';

/** Someone as another app knows them. A chat often gives a name alone; an email gives a name and an address. */
export interface PersonMet {
  name: string; email?: string;
  /** A number they gave, such as the one in their signature. */
  phone?: ContactValue | null;
  /** The company they are with. A company that is the customer itself goes in `name`. */
  org?: string;
  /** One postal address, its lines as they are written. */
  address?: string;
}

/**
 * Whether Contacts has them. `known`: a card has their address, or their name when there is no address to go by.
 * `namesake`: a card has their name but not this address, so it may be them or someone else, and the person says which.
 */
export type Known = { state: 'loading' | 'unknown' | 'unavailable' } | { state: 'known' | 'namesake'; contact: Contact };

const api = () => window.mobius.contacts;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const digits = (s: string) => s.replace(/\D/g, '');

/** The same phone, however it is written: +44 7700 900123 and 07700 900123. */
export const samePhone = (a: string, b: string) => { const x = digits(a), y = digits(b); return x === y || (Math.min(x.length, y.length) >= 9 && x.slice(-9) === y.slice(-9)); };

/** What to call them: their name, or one made from their address. */
export const nameOf = (met: PersonMet) => (met.name.trim() || met.email ? nameFromEmail({ name: met.name, email: met.email ?? met.name }) : '');

/** Looks for them in Contacts. */
export async function findPerson(met: PersonMet): Promise<Known> {
  const book = api();
  const name = nameOf(met);
  if (!book || !name) return { state: 'unavailable' };
  try {
    if (met.email) {
      const has = await book.byEmail(met.email);
      if (isNotesFailure(has)) return { state: 'unavailable' };
      if (has) return { state: 'known', contact: has };
    }
    // Every match, not a first few: a common first name could hide the exact one.
    const found = await book.search(name, 200);
    if (isNotesFailure(found)) return { state: 'unavailable' };
    const contact = found.find((c) => same(c.name, name));
    if (!contact) return { state: 'unknown' };
    return { state: met.email ? 'namesake' : 'known', contact };
  } catch { return { state: 'unavailable' }; }
}

/** The same address, whatever its line breaks and commas. */
const sameAddress = (a: string, b: string) => { const plain = (s: string) => s.toLowerCase().split(/[\s,]+/).filter(Boolean).join(' '); return plain(a) === plain(b); };

/** What a card gains from them: only what it does not have, after what it has. A company there stays as it is. */
export function gained(card: Contact, met: PersonMet): ContactDraft {
  const { email, phone } = met;
  const org = met.org?.trim(), address = met.address?.trim();
  return {
    ...(email && !card.emails.some((e) => same(e.value, email)) ? { emails: [...card.emails, { value: email.trim(), label: '' }] } : {}),
    ...(phone?.value && !card.phones.some((p) => samePhone(p.value, phone.value)) ? { phones: [...card.phones, phone] } : {}),
    ...(org && !card.org.trim() ? { org } : {}),
    ...(address && !card.addresses.some((a) => sameAddress(a.value, address)) ? { addresses: [...card.addresses, { value: address, label: '' }] } : {}),
  };
}

export interface Added { contact: Contact; /** Takes back just this, or says why it can't. */ undo: () => Promise<string | null> }

/** Adds them as a new card, or with `onto` puts what is new on a card already there. Answers in words when it can't. */
export async function addPerson(met: PersonMet, onto?: Contact): Promise<Added | string> {
  const book = api();
  if (!book) return 'Contacts are not available.';
  const no = 'That could not be added to Contacts.';
  try {
    if (met.email) {
      // Asked again as it is added: the card may have come since, or the address was only typed now.
      const has = await book.byEmail(met.email);
      if (has && !isNotesFailure(has) && !(onto && has.book === onto.book && has.id === onto.id)) return `${met.email} is on ${has.name}’s card already.`;
    }
    const draft: ContactDraft = onto ? gained(onto, met) : { name: nameOf(met), ...(met.email ? { emails: [met.email.trim()] } : {}), ...(met.phone?.value ? { phones: [met.phone] } : {}), ...(met.org?.trim() ? { org: met.org.trim() } : {}), ...(met.address?.trim() ? { addresses: [met.address.trim()] } : {}) };
    const saved = onto ? await book.save(onto.book, onto.id, draft, onto.version) : await book.save('', null, draft);
    if (isNotesFailure(saved)) return saved.message;
    const undo = async () => {
      const back = await (onto
        ? book.save(saved.book, saved.id, { ...(draft.emails ? { emails: onto.emails } : {}), ...(draft.phones ? { phones: onto.phones } : {}), ...(draft.org ? { org: onto.org } : {}), ...(draft.addresses ? { addresses: onto.addresses } : {}) }, saved.version)
        : book.remove(saved.book, saved.id, saved.version)).catch(() => null);
      return !back ? 'That could not be undone.' : isNotesFailure(back) ? back.message : null;
    };
    return { contact: saved, undo };
  } catch { return no; }
}
