import { useEffect, useState } from 'react';
import { useUpdates } from './useUpdates';

/** A small notice in the toolbar once an update is downloaded: Mobius never interrupts with a dialog for it. */
export function UpdateNotice() {
  const { info, restart } = useUpdates();
  if (info.state !== 'ready') return null;
  return (
    <button type="button" className="update-notice" title={info.status} onClick={() => void restart()}>
      <span className="update-dot" aria-hidden="true" />
      {info.problem ? 'The update did not start · Try again' : 'Update available · Restart to install'}
    </button>
  );
}

let hidden = false;
/** An update opened what was here without a copy of it: said until it is pressed away, and again at the next start until there is one. */
export function NoCopyNotice() {
  const [shown, setShown] = useState(false);
  useEffect(() => { void window.mobius.app.about().then((a) => setShown(a.uncopied === true && !hidden)).catch(() => undefined); }, []);
  if (!shown) return null;
  return (
    <button type="button" className="update-notice" onClick={() => { hidden = true; setShown(false); }}
      title="Mobius copies your settings, accounts, lists and threads before a new version first opens them. That did not work this time: the disk may be full. Nothing is lost, but there is no copy to go back to. Make some room, and Mobius tries again the next time it starts. Click to hide this.">
      <span className="update-dot" aria-hidden="true" />
      No copy was made before this update
    </button>
  );
}

let lateHidden = false;
/** Backups are on and there has been none for a week: a backup nobody knows has stopped is no backup. */
export function NoBackupNotice() {
  const [why, setWhy] = useState<string | null>(null);
  useEffect(() => {
    const look = () => void window.mobius.backup?.state().then((s) => setWhy(s.late && !lateHidden ? s.error ?? 'Mobius was not open at night.' : null)).catch(() => undefined);
    look();
    return window.mobius.backup?.onChange(look);
  }, []);
  if (why === null) return null;
  return (
    <button type="button" className="update-notice" title={`${why} Settings, Storage and backup, shows when the last one was made. Click to hide this.`} onClick={() => { lateHidden = true; setWhy(null); }}>
      <span className="update-dot" aria-hidden="true" />
      No backup for a week
    </button>
  );
}
