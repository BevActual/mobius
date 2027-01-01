import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MobiusMark } from '../common/basics/MobiusMark';
import { Segmented, Select, useKeyboardClaim } from '../ui';
import { Websites } from './Websites';
import { BackupEverything } from './BackupEverything';
import { LockAway } from './LockAway';
import { TakesSpace } from './TakesSpace';
import { ChatModelPopUp, FallbackPopUp, HearingRow, ImagesRow, VideoModelRow, QuickPopUp } from './ModelDefaults';
import { Instructions } from './Instructions';
import { ModelsHere } from './ModelsHere';
import { speaksWith } from './Voice';
import { SoftwareUpdate } from './SoftwareUpdate';
import { keptLine, siteName } from '../apps/browser/site-permissions';
import { type SavedServer, type SitePermissionKept, CHAT_TEXT_RANGE, SIDEBAR_WIDTH, SIDEBAR_APPS, type SidebarApp, DEFAULT_KEYBINDINGS, SHORTCUT_ACTIONS, SHORTCUT_INFO, ZOOM_RANGE, comboOfPress, comboProblem, conflictFor, FIXED_KEYS, fixedKeyFor, settleBindings, describeCombo, formatCombo, type AboutInfo, type ActivityEntry, type AgentConfigureRequest, type AgentGrant, type AgentResult, type AgentSettings, type AppearanceSettings, type BookmarkEntry, type ImportResult, type ImportSource, type ChatFont, type ConversationInfo, type EffortChoice, type Density, type CoreStatus, type HistoryView, type KeyBindings, type PreferencesSettings, type ShareStatus, type ShortcutAction, type SidebarMode, type TextDirection, type ThemeChoice, type ToolSteps, type AccessLevel, type AppAccess, LANGUAGES, isLanguage } from '@mobius/shared';
import { APP_ICONS } from '../common/basics/Rail';
import { t } from '../common/basics/i18n';
import { appName, isAvailable, type AppId } from '../apps';
import { FIRST_ROWS, MORE_ROWS, MoreRows } from '../common/library/MoreRows';
import { relativeTime } from '../common/time/relative-time';
import { openWebLink } from '../common/between/web-link';
import { bringSearch, openBroughtTabs } from '../apps/browser/browser-import';
import { BAR, OTHER, allFolders, barShown, cleanFolder, folderLabel, folderName, loadBarChoice, saveBarChoice } from '../apps/browser/bookmark-folders';
import { readFallbacks, writeFallbacks } from '../launcher/launcher-fallbacks';
import { readQuicklinks, writeQuicklinks } from '../launcher/launcher-commands';
import { dateTimeLabel } from '../common/time/dates';
import { describeActivity } from './activity';
import { privacyReport, whereItRuns } from './privacy';
import { ProfilesPane } from './Profiles';
import { applyOptions, backupName, makeBackup, readBackup, resetOptions, resetPreferences } from './backup';
import { Empty, Placeholder, Row } from './primitives';
import { settingPath, type SectionId } from './manifest';
import { APPLY_EVENT, PERMISSIONS, loadApply, loadBestFit, saveBestFit, permissionOf, saveApply, type Permission, type PermissionInfo } from '../mobius/chat-mode';
import { Remembered } from './Remembered';
import type { Item } from '../mobius/conversation';
import type { BrowserSettings, ClockChoice, StayAwake, WeekStartChoice } from '@mobius/shared';
import { BROWSER_ZOOMS, noticeOf, type NoticeApp, type NoticeHow } from '@mobius/shared';
import { AppIcon } from './AppsPage';

export interface SectionProps {
  subpage: string;
  highlight: string | null;
  /** Accounts: the account whose own page is open, if one is. */
  detail?: string | null;
  /** Opens an item's own page (an account), or goes back from it with null. */
  onOpen?: (detail: string | null) => void;
  settings: AgentSettings | null;
  onSaveSettings: (request: AgentConfigureRequest) => Promise<AgentResult>;
  appearance: AppearanceSettings;
  preferences: PreferencesSettings;
  onPreferences: (change: Partial<PreferencesSettings>) => Promise<void>;
  onAppearance: (change: Partial<AppearanceSettings>) => Promise<void>;
  conversations: ConversationInfo[];
  activeConversation: string;
  onOpenConversation: (id: string) => void;
  onDeleteConversation: (id: string) => Promise<string | null>;
  onRefreshConversations: () => Promise<void>;
  coreStatus: CoreStatus;
  /** Open an app (Extensions) and leave Settings. */
  onOpenApp?: (id: 'skills' | 'files') => void;
  /** What the open chat has asked and waits on: a fact Mobius would like to remember is answered here too. */
  asking?: readonly Item[] | undefined;
  onAnswer?: ((requestId: number, approve: boolean) => void) | undefined;
  /** Go to another section of Settings (and one of its pages, and one of its settings). */
  onGo?: (section: SectionId, subpage?: string, row?: string) => void;
}

const rowPath = (section: SectionId, subpage: string, row: string) => settingPath(section, subpage, row);

function useLoaded<T>(load: () => Promise<T>, empty: T): { value: T; reload: () => Promise<void>; loaded: boolean } {
  const [value, setValue] = useState<T>(empty);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    setValue(await load());
    setLoaded(true);
  }, [load]);
  useEffect(() => {
    let live = true;
    void load().then((next) => {
      if (live) {
        setValue(next);
        setLoaded(true);
      }
    });
    return () => {
      live = false;
    };
  }, [load]);
  return { value, reload, loaded };
}

// ---- Appearance ----------------------------------------------------------------------------------------------

const THEMES: Array<{ id: ThemeChoice; label: string }> = [{ id: 'system', label: 'System' }, { id: 'light', label: 'Light' }, { id: 'mid', label: 'Mid gray' }, { id: 'dark', label: 'Dark' }, { id: 'cool', label: 'Cool dark' }];

function Slider({ label, value, range, step, onCommit, format }: { label: string; value: number; range: { min: number; max: number }; step: number; onCommit: (value: number) => void; format: (value: number) => string }) {
  const [local, setLocal] = useState(value);
  useEffect(() => setLocal(value), [value]);
  // What has been chosen but not yet sent, so closing the page right after a change does not lose it.
  const pending = useRef<{ local: number; value: number; commit: (value: number) => void }>({ local, value, commit: onCommit });
  pending.current = { local, value, commit: onCommit };
  useEffect(() => () => {
    const { local: chosen, value: saved, commit } = pending.current;
    if (chosen !== saved) commit(chosen);
  }, []);
  // Dragging should feel immediate, but each step does not need to reach the main process.
  useEffect(() => {
    if (local === value) return;
    const timer = setTimeout(() => onCommit(local), 150);
    return () => clearTimeout(timer);
  }, [local, value, onCommit]);
  return (
    <div className="slider">
      <input type="range" aria-label={label} min={range.min} max={range.max} step={step} value={local} onChange={(event) => setLocal(Number(event.target.value))} />
      <output>{format(local)}</output>
      <button type="button" className="btn" disabled={local === 1} onClick={() => setLocal(1)}>Reset</button>
    </div>
  );
}

/** Each theme's own frame, panel and ink, for its picture; System shows Light and Dark side by side. */
const THEME_PICTURE: Record<Exclude<ThemeChoice, 'system'>, { frame: string; paper: string; ink: string }> = {
  light: { frame: '#f5f5f5', paper: '#ffffff', ink: '#1b1b1a' },
  mid: { frame: '#c9c9c5', paper: '#e3e3e0', ink: '#121211' },
  dark: { frame: '#09090a', paper: '#121214', ink: '#ededef' },
  cool: { frame: '#171b21', paper: '#1e232b', ink: '#e6eaf0' },
};

export function ThemePicture({ id }: { id: Exclude<ThemeChoice, 'system'> }) {
  const t = THEME_PICTURE[id];
  return (
    <span className="theme-pic" style={{ background: t.frame }} aria-hidden="true">
      <span className="theme-pic-side" style={{ background: t.paper }}><i style={{ background: t.ink }} /><i style={{ background: t.ink }} /></span>
      <span className="theme-pic-page" style={{ background: t.paper }}><i style={{ background: t.ink }} /><i style={{ background: t.ink }} /><i style={{ background: t.ink }} /></span>
    </span>
  );
}

/** Theme as a row of pictures, the chosen one ringed in ink (System Settings' Appearance); still a radio group. */
function ThemeTiles({ value, onChange }: { value: ThemeChoice; onChange: (value: ThemeChoice) => void }) {
  return (
    <div className="theme-tiles" role="radiogroup" aria-label="Theme">
      {THEMES.map((theme) => (
        <label key={theme.id} className="theme-tile" data-checked={value === theme.id}>
          <input type="radio" name="theme" value={theme.id} checked={value === theme.id} onChange={() => onChange(theme.id)} />
          {theme.id === 'system'
            ? <span className="theme-pic theme-pic-split" aria-hidden="true"><ThemePicture id="light" /><ThemePicture id="dark" /></span>
            : <ThemePicture id={theme.id} />}
          <span className="theme-tile-name">{theme.label}</span>
        </label>
      ))}
    </div>
  );
}

export function Choice<T extends string>({ label, name, value, options, onChange }: { label: string; name: string; value: T; options: ReadonlyArray<{ id: T; label: string }>; onChange: (value: T) => void }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label key={option.id} className="segment" data-checked={value === option.id}>
          <input type="radio" name={name} value={option.id} checked={value === option.id} onChange={() => onChange(option.id)} />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}

export function Toggle({ label, checked, onChange, disabled = false }: { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <label className="switch-line">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

const FONTS: Array<{ id: ChatFont; label: string }> = [{ id: 'system', label: 'System' }, { id: 'serif', label: 'Serif' }, { id: 'mono', label: 'Monospace' }];
const DIRECTIONS: Array<{ id: TextDirection; label: string }> = [{ id: 'auto', label: 'Automatic' }, { id: 'ltr', label: 'Left to right' }, { id: 'rtl', label: 'Right to left' }];
const DENSITIES: Array<{ id: Density; label: string }> = [{ id: 'comfortable', label: 'Comfortable' }, { id: 'compact', label: 'Compact' }];
const PERMISSION_CHOICES = PERMISSIONS.map((p) => ({ id: p.id, label: p.name }));
/** The longer account of each permission, for What Mobius can do (Instrument, "Control 2: Permission"). */
const PERMISSION_HELP: Record<Permission, string> = {
  each: 'Mobius only reads without asking. It asks before every change, and you can choose to always allow a tool. Running commands, deleting files, reading secrets and what a website sends, pays or agrees to are asked about every time; filling in a website, once for the site and the task.',
  review: 'Mobius changes things in the app you are in without asking. What it changed shows dashed until you Keep it, Discard it or ask it to Try another way. Anything in another app, browsing, mail, running commands and deleting files still ask.',
  apply: 'Mobius changes things in the app you are in without asking, and its changes are kept at once. Undo and Rewind still take them back. Anything in another app, browsing, mail, running commands and deleting files still ask.',
  auto: 'Mobius does the work in any app you switched on, and your model checks each step first, approving what is clearly safe for that one time. A risky or unclear step stops as Needs you. Paying, sending, deleting for good and running commands still ask.',
};

/** Go ahead is kept on this computer beside the approval mode; read it again when the composer changes it. */
function useApply(): [boolean, (on: boolean) => void] {
  const [apply, setApply] = useState(loadApply);
  useEffect(() => {
    const read = () => setApply(loadApply());
    window.addEventListener(APPLY_EVENT, read);
    return () => window.removeEventListener(APPLY_EVENT, read);
  }, []);
  return [apply, (on) => { setApply(on); saveApply(on); }];
}
const SIDEBAR_MODES: Array<{ id: SidebarMode; label: string }> = [{ id: 'attached', label: 'Docked' }, { id: 'floating', label: 'Floating' }];
const EFFORT_OPTIONS: Array<{ id: EffortChoice; label: string }> = [{ id: '', label: 'Default' }, { id: 'none', label: 'Off' }, { id: 'low', label: 'Low' }, { id: 'medium', label: 'Medium' }, { id: 'high', label: 'High' }];
const TOOL_STEPS: Array<{ id: ToolSteps; label: string }> = [{ id: 'show', label: 'Show all' }, { id: 'hide-finished', label: 'Hide finished' }];

export function AppearanceSection({ subpage, highlight, appearance, onAppearance, preferences, onPreferences }: SectionProps) {
  const path = (row: string) => rowPath('appearance', subpage, row);
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  const set = (change: Partial<AppearanceSettings>) => void onAppearance(change);
  if (subpage === 'general') {
    return (
      <Row path={path('resume-last')} title="Reopen the last thread" description="When Mobius starts, open the thread you were in instead of a blank one." highlight={highlight === 'resume-last'}>
        <Toggle label="Reopen the last thread" checked={appearance.resumeLast} onChange={(resumeLast) => set({ resumeLast })} />
      </Row>
    );
  }
  if (subpage === 'typography') {
    return (
      <>
        <Row path={path('ui-zoom')} title="Interface zoom" description="Make everything in the window larger or smaller." highlight={highlight === 'ui-zoom'}>
          <Slider label="Interface zoom" value={appearance.zoom} range={ZOOM_RANGE} step={0.05} format={percent} onCommit={(zoom) => set({ zoom })} />
        </Row>
        <Row path={path('chat-text')} title="Thread text size" description="The size of text in the Mobius panel." highlight={highlight === 'chat-text'}>
          <Slider label="Thread text size" value={appearance.chatTextScale} range={CHAT_TEXT_RANGE} step={0.05} format={percent} onCommit={(chatTextScale) => set({ chatTextScale })} />
        </Row>
        <Row path={path('chat-font')} title="Thread font" description="The typeface used for messages." highlight={highlight === 'chat-font'}>
          <Choice label="Thread font" name="chat-font" value={appearance.chatFont} options={FONTS} onChange={(chatFont) => set({ chatFont })} />
        </Row>
      </>
    );
  }
  if (subpage === 'layout') {
    return (
      <>
        <Row path={path('sidebar-apps')} title="Pinned apps" description="The apps at the top when you press Ctrl+K, in order. Ctrl+1 to Ctrl+9 open the first nine." highlight={highlight === 'sidebar-apps'}>
          <SidebarAppsEditor value={appearance.sidebarApps} onChange={(sidebarApps) => set({ sidebarApps })} />
        </Row>
        <Row path={path('right-sidebar')} title="Mobius panel" description="Docked keeps it beside the page. Floating shows it over the page when you move to the edge, and hides it again." highlight={highlight === 'right-sidebar'}>
          <Choice label="Mobius panel" name="right-sidebar" value={appearance.rightSidebar} options={SIDEBAR_MODES} onChange={(rightSidebar) => set({ rightSidebar })} />
        </Row>
        <Row path={path('sidebar-size')} title="Mobius panel size" description="Drag the edge of the Mobius panel to resize it, or focus the edge and use the arrow keys. Double-click puts the usual width back. An app's own panels keep their sizes in that app." highlight={highlight === 'sidebar-size'}>
          <p className="srow-text">Now: {appearance.rightWidth} px.</p>
          <button type="button" className="btn" disabled={appearance.rightWidth === SIDEBAR_WIDTH.right.default} onClick={() => set({ rightWidth: SIDEBAR_WIDTH.right.default })}>Reset size</button>
        </Row>
        <Row path={path('density')} title="List density" description="How tightly tabs and threads are packed." highlight={highlight === 'density'}>
          <Choice label="List density" name="density" value={appearance.density} options={DENSITIES} onChange={(density) => set({ density })} />
        </Row>
        <Row path={path('panel-gaps')} title="Panels on the frame" description="Each panel is rounded and sits apart from the others on the window's frame. Off puts them flush, with one line between." highlight={highlight === 'panel-gaps'} tucked={appearance.panelGaps}>
          <Toggle label="Panels on the frame" checked={appearance.panelGaps} onChange={(panelGaps) => set({ panelGaps })} />
        </Row>
        <Row path={path('key-hints')} title="Key hints" description="A small bar under lists with their most useful keys. It hides itself once you use them." highlight={highlight === 'key-hints'} tucked={appearance.keyHints}>
          <Toggle label="Key hints" checked={appearance.keyHints} onChange={(keyHints) => set({ keyHints })} />
        </Row>
      </>
    );
  }
  if (subpage === 'chat-display') {
    return (
      <>
        <Row path={path('text-direction')} title="Text direction" description="Left to right, right to left, or decided by each message." highlight={highlight === 'text-direction'} tucked={appearance.textDirection === 'auto'}>
          <Choice label="Text direction" name="text-direction" value={appearance.textDirection} options={DIRECTIONS} onChange={(textDirection) => set({ textDirection })} />
        </Row>
        <Row path={path('tool-steps')} title="Tool steps" description="Keep finished tool steps in the thread, or show only the ones that need you." highlight={highlight === 'tool-steps'}>
          <Choice label="Tool steps" name="tool-steps" value={appearance.toolSteps} options={TOOL_STEPS} onChange={(toolSteps) => set({ toolSteps })} />
        </Row>
      </>
    );
  }
  return (
    <Row path={path('theme')} title="Theme" description="Follow the system (light by day, dark by night), or always use Light, Mid gray, Dark or Cool dark." highlight={highlight === 'theme'}>
      <ThemeTiles value={appearance.theme} onChange={(theme) => set({ theme })} />
    </Row>
  );
}

// ---- Model ---------------------------------------------------------------------------------------------------

/** Best fit, as the message box's model menu has it: short questions go to the model for quick jobs. */
function BestFit({ path, highlight, ready }: { path: string; highlight: boolean; ready: boolean }) {
  const [on, setOn] = useState(loadBestFit);
  return (
    <Row path={path} title="Best fit for each question" description={ready ? 'Short questions go to the model for quick jobs, and everything else to the main one.' : 'Choose a model for quick jobs, and short questions can go to it.'} highlight={highlight}>
      <Toggle label="Best fit for each question" checked={on && ready} disabled={!ready} onChange={(next) => { setOn(next); saveBestFit(next); }} />
    </Row>
  );
}

/** "Only this computer": the engine keeps it and enforces it; this row only shows it and asks for it. */
function OnlyHere({ path, highlight, settings }: { path: string; highlight: boolean; settings: AgentSettings }) {
  const [problem, setProblem] = useState<string | null>(null);
  const on = settings.onlyHere === true;
  const turn = async (next: boolean) => {
    setProblem(null);
    const result = await window.mobius.agent.setOnlyHere?.(next);
    if (!result?.ok) setProblem(result?.error ?? 'That cannot be set here.');
  };
  // Said under the switch once it is on, where there is room to read it.
  const said = ['No AI model online is asked anything: not for answers, checks, suggestions, pictures or voice. Models on this computer answer, or Mobius says that none can. The web, mail and syncing still work.'];
  if (on && settings.model !== '' && settings.chatHere === false) said.push(`${settings.model} is online, so it isn’t asked. The model you run on this computer answers in its place; choose one in Models on this computer.`);
  if (on) said.push('A program on this computer that passes questions on to a service is one Mobius can’t see through.');
  return (
    <Row path={path} title="Only this computer" description={said.join(' ')} highlight={highlight}>
      <Toggle label="Only this computer" checked={on} onChange={(next) => void turn(next)} />
      {problem && <span className="field-error" role="alert">{problem}</span>}
    </Row>
  );
}

/** Settings › Models: a card for each job with the model that does it, how Mobius picks among them, then the ones kept on this computer. */
export function ModelSection({ subpage, highlight, settings, preferences, onPreferences, onGo }: SectionProps) {
  const [where, setWhere] = useState('');
  if (subpage === 'here') return <ModelsHere {...(onGo ? { onGo } : {})} />;
  if (!settings) return <Placeholder />;
  const at = (row: string) => ({ path: rowPath('model', subpage, row), highlight: highlight === row });
  if (subpage === 'main') return (
    <div className="job-cards">
      <Row {...at('chat-model')} job="talk" title="Talk and work" description={where}>
        <ChatModelPopUp localContext={preferences.localContext} onWhere={setWhere} />
      </Row>
      <Row {...at('quick-model')} job="quick" title="Quick jobs" description="Checks a step before it runs. One on this computer also answers quick questions, free.">
        <QuickPopUp quick={preferences.quickModel ?? ''} />
      </Row>
      <Row path={rowPath('model', subpage, 'voice')} job="voice" title="Voice" description={speaksWith(preferences).where}>
        <button type="button" className="ui-select" onClick={() => onGo?.('voice')}><span className="sr-only">Voice: </span><span className="ui-select-value">{speaksWith(preferences).name}</span></button>
      </Row>
      <ImagesRow {...at('images')} chosen={preferences.imageModel ?? ''} />
      <VideoModelRow {...at('video-model')} chosen={preferences.videoModel ?? ''} />
      <HearingRow {...at('hearing')} chosen={preferences.hearingModel ?? ''} />
    </div>
  );
  return (
    <>
      <OnlyHere {...at('only-here')} settings={settings} />
      <Row {...at('second-model')} title="If it is unavailable" description="Another model answers when the first is busy, down or cannot be reached. Mobius says when it does.">
        <FallbackPopUp baseUrl={settings.fallbackBaseUrl ?? ''} model={settings.fallbackModel ?? ''} />
      </Row>
      <BestFit {...at('best-fit')} ready={(preferences.quickModel ?? '') !== ''} />
      <Row {...at('effort')} title="Effort" description="How hard it is asked to think, if it can. Also in the message box. On Default, a model on this computer answers straight away.">
        {/* A pop-up, like the other rows of this card: five choices side by side were the odd one out. */}
        <Select label="Effort" hideLabel value={preferences.reasoningEffort} onChange={(reasoningEffort: EffortChoice) => void onPreferences({ reasoningEffort })} choices={EFFORT_OPTIONS.map((o) => ({ value: o.id, label: o.label }))} />
      </Row>
    </>
  );
}

// ---- Safety and Browser --------------------------------------------------------------------------------------

function GrantList({ label, grants, onRemove, empty }: { label: string; grants: AgentGrant[]; onRemove: (id: number) => Promise<void>; empty: string }) {
  if (grants.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="slist" aria-label={label}>
      {grants.map((grant) => {
        const what = `${grant.capability}${grant.resource ? ` on ${grant.resource}` : ''}`;
        return (
          <li key={grant.id} className="slist-item">
            <div className="slist-main">
              {grant.capability === 'antigravity.run' ? <span>Antigravity runs</span> : <span className="mono">{grant.capability}</span>}
              {grant.resource && <span className="slist-sub">{grant.resource}</span>}
            </div>
            <span className="badge" data-effect={grant.effect}>{grant.effect === 'allow' ? 'Always allowed' : 'Always blocked'}{grant.duration === 'session' ? ' this session' : ''}</span>
            <button type="button" className="btn" aria-label={`Remove ${what}`} onClick={() => void onRemove(grant.id)}>Remove</button>
          </li>
        );
      })}
    </ul>
  );
}

function useGrants() {
  const load = useCallback(() => window.mobius.agent.grants(), []);
  const { value, reload, loaded } = useLoaded<AgentGrant[]>(load, []);
  const remove = useCallback(async (id: number) => {
    await window.mobius.agent.revokeGrant(id);
    await reload();
  }, [reload]);
  return { grants: value, remove, loaded };
}

function ActivityList() {
  const load = useCallback(() => window.mobius.agent.activity(100), []);
  const { value, reload, loaded } = useLoaded<ActivityEntry[]>(load, []);
  if (loaded && value.length === 0) return <Empty>Nothing has happened yet.</Empty>;
  return (
    <>
      <div className="srow-tools"><button type="button" className="btn" onClick={() => void reload()}>Refresh</button></div>
      <ul className="slist" aria-label="Activity log">
        {value.map((entry) => {
          const line = describeActivity(entry);
          return (
            <li key={entry.seq} className="slist-item" data-tone={line.tone}>
              <div className="slist-main">
                <span>{line.text}</span>
                {line.who && <span className="slist-sub">{line.who}</span>}
              </div>
              <time className="slist-time" dateTime={new Date(entry.tsMs).toISOString()} title={dateTimeLabel(entry.tsMs, { year: true })}>{relativeTime(entry.tsMs, Date.now())}</time>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Settings › Privacy: the last seven days, read from the activity log. Nothing here leaves this computer. */
function PrivacyReport({ baseUrl, onlyHere }: { baseUrl: string; onlyHere: boolean }) {
  const load = useCallback(() => window.mobius.agent.activity(200), []);
  const { value, loaded } = useLoaded<ActivityEntry[]>(load, []);
  const rows = privacyReport(value, Date.now() - 7 * 24 * 60 * 60 * 1000);
  const times = (n: number) => (n === 0 ? '—' : n === 1 ? 'once' : `${n} times`);
  return (
    <>
      <p className="srow-text">Requests are answered by: <strong>{onlyHere ? 'On this computer' : whereItRuns(baseUrl)}</strong>.</p>
      {loaded && rows.length === 0 ? (
        <p className="srow-text">Mobius has not read or changed anything in the last seven days.</p>
      ) : (
        <table className="stable privacy-table" aria-label="Privacy report">
          <thead><tr><th scope="col">App</th><th scope="col">Read</th><th scope="col">Changed</th><th scope="col">Blocked</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.area}><th scope="row">{r.area}</th><td>{times(r.read)}</td><td>{times(r.changed)}</td><td>{times(r.blocked)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="srow-text">From the activity log on this computer. Change what Mobius may do in each app under Approvals.</p>
    </>
  );
}

const ACCESS_OPTIONS: ReadonlyArray<{ id: AccessLevel; label: string }> = [
  { id: 'follow', label: 'Follow your permission' },
  { id: 'always', label: 'Always ask' },
  { id: 'off', label: 'Off' },
];
/** Each app's words: what off means there, and what Mobius asks about there (said "every time" for Always ask). */
const ACCESS_APPS: ReadonlyArray<{ id: keyof AppAccess; label: string; help: { off: string; ask: string; read: string; act: string } }> = [
  { id: 'browser', label: 'Browser', help: { off: 'Mobius cannot see your tabs, read pages, search the web or open new ones.', ask: 'Mobius asks before it reads a page, searches the web or opens a page.', read: 'Mobius reads your tabs and pages and searches the web without asking, and asks before opening one.', act: 'Mobius reads pages, searches the web and opens new ones without asking. Clicking and typing still ask.' } },
  { id: 'notes', label: 'Notes', help: { off: 'Mobius cannot open or change your notes.', ask: 'Mobius asks before it opens or changes a note.', read: 'Mobius opens your notes without asking, and asks before changing one.', act: 'Mobius opens and changes your notes without asking. You can still review and undo each change.' } },
  { id: 'docs', label: 'Docs', help: { off: 'Mobius cannot open or change your documents.', ask: 'Mobius asks before it opens or changes a document.', read: 'Mobius opens your documents without asking, and asks before changing one.', act: 'Mobius opens and changes your documents without asking. You can still keep or discard each change.' } },
  { id: 'sheets', label: 'Sheets', help: { off: 'Mobius cannot open or change your workbooks.', ask: 'Mobius asks before it reads a workbook or changes one.', read: 'Mobius reads your workbooks without asking, and asks before changing a cell.', act: 'Mobius reads and changes your workbooks without asking. You can still keep or discard each change.' } },
  { id: 'mail', label: 'Mail', help: { off: 'Mobius cannot read your mail or draft replies.', ask: 'Mobius asks before it reads your mail. It may suggest drafts; only you send.', read: 'Mobius reads your mail without asking. It may suggest drafts; only you send.', act: 'Mobius reads your mail without asking. It may suggest drafts; only you send.' } },
  { id: 'messages', label: 'Messages', help: { off: 'Mobius cannot read your chats.', ask: 'Mobius asks before it reads a channel or chat. Only you send.', read: 'Mobius reads your chats without asking. Only you send.', act: 'Mobius reads your chats without asking. Only you send.' } },
  { id: 'slides', label: 'Slides', help: { off: 'Mobius cannot open or change your decks.', ask: 'Mobius asks before it opens or changes a deck.', read: 'Mobius opens your decks without asking, and asks before changing one.', act: 'Mobius opens and changes your decks without asking. You can still keep or discard what it changed.' } },
  { id: 'tasks', label: 'Tasks', help: { off: 'Mobius cannot see or change your task lists.', ask: 'Mobius asks before it reads or changes your tasks.', read: 'Mobius reads your task lists without asking, and asks before changing them.', act: 'Mobius reads and changes your task lists without asking.' } },
  { id: 'calendar', label: 'Calendar', help: { off: 'Mobius cannot see or change your calendars.', ask: 'Mobius asks before it reads your calendar or adds to it.', read: 'Mobius reads your calendars without asking, and asks before adding or changing an event.', act: 'Mobius reads your calendars and adds or changes events without asking. It never invites anyone.' } },
  { id: 'research', label: 'Research', help: { off: 'Mobius cannot open or change your research reports.', ask: 'Mobius asks before it opens or writes a report. Searching the web is set under Browser.', read: 'Mobius opens your reports without asking, and asks before writing one.', act: 'Mobius opens and writes your reports without asking. Searching the web is set under Browser.' } },
  { id: 'reader', label: 'Reader', help: { off: 'Mobius cannot open or change what you keep in Reader.', ask: 'Mobius asks before it opens or changes an article.', read: 'Mobius opens your articles without asking, and asks before changing one.', act: 'Mobius opens and changes your articles without asking. You can still keep or discard what it changed.' } },
  { id: 'database', label: 'Database', help: { off: 'Mobius cannot see or change your databases.', ask: 'Mobius asks before it reads a database, and before each change.', read: 'Mobius reads your databases without asking (it cannot change them that way), and asks before each change.', act: 'Mobius reads and changes your databases without asking. You can still keep or discard what it changed.' } },
  { id: 'design', label: 'Design', help: { off: 'Mobius cannot open or change your designs.', ask: 'Mobius asks before it opens or changes a design.', read: 'Mobius opens your designs without asking, and asks before changing one.', act: 'Mobius opens and changes your designs without asking. You can still keep or discard what it changed.' } },
  { id: 'board', label: 'Whiteboard', help: { off: 'Mobius cannot open or change your boards.', ask: 'Mobius asks before it opens or changes a board.', read: 'Mobius opens your boards without asking, and asks before changing one.', act: 'Mobius opens and changes your boards without asking. You can still keep or discard what it changed.' } },
  { id: 'skills', label: 'Skills', help: { off: 'Mobius cannot read or change your skills.', ask: 'Mobius asks before it reads or changes a skill.', read: 'Mobius reads your skills without asking, and asks before changing one.', act: 'Mobius reads and improves your skills without asking. Every version is kept, and you can keep or discard each change.' } },
  { id: 'video', label: 'Video', help: { off: 'Mobius cannot see or change your cuts.', ask: 'Mobius asks before it reads or changes a cut.', read: 'Mobius reads your cuts without asking, and asks before changing one.', act: 'Mobius changes your cuts without asking. Clips are never changed, and you can keep or discard each change.' } },
  { id: 'studio', label: 'Music', help: { off: 'Mobius cannot open or change your songs.', ask: 'Mobius asks before it opens or changes a song.', read: 'Mobius opens your songs without asking, and asks before changing one.', act: 'Mobius changes your songs without asking. It writes notes, never audio, and you can keep or discard each change.' } },
  { id: 'photo', label: 'Photo', help: { off: 'Mobius cannot see or change your photos’ edits.', ask: 'Mobius asks before it reads or changes a photo’s edits.', read: 'Mobius reads your photos’ edits without asking, and asks before changing them.', act: 'Mobius changes your photos’ edits without asking. The pictures themselves are never changed.' } },
  { id: 'canvas', label: 'Paint', help: { off: 'Mobius cannot see or add to your pictures in Paint.', ask: 'Mobius asks before it looks at a picture or adds layers to it.', read: 'Mobius looks at your pictures without asking, and asks before adding layers.', act: 'Mobius adds layers to your pictures without asking. Your own layers are never changed, and you can keep or discard each.' } },
  { id: 'code', label: 'Code', help: { off: 'Mobius cannot open, change or test your projects.', ask: 'Mobius asks before it opens or changes a file. It may run the test command you chose.', read: 'Mobius opens your project files without asking, and asks before changing one. It may run the test command you chose.', act: 'Mobius opens and changes your project files without asking. You can still keep or discard each change.' } },
  { id: 'publish', label: 'Page layout', help: { off: 'Mobius cannot open or change your publications.', ask: 'Mobius asks before it opens or changes a publication.', read: 'Mobius opens your publications without asking, and asks before changing one.', act: 'Mobius opens and changes your publications without asking. You can still keep or discard what it changed.' } },
  { id: 'motion', label: 'Motion', help: { off: 'Mobius cannot open or change your animations.', ask: 'Mobius asks before it opens or changes an animation.', read: 'Mobius opens your animations without asking, and asks before changing one.', act: 'Mobius opens and changes your animations without asking. You can still keep or discard what it changed.' } },
  { id: 'cad', label: 'CAD', help: { off: 'Mobius cannot open or change your parts.', ask: 'Mobius asks before it opens or changes a part.', read: 'Mobius opens your parts without asking, and asks before changing one.', act: 'Mobius opens and changes your parts without asking. You can still keep or discard what it changed.' } },
  { id: 'scene', label: '3D', help: { off: 'Mobius cannot open or change your scenes.', ask: 'Mobius asks before it opens or changes a scene.', read: 'Mobius opens your scenes without asking, and asks before changing one.', act: 'Mobius opens and changes your scenes without asking. You can still keep or discard what it changed.' } },
  { id: 'circuits', label: 'Circuits', help: { off: 'Mobius cannot open or change your circuits.', ask: 'Mobius asks before it opens or changes a circuit.', read: 'Mobius opens and runs your circuits without asking, and asks before changing one.', act: 'Mobius opens and changes your circuits without asking. You can still keep or discard what it changed.' } },
  { id: 'rooms', label: 'Rooms', help: { off: 'Mobius cannot open or change your home plans.', ask: 'Mobius asks before it opens or changes a plan.', read: 'Mobius opens your home plans without asking, and asks before changing one.', act: 'Mobius opens and changes your home plans without asking. You can still keep or discard what it changed.' } },
  { id: 'notebook', label: 'Notebook', help: { off: 'Mobius cannot open or change your notebooks.', ask: 'Mobius asks before it opens or changes a notebook.', read: 'Mobius opens your notebooks without asking, and asks before changing one.', act: 'Mobius opens and changes your notebooks without asking. You can still keep or discard what it changed.' } },
  { id: 'maps', label: 'Maps', help: { off: 'Mobius cannot open or change your maps.', ask: 'Mobius asks before it opens or changes a map.', read: 'Mobius opens your maps without asking, and asks before changing one.', act: 'Mobius opens and changes your maps without asking. You can still keep or discard what it changed.' } },
  { id: 'health', label: 'Health', help: { off: 'Mobius cannot open or change what you eat, train and track.', ask: 'Mobius asks before it opens or changes your health record.', read: 'Mobius opens your health record without asking, and asks before changing it.', act: 'Mobius opens and changes your health record without asking.' } },
  { id: 'money', label: 'Finance', help: { off: 'Mobius cannot open or change your budgets and accounts.', ask: 'Mobius asks before it opens or changes a budget.', read: 'Mobius opens your budgets and accounts without asking, and asks before changing one.', act: 'Mobius opens and changes your budgets and accounts without asking.' } },
  { id: 'forms', label: 'Forms', help: { off: 'Mobius cannot open or change your forms.', ask: 'Mobius asks before it opens or changes a form.', read: 'Mobius opens your forms without asking, and asks before changing one.', act: 'Mobius opens and changes your forms without asking. You can still keep or discard what it changed.' } },
  { id: 'cards', label: 'Cards', help: { off: 'Mobius cannot open or change your card decks.', ask: 'Mobius asks before it opens or changes a deck.', read: 'Mobius opens your card decks without asking, and asks before changing one.', act: 'Mobius opens and changes your card decks without asking. You can still keep or discard what it changed.' } },
  { id: 'type', label: 'Type', help: { off: 'Mobius cannot open or change your typefaces.', ask: 'Mobius asks before it opens or changes a typeface.', read: 'Mobius opens your typefaces without asking, and asks before changing one.', act: 'Mobius opens and changes your typefaces without asking. You can still keep or discard what it changed.' } },
  { id: 'pdf', label: 'PDF', help: { off: 'Mobius cannot open your PDFs.', ask: 'Mobius asks before it reads a PDF.', read: 'Mobius reads your PDFs without asking. It never changes them.', act: 'Mobius reads your PDFs without asking. It never changes them.' } },
  { id: 'contacts', label: 'Contacts', help: { off: 'Mobius cannot see or change your contacts.', ask: 'Mobius asks before it reads or changes your contacts.', read: 'Mobius reads your contacts without asking, and asks before changing one.', act: 'Mobius reads and changes your contacts without asking. It never shares them.' } },
  { id: 'recorder', label: 'Recorder', help: { off: 'Mobius cannot see or change your recordings.', ask: 'Mobius asks before it looks at a recording or changes one.', read: 'Mobius looks at your recordings without asking, and asks before changing one.', act: 'Mobius looks at and changes your recordings without asking. It never starts one: only you can.' } },
  { id: 'media', label: 'Media', help: { off: 'Mobius cannot open or change your library.', ask: 'Mobius asks before it opens or changes a library item.', read: 'Mobius opens your library without asking, and asks before changing one.', act: 'Mobius opens and changes your library without asking.' } },
];

/** What a level means for one app, in the mode chosen now. */
function accessHelp(help: { off: string; ask: string }, level: AccessLevel, current: PermissionInfo): string {
  if (level === 'off') return help.off;
  if (level === 'always') return help.ask.replace('Mobius asks before', 'Mobius asks you every time before');
  return `Follows your permission, ${current.name}: ${current.hint.charAt(0).toLowerCase()}${current.hint.slice(1)}.`;
}

/** What Mobius may do in one app, for the app's own page under All apps: the same choice as in Approvals. */
export function AppAccessChoice({ app, preferences, onPreferences }: { app: string; preferences: PreferencesSettings; onPreferences: (change: Partial<PreferencesSettings>) => Promise<void> }) {
  const [apply] = useApply();
  const entry = ACCESS_APPS.find((a) => a.id === app);
  if (!entry) return null;
  const level = preferences.appAccess[entry.id] ?? 'follow';
  return (
    <>
      <Choice label={`${entry.label}: what Mobius may do`} name={`app-access-${entry.id}`} value={level} options={ACCESS_OPTIONS}
        onChange={(next) => void onPreferences({ appAccess: { ...preferences.appAccess, [entry.id]: next } })} />
      <p className="srow-text access-help">{accessHelp(entry.help, level, permissionOf(preferences.approvalMode, apply))}</p>
    </>
  );
}
/** The apps whose access can be chosen. */
export const hasAppAccess = (app: string): boolean => ACCESS_APPS.some((a) => a.id === app);

export function SafetySection({ subpage, highlight, settings, preferences, onPreferences, asking, onAnswer }: SectionProps) {
  const { grants, remove } = useGrants();
  const [apply, setApply] = useApply();
  const permission = permissionOf(preferences.approvalMode, apply);
  // The page lists the apps that do not follow the permission; every app comes up when asked for.
  const [everyApp, setEveryApp] = useState(false);
  const [where, setWhere] = useState<'apps' | 'websites' | 'programs'>('apps');
  // A setting that was searched for, or linked to, opens the part it is in.
  useEffect(() => {
    if (subpage === 'differs' && highlight) setWhere(highlight.startsWith('website-') ? 'websites' : highlight === 'computer-use' ? 'programs' : 'apps');
  }, [subpage, highlight]);
  const levelOf = (id: keyof AppAccess): AccessLevel => preferences.appAccess[id] ?? 'follow';
  const different = ACCESS_APPS.filter((a) => levelOf(a.id) !== 'follow');
  const choosePermission = (id: Permission) => {
    const next = PERMISSIONS.find((p) => p.id === id) ?? PERMISSIONS[1]!;
    setApply(next.id === 'apply');
    void onPreferences({ approvalMode: next.approval });
  };
  const path = (row: string) => rowPath('safety', subpage, row);
  if (subpage === 'yours' || subpage === 'apps') return <Instructions apps={subpage === 'apps'} highlight={highlight} preferences={preferences} onPreferences={onPreferences} />;
  if (subpage === 'memory') {
    return (
      <Row path={path('remembered')} title="What Mobius remembers" description="Short facts Mobius keeps between threads, including what you told it when you discarded a change. It asks before remembering unless you chose otherwise. Keep, change or forget any of them here." highlight={highlight === 'remembered'}>
        <Remembered asking={asking} onAnswer={onAnswer} />
      </Row>
    );
  }
  if (subpage === 'activity') {
    return (
      <Row path={path('activity-log')} title="Activity log" description="A record of what was asked, allowed and run. It never contains what was typed or read." highlight={highlight === 'activity-log'}>
        <ActivityList />
      </Row>
    );
  }
  if (subpage === 'privacy') {
    const storage = settings?.hasKey ? (settings.keyStorage === 'keychain' ? 'Your API key is stored encrypted by your system.' : 'Your API key is kept only until you quit Mobius.') : 'No API key is saved.';
    return (
      <>
        <Row path={path('privacy-report')} title="Privacy report" description="What Mobius read and changed in the last seven days, by app, and where your requests are answered." highlight={highlight === 'privacy-report'}>
          <PrivacyReport baseUrl={settings?.baseUrl ?? ''} onlyHere={settings?.onlyHere === true} />
        </Row>
        <LockAway path={path('lock-away')} highlight={highlight === 'lock-away'} preferences={preferences} onPreferences={onPreferences} />
        <Row path={path('key-storage')} title="Key storage" description="Whether your API key is stored encrypted by the system or only kept until you quit." highlight={highlight === 'key-storage'}>
          <p className="srow-text">{storage}</p>
        </Row>
        <Row path={path('web-content')} title="Web content" description="Text from web pages is treated as untrusted and never as instructions." highlight={highlight === 'web-content'}>
          <p className="srow-text">When Mobius reads a page, the text is marked as untrusted. Nothing in a page can change what is allowed: every action still asks you first, unless you chose to always allow it.</p>
        </Row>
      </>
    );
  }
  if (subpage === 'differs') return (
    <>
      <div className="differs-where"><Segmented label="Where it differs" value={where} onChange={setWhere} choices={[{ value: 'apps', label: 'In apps' }, { value: 'websites', label: 'On websites' }, { value: 'programs', label: 'In other programs' }]} /></div>
      {where === 'websites' && <Websites highlight={highlight} preferences={preferences} onPreferences={onPreferences} />}
      {where === 'apps' && <Row path={path('app-access')} title="What Mobius may do in each app" description={different.length === 0 ? 'Every app follows your permission.' : 'Every app follows your permission, except these.'} highlight={highlight === 'app-access'}>
        <button type="button" className="btn" aria-expanded={everyApp} onClick={() => setEveryApp((v) => !v)}>{everyApp ? 'Show fewer' : 'Choose for an app'}</button>
        {(everyApp || different.length > 0) && (
          <div className="access-grid">
            {(everyApp ? ACCESS_APPS : different).map((app) => (
              <div key={app.id} className="access-row">
                <span className="access-app"><svg viewBox="0 0 20 20" aria-hidden="true" data-app={app.id}>{APP_ICONS[app.id]}</svg>{app.label}</span>
                <Choice label={`${app.label}: what Mobius may do`} name={`access-${app.id}`} value={levelOf(app.id)} options={ACCESS_OPTIONS}
                  onChange={(level) => void onPreferences({ appAccess: { ...preferences.appAccess, [app.id]: level } })} />
                {/* Only a choice that differs from the permission says what it means here; the rest read the same. */}
                {levelOf(app.id) !== 'follow' && <p className="srow-text access-help">{accessHelp(app.help, levelOf(app.id), permission)}</p>}
              </div>
            ))}
          </div>
        )}
        {everyApp && (
          <div className="access-all" role="group" aria-label="Every app at once">
            <span>Set every app to</span>
            {ACCESS_OPTIONS.map((o) => (
              <button key={o.id} type="button" className="btn" onClick={() => void onPreferences({ appAccess: Object.fromEntries(ACCESS_APPS.map((a) => [a.id, o.id])) as typeof preferences.appAccess })}>{o.label}</button>
            ))}
          </div>
        )}
        {(everyApp || different.length > 0) && <p className="srow-text">Nothing here loosens what is asked every time, such as deleting files, running commands or typing on a web page. Off holds even in Auto.</p>}
      </Row>}
      {where === 'programs' && <Row path={path('computer-use')} title="Other programs on this computer" description="Let Mobius read and use other programs' windows, not only its own apps. While this is on it clicks and types there without asking each time, whichever permission you chose, also Ask me first. Sending, paying, deleting and confirming there still ask every time, and password fields are never read or typed in. While it acts, a frame lights the screen; touch your mouse or keyboard to take over, or press Esc twice to stop it. The screen button beside the message box is the same switch." highlight={highlight === 'computer-use'}>
        <Toggle label="Let Mobius use this computer" checked={preferences.computerUse} onChange={(computerUse) => void onPreferences({ computerUse })} />
      </Row>}
    </>
  );
  if (subpage === 'kept') return (
    <>
      <Row path={path('always-allowed')} title="Always allowed" description="Actions you chose to always allow. Remove one to be asked again." highlight={highlight === 'always-allowed'}>
        <GrantList label="Always allowed" grants={grants} onRemove={remove} empty="Nothing is always allowed. You are asked the first time." />
      </Row>
      <Row path={path('each-time')} title="Asked every time" description="Some actions can only ever be allowed one use at a time." highlight={highlight === 'each-time'}>
        <p className="srow-text">Running commands, deleting files, reading secrets, and pressing anything on a website or in another program that sends, pays, deletes or agrees to something ask each time, and cannot be set to always allow. Filling in and clicking on a website asks once for the site and the task, and ends with it. Two things you turn on yourself make exceptions: Auto runs commands that only look, and Run everything answers some of these for you in one thread. Under Auto, sending or sharing that passes Mobius’s check counts down four seconds first, so you can stop it. A command Antigravity runs can be: choose Always allow on its question, and that exact command runs without asking from then on.</p>
      </Row>
    </>
  );
  return (
    <Row path={path('approval-mode')} title="Permission" description="How much Mobius does without asking. The same choice as Permission under the message box." highlight={highlight === 'approval-mode'}>
        <Choice label="Permission" name="approval-mode" value={permission.id} options={PERMISSION_CHOICES} onChange={choosePermission} />
        <p className="srow-text" data-testid="approval-mode-help">{PERMISSION_HELP[permission.id]}</p>
      </Row>
  );
}

/** Bookmarks and history from Chrome, Edge or Brave on this computer. Only the desktop app can read them. */
function BringOver({ highlight }: { highlight: string | null }) {
  const api = window.mobius.bookmarks;
  const [sources, setSources] = useState<ImportSource[] | null>(null);
  const [pick, setPick] = useState('');
  const [what, setWhat] = useState({ bookmarks: true, history: true, search: true, tabs: false });
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!api.importSources) return undefined;
    let live = true;
    void api.importSources().then((found) => {
      if (!live) return;
      setSources(found);
      const head = found[0];
      const first = head?.profiles[0];
      if (head && first) setPick(`${head.id}/${first.folder}`);
    }).catch(() => live && setSources([]));
    return () => { live = false; };
  }, [api]);
  if (!api.importSources || !api.importFrom) return null;
  const choices = (sources ?? []).flatMap((b) => b.profiles.map((p) => ({ value: `${b.id}/${p.folder}`, label: b.profiles.length > 1 ? `${b.name}: ${p.name}` : b.name })));
  const [browser = '', profile = ''] = pick.split('/');
  const chosen = sources?.find((b) => b.id === browser)?.profiles.find((p) => p.folder === profile);
  const bringOver = async () => {
    if (!api.importFrom || !chosen) return;
    setBusy(true);
    setSaid(null);
    try {
      const result = await api.importFrom(browser, profile, { bookmarks: what.bookmarks && chosen.bookmarks, history: what.history && chosen.history, search: what.search && !!chosen.search, tabs: what.tabs && !!chosen.tabs });
      if (!result.ok) { setSaid(result.message); return; }
      const more: string[] = [];
      if (result.search) {
        const links = readQuicklinks();
        const brought = bringSearch(result.search, readFallbacks(links), links);
        writeQuicklinks(brought.links);
        // The new site searches join the launcher's fallbacks list (off, as any new quicklink).
        writeFallbacks({ ...brought.settings, choices: readFallbacks(brought.links).choices });
        if (brought.engine) more.push(`Searches now use ${brought.engine}.`);
        if (brought.added) more.push(`${brought.added} site ${brought.added === 1 ? 'search is' : 'searches are'} in the launcher: type its name, then the words.`);
      }
      if (result.tabs) {
        const opened = await openBroughtTabs(result.tabs, window.mobius.browser);
        more.push(opened ? `Opened ${opened} ${opened === 1 ? 'tab' : 'tabs'}.` : 'No open tabs were found.');
      }
      setSaid([broughtOverLine(result), ...more].filter(Boolean).join(' '));
    } catch {
      setSaid('That didn\u2019t work. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row path={rowPath('browser', 'bookmarks', 'bring-over')} title="Bring over from another browser" description="Copy bookmarks, history, the search engine and open tabs from Chrome, Edge or Brave on this computer. Nothing changes in the other browser." highlight={highlight === 'bring-over'}>
      {sources === null ? null : choices.length === 0 ? <Empty>No Chrome, Edge or Brave profile was found on this computer.</Empty> : (
        <>
          <Select label="Browser" hideLabel value={pick} onChange={(next: string) => { setPick(next); setSaid(null); }} choices={choices} />
          {chosen?.bookmarks ? <Toggle label="Bookmarks" checked={what.bookmarks} onChange={(bookmarks) => setWhat((w) => ({ ...w, bookmarks }))} /> : null}
          {chosen?.history ? <Toggle label="History" checked={what.history} onChange={(history) => setWhat((w) => ({ ...w, history }))} /> : null}
          {chosen?.search ? <Toggle label="Search engine and site searches" checked={what.search} onChange={(search) => setWhat((w) => ({ ...w, search }))} /> : null}
          {chosen?.tabs ? <Toggle label="Open tabs" checked={what.tabs} onChange={(tabs) => setWhat((w) => ({ ...w, tabs }))} /> : null}
          <div className="slist-tools">
            <button type="button" className="btn" disabled={busy || !chosen || !((what.bookmarks && chosen.bookmarks) || (what.history && chosen.history) || (what.search && chosen.search) || (what.tabs && chosen.tabs))} onClick={() => void bringOver()}>{busy ? 'Bringing over\u2026' : 'Bring over'}</button>
          </div>
          {said ? <p className="srow-text" role="status">{said}</p> : null}
          <p className="srow-text">Folders become one list. For passwords, export them from the other browser (Settings, Passwords, Export) and choose Import in the Passwords app. You&rsquo;ll need to sign in to sites again.</p>
          {chosen?.extensions?.length ? (
            <>
              <p className="srow-text">Extensions to add again from the Chrome Web Store:</p>
              <ul className="slist" aria-label="Extensions in the other browser">
                {chosen.extensions.map((ext) => (
                  <li key={ext.id} className="slist-item">
                    <div className="slist-main">
                      <span>{ext.name}</span>
                      {ext.enabled ? null : <span className="slist-sub">Turned off there</span>}
                    </div>
                    <button type="button" className="btn" aria-label={`Open ${ext.name} in the Chrome Web Store`} onClick={() => openWebLink(webStorePage(ext.id), true)}>Open store page</button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      )}
    </Row>
  );
}

/** An extension's page in the Chrome Web Store, where Mobius can add it again. */
export function webStorePage(id: string): string {
  return `https://chromewebstore.google.com/detail/${encodeURIComponent(id)}`;
}

/** "Added 12 bookmarks and 340 pages of history." with any part that failed after it. */
export function broughtOverLine(result: Extract<ImportResult, { ok: true }>): string {
  const parts: string[] = [];
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (result.bookmarks !== undefined) parts.push(count(result.bookmarks, 'bookmark', 'bookmarks'));
  if (result.history !== undefined) parts.push(count(result.history, 'page of history', 'pages of history'));
  const added = parts.length ? `Added ${parts.join(' and ')}.` : '';
  const already = parts.length && (result.bookmarks ?? 0) + (result.history ?? 0) === 0 ? ' Everything was already here.' : '';
  const problems = result.problems?.length ? ` ${result.problems.join(' ')}` : '';
  return `${added}${already}${problems}`.trim();
}

/**
 * The bookmarks manager (Ctrl+Shift+O): every saved page by folder, as Chrome's. A page's folder can change here (or
 * a new folder be made for it), and it can be renamed or removed; a folder can be renamed or removed with what is in
 * it. The bookmarks bar shows the "Bookmarks bar" folder.
 */
function BookmarkSettings({ highlight }: { highlight: string | null }) {
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<BookmarkEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [shown, setShown] = useState<string>('*');
  const [made, setMade] = useState<string[]>([]);
  const [naming, setNaming] = useState<{ url: string | null; text: string } | null>(null);
  const [renaming, setRenaming] = useState<{ url: string; text: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [bar, setBar] = useState(() => barShown(loadBarChoice(), []));
  useEffect(() => {
    let live = true;
    const load = () => void window.mobius.bookmarks.get(query).then((next) => {
      if (live) {
        setEntries(next);
        setLoaded(true);
        setBar(barShown(loadBarChoice(), next));
      }
    });
    load();
    const off = window.mobius.bookmarks.onChanged(load);
    return () => {
      live = false;
      off();
    };
  }, [query]);
  const folders = useMemo(() => allFolders(entries, made), [entries, made]);
  const api = window.mobius.bookmarks;
  const visible = shown === '*' ? entries : entries.filter((e) => (e.folder ?? '') === shown || (shown !== '' && (e.folder ?? '').startsWith(`${shown}/`)));
  const ordered = shown === '*' ? visible : [...visible].sort((a, b) => (a.folder ?? '').localeCompare(b.folder ?? '') || (a.order ?? 0) - (b.order ?? 0));
  const folderChoices = [{ value: '', label: OTHER }, ...folders.map((f) => ({ value: f, label: folderLabel(f) }))];
  const makeFolder = () => {
    if (!naming) return;
    const path = cleanFolder(naming.text);
    if (!path) { setNaming(null); return; }
    if (naming.url) void api.place?.(naming.url, path, null);
    else setMade((m) => [...new Set([...m, path])]);
    setShown(path);
    setNaming(null);
  };
  const renameFolder = (from: string) => {
    const to = cleanFolder(naming?.text ?? '');
    setNaming(null);
    if (!to || to === from) return;
    setMade((m) => m.map((x) => (x === from ? to : x)));
    void api.renameFolder?.(from, to).then(() => setShown(to));
  };
  const canEditFolder = shown !== '*' && shown !== '' && shown !== BAR;
  return (
    <Row path={rowPath('browser', 'bookmarks', 'saved-pages')} title="Bookmarks" description="Pages you saved with the star next to the address, by folder. The bookmarks bar under the address shows the Bookmarks bar folder (Ctrl+Shift+B)." highlight={highlight === 'saved-pages'}>
      <Toggle label="Show the bookmarks bar" checked={bar} onChange={(on) => { saveBarChoice(on); setBar(on); }} />
      <div className="slist-tools">
        <input type="search" className="input" aria-label="Search bookmarks" placeholder="Search bookmarks" value={query} onChange={(event) => setQuery(event.target.value)} />
        <Select label="Folder" hideLabel value={shown} onChange={(next: string) => setShown(next)} choices={[{ value: '*', label: 'All bookmarks' }, ...folderChoices]} />
        <button type="button" className="btn" onClick={() => setNaming({ url: null, text: shown !== '*' && shown ? `${shown}/` : '' })}>New folder…</button>
        {canEditFolder && <button type="button" className="btn" onClick={() => setNaming({ url: '\u0000rename', text: shown })}>Rename folder…</button>}
        {canEditFolder && (removing === shown ? (
          <>
            <button type="button" className="btn danger" onClick={() => { const f = shown; setRemoving(null); setMade((m) => m.filter((x) => x !== f && !x.startsWith(`${f}/`))); void api.removeFolder?.(f).then(() => setShown('*')); }}>Delete {folderName(shown)} and its bookmarks</button>
            <button type="button" className="btn" onClick={() => setRemoving(null)}>Cancel</button>
          </>
        ) : <button type="button" className="btn" onClick={() => setRemoving(shown)}>Delete folder…</button>)}
      </div>
      {naming && (
        <form className="slist-tools" aria-label={naming.url === '\u0000rename' ? 'Rename folder' : 'New folder'} onSubmit={(e) => { e.preventDefault(); if (naming.url === '\u0000rename') renameFolder(shown); else makeFolder(); }}>
          <input autoFocus className="input" aria-label="Folder name" placeholder="Folder name (a / puts it inside another)" value={naming.text} onChange={(e) => setNaming({ ...naming, text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setNaming(null); } }} />
          <button type="submit" className="btn primary">{naming.url === '\u0000rename' ? 'Rename' : 'Make folder'}</button>
          <button type="button" className="btn" onClick={() => setNaming(null)}>Cancel</button>
        </form>
      )}
      {loaded && ordered.length === 0 ? <Empty>{query ? 'Nothing matches.' : shown === '*' ? 'No bookmarks yet. Use the star next to the address.' : 'Nothing in this folder yet. Move a bookmark here with its Folder choice.'}</Empty> : (
        <ul className="slist" aria-label="Bookmarks">
          {ordered.map((entry) => (
            <li key={entry.url} className="slist-item">
              <div className="slist-main">
                {renaming?.url === entry.url ? (
                  <form onSubmit={(e) => { e.preventDefault(); void api.rename?.(entry.url, renaming.text); setRenaming(null); }}>
                    <input autoFocus className="input" aria-label={`New name for ${entry.title}`} value={renaming.text} onChange={(e) => setRenaming({ url: entry.url, text: e.target.value })} onBlur={() => setRenaming(null)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setRenaming(null); } }} />
                  </form>
                ) : <span>{entry.title}</span>}
                <span className="slist-sub">{entry.url}</span>
              </div>
              <Select label={`Folder for ${entry.title}`} hideLabel value={entry.folder ?? ''} onChange={(next: string) => { if (next === '\u0000new') setNaming({ url: entry.url, text: '' }); else void api.place?.(entry.url, next, null); }} choices={[...folderChoices, { value: '\u0000new', label: 'New folder…' }]} />
              <button type="button" className="btn" aria-label={`Rename bookmark ${entry.title}`} onClick={() => setRenaming({ url: entry.url, text: entry.title })}>Rename</button>
              <button type="button" className="btn" aria-label={`Remove bookmark ${entry.title}`} onClick={() => window.mobius.bookmarks.remove(entry.url)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
    </Row>
  );
}

function HistorySettings({ highlight }: { highlight: string | null }) {
  const [query, setQuery] = useState('');
  const [view, setView] = useState<HistoryView>({ enabled: true, entries: [] });
  const [loaded, setLoaded] = useState(false);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => void window.mobius.history.get(query).then((next) => {
      if (live) {
        setView(next);
        setLoaded(true);
      }
    });
    load();
    const off = window.mobius.history.onChanged(load);
    return () => {
      live = false;
      off();
    };
  }, [query]);
  return (
    <>
      <Row path={rowPath('browser', 'history', 'keep-history')} title="Keep browsing history" description="Remember the pages you visit, on this computer only. Turning this off keeps what is already there." highlight={highlight === 'keep-history'}>
        <label className="switch-line">
          <input type="checkbox" role="switch" checked={view.enabled} onChange={(event) => { setView((v) => ({ ...v, enabled: event.target.checked })); window.mobius.history.setEnabled(event.target.checked); }} />
          <span>{view.enabled ? 'On' : 'Off'}</span>
        </label>
      </Row>
      <Row path={rowPath('browser', 'history', 'history-list')} title="Pages you visited" description="Newest first." highlight={highlight === 'history-list'}>
        <div className="slist-tools">
          <input type="search" className="input" aria-label="Search history" placeholder="Search history" value={query} onChange={(event) => setQuery(event.target.value)} />
          {confirming ? (
            <>
              <button type="button" className="btn danger" onClick={() => { window.mobius.history.clear(); setConfirming(false); }}>Confirm clear</button>
              <button type="button" className="btn" onClick={() => setConfirming(false)}>Cancel</button>
            </>
          ) : (
            <button type="button" className="btn" disabled={view.entries.length === 0} onClick={() => setConfirming(true)}>Clear all</button>
          )}
        </div>
        {loaded && view.entries.length === 0 ? <Empty>{query ? 'Nothing matches.' : 'No pages yet.'}</Empty> : (
          <ul className="slist" aria-label="Pages you visited">
            {view.entries.map((entry) => (
              <li key={entry.url} className="slist-item">
                <div className="slist-main">
                  <span>{entry.title}</span>
                  <span className="slist-sub">{entry.url} · {relativeTime(entry.visited, Date.now())}</span>
                </div>
                <button type="button" className="btn" aria-label={`Remove ${entry.title} from history`} onClick={() => window.mobius.history.remove(entry.url)}>Remove</button>
              </li>
            ))}
          </ul>
        )}
      </Row>
    </>
  );
}

/** Mobius as the default browser: Windows only lets the person choose it, in its Default apps page. */
function DefaultBrowser({ path, highlight }: { path: string; highlight: boolean }) {
  const [state, setState] = useState<{ available: boolean; isDefault: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const look = useCallback(() => { void window.mobius.defaultBrowser?.get().then(setState, () => setState(null)); }, []);
  useEffect(() => {
    look();
    // Back from Windows' Default apps page: look again.
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [look]);
  if (!state?.available) return <Row path={path} title="Default browser" description="Making Mobius the default browser is only on Windows for now." highlight={highlight}><span /></Row>;
  const make = async () => {
    try { await window.mobius.defaultBrowser!.make(); setProblem(null); setAsked(true); } catch (error) { setProblem((error as { message?: string })?.message ?? String(error)); }
  };
  return (
    <Row path={path} title="Default browser" description={state.isDefault ? 'Mobius is your default browser: links from other programs open here as tabs.' : 'Make Mobius the browser links from other programs open in. Windows asks you to confirm it in its Default apps page.'} highlight={highlight}>
      {state.isDefault ? <span className="field-ok" role="status">Mobius is your default browser</span> : <button type="button" className="btn" onClick={() => void make()}>Make Mobius your default browser</button>}
      {asked && !state.isDefault && <p className="srow-text">In the Windows page that opened, choose Mobius for web browser, then come back.</p>}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </Row>
  );
}

export function BrowserSection({ subpage, highlight, preferences, onPreferences }: SectionProps) {
  const { grants, remove } = useGrants();
  if (subpage === 'network') {
    return (
      <Row path={rowPath('browser', 'network', 'private-addresses')} title="Local addresses" description="Let Mobius use addresses on this computer or your local network. Off by default, so a web page cannot steer it at your router or a local service." highlight={highlight === 'private-addresses'}>
        <Toggle label="Let Mobius use local addresses" checked={preferences.agentPrivateUrls} onChange={(agentPrivateUrls) => void onPreferences({ agentPrivateUrls })} />
        <p className="srow-text">This only limits Mobius. You can open any address yourself.</p>
      </Row>
    );
  }
  if (subpage === 'general') return <><DefaultBrowser path={rowPath('browser', 'general', 'default-browser')} highlight={highlight === 'default-browser'} /><PageLook highlight={highlight} /></>;
  if (subpage === 'privacy') return <BrowserPrivacy highlight={highlight} />;
  if (subpage === 'downloads') return <BrowserDownloads highlight={highlight} />;
  if (subpage === 'bookmarks') return <><BringOver highlight={highlight} /><BookmarkSettings highlight={highlight} /></>;
  if (subpage === 'history') return <HistorySettings highlight={highlight} />;
  return (
    <>
      <Row path={rowPath('browser', subpage, 'allowed-sites')} title="Allowed sites" description="Sites Mobius may open without asking. Remove one to be asked again." highlight={highlight === 'allowed-sites'}>
        <GrantList label="Allowed sites" grants={grants.filter((g) => g.capability === 'browser.navigate')} onRemove={remove} empty="No sites are always allowed. You are asked the first time Mobius opens one." />
      </Row>
      <SitePermissionSettings subpage={subpage} highlight={highlight} />
    </>
  );
}

/** The Browser's own settings, kept up to date from the host; `change` sends a patch and says what went wrong. */
function useBrowserSettings() {
  const api = window.mobius.browserSettings;
  const [settings, setSettings] = useState<BrowserSettings | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!api) return undefined;
    let live = true;
    void api.get().then((s) => { if (live) setSettings(s); }).catch(() => {});
    const off = api.onChange((s) => setSettings(s));
    return () => { live = false; off(); };
  }, [api]);
  const change = useCallback((patch: Partial<BrowserSettings>) => {
    if (!api) return;
    setSettings((s) => (s ? { ...s, ...patch } : s));
    // What was kept comes with onChange, in order: this answer can be older than the change made after it.
    void api.set(patch).then(() => setProblem(null), (error: { message?: string }) => setProblem(error?.message ?? String(error)));
  }, [api]);
  return { api, settings, change, problem };
}

const zoomLabel = (z: number) => `${Math.round(z * 100)}%`;

/** Idle tabs, page zoom and spelling, under Browser › General. */
function PageLook({ highlight }: { highlight?: string | null }) {
  const { settings, change, problem } = useBrowserSettings();
  const [languages, setLanguages] = useState<string | null>(null);
  if (!settings) return null;
  const typed = languages ?? settings.spellcheckLanguages.join(', ');
  const saveLanguages = () => {
    const tags = typed.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);
    change({ spellcheckLanguages: tags });
    setLanguages(null);
  };
  return (
    <>
      <Row path={rowPath('browser', 'general', 'rest-tabs')} title="Rest idle tabs" description="Pages you have not looked at for two hours give their memory back. They load again when you open them, where you left off. Pinned and private tabs never rest, nor do pages that are playing or that you have typed into." highlight={highlight === 'rest-tabs'}>
        <Toggle label="Rest tabs you are not using" checked={settings.restTabs} onChange={(restTabs) => change({ restTabs })} />
      </Row>
      <Row path={rowPath('browser', 'general', 'default-zoom')} title="Page zoom" description="How big pages are shown, for sites you have not zoomed yourself (Ctrl+= and Ctrl+- on a page)." highlight={highlight === 'default-zoom'}>
        <Select label="Page zoom" hideLabel value={String(settings.defaultZoom)} onChange={(v: string) => change({ defaultZoom: Number(v) })} choices={BROWSER_ZOOMS.map((z) => ({ value: String(z), label: zoomLabel(z) }))} />
      </Row>
      <Row path={rowPath('browser', 'general', 'spellcheck')} title="Spelling" description="Underline misspelled words in what you type into web pages." highlight={highlight === 'spellcheck'}>
        <Toggle label="Check spelling in web pages" checked={settings.spellcheck} onChange={(spellcheck) => change({ spellcheck })} />
        {settings.spellcheck && (
          <div className="slist-tools">
            <input className="input" aria-label="Spelling languages" placeholder="Your system's language (or type en-GB, fr)" value={typed} onChange={(event) => setLanguages(event.target.value)} onBlur={saveLanguages} onKeyDown={(event) => { if (event.key === 'Enter') saveLanguages(); }} />
          </div>
        )}
        {problem && <p className="srow-text" role="alert">{problem}</p>}
      </Row>
    </>
  );
}

/** Cookies, secure connections and clearing data, under Browser › Privacy. */
function BrowserPrivacy({ highlight }: { highlight?: string | null }) {
  const { api, settings, change, problem } = useBrowserSettings();
  const [what, setWhat] = useState({ cookies: true, cache: true, history: false });
  const [said, setSaid] = useState<string | null>(null);
  if (!api || !settings) return <Empty>These settings are for the Browser in the Mobius app.</Empty>;
  const clear = () => {
    setSaid(null);
    void api.clear(what).then(
      (done) => setSaid(done ? 'Cleared.' : 'Pages are not shown by Chromium here, so there was nothing to clear.'),
      (error: { message?: string }) => setSaid(error?.message ?? String(error)),
    );
  };
  return (
    <>
      <Row path={rowPath('browser', 'privacy', 'block-ads')} title="Block ads and trackers" description="Pages load without ads and without what follows you from site to site. The shield beside the address turns it off for a site. The lists are EasyList and EasyPrivacy, fetched from easylist.to every few days; no page you open is sent anywhere." highlight={highlight === 'block-ads'}>
        <Toggle label="Block ads and trackers" checked={settings.blockAds} onChange={(blockAds) => change({ blockAds })} />
        {settings.blockAds && settings.adsAllowedOn.length > 0 && (
          <ul className="slist" aria-label="Sites where ads are allowed">
            {[...settings.adsAllowedOn].sort().map((site) => (
              <li key={site} className="slist-item">
                <div className="slist-main"><span>{site}</span><span className="slist-sub">Ads and trackers load here</span></div>
                <button type="button" className="btn" aria-label={`Block on ${site} again`} onClick={() => change({ adsAllowedOn: settings.adsAllowedOn.filter((s) => s !== site) })}>Block again</button>
              </li>
            ))}
          </ul>
        )}
      </Row>
      <Row path={rowPath('browser', 'privacy', 'third-party-cookies')} title="Block third-party cookies" description="Sites cannot use cookies inside other sites, which is how adverts follow you around the web. A few sign-ins that use another site may need it off." highlight={highlight === 'third-party-cookies'}>
        <Toggle label="Block third-party cookies" checked={settings.blockThirdPartyCookies} onChange={(blockThirdPartyCookies) => change({ blockThirdPartyCookies })} />
      </Row>
      <Row path={rowPath('browser', 'privacy', 'https-only')} title="Always use secure connections" description="Open every page over https. A site without it shows a warning first, and you choose whether to go on." highlight={highlight === 'https-only'}>
        <Toggle label="Always use secure connections" checked={settings.httpsOnly} onChange={(httpsOnly) => change({ httpsOnly })} />
      </Row>
      <Row path={rowPath('browser', 'privacy', 'clear-on-exit')} title="Clear cookies and site data when Mobius closes" description="Sign out of every site and forget what sites stored, each time you close Mobius. Bookmarks, history and passwords stay." highlight={highlight === 'clear-on-exit'}>
        <Toggle label="Clear cookies and site data when Mobius closes" checked={settings.clearOnExit} onChange={(clearOnExit) => change({ clearOnExit })} />
      </Row>
      <Row path={rowPath('browser', 'privacy', 'clear-data')} title="Clear browsing data" description="Remove what the Browser kept. Clearing cookies signs you out of sites." highlight={highlight === 'clear-data'}>
        <div className="slist-tools" role="group" aria-label="What to clear">
          <label className="switch-line"><input type="checkbox" checked={what.cookies} onChange={(e) => setWhat((w) => ({ ...w, cookies: e.target.checked }))} /><span>Cookies and site data</span></label>
          <label className="switch-line"><input type="checkbox" checked={what.cache} onChange={(e) => setWhat((w) => ({ ...w, cache: e.target.checked }))} /><span>Cached files</span></label>
          <label className="switch-line"><input type="checkbox" checked={what.history} onChange={(e) => setWhat((w) => ({ ...w, history: e.target.checked }))} /><span>Pages you visited</span></label>
          <button type="button" className="btn danger" disabled={!what.cookies && !what.cache && !what.history} onClick={clear}>Clear data</button>
        </div>
        {said && <p className="srow-text" role="status">{said}</p>}
        {problem && <p className="srow-text" role="alert">{problem}</p>}
      </Row>
    </>
  );
}

/** Where downloads go, under Browser › Downloads. */
function BrowserDownloads({ highlight }: { highlight?: string | null }) {
  const { api, settings, change, problem } = useBrowserSettings();
  if (!api || !settings) return <Empty>These settings are for the Browser in the Mobius app.</Empty>;
  const choose = () => { void api.chooseFolder().then((folder) => { if (folder) change({ downloadFolder: folder }); }); };
  return (
    <>
      <Row path={rowPath('browser', 'downloads', 'download-folder')} title="Save downloads in" description="The folder files from web pages go to." highlight={highlight === 'download-folder'}>
        <div className="slist-tools">
          <span className="srow-text" aria-label="Download folder">{settings.downloadFolder ?? 'Your Downloads folder'}</span>
          <button type="button" className="btn" onClick={choose}>Change…</button>
          {settings.downloadFolder && <button type="button" className="btn" onClick={() => change({ downloadFolder: null })}>Use Downloads</button>}
        </div>
        {problem && <p className="srow-text" role="alert">{problem}</p>}
      </Row>
      <Row path={rowPath('browser', 'downloads', 'ask-where')} title="Ask where to save each file" description="Choose the folder and name each time you download something." highlight={highlight === 'ask-where'}>
        <Toggle label="Ask where to save each file" checked={settings.askWhereToSave} onChange={(askWhereToSave) => change({ askWhereToSave })} />
      </Row>
    </>
  );
}

/** What sites may use (camera, microphone, screen, location, notifications), as kept with Allow on every visit. */
function SitePermissionSettings({ subpage, highlight }: { subpage: string; highlight?: string | null }) {
  const api = window.mobius.sitePermissions;
  const [kept, setKept] = useState<SitePermissionKept[]>([]);
  useEffect(() => {
    if (!api) return undefined;
    let live = true;
    void api.list().then((k) => { if (live) setKept(k); }).catch(() => {});
    const off = api.onKept((k) => setKept(k));
    return () => { live = false; off(); };
  }, [api]);
  if (!api) return null;
  return (
    <Row path={rowPath('browser', subpage, 'site-permissions')} title="Camera, microphone and more" description="Sites you allowed on every visit to use your camera, microphone, screen, location or notifications. Forget one and it asks again." highlight={highlight === 'site-permissions'}>
      {kept.length === 0 ? <Empty>No site has a kept choice. A site asks the first time it needs one.</Empty> : (
        <ul className="slist" aria-label="Site permissions">
          {kept.map((site) => (
            <li key={site.origin} className="slist-item">
              <div className="slist-main">
                <span>{siteName(site.origin)}</span>
                <span className="slist-sub">{keptLine(site.kinds)}</span>
              </div>
              <button type="button" className="btn" aria-label={`Forget ${siteName(site.origin)}`} onClick={() => void api.forget(site.origin)}>Forget</button>
            </li>
          ))}
        </ul>
      )}
    </Row>
  );
}

// ---- Conversations -------------------------------------------------------------------------------------------

function ConversationRow({ conversation, active, onOpen, onDelete }: { conversation: ConversationInfo; active: boolean; onOpen: () => void; onDelete: () => Promise<string | null> }) {
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <li className="slist-item">
      <div className="slist-main">
        <span>{conversation.title}{active ? <span className="badge" data-effect="allow">Open</span> : null}</span>
        <span className="slist-sub">{conversation.messages} messages · {relativeTime(conversation.updated_ms, Date.now())}</span>
        {problem && <span className="field-error" role="alert">{problem}</span>}
      </div>
      {confirming ? (
        <>
          <button type="button" className="btn danger" onClick={() => void onDelete().then((error) => { setProblem(error); setConfirming(false); })}>Confirm delete</button>
          <button type="button" className="btn" onClick={() => setConfirming(false)}>Cancel</button>
        </>
      ) : (
        <>
          <button type="button" className="btn" aria-label="Open" onClick={onOpen}>Open</button>
          <button type="button" className="btn" aria-label={`Delete ${conversation.title}`} onClick={() => setConfirming(true)}>Delete</button>
        </>
      )}
    </li>
  );
}

export function SessionsSection({ subpage, highlight, conversations, activeConversation, onOpenConversation, onDeleteConversation, onRefreshConversations }: SectionProps) {
  useEffect(() => void onRefreshConversations(), [onRefreshConversations]);
  const [drawn, setDrawn] = useState(FIRST_ROWS);
  const more = useCallback(() => setDrawn((n) => n + MORE_ROWS), []);
  const loadAbout = useCallback(() => window.mobius.app.about(), []);
  const about = useLoaded<AboutInfo | null>(loadAbout, null).value;
  return (
    <>
      <Row path={rowPath('sessions', subpage, 'saved-conversations')} title="Saved threads" description="Open or delete earlier threads." highlight={highlight === 'saved-conversations'}>
        {conversations.length === 0 ? (
          <Empty>No saved threads yet.</Empty>
        ) : (
          <ul className="slist" aria-label="Saved threads">
            {conversations.slice(0, drawn).map((conversation) => (
              <ConversationRow key={conversation.id} conversation={conversation} active={conversation.id === activeConversation} onOpen={() => onOpenConversation(conversation.id)} onDelete={() => onDeleteConversation(conversation.id)} />
            ))}
            {conversations.length > drawn && <MoreRows onMore={more} />}
          </ul>
        )}
      </Row>
      <Row path={rowPath('sessions', subpage, 'data-location')} title="Where they are kept" description="Threads are stored on this computer." highlight={highlight === 'data-location'}>
        {about?.dataFolder && <p className="srow-text mono">{about.dataFolder}</p>}
        <button type="button" className="btn" onClick={() => void window.mobius.app.openDataFolder()}>Open data folder</button>
      </Row>
    </>
  );
}

// ---- Keyboard ------------------------------------------------------------------------------------------------

const FIXED_SHORTCUTS: Array<[string, string]> = [
  ['Enter', 'Send the message'],
  ['Shift+Enter', 'New line in the message'],
  ['Esc', 'Close a menu, the launcher or settings'],
];
/** Whether a shortcut matches what was typed in the filter: every word in its name or its keys, any case, and "ctrl+k" or "ctrl k" both find Ctrl+K. */
export function shortcutMatches(filter: string, what: string, keys: string): boolean {
  const words = filter.toLowerCase().split(/[\s+]+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = `${what} ${keys.replace(/\+/g, ' ')}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

const IN_APP: ShortcutAction[] = SHORTCUT_ACTIONS.filter((action) => !SHORTCUT_INFO[action].global);

/** One shortcut, as in macOS Keyboard Shortcuts: what it does, then a key field. Click the field and press the new
 *  keys; Escape cancels. A small clear button empties it, and Reset puts back the usual keys. */
function ShortcutRow({ action, bindings, onChange, note }: { action: ShortcutAction; bindings: KeyBindings; onChange: (next: KeyBindings) => void; note?: string }) {
  const [capturing, setCapturing] = useState(false);
  const [problem, setProblem] = useState('');
  const binding = bindings[action];
  const label = SHORTCUT_INFO[action].label;

  useKeyboardClaim(capturing);
  useEffect(() => {
    if (!capturing) return undefined;
    // Before anything else sees the key, so pressing a shortcut here does not also run it.
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        setCapturing(false);
        setProblem('');
        return;
      }
      const combo = comboOfPress({ code: event.code, ctrl: event.ctrlKey, meta: event.metaKey, alt: event.altKey, shift: event.shiftKey });
      if (!combo) return; // only a modifier so far
      const reason = comboProblem(combo);
      const text = formatCombo(combo);
      const other = conflictFor(bindings, action, text);
      const fixed = fixedKeyFor(text);
      if (reason) setProblem(reason);
      else if (fixed) setProblem(`Mobius keeps these keys for "${fixed.label}". Choose different keys.`);
      else if (other) setProblem(`Already used for "${SHORTCUT_INFO[other].label}". Change or clear that one first.`);
      else {
        setProblem('');
        setCapturing(false);
        onChange({ ...bindings, [action]: text });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capturing, bindings, action, onChange]);

  const keys = binding === '' ? 'Not set' : describeCombo(binding, window.mobius.platform);
  const canReset = binding !== DEFAULT_KEYBINDINGS[action] && conflictFor(bindings, action, DEFAULT_KEYBINDINGS[action]) === null && !fixedKeyFor(DEFAULT_KEYBINDINGS[action]);
  return (
    <li className="shortcut-item">
      <span className="shortcut-name">
        {label}{note ? <span className="srow-text"> {note}</span> : null}
        {problem ? <span role="alert" className="shortcut-problem">{problem}</span> : null}
      </span>
      <span className="shortcut-keys">
        {canReset && !capturing ? <button type="button" className="key-reset" aria-label={`Reset ${label}`} onClick={() => onChange({ ...bindings, [action]: DEFAULT_KEYBINDINGS[action] })}>Reset</button> : null}
        <button type="button" className="key-field" aria-label={`Change ${label}`} aria-pressed={capturing} data-empty={binding === '' || undefined}
          onClick={() => { setProblem(''); setCapturing((on) => !on); }} onBlur={() => { setCapturing(false); }}>
          {/* While choosing, the field asks for keys; the current ones stay in the page for screen readers and tests. */}
          {capturing ? <span aria-hidden="true">Press keys…</span> : null}
          <kbd data-testid={`keys-${action}`} className={capturing ? 'sr-only' : undefined}>{keys}</kbd>
        </button>
        {binding !== '' && !capturing ? (
          <button type="button" className="key-clear" aria-label={`Clear ${label}`} onClick={() => onChange({ ...bindings, [action]: '' })}>
            <svg viewBox="0 0 8 8" aria-hidden="true"><path d="M1.5 1.5l5 5M6.5 1.5l-5 5" /></svg>
          </button>
        ) : <span aria-hidden="true" style={{ width: 18 }} />}
      </span>
    </li>
  );
}

/** A shortcut that cannot be changed, shown the same way but not clickable. */
function FixedShortcut({ keys, what }: { keys: string; what: string }) {
  return (
    <li className="shortcut-item">
      <span className="shortcut-name">{what}</span>
      <span className="shortcut-keys">
        <button type="button" className="key-field" disabled aria-label={`${what}: ${keys}, cannot be changed`}><kbd>{keys}</kbd></button>
        <span aria-hidden="true" style={{ width: 18 }} />
      </span>
    </li>
  );
}

export function KeyboardSection({ subpage, highlight, preferences, onPreferences }: SectionProps) {
  // As the app uses them: one saved on a key Mobius keeps for itself shows its usual keys again.
  const bindings = useMemo(() => settleBindings(preferences.keybindings), [preferences.keybindings]);
  const change = useCallback((next: KeyBindings) => void onPreferences({ keybindings: next }), [onPreferences]);
  const [working, setWorking] = useState<boolean | null>(null);
  const [launcherWorking, setLauncherWorking] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void window.mobius.window.quickEntryActive().then((active) => live && setWorking(active));
    void window.mobius.window.launcherKeyActive?.().then((active) => live && setLauncherWorking(active));
    return () => { live = false; };
    // Asked again whenever the preferences come back, not only when the binding changes: the binding shows at once,
    // before the system has taken the combination, and asking then says it is not working.
  }, [preferences]);
  const path = (row: string) => rowPath('keyboard', subpage, row);
  const changed = SHORTCUT_ACTIONS.some((action) => bindings[action] !== DEFAULT_KEYBINDINGS[action]);
  // Filter by what a shortcut does or by its keys ("tab", "ctrl+k").
  const [filter, setFilter] = useState('');
  const shows = (what: string, keys: string) => shortcutMatches(filter, what, keys);
  const inApp = IN_APP.filter((action) => shows(SHORTCUT_INFO[action].label, describeCombo(bindings[action], window.mobius.platform)));
  const fixedKeys = FIXED_KEYS.filter(({ binding, label }) => shows(label, describeCombo(binding, window.mobius.platform)));
  const fixedOthers = FIXED_SHORTCUTS.filter(([keys, what]) => shows(what, keys));
  const none = inApp.length + fixedKeys.length + fixedOthers.length === 0;
  return (
    <>
      <Row path={path('shortcut-list')} title="Keyboard shortcuts" description="Click a shortcut and press the new keys. Esc cancels. On a Mac, Ctrl means Command." highlight={highlight === 'shortcut-list'}>
        <input className="shortcut-filter" type="search" aria-label="Filter shortcuts" placeholder="Filter by name or keys" value={filter} spellCheck={false} autoComplete="off"
          onChange={(event) => setFilter(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape' && filter) { event.stopPropagation(); setFilter(''); } }} />
        <ul className="shortcut-list" aria-label="Keyboard shortcuts">
          {inApp.map((action) => <ShortcutRow key={action} action={action} bindings={bindings} onChange={change} />)}
          {fixedKeys.map(({ binding, label }) => <FixedShortcut key={binding} keys={describeCombo(binding, window.mobius.platform)} what={label} />)}
          {fixedOthers.map(([keys, what]) => <FixedShortcut key={keys} keys={keys} what={what} />)}
        </ul>
        {none ? <p className="srow-text" role="status">No shortcut matches “{filter.trim()}”.</p> : null}
        {changed ? <p className="shortcut-foot"><button type="button" className="btn" onClick={() => change(DEFAULT_KEYBINDINGS)}>Reset all shortcuts</button></p> : null}
      </Row>
      <Row path={path('launcher-anywhere')} title="Mobius from anywhere" description="Ask, find or open something over any app, even when Mobius is in the background; Escape goes back to where you were. In Mobius it opens the launcher there." highlight={highlight === 'launcher-anywhere'}>
        <ul className="shortcut-list" aria-label="Mobius from anywhere">
          <ShortcutRow action="launcherAnywhere" bindings={bindings} onChange={change} />
        </ul>
        {bindings.launcherAnywhere !== '' && launcherWorking === false ? <p role="status" className="srow-text" data-testid="launcher-key-taken">Another program is already using these keys, so this one is not working yet. Choose different keys.</p> : null}
      </Row>
      <Row path={path('talk-anywhere')} title="Talk from anywhere" description="Starts Talk mode while you are in another program, without bringing Mobius forward: talk, and each pause sends what you said, even while Mobius works. Press again to stop." highlight={highlight === 'talk-anywhere'}>
        <ul className="shortcut-list" aria-label="Talk from anywhere">
          <ShortcutRow action="talkAnywhere" bindings={bindings} onChange={change} />
          <ShortcutRow action="liveAnywhere" bindings={bindings} onChange={change} />
        </ul>
      </Row>
      <Row path={path('quick-entry')} title="Quick entry from anywhere" description="A shortcut that works even when Mobius is in the background. It brings Mobius up and starts a message. It is off until you choose keys." highlight={highlight === 'quick-entry'}>
        <ul className="shortcut-list" aria-label="Quick entry">
          <ShortcutRow action="quickEntry" bindings={bindings} onChange={change} />
        </ul>
        {bindings.quickEntry !== '' && working === false ? <p role="status" className="srow-text" data-testid="quick-entry-taken">Another program is already using these keys, so this one is not working yet. Choose different keys.</p> : null}
        {bindings.quickEntry !== '' && working === true ? <p role="status" className="srow-text" data-testid="quick-entry-working">Working.</p> : null}
      </Row>
    </>
  );
}

// ---- Advanced ------------------------------------------------------------------------------------------------

export function NotificationsSection({ subpage, highlight, preferences, onPreferences }: SectionProps) {
  const path = (row: string) => rowPath('notifications', subpage, row);
  const set = (change: Partial<PreferencesSettings>) => void onPreferences(change);
  if (subpage === 'by-app') return <NoticesByApp path={path} highlight={highlight} preferences={preferences} set={set} />;
  if (subpage === 'sounds') {
    return (
      <Row path={path('mute-sounds')} title="Mute notification sounds" description="Notifications arrive without a sound." highlight={highlight === 'mute-sounds'}>
        <Toggle label="Mute notification sounds" checked={preferences.muteSounds} onChange={(muteSounds) => set({ muteSounds })} />
      </Row>
    );
  }
  return (
    <>
      <p className="srow-text">Mobius only tells you when it is in the background. A notice says what kind of thing happened or who wrote, never what was asked, answered or written.</p>
      <Row path={path('notify-needs-you')} title="When it needs you" description="Tell me when Mobius is waiting for my answer." highlight={highlight === 'notify-needs-you'}>
        <Toggle label="When it needs you" checked={preferences.notifyNeedsYou} onChange={(notifyNeedsYou) => set({ notifyNeedsYou })} />
      </Row>
      <Row path={path('notify-finished')} title="When a request finishes" description="Tell me when Mobius has finished or has stopped because of a problem." highlight={highlight === 'notify-finished'}>
        <Toggle label="When a request finishes" checked={preferences.notifyFinished} onChange={(notifyFinished) => set({ notifyFinished })} />
      </Row>
      <QuietHours path={path('quiet-hours')} highlight={highlight === 'quiet-hours'} from={preferences.quietFrom} to={preferences.quietTo} onChange={(quietFrom, quietTo) => set({ quietFrom, quietTo })} />
    </>
  );
}

const HOW: { value: NoticeHow; label: string }[] = [{ value: 'sound', label: 'With sound' }, { value: 'silent', label: 'Without sound' }, { value: 'off', label: 'Off' }];
const NOTICES: { app: NoticeApp; row: string; when: string }[] = [
  { app: 'calendar', row: 'notify-calendar', when: 'When an event’s alert comes' },
  { app: 'mail', row: 'notify-mail', when: 'When mail comes' },
  { app: 'messages', row: 'notify-messages', when: 'When a message comes' },
  { app: 'tasks', row: 'notify-tasks', when: 'When a task with a time is due' },
  { app: 'browser', row: 'notify-downloads', when: 'When a download finishes' },
  { app: 'money', row: 'notify-money', when: 'When something you asked to be told about happens' },
];

/** How each app tells you something: with a sound, without one, or not at all. */
function NoticesByApp({ path, highlight, preferences, set }: { path: (row: string) => string; highlight: string | null; preferences: PreferencesSettings; set: (change: Partial<PreferencesSettings>) => void }) {
  const choose = (app: NoticeApp, how: NoticeHow) => set({ appNotices: { ...preferences.appNotices, [app]: how }, ...(app === 'browser' ? { notifyDownloads: how !== 'off' } : {}) });
  return (
    <>
      {NOTICES.map(({ app, row, when }) => {
        const how = noticeOf(preferences, app), name = appName(app as AppId);
        return (
          <Row key={app} path={path(row)} title={name} icon={<AppIcon id={app} />} description={when} highlight={highlight === row}>
            <span className="notice-how">
              {app === 'mail' && how !== 'off' && <Select label="Whose mail" hideLabel value={preferences.mailNoticesFrom ?? 'contacts'} choices={[{ value: 'contacts', label: 'People in my contacts' }, { value: 'everyone', label: 'Everyone' }]} onChange={(v) => set({ mailNoticesFrom: v as PreferencesSettings['mailNoticesFrom'] })} />}
              {app === 'messages' && how !== 'off' && <Select label="Which messages" hideLabel value={preferences.messagesNoticesFrom ?? 'everyone'} choices={[{ value: 'everyone', label: 'Everything' }, { value: 'direct', label: 'Only to me' }]} onChange={(v) => set({ messagesNoticesFrom: v as PreferencesSettings['messagesNoticesFrom'] })} />}
              <Select label={`${name} notifications`} hideLabel value={how} choices={HOW} onChange={(v) => choose(app, v as NoticeHow)} />
            </span>
          </Row>
        );
      })}
    </>
  );
}

/** Quiet hours: no notices between two times, except Mobius about to go ahead on its own, which comes without a sound. */
function QuietHours({ path, highlight, from, to, onChange }: { path: string; highlight: boolean; from: string; to: string; onChange: (from: string, to: string) => void }) {
  const on = from !== '' && to !== '' && from !== to;
  const time = (label: string, value: string, change: (v: string) => void) => (
    <label className="quiet-time">{label}<input type="time" aria-label={`Quiet hours ${label.toLowerCase()}`} value={value} required onChange={(event) => { if (/^\d\d:\d\d$/.test(event.target.value)) change(event.target.value); }} /></label>
  );
  return (
    <Row path={path} title="Quiet hours" description="No notifications between these times. Mobius about to go ahead on its own still shows, without a sound." highlight={highlight}>
      <div className="quiet-hours">
        {on && time('From', from, (v) => onChange(v, to))}
        {on && time('To', to, (v) => onChange(from, v))}
        <Toggle label="Quiet hours" checked={on} onChange={(next) => (next ? onChange('22:00', '07:00') : onChange('', ''))} />
      </div>
    </Row>
  );
}

/** Settings > Advanced > Other apps: Mobius as an MCP server for other agents. */
export function OtherApps({ subpage, highlight }: { subpage: string; highlight: string | null | undefined }) {
  const api = window.mobius.share;
  const [status, setStatus] = useState<ShareStatus | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const reload = useCallback(() => {
    if (!api) return;
    void api.status().then(setStatus);
    void api.token().then(setToken);
  }, [api]);
  useEffect(reload, [reload]);
  if (!api) return <Empty>Only the desktop app can share its tools.</Empty>;
  const change = async (c: { enabled?: boolean; allowChanges?: boolean }) => {
    const r = await api.set(c);
    setProblem(r.ok ? null : r.error);
    reload();
  };
  const copy = async (what: string, text: string) => {
    await navigator.clipboard?.writeText(text);
    setCopied(what);
  };
  const url = status?.url ?? '';
  const claude = token && url ? `claude mcp add --transport http mobius ${url} --header "Authorization: Bearer ${token}"` : '';
  const hermes = token && url ? `mcp_servers:\n  mobius:\n    url: ${url}\n    headers:\n      Authorization: Bearer ${token}` : '';
  return (
    <>
      <Row path={rowPath('advanced', subpage, 'share-mcp')} title="Let other apps use Mobius" description="Agents such as Claude Code or Hermes can read the files in your workspace over MCP, on this computer only. Off until you turn it on." highlight={highlight === 'share-mcp'}>
        <Toggle label="Let other apps use Mobius" checked={status?.enabled ?? false} onChange={(enabled) => void change({ enabled })} />
      </Row>
      <Row path={rowPath('advanced', subpage, 'share-changes')} title="Let them change files" description="Other apps may also create and edit files. Each change is checkpointed, so it can be undone." highlight={highlight === 'share-changes'}>
        <Toggle label="Let them change files" checked={status?.allowChanges ?? false} onChange={(allowChanges) => void change({ allowChanges })} />
      </Row>
      {status?.problem && <p className="field-error" role="alert">{status.problem}</p>}
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {status?.running && token && (
        <section className="share-setup" aria-label="Connect an app">
          <p className="prow-note" role="status">Listening at <code>{url}</code></p>
          <div className="share-snippet">
            <span className="share-label">Claude Code</span>
            <code className="share-code" aria-label="Claude Code command">{claude}</code>
            <button type="button" className="btn" onClick={() => void copy('claude', claude)}>{copied === 'claude' ? 'Copied' : 'Copy'}</button>
          </div>
          <div className="share-snippet">
            <span className="share-label">Hermes (config.yaml)</span>
            <code className="share-code" aria-label="Hermes settings">{hermes}</code>
            <button type="button" className="btn" onClick={() => void copy('hermes', hermes)}>{copied === 'hermes' ? 'Copied' : 'Copy'}</button>
          </div>
          <p className="prow-note">The token works like a password for your files. If it got out, make a new one: apps set up with the old one stop working.</p>
          <button type="button" className="btn" onClick={() => void api.renewToken().then(() => { setCopied(null); reload(); })}>Make a new token</button>
        </section>
      )}
    </>
  );
}

/** Start Mobius when you sign in, waiting in the tray: the same entry as the tray menu's tick. Only where the computer has one. */
function StartWithComputer({ path, highlight }: { path: string; highlight: boolean }) {
  const [state, setState] = useState<{ available: boolean; enabled: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { void window.mobius.startup?.get().then(setState, () => setState(null)); }, []);
  if (!state?.available) return null;
  const change = async (on: boolean) => {
    setState({ ...state, enabled: on });
    const r = await window.mobius.startup!.set(on);
    setProblem(r.ok ? null : r.error);
    const now = await window.mobius.startup!.get();
    setState(now);
  };
  return (
    <Row path={path} title="Start with Windows" description="Mobius starts when you sign in and waits in the tray, ready for the launcher and Talk from anywhere. The same as the tray menu's tick." highlight={highlight}>
      <Toggle label="Start with Windows" checked={state.enabled} onChange={(on) => void change(on)} />
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </Row>
  );
}

const WEEK_START_CHOICES: Array<{ value: WeekStartChoice; label: string }> = [{ value: 'auto', label: 'As this computer' }, { value: 'monday', label: 'Monday' }, { value: 'sunday', label: 'Sunday' }, { value: 'saturday', label: 'Saturday' }];
const CLOCK_CHOICES: Array<{ value: ClockChoice; label: string }> = [{ value: 'auto', label: 'As this computer' }, { value: '24', label: '24-hour (13:00)' }, { value: '12', label: '12-hour (1:00 PM)' }];
const STAY_AWAKE_CHOICES: Array<{ value: StayAwake; label: string }> = [{ value: 'plugged', label: 'While plugged in' }, { value: 'always', label: 'Always' }, { value: 'never', label: 'Never' }];
const isStayAwake = (v: string): v is StayAwake => STAY_AWAKE_CHOICES.some((c) => c.value === v);
const isWeekStart = (v: string): v is WeekStartChoice => WEEK_START_CHOICES.some((c) => c.value === v);
const isClock = (v: string): v is ClockChoice => CLOCK_CHOICES.some((c) => c.value === v);

export function AdvancedSection({ subpage, highlight, settings, onSaveSettings, preferences, onPreferences, onGo }: SectionProps) {
  const [steps, setSteps] = useState(String(settings?.maxSteps ?? 500));
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setSteps(String(settings?.maxSteps ?? 500)), [settings?.maxSteps]);
  const number = Number(steps);
  const valid = Number.isInteger(number) && number >= 1 && number <= 1000;
  const save = async () => {
    if (!settings || !valid) return;
    const result = await onSaveSettings({ baseUrl: settings.baseUrl, model: settings.model, ...(settings.system ? { system: settings.system } : {}), maxSteps: number });
    setStatus(result.ok ? { ok: true, text: 'Saved' } : { ok: false, text: result.error });
  };
  if (subpage === 'other-apps') return <OtherApps subpage={subpage} highlight={highlight} />;
  if (subpage === 'profiles') return <ProfilesPane subpage={subpage} highlight={highlight} />;
  if (subpage === 'space') return <TakesSpace highlight={highlight} onGo={onGo} />;
  if (subpage === 'everything') return <BackupEverything highlight={highlight} preferences={preferences} onPreferences={onPreferences} />;
  if (subpage === 'backup') return <BackupPane subpage={subpage} highlight={highlight} preferences={preferences} onPreferences={onPreferences} />;
  if (subpage === 'desktop') {
    return (
      <>
        <StartWithComputer path={rowPath('advanced', subpage, 'start-with-computer')} highlight={highlight === 'start-with-computer'} />
        <Row path={rowPath('advanced', subpage, 'minimize-to-tray')} title="Minimize to the tray" description="When you minimize Mobius, it leaves the taskbar and waits in the tray. Click its icon there to bring it back." highlight={highlight === 'minimize-to-tray'}>
          <Toggle label="Minimize to the tray" checked={preferences.minimizeToTray} onChange={(minimizeToTray) => void onPreferences({ minimizeToTray })} />
        </Row>
        <Row path={rowPath('advanced', subpage, 'language')} title={t('settings.language.title')} description={t('settings.language.description')} highlight={highlight === 'language'}>
          <Select label={t('settings.language.title')} hideLabel value={preferences.language} onChange={(language: string) => { if (isLanguage(language)) void onPreferences({ language }); }} choices={LANGUAGES.map((l) => ({ value: l.id as string, label: l.label }))} />
        </Row>
        <Row path={rowPath('advanced', subpage, 'week-start')} title="Week starts on" description="The first day of the week in Calendar, Tasks and every date picker." highlight={highlight === 'week-start'}>
          <Select label="Week starts on" hideLabel value={preferences.weekStart} onChange={(weekStart: string) => { if (isWeekStart(weekStart)) void onPreferences({ weekStart }); }} choices={WEEK_START_CHOICES} />
        </Row>
        <Row path={rowPath('advanced', subpage, 'clock')} title="Clock" description="How times are written everywhere in Mobius: 13:00 or 1:00 PM." highlight={highlight === 'clock'}>
          <Select label="Clock" hideLabel value={preferences.clock} onChange={(clock: string) => { if (isClock(clock)) void onPreferences({ clock }); }} choices={CLOCK_CHOICES} />
        </Row>
        <Row path={rowPath('advanced', subpage, 'keep-awake')} title="Keep the computer awake while working" description="Stop the computer sleeping while Mobius is working on a request. It may sleep while Mobius is only waiting for you." highlight={highlight === 'keep-awake'}>
          <Select label="Keep the computer awake while working" hideLabel value={preferences.stayAwake} onChange={(stayAwake: string) => { if (isStayAwake(stayAwake)) void onPreferences({ stayAwake }); }} choices={STAY_AWAKE_CHOICES} />
        </Row>
      </>
    );
  }
  return (
    <Row path={rowPath('advanced', subpage, 'max-steps')} title="Steps per request" description="A safety stop. Mobius carries on until a request is done, and stops early to check with you if it goes in circles or uses a great deal. At this many model calls it answers with what it found and what is left." highlight={highlight === 'max-steps'} tucked={(settings?.maxSteps ?? 500) === 500}>
      {!settings?.baseUrl ? (
        <Empty>Set up a model first (Model).</Empty>
      ) : (
        <span className="field-inline">
          {/* Applied as soon as it is entered (Enter or leaving the field), as a setting is: no Save button. */}
          <input className="steps-field" type="number" aria-label="Steps per request" min={1} max={1000} step={1} value={steps}
            onChange={(event) => { setSteps(event.target.value); setStatus(null); }}
            onBlur={() => { if (valid && number !== settings?.maxSteps) void save(); }}
            onKeyDown={(event) => { if (event.key === 'Enter' && valid) void save(); }} />
          {!valid && <span className="field-error" role="alert">Use a whole number from 1 to 1000.</span>}
          {status && <span className={status.ok ? 'field-ok' : 'field-error'} role={status.ok ? 'status' : 'alert'}>{status.text}</span>}
        </span>
      )}
    </Row>
  );
}

/** Settings > Storage and backup: one file with every setting in it, and a way back to how Mobius came. */
function BackupPane({ subpage, highlight, preferences, onPreferences }: { subpage: string; highlight: string | null | undefined; preferences: PreferencesSettings; onPreferences: (change: Partial<PreferencesSettings>) => Promise<void> }) {
  const [saved, setSaved] = useState<{ ok: boolean; text: string } | null>(null);
  const [loaded, setLoaded] = useState<{ ok: boolean; text: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [wasReset, setWasReset] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const canSave = !!window.mobius.preferences.saveBackup;
  const save = async () => {
    setSaved(null);
    const result = await window.mobius.preferences.saveBackup?.(JSON.stringify(makeBackup(preferences), null, 2), backupName());
    if (result) setSaved(result.ok ? { ok: true, text: `Saved in Files as ${result.path}` } : { ok: false, text: result.message });
  };
  const load = async (file: File | undefined) => {
    setLoaded(null);
    if (!file) return;
    if (file.size > 1_000_000) { setLoaded({ ok: false, text: 'That file is too large to be a settings backup.' }); return; }
    const read = readBackup(await file.text());
    if ('error' in read) { setLoaded({ ok: false, text: read.error }); return; }
    await onPreferences(read.preferences);
    applyOptions(read);
    const count = Object.keys(read.preferences).length + read.options.length;
    setLoaded({ ok: true, text: `Loaded ${count} setting${count === 1 ? '' : 's'}${read.skipped ? `; ${read.skipped} not used here were left out` : ''}.` });
  };
  const reset = async () => {
    await onPreferences(resetPreferences());
    resetOptions();
    setAsking(false);
    setWasReset(true);
  };
  return (
    <>
      <Row path={rowPath('sync', subpage, 'back-up')} title="Backup file" description="Save everything set in Settings as one file in Files › Exports, or load one saved before. Keys and passwords are never in it." highlight={highlight === 'back-up'}>
        <span className="field-inline">
          <button type="button" className="btn" disabled={!canSave} onClick={() => void save()}>Save a backup</button>
          <button type="button" className="btn" onClick={() => picker.current?.click()}>Load a backup…</button>
          <input ref={picker} type="file" accept=".json,application/json" hidden aria-label="Choose a settings backup" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void load(file); }} />
        </span>
        {saved && <span className={saved.ok ? 'field-ok' : 'field-error'} role={saved.ok ? 'status' : 'alert'}>{saved.text}</span>}
        {loaded && <span className={loaded.ok ? 'field-ok' : 'field-error'} role={loaded.ok ? 'status' : 'alert'}>{loaded.text}</span>}
      </Row>
      <Row path={rowPath('sync', subpage, 'reset-settings')} title="Reset to defaults" description="Put every setting back as it came. Your files, threads, accounts, keys and mail signatures stay." highlight={highlight === 'reset-settings'}>
        {!asking ? (
          <>
            <button type="button" className="btn" onClick={() => { setAsking(true); setWasReset(false); }}>Reset settings…</button>
            {wasReset && <span className="field-ok" role="status">Every setting is back as it came.</span>}
          </>
        ) : (
          <span className="clist-confirm" role="group" aria-label="Confirm resetting settings">
            <button type="button" className="btn danger" onClick={() => void reset()}>Yes, reset settings</button>
            <button type="button" className="btn" onClick={() => setAsking(false)}>Cancel</button>
          </span>
        )}
      </Row>
    </>
  );
}

// ---- About ---------------------------------------------------------------------------------------------------

/** A value still being read: a short grey bar, as Placeholder draws rows, never a bare "…". */
function Pending() {
  return <span className="settings-pending" role="status" aria-label="Loading" />;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <tr><th scope="row">{label}</th><td>{children}</td></tr>;
}

export function AboutSection({ subpage, highlight, coreStatus, preferences, onPreferences }: SectionProps) {
  const load = useCallback(() => window.mobius.app.about(), []);
  const { value: about } = useLoaded<AboutInfo | null>(load, null);
  const STATUS: Record<CoreStatus, string> = { starting: 'Starting', ready: 'Running', restarting: 'Restarting', failed: 'Not running' };
  return (
    <>
      <div className="about-brand">
        <MobiusMark size={56} label="Mobius" />
        <div>
          <p className="about-name">Mobius</p>
          <p className="about-line">{about?.app ? `Version ${about.app}` : 'An agent and the apps it works in.'}</p>
        </div>
      </div>
      <SoftwareUpdate highlight={highlight} preferences={preferences} onPreferences={onPreferences} />
      <Row path={rowPath('about', subpage, 'versions')} title="Versions" description="Mobius, its core, and the parts it runs on." highlight={highlight === 'versions'}>
        <table className="stable" aria-label="Versions">
          <tbody>
            <Fact label="Mobius">{about?.app ?? <Pending />}</Fact>
            <Fact label="Core">{about?.core ? `${about.core.version} (protocol ${about.core.protocol}) · ${STATUS[coreStatus]}` : STATUS[coreStatus]}</Fact>
            <Fact label="Web engine">{about?.engine ?? <Pending />}</Fact>
            <Fact label="System">{about?.platform ? [about.platform, about.arch].filter(Boolean).join(' ') : <Pending />}</Fact>
          </tbody>
        </table>
      </Row>
      <Row path={rowPath('about', subpage, 'data-folder')} title="Data folder" description="Where settings, approvals and threads are stored on this computer." highlight={highlight === 'data-folder'}>
        {about?.dataFolder && <p className="srow-text mono">{about.dataFolder}</p>}
        <button type="button" className="btn" onClick={() => void window.mobius.app.openDataFolder()}>Open data folder</button>
      </Row>
    </>
  );
}

/** Settings > Privacy: remove everything Mobius keeps. It sits with privacy, where people look for it, not in About. */
export function RemoveDataRow({ subpage, highlight }: { subpage: string; highlight: string | null | undefined }) {
  if (!window.mobius.app.removeData) return null;
  return (
    <Row path={rowPath('privacy', subpage, 'remove-data')} title="Remove my data" description="Deletes threads, settings, approvals, saved pages, downloaded models and saved API keys, and your Notes and every other file in the Mobius workspace. Mobius then closes. Files you downloaded with the browser are not touched." highlight={highlight === 'remove-data'}>
      <RemoveData />
    </Row>
  );
}

/** Asks twice before removing everything, and says what happened. */
function RemoveData() {
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!asking) return <><button type="button" className="btn" onClick={() => setAsking(true)}>Remove my data…</button>{problem && <span className="field-error" role="alert">{problem}</span>}</>;
  return (
    <span className="clist-confirm" role="group" aria-label="Confirm removing all data">
      <button type="button" className="btn danger" onClick={() => void window.mobius.app.removeData?.().then((r) => { if (!r.ok) { setProblem(r.error); setAsking(false); } })}>Yes, remove everything</button>
      <button type="button" className="btn" onClick={() => setAsking(false)}>Cancel</button>
      {problem && <span className="field-error" role="alert">{problem}</span>}
    </span>
  );
}

/** Servers saved by name, as rows: switch to one or remove it. Save current server… asks for a name in a small sheet. */
export function SavedServers({ current }: { current: string }) {
  const [servers, setServers] = useState<SavedServer[]>([]);
  const [naming, setNaming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const reload = () => void window.mobius.agent.savedServers?.().then(setServers);
  useEffect(reload, []);
  const run = (task: Promise<AgentResult> | undefined, after?: () => void) =>
    void task?.then((r) => {
      setProblem(r.ok ? null : r.error);
      if (r.ok) after?.();
      reload();
    });
  return (
    <div className="saved-servers">
      {servers.length > 0 && (
        <ul className="clist" role="list" aria-label="Saved servers">
          {servers.map((s) => {
            const inUse = `${s.baseUrl}|${s.model}` === current;
            return (
              <li key={s.id} className="clist-item" aria-current={inUse ? 'true' : undefined}>
                <span className="clist-main"><span className="clist-title">{s.name}{inUse ? <span className="badge" data-effect="allow">In use</span> : null}</span><span className="clist-meta">{s.model} · {s.baseUrl}{s.hasKey ? '' : ' · no key'}</span></span>
                <button type="button" className="btn" aria-label={`Use ${s.name}`} onClick={() => run(window.mobius.agent.useServer?.(s.id))}>Use</button>
                <button type="button" className="btn" aria-label={`Remove ${s.name}`} onClick={() => run(window.mobius.agent.removeServer?.(s.id))}>Remove</button>
              </li>
            );
          })}
        </ul>
      )}
      <span className="saved-servers-foot">
        <button type="button" className="btn" onClick={() => setNaming(true)}>Save current server…</button>
      </span>
      {problem && <span className="field-error" role="alert">{problem}</span>}
      {naming && <NameSheet onCancel={() => setNaming(false)} onSave={(name) => run(window.mobius.agent.saveServer?.(name), () => setNaming(false))} />}
    </div>
  );
}

/** A small sheet that asks for a name: the field, then Cancel and Save. Esc cancels; Save stays off until there is a name. */
function NameSheet({ onCancel, onSave }: { onCancel: () => void; onSave: (name: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => d?.close(); }, []);
  return (
    <dialog ref={ref} className="settings-sheet" aria-label="Save the current server"
      onCancel={(e) => { e.preventDefault(); onCancel(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); } }}>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave(name.trim()); }}>
        <h3 className="settings-sheet-title">Save the current server</h3>
        <p className="settings-sheet-text">Keeps its address, its model and, in the system's secret store, its key, so you can switch back to it later.</p>
        <label className="settings-sheet-field"><span>Name</span>
          <input autoFocus aria-label="Name for this server" placeholder="e.g. Work" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="settings-sheet-actions">
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn primary" disabled={name.trim() === ''}>Save</button>
        </div>
      </form>
    </dialog>
  );
}

/** Show, hide and reorder the sidebar's apps. At least one stays, so the sidebar is never empty. */
function SidebarAppsEditor({ value: saved, onChange }: { value: SidebarApp[]; onChange: (apps: SidebarApp[]) => void }) {
  // Search folded into Ctrl+K: a list saved before that may still name it, so it is left out here and dropped on the next change.
  const value: SidebarApp[] = saved.filter((id) => id !== 'search' && isAvailable(id as AppId));
  const hidden = SIDEBAR_APPS.filter((id) => id !== 'search' && !value.includes(id));
  const move = (id: SidebarApp, by: -1 | 1) => {
    const at = value.indexOf(id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= value.length) return;
    const next = [...value];
    [next[at], next[to]] = [next[to]!, next[at]!];
    onChange(next);
  };
  return (
    <ul className="sidebar-apps" aria-label="Pinned apps">
      {[...value, ...hidden].map((id) => {
        const shown = value.includes(id);
        const at = value.indexOf(id);
        return (
          <li key={id} className="sidebar-app" data-hidden={!shown || undefined}>
            <label className="sidebar-app-show">
              <input type="checkbox" checked={shown} disabled={shown && value.length === 1}
                onChange={(e) => onChange(e.target.checked ? [...value, id] : value.filter((v) => v !== id))} />
              <svg viewBox="0 0 20 20" aria-hidden="true" data-app={id}>{APP_ICONS[id as AppId]}</svg>
              <span>{appName(id as AppId)}</span>
            </label>
            {shown && (
              <span className="sidebar-app-order">
                <button type="button" className="strip-btn" aria-label={`Move ${appName(id as AppId)} up`} disabled={at === 0} onClick={() => move(id, -1)}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 12 4-4 4 4" /></svg>
                </button>
                <button type="button" className="strip-btn" aria-label={`Move ${appName(id as AppId)} down`} disabled={at === value.length - 1} onClick={() => move(id, 1)}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4" /></svg>
                </button>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
