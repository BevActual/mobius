import type { ReactNode } from 'react';
import { APP_ICONS } from './Rail';
import { Starts, type Start } from '../library/StartChoices';
import { KeyCaps } from '../../ui/Tooltip';

export interface EmptyStateProps {
  /** The app whose icon and colour it shows (an app id, such as `docs`), or an icon of its own. */
  app?: string;
  icon?: ReactNode;
  /** What is missing, in a few words: "No documents yet". */
  title: string;
  /** One line on what to do, or what the app is for. */
  line?: string;
  /** The one action, as "New document", and its shortcut ("Ctrl+N"), drawn as key caps under it. */
  action?: { label: string; run: () => void; keys?: string };
  /** The region's name for screen readers; the title when not given. */
  label?: string;
  /** A second, quieter way to start (Cards: "Bring in Anki decks…"), shown as a link under the action. */
  also?: { label: string; run: () => void };
  /** Things a new one can start from, each with a small picture, under the action. */
  starts?: readonly Start[];
  /** What stands over them; "Or start from" when not given. */
  startsLabel?: string;
  /** Still finding out whether there is anything to open: nothing is said until it is known. */
  waiting?: boolean;
}

/**
 * What an app shows when there is nothing to show: its icon, a bold title, one grey line, and the one thing to do next,
 * as macOS apps do. Every app uses this one, so empty places look and read the same everywhere.
 */
export function EmptyState({ app, icon, title, line, action, label, also, starts, startsLabel = 'Or start from', waiting }: EmptyStateProps) {
  if (waiting) return null;
  const glyph = icon ?? (app ? APP_ICONS[app] : null);
  // With things to start from in view, "Start a new one." says nothing more.
  const said = shownLine(title, line);
  const needed = !(starts?.length && said === 'Start a new one.');
  return (
    <section className="empty-state" data-starts={starts?.length ? true : undefined} aria-label={label ?? title} data-app={app}>
      {glyph && (
        <span className="empty-state-icon" aria-hidden="true" style={app ? { background: `var(--app-${app})` } : undefined}>
          <svg viewBox="0 0 20 20">{glyph}</svg>
        </span>
      )}
      <h2 className="empty-state-title">{title}</h2>
      {said && needed && <p className="empty-state-line">{said}</p>}
      {action && <button type="button" className="btn primary empty-state-action" onClick={action.run} aria-keyshortcuts={action.keys}>{action.label}</button>}
      {action?.keys && <KeyCaps keys={action.keys} className="empty-state-keys" />}
      {also && <button type="button" className="btn quiet empty-state-also" onClick={also.run}>{also.label}</button>}
      {starts && starts.length > 0 && <Starts starts={starts} label={startsLabel} />}
    </section>
  );
}

/** With nothing made yet ("No documents yet"), there is nothing on the left to choose: "Choose one on the left, or start a new one." becomes "Start a new one." */
export function shownLine(title: string, line: string | undefined): string | undefined {
  if (!line || !/ yet$/.test(title)) return line;
  const m = /^Choose [^,]* on the left, or (.+)$/.exec(line);
  return m ? m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1) : line;
}
