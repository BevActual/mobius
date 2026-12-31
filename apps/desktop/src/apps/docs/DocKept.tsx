import { useCallback, useEffect, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { liveTitle } from '../../common/library/notes-state';
import { CheckList } from '../../common/made/MadeParts';
import { useMadeWorld } from '../../common/made/made-data';
import { docChecks, withCheck, type DocCheck } from './doc-checks';

/** A document's checklist kept on the Desk (docs/design/apps-and-the-desk.md): live, and ticked in the document itself. `of` is the document's path. */
export function DocListPart({ of }: { of: string }) {
  const { open } = useMadeWorld();
  const path = of.replace(/^docs\//, '');
  const [read, setRead] = useState<{ of: string; words: string | null } | null>(null);
  const load = useCallback(async () => {
    const got = await window.mobius.docs?.read(path).catch(() => null);
    setRead({ of: path, words: got && !isNotesFailure(got) ? got.content : null });
  }, [path]);
  useEffect(() => {
    void load();
    return window.mobius.docs?.onChanged((c) => { if (!c.path || c.path === path) void load(); });
  }, [load, path]);
  if (read?.of !== path) return null;
  if (read.words === null) return <p className="made-line">The document is not there any more.</p>;
  const title = liveTitle(read.words, path.split('/').at(-1)!.replace(/\.md$/, '')), checks = docChecks(read.words);
  const tick = async (check: DocCheck, done: boolean) => {
    // From the document as it is now; read again when someone else wrote in it between the two.
    for (let tries = 0; tries < 3; tries++) {
      const now = await window.mobius.docs!.read(path);
      const next = isNotesFailure(now) ? null : withCheck(now.content, check, done);
      if (next === null || isNotesFailure(now)) break;
      const saved = await window.mobius.docs!.save(path, next, now.modified);
      if (!isNotesFailure(saved) || !saved.conflict) break;
    }
    await load();
  };
  if (checks.length === 0) return <p className="made-line">There is nothing to tick in it now.</p>;
  return <CheckList rows={checks.map((c) => ({ key: c.text, text: c.text, done: c.done }))} where="docs" name={title} onTick={(i, done) => void tick(checks[i]!, done)} onOpen={() => open({ app: 'docs', path, title })} />;
}
