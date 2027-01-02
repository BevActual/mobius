/** People: who to start from, and the person maker they are made with. */
import { PersonMaker } from '../3d/PersonMaker';
import { NEW_PERSON, STARTERS, ourPicture, readPerson, startFrom, type Person } from '../3d/scene-people';

/** Faces to start from. None of them is anybody. */
export function People({ onStart }: { onStart: (n: number) => void }) {
  return <section aria-label="People" className="play-people"><h3>Start from someone</h3>
    <div>{STARTERS.map((s, i) => <button key={s.name} type="button" title={`${s.name}: make them who you like`} onClick={() => onStart(i)}><img className="play-look" src={ourPicture(`people:start-${i + 1}`) as string} alt="" draggable={false} /><span>{s.name}</span></button>)}</div>
  </section>;
}

export default function PlayPerson({ from, was, name, onDone, onClose }: { /** Which of those to start from. */ from: number; /** Someone who is changed. */ was: unknown; name: string; onDone: (person: Person) => void; onClose: () => void }) {
  return <PersonMaker start={readPerson(was) ?? startFrom(NEW_PERSON, STARTERS[from]!.person)} name={name} back="Build" onDone={onDone} onClose={onClose} />;
}
