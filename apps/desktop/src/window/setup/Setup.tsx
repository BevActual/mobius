import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import type { AccountInfo, AgentConfigureRequest, AgentResult, AgentSettings, ImportSource, ThemeChoice } from '@mobius/shared';
import { MODES, modeOf } from '../../mobius/approval-modes';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { APP_ICONS } from '../../common/basics/Rail';
import { FirstRunModels } from '../../settings/ProviderKeys';
import { useFreeModel } from '../../settings/LocalModels';
import { ThemePicture, broughtOverLine } from '../../settings/sections';
import { SETUP_STEPS, freeModelLine, planName } from './setup-steps';
import { useAppearance } from '../../common/basics/useAppearance';
import { usePreferences } from '../../common/basics/usePreferences';
import { Button, WindowButtons } from '../../ui';
import './setup.css';

/** One row of a choice: a whole card to press, the chosen one ringed in ink. */
function Card({ name, line, badge, checked, onPick }: { name: string; line: string; badge?: string | undefined; checked: boolean; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={checked} className="setup-card" onClick={onPick}>
      <span className="setup-card-name">{name}{badge && <span className="setup-badge">{badge}</span>}</span>
      <span className="setup-card-line">{line}</span>
    </button>
  );
}

function Thing({ app, name, line, children }: { app: 'mail' | 'browser' | 'files'; name: string; line: string; children: ReactNode }) {
  return (
    <li className="setup-thing">
      <svg viewBox="0 0 20 20" className="setup-thing-icon" aria-hidden="true">{APP_ICONS[app]}</svg>
      <span className="setup-thing-text"><strong>{name}</strong><span>{line}</span></span>
      {children}
    </li>
  );
}

const LOOKS: ReadonlyArray<{ id: Extract<ThemeChoice, 'light' | 'dark' | 'system'>; name: string }> = [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }, { id: 'system', name: 'Match my computer' }];

function Look() {
  const appearance = useAppearance();
  return (
    <div className="setup-looks" role="radiogroup" aria-label="Look">
      {LOOKS.map((look) => (
        <button key={look.id} type="button" role="radio" aria-checked={appearance.value.theme === look.id} className="setup-look" onClick={() => void appearance.set({ theme: look.id })}>
          {look.id === 'system'
            ? <span className="theme-pic theme-pic-split" aria-hidden="true"><ThemePicture id="light" /><ThemePicture id="dark" /></span>
            : <ThemePicture id={look.id} />}
          <span>{look.name}</span>
        </button>
      ))}
    </div>
  );
}

function Things({ onAccounts, connected }: { onAccounts: () => void; connected: number }) {
  const bookmarks = window.mobius.bookmarks;
  const [sources, setSources] = useState<ImportSource[]>([]);
  const [brought, setBrought] = useState<string | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void bookmarks?.importSources?.().then((found) => { if (live && Array.isArray(found)) setSources(found); }).catch(() => undefined);
    return () => { live = false; };
  }, [bookmarks]);
  const source = sources.find((s) => s.profiles.some((p) => p.bookmarks || p.history));
  const profile = source?.profiles.find((p) => p.bookmarks || p.history);
  const bring = async () => {
    if (!source || !profile || !bookmarks?.importFrom) return;
    setBusy(true);
    try {
      const got = await bookmarks.importFrom(source.id, profile.folder, { bookmarks: profile.bookmarks, history: profile.history });
      setBrought(got.ok ? broughtOverLine(got) : got.message);
    } catch { setBrought('That didn’t work. You can try again in Settings, Browser.'); }
    setBusy(false);
  };
  const addFolder = async () => {
    const got = await window.mobius.drives?.addPlace?.().catch(() => null);
    if (!got || 'cancelled' in got) return;
    setFolder('id' in got ? `${got.name} is in Files.` : got.message);
  };
  return (
    <ul className="setup-things" role="list" aria-label="Bring your things">
      <Thing app="mail" name="Mail and calendar" line={connected > 0 ? `${connected} ${connected === 1 ? 'account' : 'accounts'} connected` : 'Google, Microsoft, iCloud or another account'}>
        <Button onClick={onAccounts} aria-label="Connect mail and calendar">{connected > 0 ? 'Add another' : 'Connect'}</Button>
      </Thing>
      {source && profile && (
        <Thing app="browser" name="Bookmarks and history" line={brought ?? `From ${source.name}, on this computer`}>
          {brought === null && <Button onClick={() => void bring()} disabled={busy} aria-label="Bring in bookmarks and history">{busy ? 'Bringing in…' : 'Bring in'}</Button>}
        </Thing>
      )}
      {window.mobius.drives?.addPlace && (
        <Thing app="files" name="Files" line={folder ?? 'Desktop, Documents and Downloads are in Files. Add any other folder.'}>
          <Button onClick={() => void addFolder()} aria-label="Add a folder to Files">Add a folder</Button>
        </Thing>
      )}
    </ul>
  );
}

/** Which AI: a plan this computer is signed in to, a free one that runs here, or the full list of services. */
type AiPick = { plan: string } | 'free' | 'other' | null;

function useAi(settings: AgentSettings) {
  const [plans, setPlans] = useState<AccountInfo[]>([]);
  const [chosen, setPick] = useState<AiPick>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const free = useFreeModel();
  const [looked, setLooked] = useState(false);
  const picked = useRef(false);
  useEffect(() => {
    const api = window.mobius.providers;
    if (!api) return undefined;
    let live = true;
    // Only a plan whose own program says it is signed in, here and now.
    const look = async () => {
      const listed = await api.accounts();
      const all = Array.isArray(listed) ? listed : [];
      const ready = await Promise.all(all.map((a) => api.accountStatus(a.id).then((s) => s.signedIn === true, () => false)));
      if (!live) return;
      const found = all.filter((a, i) => ready[i] && a.models.length > 0);
      setPlans(found);
      setLooked(true);
      if (!picked.current && found[0]) setPick({ plan: found[0].id });
    };
    void look().catch(() => undefined);
    const off = api.onChanged(() => void look().catch(() => undefined));
    return () => { live = false; off(); };
  }, []);
  // Nothing found here to choose from: the list of services is open from the start.
  const only = looked && plans.length === 0 && !free.offered;
  const pick: AiPick = chosen ?? (only ? 'other' : null);
  const choose = (next: AiPick) => { picked.current = true; setProblem(null); setPick(next); };
  /** Puts the pick to use. True when setup can go on (a free model carries on downloading by itself). */
  const use = async (): Promise<boolean> => {
    if (pick === null || pick === 'other') return true;
    if (pick === 'free') { if (!free.busy && !free.done) void free.run(); return true; }
    const plan = plans.find((p) => p.id === pick.plan);
    if (!plan || (plan.active && settings.configured)) return true;
    setBusy(true);
    const got = await window.mobius.providers!.use(plan.id, plan.models[0]!.id).catch(() => ({ ok: false as const, error: 'That didn’t work. Try again, or pick another.' }));
    setBusy(false);
    if (!got.ok) { setProblem(got.error); return false; }
    return true;
  };
  return { plans, pick, only, choose, use, problem, busy, free };
}

function Ai({ ai, settings, onSave }: { ai: ReturnType<typeof useAi>; settings: AgentSettings; onSave: (request: AgentConfigureRequest) => Promise<AgentResult> }) {
  const { plans, pick, only, choose, free, problem } = ai;
  return (
    <>
      {!only && <div className="setup-cards" role="radiogroup" aria-label="Which AI">
        {plans.map((p) => <Card key={p.id} name={planName(p.name)} badge="Found on this computer" line="Signed in. Nothing else to set up." checked={typeof pick === 'object' && pick?.plan === p.id} onPick={() => choose({ plan: p.id })} />)}
        {free.offered && <Card name="Free and private" line={freeModelLine(free.found)} checked={pick === 'free'} onPick={() => choose('free')} />}
        <Card name={plans.length > 0 ? 'Another AI service' : 'A plan or service you use'} line="Sign in to ChatGPT, Claude or Copilot, or use a key from any service." checked={pick === 'other'} onPick={() => choose('other')} />
      </div>}
      {pick === 'other' && <div className="setup-services"><FirstRunModels settings={settings} onSave={onSave} /></div>}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </>
  );
}

function Work() {
  const preferences = usePreferences();
  const chosen = modeOf(preferences.value.approvalMode).id;
  return (
    <div className="setup-cards" role="radiogroup" aria-label="How should Mobius work with you?">
      {MODES.map((m) => <Card key={m.id} name={m.name} line={`${m.hint}.`} badge={m.id === 'propose' ? 'Recommended' : undefined} checked={chosen === m.id} onPick={() => void preferences.set({ approvalMode: m.id })} />)}
    </div>
  );
}

const KNOW: ReadonlyArray<{ key: string; name: string; line: string }> = [
  { key: 'Ctrl+K', name: 'Find anything', line: 'Open an app, a file or a setting from one box.' },
  { key: 'Mobius', name: 'Say what you want', line: 'Type or talk. Mobius works in the app you’re in.' },
  { key: 'Left side', name: 'Everything you have open', line: 'Pages, documents and apps in one list.' },
];

const LINES: Record<(typeof SETUP_STEPS)[number]['id'], string> = {
  welcome: 'Your apps in one place, and one assistant that works across all of them.',
  look: 'Mobius changes as you choose.',
  things: 'Connect what you use now. Nothing is sent or changed.',
  ai: 'Use one you already pay for, or a free one that stays on this computer. Your apps work without one, too.',
  work: 'Whichever you pick, Mobius tells you before it pays, sends or deletes. You can change this any time.',
  ready: 'Three things worth knowing.',
};

/**
 * Setup, over the whole window. `away` puts it aside while the person connects an account in Settings, with a way back
 * at the bottom of the window; where they were is kept.
 */
export function Setup({ settings, onSave, onAccounts, away, onReturn, onDone, connected, again }: {
  settings: AgentSettings;
  onSave: (request: AgentConfigureRequest) => Promise<AgentResult>;
  onAccounts: () => void;
  away: boolean;
  onReturn: () => void;
  onDone: () => void;
  /** Mail and calendar accounts connected now. */
  connected: number;
  /** Opened again by someone who has used Mobius: it can be closed. */
  again: boolean;
}) {
  const [at, setAt] = useState(0);
  const step = SETUP_STEPS[at]!;
  const ai = useAi(settings);
  const heading = useRef<HTMLHeadingElement>(null);
  // Each screen is read from its heading, and the keys start there.
  useEffect(() => { if (!away) heading.current?.focus(); }, [at, away]);
  const mac = window.mobius.platform === 'darwin';
  const back = () => setAt((n) => Math.max(0, n - 1));
  const next = useCallback(() => setAt((n) => Math.min(SETUP_STEPS.length - 1, n + 1)), []);
  const go = async () => { if (step.id !== 'ai' || await ai.use()) next(); };
  const canPass = step.id === 'things' || step.id === 'ai';
  const waiting = step.id === 'ai' && (ai.pick === null || ai.pick === 'other') && !settings.configured;
  const free = ai.free;
  return (
    <>
      {away && (
        <div className="setup-return" role="region" aria-label="Setup">
          <Button kind="primary" onClick={onReturn}>Back to setup</Button>
        </div>
      )}
      <BaseDialog.Root open={!away} onOpenChange={(open) => { if (!open && again) onDone(); }} disablePointerDismissal>
        <BaseDialog.Portal>
          <BaseDialog.Popup className="setup" data-step={step.id} initialFocus={heading}>
            <div className="setup-bar" data-tauri-drag-region>
              {again && <Button kind="quiet" onClick={onDone}>Close setup</Button>}
              <span className="setup-bar-gap" data-tauri-drag-region />
              <WindowButtons />
            </div>
            <div className="setup-page">
              <div className="setup-body" key={step.id}>
                {step.id === 'welcome' && <MobiusMark size={72} className="setup-mark" />}
                <BaseDialog.Title ref={heading} tabIndex={-1} className="setup-title">{step.title}</BaseDialog.Title>
                <BaseDialog.Description className="setup-line">{step.id === 'ai' && !ai.free.offered ? (ai.only ? 'Sign in to a plan you have, or use a key from any service.' : 'Use one you already pay for, or connect another service.') : LINES[step.id]}</BaseDialog.Description>
                {step.id === 'welcome' && (
                  <>
                    <Button kind="primary" className="setup-start" onClick={next}>Get started</Button>
                    <p className="setup-small">Takes about two minutes. You can change everything later.</p>
                    {!again && <button type="button" className="btn link" onClick={onDone}>Set up later</button>}
                  </>
                )}
                {step.id === 'look' && <Look />}
                {step.id === 'things' && <Things onAccounts={onAccounts} connected={connected} />}
                {step.id === 'ai' && <Ai ai={ai} settings={settings} onSave={onSave} />}
                {step.id === 'work' && <Work />}
                {step.id === 'ready' && (
                  <>
                    <ul className="setup-know" role="list">
                      {KNOW.map((k) => <li key={k.name}><kbd>{mac ? k.key.replace('Ctrl+', '⌘') : k.key}</kbd><strong>{k.name}</strong><span>{k.line}</span></li>)}
                    </ul>
                    {!settings.configured && !free.busy && <p className="setup-small">No AI is chosen yet. <button type="button" className="btn link" onClick={() => setAt(SETUP_STEPS.findIndex((x) => x.id === 'ai'))}>Choose one now</button></p>}
                  </>
                )}
                {(step.id === 'work' || step.id === 'ready') && (free.busy || free.problem) && (
                  <p className="setup-small" role="status">{free.problem ?? `${free.said} You can start using Mobius meanwhile.`}</p>
                )}
              </div>
            </div>
            {step.id !== 'welcome' && (
              <div className="setup-foot">
                <Button kind="quiet" onClick={back}>Back</Button>
                <span className="setup-dots" role="img" aria-label={`Step ${at + 1} of ${SETUP_STEPS.length}`}>{SETUP_STEPS.map((s, i) => <i key={s.id} data-on={i === at || undefined} />)}</span>
                <span className="setup-go">
                  {canPass && <Button kind="quiet" onClick={next}>Not now</Button>}
                  {step.id === 'ready'
                    ? <Button kind="primary" onClick={onDone}>Start using Mobius</Button>
                    : <Button kind="primary" disabled={waiting || ai.busy} onClick={() => void go()}>Continue</Button>}
                </span>
              </div>
            )}
          </BaseDialog.Popup>
        </BaseDialog.Portal>
      </BaseDialog.Root>
    </>
  );
}
