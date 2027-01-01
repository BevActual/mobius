import { useEffect, useMemo, useState } from 'react';
import { isNotesFailure, type ChatAccount, type ChatChannel, type MessagesTeamPerson } from '@mobius/shared';
import { Button, Dialog, Menu, TextField } from '../../ui';

/**
 * Team chat in Messages (docs/design/mobius-team-chat.md): the team's own chat account shows as the team, its people by
 * the names the team knows them by, with "New channel…" and "Message someone…" on its section. Every other account is
 * left as it was.
 */

/** A team's chat: everyone in it with a chat account, and this person's own Matrix id when the host says. */
export interface TeamChat { people: MessagesTeamPerson[]; me?: string }

/**
 * Which accounts are a team's chat, asked of each Matrix account that is ready (only the team's own account answers).
 * Asked again when the accounts change.
 */
export function useTeamChats(accounts: readonly ChatAccount[]): ReadonlyMap<string, TeamChat> {
  const [teams, setTeams] = useState<ReadonlyMap<string, TeamChat>>(new Map());
  const ready = accounts.filter((a) => a.service === 'matrix' && a.status === 'ready').map((a) => a.id).join('\n');
  useEffect(() => {
    const ask = window.mobius?.messages?.teamPeople;
    if (!ask || !ready) { setTeams(new Map()); return; }
    let live = true;
    void Promise.all(ready.split('\n').map(async (id): Promise<[string, TeamChat] | null> => {
      try {
        const got = await ask(id);
        if (isNotesFailure(got)) return null;
        return [id, { people: got.people, ...(got.me ? { me: got.me } : {}) }];
      } catch { return null; }
    })).then((list) => { if (live) setTeams(new Map(list.filter((x): x is [string, TeamChat] => x !== null))); });
    return () => { live = false; };
  }, [ready]);
  return teams;
}

/** The name a team conversation shows: a direct one by the other person's name in the team, when it is known. */
export function teamName(c: ChatChannel, team: TeamChat | undefined): string {
  if (!team || c.kind !== 'direct') return c.name;
  return team.people.find((p) => p.user === c.name || p.user === c.id)?.name ?? c.name;
}

/** People to message: everyone but this person, by name. */
export function othersIn(team: TeamChat, query = ''): MessagesTeamPerson[] {
  const q = query.trim().toLowerCase();
  return team.people
    .filter((p) => p.user !== team.me && (!q || p.name.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A channel's name as Matrix keeps it: words joined by dashes, lower case, at most 80 characters. */
export function channelNameOf(typed: string): string {
  return typed.trim().toLowerCase().replace(/^#+/, '').replace(/[^\p{L}\p{N}_.-]+/gu, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
}

/** The "+" on a team's section: a new channel, or a direct conversation with someone in the team. */
export function TeamChatAdd({ account, team, onOpen }: { account: ChatAccount; team: TeamChat; onOpen: (room: string) => void }) {
  const [making, setMaking] = useState(false);
  const [finding, setFinding] = useState(false);
  return (
    <>
      <Menu label={`Add to ${account.name}`} side="bottom" align="end" entries={[
        { label: 'New channel…', run: () => setMaking(true) },
        { label: 'Message someone…', disabled: othersIn(team).length === 0, run: () => setFinding(true) },
      ]}
        trigger={<button type="button" className="side-add" aria-label={`Add to ${account.name}`} title="New channel or direct message"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg></button>} />
      {making && <NewChannel account={account} onClose={() => setMaking(false)} onMade={(room) => { setMaking(false); onOpen(room); }} />}
      {finding && <MessageSomeone account={account} team={team} onClose={() => setFinding(false)} onStarted={(room) => { setFinding(false); onOpen(room); }} />}
    </>
  );
}

function NewChannel({ account, onClose, onMade }: { account: ChatAccount; onClose: () => void; onMade: (room: string) => void }) {
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const shaped = channelNameOf(name);
  const make = async (e?: { preventDefault(): void }) => {
    e?.preventDefault();
    const api = window.mobius?.messages;
    if (!api?.makeChannel || !shaped || busy) return;
    setBusy(true);
    setProblem(null);
    const got = await api.makeChannel(account.id, shaped, topic.trim()).catch((err: unknown) => ({ ok: false as const, message: String(err) }));
    setBusy(false);
    if ('room' in got) onMade(got.room);
    else setProblem(got.message);
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="New channel"
      description={`Everyone in ${account.name} can find it and join. Its messages are end-to-end encrypted.`}
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!shaped || busy} onClick={() => void make()}>{busy ? 'Making…' : 'Make channel'}</Button></>}>
      <form className="msg-team-form" onSubmit={(e) => void make(e)}>
        <TextField label="Name" placeholder="design-review" value={name} onChange={setName} autoFocus maxLength={80}
          unit={shaped && shaped !== name.trim() ? `#${shaped}` : undefined} error={problem ?? undefined} />
        <TextField label="What it is for" placeholder="Optional" value={topic} onChange={setTopic} maxLength={250} />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function MessageSomeone({ account, team, onClose, onStarted }: { account: ChatAccount; team: TeamChat; onClose: () => void; onStarted: (room: string) => void }) {
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pick, setPick] = useState(0);
  const shown = useMemo(() => othersIn(team, query), [team, query]);
  const chosen = Math.min(pick, Math.max(0, shown.length - 1));
  const start = async (p: MessagesTeamPerson | undefined) => {
    const api = window.mobius?.messages;
    if (!p || !api?.startDirect || busy) return;
    setBusy(p.user);
    setProblem(null);
    const got = await api.startDirect(account.id, p.user).catch((err: unknown) => ({ ok: false as const, message: String(err) }));
    setBusy(null);
    if ('room' in got) onStarted(got.room);
    else setProblem(got.message);
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Message someone" description={`Someone in ${account.name}. Only the two of you can read it.`}
      actions={<Button onClick={onClose}>Cancel</Button>}>
      <TextField label="Find someone" hideLabel placeholder="Find someone in the team" value={query} autoFocus error={problem ?? undefined}
        onChange={(v) => { setQuery(v); setPick(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setPick(Math.min(chosen + 1, shown.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setPick(Math.max(chosen - 1, 0)); }
          else if (e.key === 'Enter') { e.preventDefault(); void start(shown[chosen]); }
        }} />
      <ul className="msg-team-people" aria-label="People in the team">
        {shown.map((p, i) => (
          <li key={p.user}>
            <button type="button" aria-label={p.name} title={p.user} data-chosen={i === chosen || undefined} disabled={busy !== null} onClick={() => void start(p)} onMouseEnter={() => setPick(i)}>
              <span className="msg-team-initial" aria-hidden="true">{p.name.trim().charAt(0).toUpperCase() || '?'}</span>
              <span>{p.name}</span>
              {busy === p.user && <span className="msg-team-busy">Opening…</span>}
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="side-empty">{query.trim() ? 'Nobody in the team by that name.' : 'Nobody else in the team has chat yet.'}</li>}
      </ul>
    </Dialog>
  );
}
