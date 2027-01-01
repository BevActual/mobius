import { Component, type ErrorInfo, type ReactNode } from 'react';
import { EmptyState } from '../common/basics/EmptyState';
import { WindowButtons } from '../ui/WindowButtons';

interface Failed { failed: boolean; resetKey: unknown }

/**
 * Keeps an error in one part of the window inside that part. React takes the whole window away when anything in it fails
 * to draw and nothing catches it; with this around it, only that part goes, and `fallback` stands in its place.
 *
 * It tries again by itself once `resetKey` changes (another app or another document shown), so a part that failed on one
 * thing is not kept from the next. What an app holds in a hook of App's (the open page and its text) is above this, so it
 * is still there, and still saved, when the app comes back.
 */
export class Boundary extends Component<{
  /** What failed, for the log: "Docs". */
  name: string;
  children: ReactNode;
  /** What stands in the part's place, given a way to try again; nothing when left out. */
  fallback?: (again: () => void) => ReactNode;
  resetKey?: unknown;
  onFailed?: () => void;
}, Failed> {
  override state: Failed = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<Failed> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: { resetKey?: unknown }, state: Failed): Failed | null {
    return props.resetKey === state.resetKey ? null : { failed: false, resetKey: props.resetKey };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`[mobius] ${this.props.name} could not draw`, error, info.componentStack);
    this.props.onFailed?.();
  }

  private readonly again = (): void => this.setState({ failed: false });

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback?.(this.again) ?? null : this.props.children;
  }
}

/** An app, Settings or the Mobius panel, with a page in its place that says it stopped and opens it again. */
export function AppBoundary({ name, app, resetKey, onHome, children }: {
  name: string;
  /** The app whose icon the page shows. */
  app?: string;
  resetKey?: unknown;
  /** The way out when trying again does not help; left out where there is none (Home itself). */
  onHome?: () => void;
  children: ReactNode;
}) {
  return (
    <Boundary name={name} resetKey={resetKey} fallback={(again) => (
      <div className="app-stopped" role="alert">
        <EmptyState {...(app ? { app } : {})} title={`${name} ran into a problem`} line="The rest of Mobius still works."
          action={{ label: `Open ${name} again`, run: again }}
          {...(onHome ? { also: { label: 'Go to the Desk', run: onHome } } : {})} />
      </div>
    )}>{children}</Boundary>
  );
}

/** The whole window, when what failed is in the frame every app shares: a page with a way back, never a blank window. */
export function WindowBoundary({ children }: { children: ReactNode }) {
  return (
    <Boundary name="The window" fallback={() => (
      <div className="app-stopped window-stopped" role="alert">
        {/* The title row went with the rest: the window can still be moved, minimised and closed. */}
        <div className="window-stopped-bar" data-tauri-drag-region><WindowButtons /></div>
        <EmptyState title="Mobius ran into a problem" line="Your saved files are safe. Reload the window to carry on."
          action={{ label: 'Reload window', run: () => window.location.reload() }} />
      </div>
    )}>{children}</Boundary>
  );
}
