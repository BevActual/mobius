import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { CONTEXT_SIZES, AUTOMATIC_CONTEXT, type EngineStatus, type Hardware, type LocalEntry, type ModelsEvent, type Recommendation, type RuntimeSnapshot } from '@mobius/shared';
import { usePreferences } from '../common/basics/usePreferences';
import { Empty, Row } from './primitives';
import { Select } from '../ui';
import { compactCount, fitText, formatBytes, hardwareSummary, modelTitle, paramsText, percent } from './models-format';
import { useAgentSettings } from '../mobius/useAgentSettings';

interface DownloadState {
  repo: string;
  file: string;
  done: number;
  total: number;
  error: string | null;
  running: boolean;
}

interface EngineProgress { done: number; total: number }

/** The engine models run on: what is there, and installing or updating Mobius's own. */
function useEngine(onInstalled: () => void) {
  const [status, setStatus] = useState<EngineStatus | null>(null);
  const [progress, setProgress] = useState<EngineProgress | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const live = useRef(true);
  // Right after Mobius starts, the core may not be ready to answer yet: ask again for a little while.
  const refresh = useCallback(() => {
    const ask = (tries: number) =>
      void window.mobius.models.engine().then((s) => {
        if (!live.current) return;
        if (s !== null) setStatus(s);
        else if (tries > 0) setTimeout(() => ask(tries - 1), 1000);
      });
    ask(20);
  }, []);
  useEffect(() => {
    live.current = true;
    refresh();
    const off = window.mobius.models.onEvent((event: ModelsEvent) => {
      if (!live.current || event.kind !== 'engine') return;
      if (event.state === 'started') setProgress({ done: 0, total: 0 });
      else if (event.state === 'progress') setProgress({ done: event.done ?? 0, total: event.total ?? 0 });
      else setProgress(null);
    });
    return () => {
      live.current = false;
      off();
    };
  }, [refresh]);
  const install = useCallback(async () => {
    setProblem(null);
    setNote(null);
    setProgress({ done: 0, total: 0 });
    const result = await window.mobius.models.installEngine();
    if (!live.current) return;
    setProgress(null);
    if (result.ok) setNote(result.upToDate ? 'Up to date.' : null);
    else if (result.error !== 'cancelled') setProblem(result.error);
    refresh();
    onInstalled();
  }, [refresh, onInstalled]);
  return { status, progress, note, problem, install, refresh, cancel: () => void window.mobius.models.cancelEngine() };
}

/** "CUDA0: NVIDIA GeForce RTX 4080 Laptop GPU (12281 MiB, 11000 MiB free)" -> "NVIDIA GeForce RTX 4080 Laptop GPU". */
const deviceName = (device: string) => device.replace(/^[A-Za-z]+\d*:\s*/, '').replace(/\s*\(.*\)\s*$/, '');

function EngineRow({ engine }: { engine: ReturnType<typeof useEngine> }) {
  const { status, progress } = engine;
  if (status === null) return <p className="srow-text">Looking…</p>;
  const mine = status.installed;
  const usingOther = status.using && status.using.source !== 'mobius' ? status.using : null;
  return (
    <div className="engine">
      {mine ? (
        <p className="srow-text">
          <strong>llama.cpp {mine.tag}</strong> · {mine.label}
          <br />
          {mine.devices.length > 0 ? `Runs on ${mine.devices.map(deviceName).join(', ')}.` : 'It found no graphics card it can use, so models run on the processor.'}
        </p>
      ) : (
        <p className="srow-text">Not installed.{usingOther ? ` Mobius is using the llama-server at ${usingOther.path}.` : ''}</p>
      )}
      {progress ? (
        <div className="engine-progress">
          <progress aria-label="Engine download" max={100} value={percent(progress.done, progress.total)} />
          <span className="srow-text">{progress.total > 0 ? `${formatBytes(progress.done)} of ${formatBytes(progress.total)}` : 'Finding the build for this computer…'}</span>
          <button type="button" className="btn" onClick={engine.cancel}>Cancel</button>
        </div>
      ) : !status.supported ? (
        <p className="srow-text">Mobius can install its engine on 64-bit Windows for now. Elsewhere, install llama.cpp and Mobius will find llama-server.</p>
      ) : mine ? (
        <button type="button" className="btn" onClick={() => void engine.install()}>Check for an update</button>
      ) : (
        <button type="button" className="btn primary" onClick={() => void engine.install()}>Install llama.cpp for {status.recommended}</button>
      )}
      {engine.note && <p className="srow-text" role="status">{engine.note}</p>}
      {engine.problem && <p className="field-error" role="alert">{engine.problem}</p>}
    </div>
  );
}

type Search = { state: 'idle' } | { state: 'searching' } | { state: 'done'; results: Recommendation[]; query: string } | { state: 'failed'; error: string };

function useModels() {
  const [hardware, setHardware] = useState<Hardware | null>(null);
  const [local, setLocal] = useState<LocalEntry[]>([]);
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>({ binary: null, runtime: null });
  const [download, setDownload] = useState<DownloadState | null>(null);
  const [search, setSearch] = useState<Search>({ state: 'idle' });
  const [problem, setProblem] = useState<string | null>(null);
  const live = useRef(true);

  const refreshLocal = useCallback(async () => {
    const entries = await window.mobius.models.local();
    // Only a list is a list: a failure or a late answer leaves none, never a page that cannot draw.
    if (live.current) setLocal(Array.isArray(entries) ? entries : []);
  }, []);

  useEffect(() => {
    live.current = true;
    void window.mobius.models.hardware().then((h) => live.current && setHardware(h));
    void window.mobius.models.status().then((s) => live.current && setSnapshot(s && typeof s === 'object' && 'runtime' in s ? s : { binary: null, runtime: null }));
    void refreshLocal();
    const off = window.mobius.models.onEvent((event: ModelsEvent) => {
      if (!live.current) return;
      if (event.kind === 'runtime') setSnapshot(event.snapshot);
      else if (event.kind === 'progress') setDownload((d) => (d ? { ...d, done: event.done, total: event.total } : d));
      else if (event.kind === 'download') {
        if (event.state === 'started') setDownload({ repo: event.repo, file: event.file, done: 0, total: 0, error: null, running: true });
        else {
          setDownload((d) => (d ? { ...d, running: false, error: event.state === 'failed' ? (event.error ?? 'It did not work.') : null } : d));
          void refreshLocal();
        }
      }
    });
    return () => {
      live.current = false;
      off();
    };
  }, [refreshLocal]);

  // How each model fits changes once the engine turns out to find no graphics card.
  const onProcessor = snapshot.runtime?.onProcessor === true;
  useEffect(() => { if (onProcessor) void refreshLocal(); }, [onProcessor, refreshLocal]);

  const find = useCallback(async (query: string) => {
    setSearch({ state: 'searching' });
    const result = await window.mobius.models.discover(query);
    if (!live.current) return;
    setSearch(result.ok ? { state: 'done', results: result.results, query } : { state: 'failed', error: result.error });
  }, []);

  const get = useCallback(async (repo: string, file: string) => {
    setProblem(null);
    const result = await window.mobius.models.download(repo, file);
    if (live.current && !result.ok && result.error !== 'cancelled') setProblem(result.error);
  }, []);

  const run = useCallback(async (id: string, context: number) => {
    setProblem(null);
    const result = await window.mobius.models.start(id, context, true);
    if (live.current && !result.ok) setProblem(result.error);
  }, []);

  const stop = useCallback(async () => {
    const result = await window.mobius.models.stop();
    if (live.current && !result.ok) setProblem(result.error);
  }, []);

  const refreshStatus = useCallback(() => void window.mobius.models.status().then((s) => live.current && setSnapshot(s)), []);
  return { hardware, local, snapshot, download, search, problem, find, get, run, stop, refreshStatus, refreshLocal, cancel: () => void window.mobius.models.cancelDownload() };
}

/** The best model for this computer: one already here that runs on the graphics card, else the top suggestion. */
export function pickModel(local: LocalEntry[], suggestions: Recommendation[]): { local: LocalEntry } | { download: Recommendation } | null {
  const order: Array<Recommendation['assessment']['fit']> = ['gpu', 'split'];
  for (const fit of order) {
    const here = local.find((entry) => entry.assessment.fit === fit);
    if (here) return { local: here };
  }
  for (const fit of order) {
    const found = suggestions.find((r) => r.assessment.fit === fit);
    if (found) return { download: found };
  }
  return null;
}

type SetupStep = 'engine' | 'choosing' | 'downloading' | 'starting' | 'done';
const SETUP_TEXT: Record<SetupStep, string> = {
  engine: 'Installing the engine…',
  choosing: 'Choosing a model that suits this computer…',
  downloading: 'Downloading the model…',
  starting: 'Starting the model…',
  done: 'Ready. The agent is using it.',
};

/** One button that does it all: the engine, a model that fits, the download, and running it for the agent. */
function useQuickSetup(models: ReturnType<typeof useModels>, engine: ReturnType<typeof useEngine>, context: number) {
  const [step, setStep] = useState<SetupStep | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = useCallback(async () => {
    setProblem(null);
    const fail = (message: string) => { setStep(null); setProblem(message); };
    if (engine.status?.supported && !engine.status.installed && !engine.status.using) {
      setStep('engine');
      const installed = await window.mobius.models.installEngine();
      engine.refresh();
      if (!installed.ok) return fail(installed.error === 'cancelled' ? 'Canceled.' : installed.error);
    }
    setStep('choosing');
    const listed = await window.mobius.models.local();
    const local = Array.isArray(listed) ? listed : [];
    let choice = pickModel(local, []);
    if (!choice) {
      const found = await window.mobius.models.discover('');
      if (!found.ok) return fail(found.error);
      choice = pickModel([], found.results);
    }
    if (!choice) return fail('Nothing Mobius found would run well on this computer.');
    let id: string;
    if ('download' in choice) {
      setStep('downloading');
      const { repo, file } = choice.download.candidate;
      const got = await window.mobius.models.download(repo, file);
      if (!got.ok) return fail(got.error === 'cancelled' ? 'Canceled. Starting again carries on where it stopped.' : got.error);
      const after = await window.mobius.models.local();
      const entry = (Array.isArray(after) ? after : []).find((e) => e.model.repo === repo && e.model.file === file);
      if (!entry) return fail('The download finished but the model was not found.');
      id = entry.model.id;
    } else id = choice.local.model.id;
    setStep('starting');
    const started = await window.mobius.models.start(id, context, true);
    if (!started.ok) return fail(started.error);
    void models.refreshLocal();
    setStep('done');
  }, [engine, models, context]);
  return { step, problem, run, busy: step !== null && step !== 'done' };
}

/**
 * First run: a free model on this computer, one press from the welcome. Shown only where Mobius can run one (an engine
 * for this system, and a graphics card a model fits on); the rest is under Settings › Models › Models on this computer.
 */
export function LocalQuickSetup() {
  const models = useModels();
  const engine = useEngine(models.refreshStatus);
  const preferences = usePreferences();
  const setup = useQuickSetup(models, engine, preferences.value.localContext);
  const gpu = !!models.hardware?.gpu_name && (models.hardware?.vram_total ?? 0) > 0;
  if (engine.status === null || !engine.status.supported || (!gpu && setup.step === null)) return null;
  const d = models.download;
  return (
    <>
    <h4 className="plist-head">Free, on this computer</h4>
    <div className="quick-setup first-run-local" role="group" aria-label="Free, on this computer">
      <p className="srow-desc">Mobius picks a model that runs well on your graphics card, downloads it and starts it. Nothing you type leaves this computer.</p>
      {setup.step === null ? (
        <button type="button" className="btn" disabled={d?.running === true} onClick={() => void setup.run()}>Set up a free model</button>
      ) : (
        <p className="srow-text" role="status" aria-label="Setup progress">
          {SETUP_TEXT[setup.step]}{setup.step === 'downloading' && d?.running && d.total > 0 ? ` ${percent(d.done, d.total)}% of ${formatBytes(d.total)}` : ''}
        </p>
      )}
      {setup.step === 'downloading' && d?.running && <button type="button" className="btn" onClick={models.cancel}>Cancel</button>}
      {setup.problem && <p className="field-error" role="alert">{setup.problem}</p>}
    </div>
    </>
  );
}

/** Setup's free choice: offered only where Mobius can run one, with the size of the model it would download. */
export function useFreeModel() {
  const models = useModels();
  const engine = useEngine(models.refreshStatus);
  const preferences = usePreferences();
  const setup = useQuickSetup(models, engine, preferences.value.localContext);
  const gpu = !!models.hardware?.gpu_name && (models.hardware?.vram_total ?? 0) > 0;
  const offered = engine.status?.supported === true && (gpu || setup.step !== null);
  const [found, setFound] = useState<{ here: boolean; size: string | null } | null>(null);
  useEffect(() => {
    if (!offered) return undefined;
    let live = true;
    void (async () => {
      const listed = await window.mobius.models.local();
      if (pickModel(Array.isArray(listed) ? listed : [], [])) { if (live) setFound({ here: true, size: null }); return; }
      const got = await window.mobius.models.discover('');
      const pick = got.ok ? pickModel([], got.results) : null;
      if (live && pick && 'download' in pick) setFound({ here: false, size: pick.download.candidate.size ? formatBytes(Number(pick.download.candidate.size)) : null });
    })().catch(() => undefined);
    return () => { live = false; };
  }, [offered]);
  const d = models.download;
  const said = setup.step === null ? '' : `${SETUP_TEXT[setup.step]}${setup.step === 'downloading' && d?.running && d.total > 0 ? ` ${percent(d.done, d.total)}% of ${formatBytes(d.total)}.` : ''}`;
  return { offered, found, said, run: setup.run, busy: setup.busy, done: setup.step === 'done', problem: setup.problem };
}

function FitBadge({ fit }: { fit: Recommendation['assessment']['fit'] }) {
  const { label, tone } = fitText(fit);
  return <span className="badge" data-tone={tone}>{label}</span>;
}

export function LocalModelsSection({ subpage, highlight }: { subpage: string; highlight: string | null }) {
  const models = useModels();
  const engine = useEngine(models.refreshStatus);
  const preferences = usePreferences();
  const setup = useQuickSetup(models, engine, preferences.value.localContext);
  const [autostart, setAutostart] = useState(false);
  useEffect(() => void window.mobius.models.autostart().then((a) => setAutostart(a.enabled)), []);
  const changeAutostart = async (on: boolean) => {
    setAutostart(on);
    const r = await window.mobius.models.setAutostart(on);
    if (!r.ok) setAutostart(!on);
  };
  const [query, setQuery] = useState('');
  const path = (row: string) => `local.${subpage}.${row}`;
  const { snapshot, download } = models;
  const runtime = snapshot.runtime;
  const downloaded = new Set(models.local.map((entry) => `${entry.model.repo ?? ''}/${entry.model.file}`));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void models.find(query);
  };

  // Whether the main model is one run here, running or not, and the server it took over from, to go back to in one press.
  const [mainHere, setMainHere] = useState<{ before: { id: string; model: string } | null } | null>(null);
  const { settings } = useAgentSettings();
  const answering = runtime?.usingForAssistant === true && (settings === null || settings.baseUrl === runtime.baseUrl);
  const mainAddress = settings?.baseUrl;
  useEffect(() => {
    let live = true;
    void window.mobius.models.mainHere().then((m) => { if (live) setMainHere(m); });
    return () => { live = false; };
  }, [answering, mainAddress]);
  const [backProblem, setBackProblem] = useState<string | null>(null);
  const goBack = async (to: { id: string }) => {
    const r = await window.mobius.agent.useServer?.(to.id);
    setBackProblem(r && !r.ok ? r.error : null);
  };
  const before = mainHere?.before ?? null;
  const goBackButton = before && <button type="button" className="link-btn" onClick={() => void goBack(before)}>Use {before.model} again</button>;
  // The main model is one run here and nothing answers for it: how to go on, as the chat can't.
  const mainStopped = mainHere !== null && settings !== null && runtime?.state !== 'starting'
    && !(runtime?.baseUrl === settings.baseUrl && ['waking', 'ready', 'resting'].includes(runtime.state));
  const mainEntry = mainStopped ? models.local.find((entry) => entry.model.file.replace(/\.gguf$/i, '') === settings.model) : undefined;

  const running = snapshot.runtime !== null && snapshot.runtime.state !== 'stopped' && snapshot.runtime.state !== 'failed';
  return (
    <>
      {(!running || setup.step !== null) && (
        <Row path={path('quick-setup')} title="Set up a local model" description="Mobius installs the engine if needed, picks a model that runs well on your graphics card, downloads it and starts it for Mobius. Nothing you type leaves this computer once it runs." highlight={highlight === 'quick-setup'}>
          <div className="quick-setup">
            {setup.step === null ? (
              <button type="button" className="btn primary" disabled={engine.status === null || models.download?.running === true} onClick={() => void setup.run()}>Set it up for me</button>
            ) : (
              <p className="srow-text" role="status" aria-label="Setup progress">{SETUP_TEXT[setup.step]}</p>
            )}
            {setup.step === 'downloading' && models.download?.running && (
              <button type="button" className="btn" onClick={models.cancel}>Cancel</button>
            )}
            {setup.problem && <p className="field-error" role="alert">{setup.problem}</p>}
          </div>
        </Row>
      )}

      <Row path={path('hardware')} title="Your computer" description="The graphics card and memory models have to fit in." highlight={highlight === 'hardware'}>
        <p className="srow-text">{models.hardware ? hardwareSummary(models.hardware) : 'Looking…'}</p>
      </Row>

      <Row path={path('engine')} title="Engine" description="The program that runs models: llama.cpp, from its official releases, in the build for your graphics card. Mobius checks every file before using it." highlight={highlight === 'engine'} tucked={engine.status === null || (engine.status.installed !== null && engine.progress === null && engine.problem === null)}>
        <EngineRow engine={engine} />
      </Row>

      <Row path={path('running')} title="Running now" description="The model running here now." highlight={highlight === 'running'}>
        {snapshot.binary === null && runtime === null ? (
          <Empty>No engine yet, so models cannot be run here. Choose Set it up for me, or install llama.cpp under Engine above.</Empty>
        ) : runtime === null ? (
          <Empty>Nothing is running.</Empty>
        ) : (
          <div className="running" role="status">
            <div className="running-head">
              <strong>{runtime.model}</strong>
              <span className="badge" data-tone={runtime.state === 'ready' ? 'good' : runtime.state === 'failed' ? 'bad' : runtime.state === 'resting' ? undefined : 'warn'}>
                {{ starting: 'Loading…', waking: 'Loading…', ready: 'Ready', resting: 'Resting', failed: 'Stopped with a problem', stopped: 'Stopped' }[runtime.state]}
              </span>
              <button type="button" className="btn" onClick={() => void models.stop()}>Stop</button>
            </div>
            {runtime.state === 'ready' && answering && <p className="srow-text">The agent is using this model.</p>}
            {runtime.onProcessor && (
              <p className="srow-text">
                It runs on the processor, so answers are slow.
                {models.hardware !== null && models.hardware.vram_total > 0 && ' The engine is not using your graphics card. If this stays, choose Check for an update under Engine.'}
              </p>
            )}
            {answering && before && <p className="srow-text">It took over from {before.model}, which is kept under Saved servers. {goBackButton}</p>}
            {runtime.state === 'resting' && <p className="srow-text">It isn’t using graphics memory. It loads again when you ask something.</p>}
            {runtime.state === 'ready' && runtime.instead && <p className="srow-text">There is too little memory for it right now, so {runtime.instead} answers in its place.</p>}
            <label className="switch-line">
              <input type="checkbox" role="switch" aria-label="Start it when Mobius opens" checked={autostart} onChange={(event) => void changeAutostart(event.target.checked)} />
              <span>Start it when Mobius opens</span>
            </label>
            {runtime.reason && <p className="field-error" role="alert">{runtime.reason}</p>}
            {runtime.log.length > 0 && (
              <details>
                <summary>Details</summary>
                <pre className="mono log">{runtime.log.join('\n')}</pre>
              </details>
            )}
          </div>
        )}
        {mainStopped && (
          <p className="srow-text" role="note" aria-label="Your main model">
            {settings.model} is your main model and isn’t running, so Mobius can’t answer.{' '}
            {mainEntry && <button type="button" className="link-btn" disabled={snapshot.binary === null} onClick={() => void models.run(mainEntry.model.id, preferences.value.localContext)}>Start it</button>}
            {before && <>{mainEntry && ' '}It took over from {before.model}, which is kept under Saved servers. {goBackButton}</>}
          </p>
        )}
        {backProblem && <p className="field-error" role="alert">{backProblem}</p>}
        {models.problem && <p className="field-error" role="alert">{models.problem}</p>}
      </Row>

      <Row path={path('context-size')} title="Context size" description="How much text a model keeps in view. Automatic takes 32,768 tokens where your graphics card has room, and 16,384 otherwise. A larger size remembers more of a long job but uses more graphics memory. It applies the next time you run a model." highlight={highlight === 'context-size'} tucked={preferences.value.localContext === AUTOMATIC_CONTEXT}>
        <Select label="Context size" hideLabel value={String(preferences.value.localContext)} onChange={(size) => void preferences.set({ localContext: Number(size) })}
          choices={[{ value: String(AUTOMATIC_CONTEXT), label: 'Automatic' }, ...CONTEXT_SIZES.map((size) => ({ value: String(size), label: `${size.toLocaleString('en-US')} tokens` }))]} />
      </Row>

      <Row path={path('rest')} title="Rest when unused" description="A model nobody uses frees the graphics memory, and loads again when you ask something. It also makes way for a game, or for Mobius making a song or listening to one." highlight={highlight === 'rest'} tucked={preferences.value.localRest === 10}>
        <Select label="Rest when unused" hideLabel value={String(preferences.value.localRest)} onChange={(minutes) => void preferences.set({ localRest: Number(minutes) })}
          choices={[{ value: '10', label: 'After 10 minutes' }, { value: '60', label: 'After an hour' }, { value: '0', label: 'Never' }]} />
      </Row>

      <Row path={path('local-models')} title="On this computer" description="Models you have downloaded. Run one to use it for Mobius." highlight={highlight === 'local-models'}>
        {models.local.length === 0 ? (
          <Empty>No models yet. Find one below and download it.</Empty>
        ) : (
          <ul className="slist" aria-label="Models on this computer">
            {models.local.map(({ model, assessment }) => {
              const { name, from } = modelTitle(model);
              const running = runtime?.modelId === model.id && runtime.state !== 'stopped' && runtime.state !== 'failed';
              return (
                <li key={model.id} className="slist-item">
                  <div className="slist-main">
                    <span>{name}</span>
                    <span className="slist-sub">{[from, model.quant, formatBytes(model.size)].filter(Boolean).join(' · ')}</span>
                  </div>
                  <FitBadge fit={assessment.fit} />
                  {running ? (
                    <button type="button" className="btn" aria-label={`Stop ${name}`} onClick={() => void models.stop()}>Stop</button>
                  ) : (
                    <button type="button" className="btn primary" aria-label={`Run ${name}`} disabled={assessment.fit === 'too_big' || snapshot.binary === null} onClick={() => void models.run(model.id, preferences.value.localContext)}>Run</button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Row>

      <Row path={path('find-models')} title="Find models" description="Search Hugging Face, or let Mobius suggest what will run well here, and download one." highlight={highlight === 'find-models'}>
        <form className="inline-form" onSubmit={submit}>
          <label className="field compact wide">
            <span>Search Hugging Face</span>
            <input type="search" value={query} maxLength={100} placeholder="For example: qwen coder" onChange={(event) => setQuery(event.target.value)} />
          </label>
          <button type="submit" className="btn" disabled={models.search.state === 'searching' || query.trim() === ''}>Search</button>
          <button type="button" className="btn primary" disabled={models.search.state === 'searching'} onClick={() => void models.find('')}>Suggest for this computer</button>
        </form>
        <p className="srow-note">Searching sends your words to huggingface.co. Nothing else leaves this computer.</p>

        {download && (
          <div className="download" role="group" aria-label="Download">
            <span className="slist-sub">{download.running ? 'Downloading' : download.error ? 'Download stopped' : 'Downloaded'} {download.file}</span>
            {download.running && (
              <>
                <progress aria-label="Download progress" max={100} value={percent(download.done, download.total)} />
                <span className="slist-sub size">{formatBytes(download.done)} of {formatBytes(download.total)}</span>
                <button type="button" className="btn" onClick={models.cancel}>Cancel</button>
              </>
            )}
            {download.error && download.error !== 'cancelled' && <span className="field-error" role="alert">{download.error}</span>}
            {download.error === 'cancelled' && <span className="slist-sub">Canceled. Starting it again carries on where it stopped.</span>}
          </div>
        )}

        {models.search.state === 'searching' && <p className="srow-text" role="status">Looking…</p>}
        {models.search.state === 'failed' && <p className="field-error" role="alert">{models.search.error}</p>}
        {models.search.state === 'done' && models.search.results.length === 0 && <Empty>Nothing found that would run on this computer.</Empty>}
        {models.search.state === 'done' && models.search.results.length > 0 && (
          <ul className="slist" aria-label="Model results">
            {models.search.results.map((result) => {
              const { candidate } = result;
              const already = downloaded.has(`${candidate.repo}/${candidate.file}`);
              const name = modelTitle({ file: candidate.file, repo: null }).name;
              return (
                <li key={`${candidate.repo}/${candidate.file}`} className="slist-item">
                  <div className="slist-main">
                    <span>{candidate.repo}</span>
                    <span className="slist-sub">{[paramsText(result.params_b), candidate.quant || 'unlabelled', formatBytes(candidate.size), `${compactCount(candidate.downloads)} downloads`].join(' · ')}</span>
                  </div>
                  <FitBadge fit={result.assessment.fit} />
                  {already ? (
                    <span className="slist-sub">Downloaded</span>
                  ) : (
                    <button type="button" className="btn" aria-label={`Download ${name}`} disabled={download?.running === true} onClick={() => void models.get(candidate.repo, candidate.file)}>Download</button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Row>
    </>
  );
}
