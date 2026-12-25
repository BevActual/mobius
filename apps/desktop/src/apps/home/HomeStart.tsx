import { useState } from 'react';
import type { AgentConfigureRequest, AgentResult, AgentSettings } from '@mobius/shared';
import { appName, type AppId } from '../../apps';
import { APP_ICONS } from '../../common/basics/Rail';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { FirstRunModels } from '../../settings/ProviderKeys';
import './desk-start.css';

/**
 * Home for someone starting out: their apps, to open one now, and, with no AI chosen, the offer to choose one. The
 * apps work without it, so it is one row among the rest and never takes Home over.
 */
export function DeskStart({ apps, onOpenApp, onAllApps, ai }: {
  apps: readonly AppId[];
  onOpenApp: (app: AppId) => void;
  onAllApps: () => void;
  /** No AI answers yet; `failed` when one was chosen and could not be set up. */
  ai: { settings: AgentSettings; failed: boolean; onSave: (request: AgentConfigureRequest) => Promise<AgentResult>; onSetup: () => void } | null;
}) {
  // One that stopped working is the person's to choose again: the list is open from the start.
  const [choosing, setChoosing] = useState(ai?.failed === true);
  return (
    <>
      <div className="desk-group" role="group" aria-label="Open an app">
        <h3 className="desk-head">Open an app</h3>
        <ul className="desk-apps" role="list">
          {apps.map((id) => (
            <li key={id}>
              <button type="button" className="desk-app" onClick={() => onOpenApp(id)}>
                <svg viewBox="0 0 20 20" aria-hidden="true" className="desk-app-icon" data-app={id}>{APP_ICONS[id]}</svg>
                <span>{appName(id)}</span>
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="desk-app" aria-haspopup="dialog" onClick={onAllApps}>
              <svg viewBox="0 0 20 20" aria-hidden="true" className="desk-app-icon"><path d="M5 5h3v3H5zM12 5h3v3h-3zM5 12h3v3H5zM12 12h3v3h-3z" /></svg>
              <span>All apps</span>
            </button>
          </li>
        </ul>
      </div>
      {ai && (
        <div className="desk-group" role="group" aria-label="Choose an AI">
          <ul className="desk-rows">
            <li className="desk-row" data-connect>
              <MobiusMark size={20} className="desk-glyph desk-start-mark" />
              <span className="desk-stack">
                <span className="desk-name">{ai.failed ? 'The AI you chose could not be set up' : 'Choose the AI behind Mobius'}</span>
                <span className="desk-sub">{ai.failed ? 'Choose it again, or pick another. Your apps work without one.' : 'Your apps work without one, so this can wait.'}</span>
              </span>
              <button type="button" className="desk-act" onClick={ai.onSetup}>Set up Mobius</button>
              <button type="button" className="desk-act" data-primary aria-expanded={choosing} onClick={() => setChoosing((c) => !c)}>{choosing ? 'Close' : 'Choose an AI'}</button>
            </li>
          </ul>
          {choosing && <div className="desk-start-models"><FirstRunModels settings={ai.settings} onSave={ai.onSave} /></div>}
        </div>
      )}
    </>
  );
}
