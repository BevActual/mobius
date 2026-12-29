import { Button, Dialog } from '../../ui';
import { changeForesight, edited, type Ready } from '../../apps/home/foresight';
import type { DeskNeeds } from './useDeskNeeds';

/** What Mobius has ready, opened from its row: the work itself, always the person's to change, then Discard or Keep. */
export function DeskReady({ needs }: { needs: DeskNeeds }) {
  const r: Ready | null = needs.reading;
  if (!r) return null;
  const { work } = r;
  const where = work.type === 'doc' ? 'Keep saves it in Docs, in Meetings, and puts it with the event.' : work.type === 'message' ? `Keep puts it in your chat with ${work.name}. Only you can send it.` : 'Keep puts it in Drafts. Only you can send it.';
  return (
    <Dialog open wide onOpenChange={(on) => { if (!on) needs.setReading(null); }} title={r.title} description={r.why}
      actions={<><Button onClick={() => needs.doDiscard(r)}>Discard</Button><Button kind="primary" disabled={needs.busy.has(r.id) || !work.body.trim()} onClick={() => void needs.doKeep(r.id)}>Keep</Button></>}>
      <div className="dk-ready">
        {work.type !== 'doc' && <p><b>To</b> {work.type === 'message' ? work.name : work.replyTo || work.to ? r.aboutLabel : 'not filled in yet'}{work.type === 'mail' && work.subject ? ` · ${work.subject}` : ''}</p>}
        <textarea aria-label={r.title} spellCheck value={work.body} onChange={(e) => { const body = e.target.value; changeForesight((s) => edited(s, r.id, body)); }} />
        <p>{r.from}. {where}</p>
      </div>
    </Dialog>
  );
}
