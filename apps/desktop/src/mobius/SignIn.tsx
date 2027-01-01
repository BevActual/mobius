import { useCallback, useEffect, useState } from 'react';
import { SIGNED_IN, STOP_JOB } from './activity';

/** "https://axion.example" → "axion.example". */
export const siteName = (site: string) => site.replace(/^https?:\/\//, '');

/**
 * Sign in once per task, in the thread. When a page Mobius uses asks for a sign-in on a site this task has none for, the
 * page is the person's: they sign in there themselves (their password manager fills it; Mobius never sees the password),
 * and "I'm in" records it for this task and lets Mobius go on. While it lasts, a line says so, with Sign out now.
 */
export function SignInForTask({ conversation, onShowPage, onSay, waiting, working, onAsked }: {
  conversation: string; onShowPage: (tab: string) => void; onSay: (text: string) => void;
  /** Mobius's own question about it, while the task waits: the answer goes there, so the task goes on with what it was allowed. */
  waiting: { question: string; onReply: (text: string) => void } | null;
  /** Mobius is still at work and has not asked yet: the page is not let go of. */
  working: boolean;
  /** The card is up, so the question isn't shown a second time. */
  onAsked: (up: boolean) => void;
}) {
  const api = window.mobius.signins;
  const [needed, setNeeded] = useState<{ site: string; tab: string } | null>(null);
  const [sites, setSites] = useState<string[]>([]);
  const load = useCallback(async () => {
    const r = await api?.list(conversation).catch(() => null);
    setSites(r && r.ok ? r.sites : []);
  }, [api, conversation]);
  useEffect(() => { setNeeded(null); void load(); }, [conversation, load]);
  useEffect(() => {
    if (!api) return undefined;
    const offNeeded = api.onNeeded((n) => { if (n.conversation === conversation) { setNeeded({ site: n.site, tab: n.tab }); } });
    const offChanged = api.onChanged((c) => { if (c.conversation === conversation) void load(); });
    return () => { offNeeded(); offChanged(); };
  }, [api, conversation, load]);
  const up = needed !== null && !working;
  useEffect(() => { onAsked(up); return () => onAsked(false); }, [up, onAsked]);
  if (!api) return null;
  const answer = (text: string, alone: string) => {
    if (waiting) waiting.onReply(text);
    else onSay(alone);
    setNeeded(null);
  };
  const done = async () => {
    if (!needed) return;
    await api.signedIn(conversation, needed.site).catch(() => null);
    answer(SIGNED_IN, `I signed in to ${siteName(needed.site)}. Carry on.`);
  };
  const stop = () => { if (needed) answer(STOP_JOB, `Not now: do not sign in to ${siteName(needed.site)}. Do what you can without it.`); };
  return (
    <>
      {needed && !working && (
        <div className="approval site-card signin-card" role="group" aria-label={`Sign in to ${siteName(needed.site)}`}>
          <p className="site-card-title">Sign in, and Mobius goes on</p>
          <p className="site-card-text">{siteName(needed.site)} asks for it. Mobius has let go of the page: it doesn’t read or picture what you type there, and starts again once you are in.</p>
          <div className="approval-actions">
            <button type="button" className="btn approval-quiet" onClick={stop}>{STOP_JOB}</button>
            <button type="button" className="btn approval-quiet" onClick={() => onShowPage(needed.tab)}>Show the page</button>
            <button type="button" className="btn primary approval-go" onClick={() => void done()}>I’m in</button>
          </div>
        </div>
      )}
      {sites.map((site) => (
        <p key={site} className="signin-line" role="status">
          <span title="It ends when the task ends">Signed in to {siteName(site)} for this task</span>
          <button type="button" className="review-btn" onClick={() => void api.signOut(conversation, site)}>Sign out now</button>
        </p>
      ))}
    </>
  );
}
