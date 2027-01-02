import type { CodeState } from './useCode';

/** The open project's folder is gone from its place and was not found beside it: nothing typed is lost, and both ways on are here. */
export function CodeLost({ code }: { code: CodeState }) {
  if (!code.lost) return null;
  const { name, typed, note } = code.lost;
  return (
    <p className="tasks-message code-lost" role="alert">
      The folder of {name} isn’t where it was: it was moved, renamed or deleted.{typed ? ' What you typed is still here, not saved.' : ''}
      {' '}<button type="button" className="btn" title="Choose the folder where this project is now, and go on there" onClick={() => void code.findLost()}>Choose its folder…</button>
      {typed && <>{' '}<button type="button" className="btn" title="Save what you typed in a folder you choose; nothing there is written over" onClick={() => void code.copyLost()}>Save a copy…</button></>}
      {note && <span className="code-lost-note">{note}</span>}
    </p>
  );
}
