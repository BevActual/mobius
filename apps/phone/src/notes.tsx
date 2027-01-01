/** Notes on a phone: the wall, and one note to read, tick and change. */
import { useState } from 'react';
import type { PhoneNote, PhoneNoteCard, PhoneNoteLine } from '@mobius/shared';
import { Bar, Field, From, heldFor, Lead, time, useHere, useSee, useWriting, whenOf } from './here';
import { Icon } from './icons';
import { GOES } from './talk';
import { NoteWords } from './words';

function Picture({ path, of }: { path: string; of: string }) {
  const see = useSee<{ url: string }>({ kind: 'look', at: 'picture', path, ref: of });
  return see.value ? <img src={see.value.url} alt="" /> : see.problem ? null : <span className="picture-room" />;
}
const Line = ({ l }: { l: PhoneNoteLine }) => (l.kind === 'tick' ? <p className="tick" data-done={l.done || undefined}><i>{l.done && <Icon name="check" size={11} />}</i><span>{l.text}</span></p> : <p data-kind={l.kind}>{l.kind === 'bullet' ? '• ' : l.kind === 'number' ? `${l.mark} ` : ''}{l.text}</p>);
/** About how tall a card is, so the two columns end near each other. */
const tall = (c: PhoneNoteCard) => 60 + (c.title ? 22 : 0) + (c.picture ? 120 : 0) + c.lines.reduce((n, l) => n + 20 * Math.max(1, Math.ceil(l.text.length / 22)), 0);
export function columns(cards: readonly PhoneNoteCard[]): [PhoneNoteCard[], PhoneNoteCard[]] {
  const two: [PhoneNoteCard[], PhoneNoteCard[]] = [[], []], high = [0, 0];
  for (const c of cards) { const at = high[0]! <= high[1]! ? 0 : 1; two[at]!.push(c); high[at]! += tall(c); }
  return two;
}

export function Notes() {
  const { open, act, say, held, photo } = useHere();
  const see = useSee<PhoneNoteCard[]>({ kind: 'look', at: 'notes' });
  const waits = heldFor(held, (d) => d.act === 'note');
  const add = async (text: string) => { const did = await act({ act: 'note', text }, 'notes', text); if (did) say(did.said); };
  const nameOf = (c: PhoneNoteCard) => c.title || c.lines[0]?.text.slice(0, 60) || 'Note';
  return (
    <main className="screen">
      <Bar name="Notes" action={{ icon: 'search', label: 'Find in Notes', run: () => open({ at: 'find', app: 'notes' }) }} about={{ app: 'notes' }} />
      <div className="page grow wall-page">
        <From see={see} />
        {waits.length > 0 && <ul className="all-day">{waits.map((w) => <li key={w.id} data-waits><Icon name="clock" size={16} /><span>{w.title}</span></li>)}</ul>}
        {see.value && (see.value.length ? <div className="wall">{columns(see.value).map((col, i) => <ul key={i}>{col.map((c) => <li key={c.path}><button type="button" className="note-card" data-tint={c.recorded ? 'heard' : c.lines.some((l) => l.kind === 'tick') ? 'list' : undefined} aria-label={`${nameOf(c)}, ${whenOf(c.at)}`} onClick={() => open({ at: 'note', path: c.path, name: nameOf(c) })}>
          {c.picture && <Picture path={c.path} of={c.picture} />}
          <span className="note-face">{c.title && <b>{c.title}</b>}{c.locked ? <p className="locked"><Icon name="lock" size={15} />Locked</p> : c.lines.map((l, j) => <Line key={j} l={l} />)}{c.more > 0 && <p className="more">{c.more} more</p>}</span>
        </button></li>)}</ul>)}</div> : <p className="none">Write your first note below.</p>)}
      </div>
      <div className="foot"><Field hint="Write a note" lead={<Lead icon="plus" />} onText={(t) => void add(t)} onPhoto={(f) => photo(f, 'notes')} onVoice={() => open({ at: 'voice', then: { act: 'note' } })} /></div>
    </main>
  );
}

export function Note({ path, name }: { path: string; name: string }) {
  const { act, say, held, takeBack } = useHere();
  const see = useSee<PhoneNote>({ kind: 'look', at: 'note', path }), n = see.value;
  // The words and the note they were begun from, so a note changed on the computer meanwhile is not written over.
  const [writing, setWriting, forgetWriting] = useWriting<{ text: string; base: number } | null>(`note:${path}`, null);
  const [busy, setBusy] = useState(false);
  // The computer sends no more than this of a note, and saving a part would lose the rest.
  const tooLong = (n?.content.length ?? 0) >= 200_000;
  const waits = heldFor(held, (d) => d.act === 'notesave' && d.path === path)[0];
  const heldTicks = heldFor(held, (d) => d.act === 'notetick' && d.path === path);
  const text = waits?.doing.act === 'notesave' ? waits.doing.content : n?.content ?? '';
  const tick = (at: number, words: string, done: boolean) => {
    if (!n || waits) return;
    const lines = n.content.split('\n');
    lines[at] = lines[at]!.replace(/\[[ xX]\]/, done ? '[x]' : '[ ]');
    see.set({ ...n, content: lines.join('\n') });
    void act({ act: 'notetick', path, at, text: words, done }, 'notes', words);
  };
  const save = async () => {
    if (!writing) return;
    setBusy(true);
    const did = await act({ act: 'notesave', path, content: writing.text, base: writing.base }, 'notes', name);
    setBusy(false);
    if (did) { if (!did.held) see.set({ ...n!, content: writing.text }); say(did.said); forgetWriting(); setWriting(null); }
  };
  return (
    <main className="screen">
      <Bar name={n && /^#\s/m.test(n.content) ? '' : name} about={{ app: 'notes', id: path }} action={n && !n.locked && !tooLong && !writing && !waits ? { icon: 'pen', label: 'Edit', run: () => setWriting({ text: n.content, base: n.modified }) } : undefined} />
      <div className="page grow">
        <From see={see} />
        {n?.locked && <p className="none">This note is locked. Open it on your computer.</p>}
        {tooLong && <p className="none">This is the first part of a long note. Open it on your computer to read the rest or change it.</p>}
        {n && !n.locked && (writing && !waits ? <textarea className="note-edit" autoFocus aria-label={name} value={writing.text} onChange={(e) => setWriting({ ...writing, text: e.target.value })} />
          : <article className="note-words"><p className="why">Edited {whenOf(n.modified).includes(':') ? `at ${time(n.modified)}` : whenOf(n.modified)}</p><NoteWords text={text} onTick={tick} picture={(ref) => <Picture path={path} of={ref} />} /></article>)}
        {(waits || heldTicks.length > 0) && <p className="goes"><Icon name="clock" size={17} /><span>{waits?.problem ?? GOES}</span></p>}
      </div>
      {writing && !waits && <div className="foot two-buttons"><button type="button" className="soft" disabled={busy} onClick={() => { forgetWriting(); setWriting(null); }}>Cancel</button><button type="button" className="main" disabled={busy} onClick={() => void save()}>Save</button></div>}
      {waits && <div className="foot two-buttons"><button type="button" className="soft" onClick={() => void takeBack(waits.id)}>Take back</button></div>}
    </main>
  );
}
