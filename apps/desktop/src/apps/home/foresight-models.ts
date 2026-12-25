/**
 * Which models Foresight can use, and about what each comes to (docs/design/foresight.md). It works with whatever
 * services the person has added: any gateway, plan, own server or model on this computer, and no maker comes first.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ForesightPrice, ModelCatalog, ModelGroup, PreferencesSettings } from '@mobius/shared';
import { asCatalog } from '../../composer/model-catalog';

export interface ForesightChoice {
  id: 'here' | 'small' | 'pair' | 'chat' | 'own';
  label: string;
  hint: string;
  /** "About $0.50 a month", "Free", "Part of your ChatGPT subscription". */
  cost: string;
  /** About what a month comes to in dollars, when known. */
  usd: number | null;
  /** The preferences' foresightModel and foresightWriter: `gateway|model`. The first does both when the second is empty. */
  look: string;
  write: string;
}
/** What each `gateway|model` costs, as far as it is known. */
export type Prices = Readonly<Record<string, ForesightPrice | null>>;
type Picked = Pick<PreferencesSettings, 'foresightModel' | 'foresightWriter'>;

/** Antigravity is an agent with tools of its own, not a model that can be asked a question. */
export const usable = (groups: readonly ModelGroup[]): ModelGroup[] => groups.filter((g) => g.id !== 'antigravity' && g.models.length > 0);
export const keyOf = (group: ModelGroup, model: string) => `${group.id}|${model}`;

/** A gateway's id for a model as words: "anthropic/claude-haiku-5-5-20260101" is "Claude Haiku 5.5". */
export function nameOf(label: string): string {
  if (/\s/.test(label)) return label;
  const bare = label.replace(/^.*\//, '').replace(/[-@]\d{8}$/, '').replace(/(\d)-(\d{1,2})(?![\dA-Za-z])/g, '$1.$2');
  return bare.split('-').map((w) => (/^(gpt|glm)$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ').replace(/^(GPT|GLM) (?=\d)/, '$1-');
}

// ---- The small one from the same maker
const SMALL = /(^|[-\s/])(haiku|mini|flash|small)(?=$|[-\s:@])/i;
/** Made for something else than answering in words. */
const OTHER = /image|audio|tts|realtime|transcribe|embed|search|codex|vision|live|moderation|lite|preview|:free/i;
const makerOf = (id: string) => /^(?:.*\/)?([a-z]+)/i.exec(id)?.[1]?.toLowerCase() ?? '';
const versionOf = (id: string) => { const at = /(\d{1,2})(?:[.-](\d{1,2})(?!\d))?(?!\d)/.exec(id.replace(/[-@]\d{6,8}/g, '')); return at ? Number(at[1]) + Number(at[2] ?? 0) / 100 : 0; };
/** The newest small model by the maker of `model`, from the same service, or null when it has none or is one itself. */
function smaller(group: ModelGroup, model: string): string | null {
  // A plan is one maker's, or lists its models without one; a gateway has many makers.
  const same = group.models.filter((m) => m.id !== model && SMALL.test(`${m.id} ${m.label}`) && !OTHER.test(m.id) && (group.kind === 'subscription' || makerOf(m.id) === makerOf(model)));
  const at = group.models.find((m) => m.id === model);
  if (SMALL.test(`${model} ${at?.label ?? ''}`)) return null;
  return same.sort((a, b) => versionOf(`${b.label} ${b.id}`) - versionOf(`${a.label} ${a.id}`))[0]?.id ?? null;
}

// ---- What a month comes to
/**
 * A month's words in millions of tokens, in and out, at thirty emails and three finished things a day: an estimate,
 * with room for a model that thinks first and for things that are asked again.
 */
const MONTH = { look: { input: 0.65, output: 0.2 }, write: { input: 0.8, output: 0.5 } };
export const dollars = (usd: number): string => (usd >= 1 && Number.isInteger(usd) ? `$${usd}` : `$${usd.toFixed(2)}`);
const rounded = (usd: number) => (usd >= 1 ? Math.round(usd) : Math.max(0.1, Math.round(usd * 10) / 10));

function costOf(groups: readonly ModelGroup[], prices: Prices, look: string, write: string): Pick<ForesightChoice, 'cost' | 'usd'> {
  const parts = [{ key: look, ...MONTH.look }, { key: write || look, ...MONTH.write }].map((p) => {
    const group = groups.find((g) => g.id === p.key.split('|')[0]), price = prices[p.key];
    if (group?.kind === 'subscription') return { plan: group.name, usd: 0 };
    return { usd: group?.kind === 'local' ? 0 : price ? p.input * price.input + p.output * price.output : null };
  });
  if (parts.some((p) => p.usd === null)) return { cost: 'Cost depends on its price', usd: null };
  const usd = parts.reduce((sum, p) => sum + p.usd!, 0), plans = [...new Set(parts.flatMap((p) => p.plan ?? []))];
  if (usd > 0) return { cost: `About ${dollars(rounded(usd))} a month`, usd: rounded(usd) };
  return { cost: plans.length === 0 ? 'Free' : plans.length === 1 ? `Part of your ${plans[0]!.replace(/^Your /i, '')}` : 'Part of your plans', usd: 0 };
}

/** Everything the person can pick, and a few good ways to start. */
export interface ForesightModels { groups: ModelGroup[]; choices: ForesightChoice[]; /** What the preferences name, among the choices or picked by hand; null when nothing is. */ chosen(p: Picked): ForesightChoice | null }

/** The model on this computer, preferring the one running. */
const hereOf = (groups: readonly ModelGroup[]) => { const g = groups.find((x) => x.kind === 'local'); const m = g?.models.find((x) => x.current) ?? g?.models[0]; return g && m ? { key: keyOf(g, m.id), name: nameOf(m.label) } : null; };

/**
 * The ways to start: the model on this computer, a small one, a small one that reads with the chat model writing, and
 * the chat model alone when there is no small one. The small one is the person's own quick model, else the newest small
 * one from the service they chat with.
 */
export function foresightModels(catalog: ModelCatalog, prices: Prices = {}, quick = ''): ForesightModels {
  const groups = usable(catalog.groups);
  const nameAt = (key: string) => { const [id, ...rest] = key.split('|'), model = rest.join('|'); return nameOf(groups.find((g) => g.id === id)?.models.find((m) => m.id === model)?.label ?? model); };
  const has = (key: string) => groups.some((g) => g.models.some((m) => keyOf(g, m.id) === key));
  const make = (id: ForesightChoice['id'], look: string, write: string, label: string, hint: string): ForesightChoice => ({ id, look, write, label, hint, ...costOf(groups, prices, look, write) });
  const reads = (look: string, write: string) => (write && write !== look ? `${nameAt(look)} reads, ${nameAt(write)} writes` : nameAt(look));
  const choices: ForesightChoice[] = [], here = hereOf(groups);
  if (here) choices.push(make('here', here.key, '', `On this computer, ${here.name}`, 'Nothing leaves your PC. Uses your graphics card while it works.'));
  const group = groups.find((g) => g.active && g.kind !== 'local' && g.models.some((m) => m.id === catalog.current));
  const chat = group ? keyOf(group, catalog.current) : '';
  const sibling = group ? smaller(group, catalog.current) : null;
  const small = quick && quick !== chat && quick !== here?.key && has(quick) ? quick : group && sibling ? keyOf(group, sibling) : '';
  if (small) choices.push(make('small', small, '', nameAt(small), 'Quick, and good at short things'));
  if (small && chat) choices.push(make('pair', small, chat, reads(small, chat), 'Better writing, by the model you chat with'));
  if (!small && chat) choices.push(make('chat', chat, '', nameAt(chat), 'The model you chat with'));
  return {
    groups, choices,
    chosen: ({ foresightModel: look, foresightWriter }) => {
      const write = foresightWriter === look ? '' : foresightWriter;
      if (!look) return null;
      return choices.find((c) => c.look === look && c.write === write) ?? make('own', look, write, reads(look, write), 'Your own choice');
    },
  };
}
/** What it starts with: a small one, else the model the person chats with, else the one on this computer. */
export const usualOf = (choices: readonly ForesightChoice[]): ForesightChoice | null => (['small', 'chat', 'here'] as const).map((id) => choices.find((c) => c.id === id)).find(Boolean) ?? null;

/** The models, read when something shows them and again when a service is added; null until they are known. */
export function useForesightModels(picked: Picked & Pick<PreferencesSettings, 'quickModel'>): ForesightModels | null {
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null), [prices, setPrices] = useState<Prices>({});
  const { foresightModel, foresightWriter, quickModel } = picked;
  useEffect(() => {
    let live = true;
    const load = () => void Promise.resolve(window.mobius.providers?.catalog()).catch(() => null).then((c) => { if (live) setCatalog(asCatalog(c)); });
    load();
    const off = window.mobius.providers?.onChanged(load);
    return () => { live = false; off?.(); };
  }, []);
  const models = useMemo(() => (catalog ? foresightModels(catalog, prices, quickModel) : null), [catalog, prices, quickModel]);
  // Only what is shown is priced: a gateway can list hundreds.
  const shown = [...new Set([...(models?.choices.flatMap((c) => [c.look, c.write]) ?? []), ...(models ? [foresightModel, foresightWriter] : [])])].filter(Boolean).sort().join('\n');
  useEffect(() => {
    if (!shown) return;
    let live = true;
    void window.mobius.foresight?.prices(shown.split('\n')).then((p) => { if (live) setPrices(p); }).catch(() => undefined);
    return () => { live = false; };
  }, [shown]);
  return models;
}
