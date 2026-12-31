import { useMemo, useState } from 'react';
import type { ChatChannel, ChatMessage } from '@mobius/shared';
import { Face } from '../../common/people/Face';
import { channelLabel } from './messages-view';
import { Button, Dialog, TextField } from '../../ui';

/** A message's words as they are passed on: who said them, then each line quoted. */
export function forwardedText(m: ChatMessage): string {
  return `${m.author.name} wrote:\n${m.text.trim().split(/\r?\n/).map((line) => `> ${line}`.trimEnd()).join('\n')}\n`;
}

/** The conversations a name matches, the latest first. */
export function forwardChoices(channels: readonly ChatChannel[], query: string): ChatChannel[] {
  const q = query.trim().toLowerCase();
  return channels.filter((c) => !q || c.name.toLowerCase().includes(q)).sort((a, b) => (b.last ?? 0) - (a.last ?? 0));
}

/** Picks where a message goes. Nothing is sent: its words wait in that conversation's box. */
export function ForwardDialog({ message, channels, accountOf, onPick, onClose }: { message: ChatMessage; channels: readonly ChatChannel[]; accountOf: (c: ChatChannel) => string; onPick: (c: ChatChannel) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState(0);
  const shown = useMemo(() => forwardChoices(channels, query), [channels, query]);
  const chosen = Math.min(pick, Math.max(0, shown.length - 1));
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Forward to" description={`What ${message.author.name} wrote goes in that conversation’s box, for you to send.`}
      actions={<Button onClick={onClose}>Cancel</Button>}>
      <TextField label="Find a conversation" hideLabel placeholder="Find a conversation" value={query} autoFocus
        onChange={(v) => { setQuery(v); setPick(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setPick(Math.min(chosen + 1, shown.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setPick(Math.max(chosen - 1, 0)); }
          else if (e.key === 'Enter') { e.preventDefault(); const c = shown[chosen]; if (c) onPick(c); }
        }} />
      <ul className="msg-team-people" aria-label="Conversations">
        {shown.map((c, i) => (
          <li key={`${c.account}/${c.id}`}>
            <button type="button" aria-label={channelLabel(c)} data-chosen={i === chosen || undefined} onClick={() => onPick(c)} onMouseEnter={() => setPick(i)}>
              {c.kind === 'direct' && <Face name={c.name} size={20} />}
              <span>{channelLabel(c)}</span>
              <span className="msg-team-busy">{accountOf(c)}</span>
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="side-empty">No conversation by that name.</li>}
      </ul>
    </Dialog>
  );
}
