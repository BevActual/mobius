import './studio-compare.css';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { ReviewActions, useTurnAsk, useTurnSaid } from '../../review/ReviewBar';
import { Segmented } from '../../ui';

/**
 * What Mobius changed in the song, to judge by ear (docs/design/looks 96-music, 5-ask): what was asked, what it did, the
 * song as it was and as it is one press apart at the same moment, then Edit, Discard, Try another and Keep.
 */
export function CompareCard({ conversation, file, what, made, playing, onPlay, from, heard, onHeard, onEdit, onKeep, onDiscard }: {
  conversation: string | null; file: string | null;
  /** Each change by name: "Keys: drive 0% → 15%". */
  what: string;
  /** The song is new, so there is nothing before it. */
  made: boolean;
  playing: boolean; onPlay: () => void;
  /** Where play starts, in words. */
  from: string;
  heard: 'before' | 'after'; onHeard: (v: 'before' | 'after') => void;
  onEdit?: (() => void) | undefined; onKeep: () => unknown; onDiscard: () => unknown;
}) {
  const ask = useTurnAsk(conversation, file ?? undefined), said = useTurnSaid(conversation);
  const changed = `Mobius ${made ? 'made' : 'changed'} ${what}`;
  return (
    <div className="studio-compare" role="group" aria-label="A change Mobius made">
      <p className="studio-compare-ask" title={ask ?? undefined}><MobiusMark size={14} />{ask ? <span>You asked: {ask}</span> : <span>Mobius</span>}</p>
      <p className="studio-compare-said">{said ?? changed}</p>
      {said && <p className="studio-compare-what" title={changed}>{changed}</p>}
      <div className="studio-compare-hear">
        <button type="button" className="studio-compare-play" aria-label={playing ? 'Stop listening' : 'Listen to the change'} title={playing ? 'Stop' : from} onClick={onPlay}>
          <svg viewBox="0 0 20 20" aria-hidden="true">{playing ? <path d="M6.5 4.5h2.4v11H6.5zM11.1 4.5h2.4v11h-2.4z" /> : <path d="M7 4.2v11.6l9-5.8z" />}</svg>
        </button>
        {!made && <Segmented label="Hear the song" choices={[{ value: 'before', label: 'Before' }, { value: 'after', label: 'After' }]} value={heard} onChange={onHeard} />}
        <span className="studio-compare-from">{from}</span>
      </div>
      <div className="studio-compare-answers"><ReviewActions onEdit={onEdit} onKeep={onKeep} onDiscard={onDiscard} /></div>
    </div>
  );
}
