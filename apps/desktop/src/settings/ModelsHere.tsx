import { useEffect, useState } from 'react';
import type { LocalEntry, RuntimeSnapshot } from '@mobius/shared';
import { formatBytes, modelTitle } from './models-format';
import type { SectionId } from './manifest';

/**
 * The models kept on this computer, as cards on Settings › Models: each one's name, its size and whether it runs now.
 * Running, stopping and finding more are on their own page, which every card opens.
 */
export function ModelsHere({ onGo }: { onGo?: (id: SectionId, subpage?: string, row?: string) => void }) {
  const [local, setLocal] = useState<LocalEntry[]>([]);
  const [runtime, setRuntime] = useState<RuntimeSnapshot['runtime']>(null);
  useEffect(() => {
    let live = true;
    const list = () => void window.mobius.models.local().then((l) => { if (live) setLocal(Array.isArray(l) ? l : []); }, () => undefined);
    list();
    void window.mobius.models.status().then((s) => { if (live) setRuntime(s?.runtime ?? null); }, () => undefined);
    const off = window.mobius.models.onEvent((event) => {
      if (event.kind === 'runtime') setRuntime(event.snapshot.runtime);
      else if (event.kind === 'download' && event.state !== 'started') list();
    });
    return () => { live = false; off(); };
  }, []);
  const says = (id: string) => (runtime?.modelId !== id ? '' : runtime.state === 'ready' ? 'Running now' : runtime.state === 'resting' ? 'Resting' : runtime.state === 'starting' || runtime.state === 'waking' ? 'Loading' : '');
  return (
    <div className="job-cards">
      {local.map(({ model }) => (
        <button key={model.id} type="button" className="job-card model-here" onClick={() => onGo?.('local', 'local', 'local-models')}>
          <b>{modelTitle(model).name}</b>
          <span>{[says(model.id), formatBytes(model.size)].filter(Boolean).join(' · ')}</span>
          {runtime?.modelId === model.id && runtime.usingForAssistant && <span>Talk and work</span>}
        </button>
      ))}
      <button type="button" className="job-card model-here model-find" onClick={() => onGo?.('local', 'local', 'find-models')}>+ Find models</button>
    </div>
  );
}
