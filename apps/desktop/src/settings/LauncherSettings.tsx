import { useState } from 'react';
import { describeCombo, settleBindings } from '@mobius/shared';
import { readQuicklinks, readSaved, readSnippets, writeQuicklinks, writeSaved, writeSnippets } from '../launcher-commands';
import { readShortcuts, writeShortcuts, type Shortcut } from '../launcher-shortcuts';
import { clipboardHistoryOn, setClipboardHistory } from '../launcher-clipboard';
import { BUILT_IN_FALLBACKS, SEARCH_ENGINES, fallbackName, moveFallback, readFallbacks, writeFallbacks, type FallbackSettings, type SearchEngine } from '../launcher-fallbacks';
import { Select } from '../ui';
import { WIDGETS, moveWidget, readWidgets, writeWidgets, type WidgetChoice } from '../launcher-widgets';
import { settingPath } from './manifest';
import { Empty, Row } from './primitives';
import { Toggle, type SectionProps } from './sections';


/** A list kept on this computer, each with Remove. Read from its store on every draw, so it is never out of date. */
function KeptList<T>({ label, read, write, idOf, nameOf, subOf, empty }: { label: string; read: () => T[]; write: (list: T[]) => void; idOf: (item: T) => string; nameOf: (item: T) => string; subOf: (item: T) => string; empty: string }) {
  const [, redraw] = useState(0);
  const list = read();
  if (list.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="slist" aria-label={label}>
      {list.map((item) => (
        <li key={idOf(item)} className="slist-item">
          <div className="slist-main">
            <span>{nameOf(item)}</span>
            <span className="slist-sub">{subOf(item)}</span>
          </div>
          <button type="button" className="btn" aria-label={`Remove ${nameOf(item)}`} onClick={() => { write(read().filter((other) => idOf(other) !== idOf(item))); redraw((n) => n + 1); }}>Remove</button>
        </li>
      ))}
    </ul>
  );
}

/** Every widget, in the launcher's order, each with its switch and Up and Down. */
function WidgetList() {
  const [choices, setChoices] = useState<WidgetChoice[]>(readWidgets);
  const keep = (next: WidgetChoice[]) => { setChoices(next); writeWidgets(next); };
  return (
    <ul className="slist" aria-label="Widgets">
      {choices.map((c, i) => {
        const w = WIDGETS.find((x) => x.id === c.id)!;
        return (
          <li key={c.id} className="slist-item">
            <div className="slist-main">
              <span>{w.label}</span>
              <span className="slist-sub">{w.description}</span>
            </div>
            <button type="button" className="btn" aria-label={`Move ${w.label} up`} disabled={i === 0} onClick={() => keep(moveWidget(choices, c.id, -1))}>Up</button>
            <button type="button" className="btn" aria-label={`Move ${w.label} down`} disabled={i === choices.length - 1} onClick={() => keep(moveWidget(choices, c.id, 1))}>Down</button>
            <Toggle label={w.label} checked={c.on} onChange={(on) => keep(choices.map((x) => (x.id === c.id ? { ...x, on } : x)))} />
          </li>
        );
      })}
    </ul>
  );
}

/** Fallbacks, in the launcher's order, each with its switch and Up and Down; then the search engine. */
function FallbackRows({ path, highlight }: { path: (row: string) => string; highlight?: string | null | undefined }) {
  const links = readQuicklinks();
  const [settings, setSettings] = useState<FallbackSettings>(() => readFallbacks(links));
  const keep = (next: FallbackSettings) => { setSettings(next); writeFallbacks(next); };
  const { choices } = settings;
  const about = (id: string) => BUILT_IN_FALLBACKS.find((f) => f.id === id)?.description ?? links.find((l) => `ql:${l.id}` === id)?.url ?? '';
  return (
    <>
      <Row path={path('launcher-fallbacks')} title="When nothing matches" description="When nothing in your apps matches what you typed, the launcher offers these, in this order. Enter runs the first. Quicklinks with {query} in their address can be fallbacks too." highlight={highlight === 'launcher-fallbacks'}>
        <ul className="slist" aria-label="Fallbacks">
          {choices.map((c, i) => {
            const name = fallbackName(c.id, links);
            return (
              <li key={c.id} className="slist-item">
                <div className="slist-main">
                  <span>{name}</span>
                  <span className="slist-sub">{about(c.id)}</span>
                </div>
                <button type="button" className="btn" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => keep({ ...settings, choices: moveFallback(choices, c.id, -1) })}>Up</button>
                <button type="button" className="btn" aria-label={`Move ${name} down`} disabled={i === choices.length - 1} onClick={() => keep({ ...settings, choices: moveFallback(choices, c.id, 1) })}>Down</button>
                <Toggle label={name} checked={c.on} onChange={(on) => keep({ ...settings, choices: choices.map((x) => (x.id === c.id ? { ...x, on } : x)) })} />
              </li>
            );
          })}
        </ul>
      </Row>
      <Row path={path('search-engine')} title="Search engine" description="The engine Search the web opens in the Browser." highlight={highlight === 'search-engine'}>
        <Select label="Search engine" hideLabel value={settings.engine} onChange={(engine: SearchEngine) => keep({ ...settings, engine })} choices={SEARCH_ENGINES.map((e) => ({ value: e.id, label: e.label }))} />
      </Row>
    </>
  );
}

const shortcutId = (s: Shortcut) => `${s.target.type}:${s.target.ref}`;
const shortcutSub = (s: Shortcut) => [s.alias ? `Type “${s.alias}”` : '', s.key ? describeCombo(s.key, window.mobius.platform) : ''].filter(Boolean).join(' · ');

/**
 * Settings › Mobius › Launcher: its keys, clipboard history, and everything you made in it (quicklinks, snippets,
 * saved commands, aliases and keys), each with Remove. They are made in the launcher itself, where they are used.
 */
export function LauncherSection({ subpage, highlight, preferences, onGo }: SectionProps) {
  const [clipOn, setClipOn] = useState(clipboardHistoryOn);
  const path = (row: string) => settingPath('launcher', subpage, row);
  const bindings = settleBindings(preferences.keybindings);
  if (subpage === 'keys') {
    const anywhere = bindings.launcherAnywhere ? describeCombo(bindings.launcherAnywhere, window.mobius.platform) : 'off';
    return (
      <Row path={path('launcher-keys')} title="Keys" description="The launcher opens with these keys: the first in Mobius, the second over any app, even when Mobius is in the background." highlight={highlight === 'launcher-keys'}>
        <p className="srow-text">In Mobius: <kbd>{describeCombo(bindings.launcher, window.mobius.platform)}</kbd>. From anywhere: <kbd>{anywhere}</kbd>.</p>
        <button type="button" className="btn" onClick={() => onGo?.('keyboard', 'shortcuts', 'launcher-anywhere')}>Change Keys…</button>
      </Row>
    );
  }
  if (subpage === 'widgets') {
    return (
      <Row path={path('launcher-widgets')} title="Widgets" description="Small cards at the top of the launcher while nothing is typed. Each opens where it points. Turn them on or off, and move them to set the order." highlight={highlight === 'launcher-widgets'}>
        <WidgetList />
      </Row>
    );
  }
  if (subpage === 'fallbacks') return <FallbackRows path={path} highlight={highlight} />;
  if (subpage === 'clipboard') {
    return (
      <Row path={path('clipboard-history')} title="Clipboard history" description="Text you copied lately, anywhere on this computer: type “clipboard” or “cb” in the launcher. Kept in memory only, the last 50, and never sent anywhere." highlight={highlight === 'clipboard-history'}>
        <Toggle label="Clipboard history" checked={clipOn} onChange={(on) => { setClipboardHistory(on); setClipOn(on); }} />
        {clipOn && window.mobius?.clipboard && <button type="button" className="btn" onClick={() => void window.mobius.clipboard?.clear()}>Clear History</button>}
      </Row>
    );
  }
  if (subpage === 'quicklinks') {
    return (
      <Row path={path('quicklinks')} title="Quicklinks" description="A web address under a short name, with {query} where words typed after it go. Make one in the launcher: “quicklink name address”." highlight={highlight === 'quicklinks'}>
        <KeptList label="Quicklinks" read={readQuicklinks} write={writeQuicklinks} idOf={(l) => l.id} nameOf={(l) => l.name} subOf={(l) => l.url} empty="No quicklinks yet." />
      </Row>
    );
  }
  if (subpage === 'snippets') {
    return (
      <Row path={path('snippets')} title="Snippets" description="Text you paste often, under a name. Make one in the launcher: “snippet name: text”." highlight={highlight === 'snippets'}>
        <KeptList label="Snippets" read={readSnippets} write={writeSnippets} idOf={(s) => s.id} nameOf={(s) => s.name} subOf={(s) => (s.text.length > 80 ? `${s.text.slice(0, 80)}…` : s.text)} empty="No snippets yet." />
      </Row>
    );
  }
  if (subpage === 'commands') {
    return (
      <Row path={path('saved-commands')} title="Saved commands" description="Questions you asked about a selection and kept under a name, to run on the next selection." highlight={highlight === 'saved-commands'}>
        <KeptList label="Saved commands" read={readSaved} write={writeSaved} idOf={(c) => c.id} nameOf={(c) => c.label} subOf={(c) => c.instruction} empty="No saved commands yet. Ask about a selection in the launcher, then choose Save as a command." />
      </Row>
    );
  }
  return (
    <Row path={path('aliases')} title="Aliases and keys" description="A short word to type, or keys to press, for an app, a place or a command. Give one from a row's actions in the launcher (Shift+Enter)." highlight={highlight === 'aliases'}>
      <KeptList label="Aliases and keys" read={readShortcuts} write={writeShortcuts} idOf={shortcutId} nameOf={(s) => s.label} subOf={shortcutSub} empty="No aliases or keys yet." />
    </Row>
  );
}
