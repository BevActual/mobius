/**
 * An event as it opens: something to read, not a form. What it is and when come first, then the way in (Join), what it
 * goes with, who is coming and the notes. Each part is pressed to change it, and Edit opens them all.
 */
import type { ReactNode } from 'react';
import type { CalendarEvent, CalendarPerson } from '@mobius/shared';
import { answerWord } from '../../common/time/calendar-view';
import { eventSoon, eventWhen } from './event-words';
import { Face } from '../../common/people/Face';
import './event-card.css';

/** The editor's field a part of the card opens on, by its label. */
export type EventField = 'Title' | 'Place' | 'Invite' | 'Notes' | 'Start day';

/** A part of the card: pressed to change it, or only read when the event cannot be changed. */
function Part({ field, className, onEdit, children }: { field: EventField; className: string; onEdit?: ((f: EventField) => void) | undefined; children: ReactNode }) {
  return onEdit
    ? <button type="button" className={`event-card-part ${className}`} title="Change this" onClick={() => onEdit(field)}>{children}</button>
    : <div className={className}>{children}</div>;
}

export function EventCard({ event, color, repeats, alert, join, going, withThis, onEdit, onPerson }: {
  event: CalendarEvent; color: string;
  /** "Every week", when it repeats. */ repeats?: string | undefined;
  /** "10 minutes before", when it has one. */ alert?: string | undefined;
  /** Join, for a meeting with a link or a team call. */ join?: ReactNode;
  /** The person's own answer to someone else's invitation. */ going?: ReactNode;
  /** What it goes with. */ withThis?: ReactNode;
  /** Absent when it can only be read. */ onEdit?: ((field: EventField) => void) | undefined;
  onPerson?: ((p: CalendarPerson) => void) | undefined;
}) {
  const when = eventWhen(event), soon = eventSoon(event);
  const people = event.attendees ?? [];
  return (
    <div className="event-card" style={{ ['--event' as string]: color }}>
      <div className="event-card-from"><i aria-hidden="true" />{event.calendar}{soon && <span className="event-card-soon">{soon}</span>}</div>
      <Part field="Title" className="event-card-title" onEdit={onEdit}><h2>{event.title || 'Event'}</h2></Part>
      <Part field="Start day" className="event-card-when" onEdit={onEdit}><b>{when.day}</b><span>{when.hours}</span>{(repeats || alert) && <span>{[repeats, alert && `Alert ${alert}`].filter(Boolean).join(' · ')}</span>}</Part>
      {event.location && <Part field="Place" className="event-card-place" onEdit={onEdit}>{event.location}</Part>}
      {join && <div className="event-card-join">{join}</div>}
      {withThis}
      {people.length > 0 && (
        <ul className="event-card-people" aria-label="Answers">
          {people.map((p) => {
            const name = p.name || p.email, said = answerWord(p.status);
            const words = <><Face name={name} size={30} /><span><b>{name}</b>{said && <span>{said[0]!.toUpperCase() + said.slice(1)}</span>}</span></>;
            return <li key={p.email}>{onPerson ? <button type="button" title={`About ${name}`} aria-label={name} onClick={() => onPerson(p)}>{words}</button> : words}</li>;
          })}
        </ul>
      )}
      {going}
      {event.notes && <Part field="Notes" className="event-card-notes" onEdit={onEdit}>{event.notes}</Part>}
    </div>
  );
}
