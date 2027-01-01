import { useCallback, useEffect, useState } from 'react';
import type { LocalModel } from '@mobius/shared';
import { Button, Select } from '../ui';
import { copyNames, parseTest } from '../apps/lab/test-format';
import { Row } from './primitives';

/** How a model did in Lab's test of this job, where it was tested: the newest result any page of Lab has of it. */
async function tested(id: string): Promise<{ right: number; of: number } | null> {
  const lab = window.mobius.lab, folders = await lab?.list();
  if (!lab || !Array.isArray(folders)) return null;
  const pages = folders.flatMap((f) => f.pages).sort((a, b) => b.modified - a.modified).slice(0, 50);
  for (const p of pages) {
    const got = await lab.read(p.path);
    const mine = 'content' in got ? parseTest(got.content)?.results.find((r) => r.id === id && !r.message) : undefined;
    if (mine) return { right: mine.right, of: mine.said.length };
  }
  return null;
}

/** Sorting mail (Settings, Models, Smaller jobs): the chat's own model, or one on this computer. */
export function MailModelRow({ path, highlight, chosen, onChoose, onLab }: { path: string; highlight: boolean; chosen: string; onChoose: (model: string) => void; onLab?: () => void }) {
  const [models, setModels] = useState<LocalModel[] | null>(null), [score, setScore] = useState<{ right: number; of: number } | null>(null);
  const load = useCallback(() => void window.mobius.models.local().then((l) => setModels(l.map((e) => e.model)), () => setModels([])), []);
  useEffect(() => { load(); return window.mobius.models.onEvent((e) => { if (e.kind === 'download' && e.state === 'finished') load(); }); }, [load]);
  const id = chosen.replace(/^local\|/, '');
  useEffect(() => { let here = true; setScore(null); if (id) void tested(id).then((s) => { if (here) setScore(s); }, () => {}); return () => { here = false; }; }, [id]);
  const gone = !!id && models !== null && !models.some((m) => m.id === id);
  const about = gone ? 'The model chosen for this isn’t on this computer any more. Choose another.' : score ? `It got ${score.right} of ${score.of} right in Lab’s test.` : id ? 'Runs on this computer when you ask Mobius to sort your mail.' : 'Which group each mail goes in when you ask Mobius to sort your mail.';
  const names = copyNames((models ?? []).map((m) => m.id));
  return (
    <Row path={path} title="Sorting mail" description={about} highlight={highlight}>
      <div className="srow-pair">
      {models === null ? <span className="srow-text" role="status">Loading models…</span>
        : <Select label="Model for sorting mail" hideLabel value={id ? chosen : 'none'} onChange={(v) => onChoose(v === 'none' ? '' : v)}
          choices={[{ value: 'none', label: 'Same as chat' }, ...models.map((m) => ({ value: `local|${m.id}`, label: names.get(m.id)?.whole ?? m.file })), ...(gone ? [{ value: chosen, label: 'Not on this computer' }] : [])]} />}
      {onLab && <Button onClick={onLab}>{score ? 'Open Lab' : 'Test in Lab'}</Button>}
      </div>
    </Row>
  );
}
