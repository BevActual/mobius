import { useCallback, useEffect, useState } from 'react';
import type { DeviceSoundStatus, ImageModelChoice, VideoModelChoice, ModelCatalog, ModelGroup } from '@mobius/shared';
import { asCatalog } from '../composer/model-catalog';
import { Row } from './primitives';
import { megabytes } from './voice-status';
import { HereInSettings } from '../common/media/OnThisComputer';
import { HERE } from '../common/media/photo-make';
import { Button, Select, TextField } from '../ui';

/** The value a pop-up keeps for one model: where it comes from, and its name. */
const keyOf = (group: ModelGroup, model: string) => `${group.kind}|${group.id}|${model}`;
/** Every gateway's models as choices, each under its gateway's name. */
const grouped = (groups: readonly ModelGroup[]) => groups.flatMap((g) => g.models.map((m) => ({ value: keyOf(g, m.id), label: m.label, group: g.name })));

/** The chosen model stays shown when its service lists nothing now: out of reach, or not asked with Only this computer on. */
const andChosen = (choices: { value: string; label: string; group: string }[], value: string) =>
  value.includes('|') && !choices.some((c) => c.value === value) ? [{ value, label: value.split('|').slice(2).join('|'), disabled: true }, ...choices] : choices;

/** The model in use, as the pop-up shows it. */
export function currentKey(catalog: ModelCatalog): string {
  for (const group of catalog.groups) {
    if (!group.active) continue;
    const model = group.models.find((m) => (group.kind === 'local' ? m.current === true : m.id === catalog.current));
    if (model) return keyOf(group, model.id);
  }
  return '';
}

/** Where a pop-up's choice runs: its service's name, or this computer. */
const whereOf = (catalog: ModelCatalog, key: string): string => {
  if (!catalog.groups.some((g) => g.models.length > 0)) return 'Add one in AI services below.';
  const [kind, id] = key.split('|');
  return kind === 'local' ? 'On this computer' : catalog.groups.find((g) => g.kind === kind && g.id === id)?.name ?? '';
};

/**
 * The chat model, as a pop-up of every model the connected gateways offer (and the ones on this computer). Choosing
 * one moves the agent to it, the same way the message box's model menu does. Connecting a service is in AI services.
 */
export function ChatModelPopUp({ localContext, onChanged, onWhere }: { localContext: number; onChanged?: () => void; /** Told where the chosen model runs: this computer, or the service it is on. */ onWhere?: (where: string) => void }) {
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const got = await window.mobius.providers?.catalog().catch(() => null);
    setCatalog(asCatalog(got));
  }, []);
  useEffect(() => { void load(); return window.mobius.providers?.onChanged(() => void load()); }, [load]);
  const where = catalog ? whereOf(catalog, currentKey(catalog)) : '';
  useEffect(() => { onWhere?.(where); }, [onWhere, where]);
  if (catalog === null) return <span className="srow-text" role="status">Loading models…</span>;
  const groups = catalog.groups.filter((g) => g.models.length > 0);
  if (groups.length === 0 && onWhere) return <span className="srow-text job-none">None yet</span>;
  if (groups.length === 0) return <span className="srow-text">None yet. Add one in AI services below.</span>;
  const value = currentKey(catalog);
  const choose = async (key: string) => {
    const [kind, id, ...rest] = key.split('|');
    const model = rest.join('|');
    setProblem(null);
    const result =
      kind === 'local' ? await window.mobius.models.start(model, localContext)
      : kind === 'server' ? await window.mobius.agent.setModel(model)
      : window.mobius.providers ? await window.mobius.providers.use(id ?? '', model)
      : { ok: false as const, error: 'That cannot be used here.' };
    if (!result.ok) setProblem(result.error);
    await load();
    onChanged?.();
  };
  return (
    <>
      <Select label="Chat model" hideLabel value={value} onChange={(v) => void choose(v)} choices={[...(value === '' ? [{ value: '', label: 'Choose a model', disabled: true }] : []), ...grouped(groups)]} />
      {problem && <span className="field-error" role="alert">{problem}</span>}
    </>
  );
}

const same = (a: string, b: string) => a.trim().replace(/\/+$/, '').toLowerCase() === b.trim().replace(/\/+$/, '').toLowerCase();

/** The second model as the pop-up shows it: the gateway at the address the second model uses, and its name. */
export function fallbackKey(catalog: ModelCatalog, baseUrl: string, model: string): string {
  if (!baseUrl || !model) return 'none';
  const group = catalog.groups.find((g) => g.address !== undefined && same(g.address, baseUrl));
  return group ? keyOf(group, model) : 'other';
}

/**
 * The second model, asked when the first is busy, down or cannot be reached: a pop-up of the models the connected
 * gateways offer, or None. Its address and key come from the gateway, in the core; a model on this computer cannot
 * be the second one yet. One set by hand at another address shows as Other (it is in AI services, Custom server).
 */
export function FallbackPopUp({ baseUrl, model, onChanged }: { baseUrl: string; model: string; onChanged?: () => void }) {
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const got = await window.mobius.providers?.catalog().catch(() => null);
    setCatalog(asCatalog(got));
  }, []);
  useEffect(() => { void load(); return window.mobius.providers?.onChanged(() => void load()); }, [load]);
  if (catalog === null) return <span className="srow-text" role="status">Loading models…</span>;
  const groups = catalog.groups.filter((g) => (g.kind === 'provider' || g.kind === 'subscription') && g.models.length > 0);
  const value = fallbackKey(catalog, baseUrl, model);
  const choose = async (key: string) => {
    setProblem(null);
    const api = window.mobius.providers;
    if (!api?.useFallback) { setProblem('That cannot be set here.'); return; }
    const [, id, ...rest] = key.split('|');
    const result = key === 'none' ? await api.useFallback('none') : await api.useFallback(id ?? '', rest.join('|'));
    if (!result.ok) setProblem(result.error);
    onChanged?.();
  };
  return (
    <>
      <Select label="Second model" hideLabel value={value} onChange={(v) => void choose(v)} choices={[{ value: 'none', label: 'None' }, ...(value === 'other' ? [{ value: 'other', label: `${model} (Custom server)`, disabled: true }] : []), ...andChosen(grouped(groups), value)]} />
      {problem && <span className="field-error" role="alert">{problem}</span>}
    </>
  );
}

/** The quick model as the pop-up shows it: `gateway|model` from the preferences, as a catalog key. */
export function quickKey(catalog: ModelCatalog, quick: string): string {
  const [id, ...rest] = quick.split('|');
  const model = rest.join('|');
  if (!id || !model) return 'none';
  const group = catalog.groups.find((g) => g.kind !== 'server' && g.id === id);
  return group ? keyOf(group, model) : 'none';
}

/**
 * The model for quick jobs, such as checking a step in Auto before it runs: a pop-up of the models the plans signed in
 * to and the connected gateways offer and the ones on this computer, or Same as chat. A small, fast model fits. Its address and key come from the gateway, in the core.
 */
export function QuickPopUp({ quick, onChanged, job = 'quick' }: { quick: string; onChanged?: () => void; /** Live's model is chosen the same way. */ job?: 'quick' | 'live' }) {
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const got = await window.mobius.providers?.catalog().catch(() => null);
    setCatalog(asCatalog(got));
  }, []);
  useEffect(() => { void load(); return window.mobius.providers?.onChanged(() => void load()); }, [load]);
  if (catalog === null) return <span className="srow-text" role="status">Loading models…</span>;
  // Plans signed in to come first, then gateways, then the models on this computer, which cost nothing to ask.
  const groups = catalog.groups.filter((g) => g.kind !== 'server' && g.models.length > 0 && !(job === 'live' && g.id === 'antigravity'));
  const value = quickKey(catalog, quick);
  const choose = async (key: string) => {
    setProblem(null);
    const api = window.mobius.providers;
    const use = job === 'live' ? api?.useLive : api?.useQuick;
    if (!use) { setProblem('That cannot be set here.'); return; }
    const [, id, ...rest] = key.split('|');
    const result = key === 'none' ? await use('none') : await use(id ?? '', rest.join('|'));
    if (!result.ok) setProblem(result.error);
    onChanged?.();
  };
  return (
    <>
      <Select label={job === 'live' ? 'Model for Live' : 'Quick model'} hideLabel value={value} onChange={(v) => void choose(v)} choices={[{ value: 'none', label: 'Same as chat' }, ...andChosen(grouped(groups), value)]} />
      {problem && <span className="field-error" role="alert">{problem}</span>}
    </>
  );
}

/**
 * The model that makes pictures, for Photo, Design and Slides: the image models of the gateways with a key, or None.
 * Each picture may cost money on that gateway.
 */
export function ImagesRow({ path, highlight, chosen }: { path: string; highlight: boolean; chosen: string }) {
  const [choices, setChoices] = useState<ImageModelChoice[] | null>(null);
  const [used, setUsed] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const got = await window.mobius.providers?.imageModels?.().catch(() => null);
    setChoices(got?.choices ?? []);
    setUsed(got?.chosen ?? '');
  }, []);
  useEffect(() => { void load(); return window.mobius.providers?.onChanged(() => void load()); }, [load]);
  const description = `For Photo, Design and Slides. ${chosen.startsWith(`${HERE}|`) ? 'It runs on this computer: free, and nothing is sent.'
    // With no gateway that makes pictures, what to add says so here, where the card says where it runs.
    : choices?.length === 0 ? 'Add a key for OpenAI, OpenRouter or xAI in AI services first.' : 'Each picture may cost money on that service.'}`;
  if (choices === null) return <Row job="pictures" path={path} title="Pictures" description={description} highlight={highlight}><span className="srow-text" role="status">Loading models…</span></Row>;
  const choose = async (key: string) => {
    setProblem(null);
    const api = window.mobius.providers;
    if (!api?.useImages) { setProblem('That cannot be set here.'); return; }
    const [id, ...rest] = key.split('|');
    const result = key === 'none' ? await api.useImages('none') : await api.useImages(id ?? '', rest.join('|'));
    if (!result.ok) setProblem(result.error);
  };
  const gateways = [...new Set(choices.map((c) => c.gatewayName))];
  // A model its service has closed since it was chosen shows as the one used in its place.
  const value = [chosen, chosen && used].find((v) => choices.some((c) => `${c.gateway}|${c.model}` === v)) || 'none';
  return (
    <Row job="pictures" path={path} title="Pictures" description={description} highlight={highlight}>
      <Select label="Image model" hideLabel value={value} onChange={(v) => void choose(v)}
        choices={[{ value: 'none', label: 'None' }, ...gateways.flatMap((g) => choices.filter((c) => c.gatewayName === g).map((c) => ({ value: `${c.gateway}|${c.model}`, label: c.label, group: g })))]} />
      <HereInSettings which="pictures" onReady={() => void load()} onRemoved={() => void load()} />
      {problem && <span className="field-error" role="alert">{problem}</span>}
    </Row>
  );
}

/** The listening model on this computer: its one-time download, how far it has got, and taking it off again. */
function HearingHere() {
  const music = window.mobius.music;
  const [status, setStatus] = useState<DeviceSoundStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const downloading = status?.state === 'downloading';
  useEffect(() => {
    let live = true;
    const fetch = () => void music?.listeningStatus?.().then((r) => { if (live && r && 'state' in r) setStatus(r); }, () => undefined);
    fetch();
    const stop = music?.onListening?.((next) => { if (live) setStatus(next); });
    const tick = downloading ? window.setInterval(fetch, 1000) : undefined;
    return () => { live = false; stop?.(); window.clearInterval(tick); };
  }, [music, downloading]);
  if (!status) return null;
  const failed = status.state === 'failed';
  const setUp = async () => {
    setProblem(null);
    const r = await music?.listeningSetup?.().catch(() => null);
    if (r && 'state' in r) setStatus(r); else if (r) setProblem(r.message);
  };
  const remove = async () => {
    setProblem(null);
    const r = await music?.listeningRemove?.().catch(() => null);
    if (r?.ok) setStatus({ ...status, state: 'absent' }); else setProblem(r?.message ?? 'It could not be removed.');
  };
  return (
    <div className="inline-form device-voice">
      {downloading && <progress max={status.total || 1} value={status.done ?? 0} aria-label="Downloading MOSS-Music" />}
      <p className={failed ? 'field-error' : 'srow-text'} role={failed ? 'alert' : 'status'} data-testid="hearing-device">
        {downloading ? `${megabytes(status.done ?? 0)} of ${megabytes(status.total || status.bytes)}`
          : failed ? (status.message ?? 'Setting up failed.')
          : status.state === 'ready' ? 'Ready' : `Not set up. It needs ${status.needs}.`}
      </p>
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {(status.state === 'absent' || failed) && <Button onClick={() => void setUp()}>{failed ? 'Try again' : `Set up (${megabytes(status.bytes)})`}</Button>}
      {downloading && <Button kind="quiet" onClick={() => void music?.listeningCancel?.()}>Stop</Button>}
      {status.state === 'ready' && <button type="button" className="link-btn" onClick={() => void remove()}>Remove from this computer</button>}
    </div>
  );
}

const OWN_SERVER = 'own';
/** Gateways that run on this computer, where nothing is sent anywhere. */
const ON_THIS_COMPUTER = new Set(['device', 'ollama', 'lmstudio', 'llamacpp']);

/** Naming a listening model Mobius doesn't list: which service or server it is on, its name, and a server's address. */
function AnotherListener({ services, url, onUse }: { services: { id: string; name: string }[]; url: string; onUse: (id: string, model: string, url?: string) => Promise<void> }) {
  const [service, setService] = useState(OWN_SERVER);
  const [address, setAddress] = useState(url);
  const [model, setModel] = useState('');
  const own = service === OWN_SERVER;
  return (
    <form className="another-listener" onSubmit={(e) => { e.preventDefault(); if (model.trim()) void onUse(service, model.trim(), own ? address.trim() : undefined); }}>
      <Select label="Where it runs" value={service} onChange={setService} choices={services.map((s) => ({ value: s.id, label: s.name }))} />
      {own && <TextField label="Address" value={address} spellCheck={false} autoComplete="off" onChange={setAddress} />}
      <TextField label="Model name" value={model} spellCheck={false} autoComplete="off" onChange={setModel} />
      <Button type="submit" disabled={!model.trim()}>Use this model</Button>
    </form>
  );
}

/** Plays the chosen model three beeps, and shows what it says it heard. */
function TryListener() {
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  const go = async () => {
    setTrying(true); setSaid(null); setProblem(null);
    const r = await window.mobius.providers?.tryHearing?.().catch(() => null);
    setTrying(false);
    if (r?.ok) setSaid(`Mobius played it ${r.played}. It said: \u201c${r.answer}\u201d`); else setProblem(r?.error ?? 'It could not be tried.');
  };
  return (
    <div className="inline-form device-voice">
      <Button disabled={trying} onClick={() => void go()}>{trying ? 'Listening…' : 'Try it'}</Button>
      {said && <p className="srow-text" role="status">{said}</p>}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </div>
  );
}

/** Who makes shots for Video: a model on a service with a key. The first is used until another is chosen, so there is no "None". */
export function VideoModelRow({ path, highlight, chosen }: { path: string; highlight: boolean; chosen: string }) {
  const [got, setGot] = useState<{ choices: VideoModelChoice[]; chosen: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => setGot((await window.mobius.providers?.videoModels?.().catch(() => null)) ?? { choices: [], chosen: '' }), []);
  // Asked again when it changes elsewhere too (Make a shot in Video chooses here as well).
  useEffect(() => { void load(); return window.mobius.providers?.onChanged(() => void load()); }, [load, chosen]);
  const none = got?.choices.length === 0;
  const description = got?.chosen.startsWith(`${HERE}|`) ? 'It runs on this computer: free, and nothing is sent.'
    : none ? 'Makes shots. Add a key for OpenRouter, Google Gemini or xAI in AI services first.' : 'Each second costs money on that service.';
  const choose = async (key: string) => {
    const at = key.indexOf('|');
    const result = await window.mobius.providers?.useVideo?.(key.slice(0, at), key.slice(at + 1));
    setProblem(result?.ok ? null : result?.error ?? 'That cannot be set here.');
    await load();
  };
  return (
    <Row job="video" path={path} title="Video" description={description} highlight={highlight}>
      {got === null ? <span className="srow-text" role="status">Loading models…</span> : none ? <span className="srow-text job-none">None yet</span> : (
        <Select label="Video model" hideLabel value={got.chosen} onChange={(v) => void choose(v)} choices={got.choices.map((c) => ({ value: `${c.gateway}|${c.model}`, label: c.label, group: c.gatewayName }))} />
      )}
      <HereInSettings which="clips" onReady={() => void load()} onRemoved={() => void load()} />
      {problem && <span className="field-error" role="alert">{problem}</span>}
    </Row>
  );
}

/**
 * The model Mobius sends a stretch of a recording to when it needs to hear how it feels (audio.listen): the listening
 * model on this computer (free, nothing sent), those of the gateways with a key, one the person names (their own server
 * too), or None, the default. Measuring (tempo, key, loudness, a voice's pace) always happens on this computer.
 */
export function HearingRow({ path, highlight, chosen }: { path: string; highlight: boolean; chosen: string }) {
  const [got, setGot] = useState<{ choices: ImageModelChoice[]; chosen: string; services?: { id: string; name: string }[]; url?: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const load = useCallback(async () => {
    setGot((await window.mobius.providers?.hearingModels?.().catch(() => null)) ?? { choices: [], chosen: '' });
  }, []);
  // Asked again when the choice changes: a model the person names joins the list.
  useEffect(() => { void load(); return window.mobius.providers?.onChanged(() => void load()); }, [load, chosen]);
  const gateway = chosen.split('|')[0] ?? '';
  const description = `Listens to how a recording feels. ${
    ON_THIS_COMPUTER.has(gateway) ? 'It runs on this computer: free, and nothing is sent.'
      : gateway === OWN_SERVER ? 'The sound is sent to your own server.'
      : chosen ? 'The sound is sent to that service and may cost money there.' : 'With None, nothing is sent.'}`;
  if (got === null) return <Row job="hearing" path={path} title="Hearing" description={description} highlight={highlight}><span className="srow-text" role="status">Loading models…</span></Row>;
  const { services = [], url = '' } = got;
  // A model just chosen shows at once, by its name, while the list with it is on its way.
  const [, ...named] = chosen.split('|');
  const missing = chosen !== '' && got.chosen !== chosen && !got.choices.some((c) => `${c.gateway}|${c.model}` === chosen);
  const choices = missing
    ? [...got.choices, { gateway, gatewayName: services.find((s) => s.id === gateway)?.name ?? gateway, model: named.join('|'), label: named.join('|') }]
    : got.choices;
  const use = async (id: string, model?: string, at?: string) => {
    setProblem(null);
    const api = window.mobius.providers;
    if (!api?.useHearing) { setProblem('That cannot be set here.'); return; }
    const result = await api.useHearing(id, model, at);
    if (result.ok) setNaming(false); else setProblem(result.error);
  };
  const choose = (key: string) => {
    if (key === 'another') { setProblem(null); setNaming(true); return; }
    const [id = '', ...rest] = key.split('|');
    void use(id, key === 'none' ? undefined : rest.join('|'));
  };
  const gateways = [...new Set(choices.map((c) => c.gatewayName))];
  const value = naming ? 'another' : choices.some((c) => `${c.gateway}|${c.model}` === chosen) ? chosen : 'none';
  return (
    <Row job="hearing" path={path} title="Hearing" description={description} highlight={highlight}>
      <Select label="Hearing model" hideLabel value={value} onChange={choose}
        choices={[{ value: 'none', label: 'None' }, ...gateways.flatMap((g) => choices.filter((c) => c.gatewayName === g).map((c) => ({ value: `${c.gateway}|${c.model}`, label: c.label, group: g }))),
          ...(services.length ? [{ value: 'another', label: 'Another model…', group: 'Not listed' }] : [])]} />
      {naming && <AnotherListener services={services} url={url} onUse={use} />}
      {!naming && value !== 'none' && (gateway === 'device' ? <HearingHere /> : <TryListener key={value} />)}
      {problem && <span className="field-error" role="alert">{problem}</span>}
    </Row>
  );
}
