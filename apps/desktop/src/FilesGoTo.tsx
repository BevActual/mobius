import { useEffect, useMemo, useState } from 'react';
import { Button, Dialog, TextField } from './ui';
import { folderNamed, typedFolderParts } from './files-view';

/** The folders in a workspace folder, by name. */
async function foldersIn(folder: string): Promise<string[] | null> {
  const got = await window.mobius.files?.list(folder).catch(() => null);
  return got && 'entries' in got ? got.entries.filter((e) => e.type === 'folder').map((e) => e.name) : null;
}

/**
 * Go to folder, as Finder's ⌘⇧G: type a path in the workspace ("notes/P2 build", "/docs", "../Receipts" from here),
 * with the folders that fit the last part offered under it; parts match in any case, and a top folder by the app name
 * it shows as. Opens the folder, or says which part is not there.
 */
export function GoToFolderDialog({ here, shownAs, onGo, onClose }: { here: string; shownAs: (name: string) => string; onGo: (path: string) => void; onClose: () => void }) {
  const [text, setText] = useState(here ? `${here}/` : '');
  const [problem, setProblem] = useState<string | null>(null);
  const [offered, setOffered] = useState<string[]>([]);
  // What the last part is being typed into, and what of it is typed.
  const { parent, start } = useMemo(() => {
    const relative = !/^[/~]|^workspace(\/|$)/i.test(text.trim()) && here && text.trim().startsWith('..');
    const full = relative ? `${here}/${text}` : text;
    const cut = full.lastIndexOf('/');
    return { parent: cut >= 0 ? full.slice(0, cut) : '', start: cut >= 0 ? full.slice(cut + 1) : full };
  }, [text, here]);
  useEffect(() => {
    let live = true;
    void (async () => {
      const folder = await resolve(parent);
      const names = folder === null ? [] : (await foldersIn(folder)) ?? [];
      const s = start.trim().toLocaleLowerCase();
      if (live) setOffered(names.filter((n) => !s || n.toLocaleLowerCase().startsWith(s) || shownAs(n).toLocaleLowerCase().startsWith(s)).slice(0, 8));
    })();
    return () => { live = false; };
  }, [parent, start]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The workspace path a typed path means, part by part, or null with the problem set. */
  async function resolve(typed: string, say = false): Promise<string | null> {
    const parts = typedFolderParts(typed);
    if (!parts) { if (say) setProblem('That is above the workspace.'); return null; }
    let at = '';
    for (const part of parts) {
      const names = await foldersIn(at);
      const found = names ? folderNamed(names, part, at ? undefined : shownAs) : null;
      if (!found) { if (say) setProblem(`There is no folder “${part}” in ${at ? at.split('/').map((p, i) => (i === 0 ? shownAs(p) : p)).join(' › ') : 'Workspace'}.`); return null; }
      at = at ? `${at}/${found}` : found;
    }
    return at;
  }
  const go = async () => {
    const relative = here && text.trim().startsWith('..') ? `${here}/${text}` : text;
    const to = await resolve(relative, true);
    if (to !== null) onGo(to);
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Go to folder" className="files-goto-dialog"
      description="Type a folder in your workspace, such as notes/Projects. The folders that fit are listed as you type."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" onClick={() => void go()}>Go</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <TextField label="Folder" value={text} onChange={(v) => { setText(v); setProblem(null); }} spellCheck={false} autoFocus autoComplete="off" />
      </form>
      {problem && <p className="files-goto-problem" role="alert">{problem}</p>}
      {offered.length > 0 && (
        <ul className="files-goto-list" aria-label="Folders">
          {offered.map((n) => (
            <li key={n}><button type="button" onClick={() => { const base = text.slice(0, text.lastIndexOf('/') + 1); setText(`${base}${n}/`); setProblem(null); }}>{parent ? n : shownAs(n)}</button></li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
