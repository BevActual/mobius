import { useEffect, useState } from 'react';
import type { NotesState } from '../common/library/useNotes';
import { onWordsKept, showVersion, type WordsKept } from '../common/library/words-kept';
import { UndoToast } from '../ui';

const SHOWN_S = 20;
const called = (name: string) => `“${name.length > 40 ? `${name.slice(0, 39).trimEnd()}…` : name}”`;

/** Another program wrote over a page and the person's words were put aside: one line, with a way to them. */
export function WordsKeptToast({ onOpen }: { /** Opens a file of the workspace in its app. */ onOpen: (file: string) => void }) {
  const [kept, setKept] = useState<WordsKept | null>(null);
  useEffect(() => onWordsKept(setKept), []);
  useEffect(() => {
    if (!kept) return undefined;
    // It can happen while they are in the other program: the time it stands counts only when they are here.
    let left = SHOWN_S;
    const t = window.setInterval(() => { if (document.hasFocus() && --left <= 0) setKept(null); }, 1000);
    return () => window.clearInterval(t);
  }, [kept]);
  if (!kept) return null;
  const open = () => {
    setKept(null);
    if (kept.copy) { onOpen(kept.copy); return; }
    onOpen(kept.file);
    if (kept.version !== undefined) showVersion(kept.file, kept.version);
  };
  return <UndoToast text={`Another program changed ${called(kept.name)}. ${kept.copy ? 'Your version is kept.' : 'Your words are kept.'}`} undoLabel="Show" onUndo={open} onDismiss={() => setKept(null)} />;
}

/** The question of which version to keep, for the apps with no place of their own for it (Notes, Docs and Slides have
 *  one over the page): without it, nothing more would be saved and nobody told. */
export function WhichVersion({ stores }: { stores: readonly NotesState[] }) {
  const asking = stores.find((s) => s.status === 'conflict' && s.page);
  if (!asking) return null;
  return <UndoToast key={`${asking.kind}/${asking.page!.path}`} text={`${called(asking.page!.title)} was changed somewhere else too.`} openLabel="Use that version" onOpen={() => void asking.resolve(false)} undoLabel="Keep mine" onUndo={() => void asking.resolve(true)} />;
}
