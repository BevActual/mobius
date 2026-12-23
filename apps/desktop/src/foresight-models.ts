/** Which models Foresight can use, from the ones the person has, and what each comes to (docs/design/foresight.md). */
import { useEffect, useState } from 'react';
import type { ModelCatalog, ModelGroup, PreferencesSettings } from '@mobius/shared';
import { asCatalog } from './composer/model-catalog';

export interface ForesightChoice {
  id: 'here' | 'haiku' | 'sonnet' | 'opus' | 'chat';
  label: string;
  hint: string;
  /** "About $0.50 a month", "Free", "Part of your Claude plan". */
  cost: string;
  /** About what a month comes to in dollars, when known. */
  usd: number | null;
  /** The preferences' foresightModel and foresightWriter; empty when it can't be had. */
  look: string;
  write: string;
  /** What it needs, when it can't be used yet. */
  needs?: string;
}

type Family = 'haiku' | 'sonnet' | 'opus';
interface Known { value: string; name: string; version: number; plan: boolean }
/** The newest model of a family that the person has: on their plan first, which costs nothing more, then by key. */
function newest(groups: readonly ModelGroup[], family: Family): Known | null {
  const all = groups.filter((g) => g.kind === 'subscription' || g.kind === 'provider').flatMap((g) => g.models.flatMap((m): Known[] => {
    if (!`${m.id} ${m.label}`.toLowerCase().includes(family)) return [];
    const at = new RegExp(`${family}[ -](\\d{1,2})(?:[.-](\\d{1,2})(?!\\d))?`, 'i').exec(`${m.label} ${m.id}`) ?? new RegExp(`${family}[ -](\\d{1,2})(?:[.-](\\d{1,2})(?!\\d))?`, 'i').exec(m.id);
    const version = at ? Number(at[1]) + Number(at[2] ?? 0) / 100 : 0;
    const name = `Claude ${family.charAt(0).toUpperCase()}${family.slice(1)}${at ? ` ${at[1]}${at[2] ? `.${at[2]}` : ''}` : ''}`;
    return [{ value: `${g.id}|${m.id}`, name, version, plan: g.kind === 'subscription' }];
  }));
  return all.sort((a, b) => Number(b.plan) - Number(a.plan) || b.version - a.version)[0] ?? null;
}

/** About a month in dollars, at thirty emails and three finished things a day. Known only for the models counted. */
const MONTH: Record<Family, number> = { haiku: 0.5, sonnet: 7, opus: 15 };
export const dollars = (usd: number): string => (usd >= 1 && Number.isInteger(usd) ? `$${usd}` : `$${usd.toFixed(2)}`);

/** The choices as Settings lists them. The ones that can't be had say what they need. */
export function foresightChoices(catalog: ModelCatalog): ForesightChoice[] {
  const { groups } = catalog, here = groups.find((g) => g.kind === 'local' && g.models.length > 0);
  const known = { haiku: newest(groups, 'haiku'), sonnet: newest(groups, 'sonnet'), opus: newest(groups, 'opus') };
  const cost = (family: Family) => {
    const parts = family === 'haiku' ? [known.haiku] : [known.haiku, known[family]];
    if (parts.some((p) => p?.plan === false)) return known.haiku && !known.haiku.plan && known.haiku.version < 5.05 ? { cost: 'Cost depends on its price', usd: null } : { cost: `About ${dollars(MONTH[family])} a month`, usd: MONTH[family] };
    return parts.every((p) => p?.plan) ? { cost: 'Part of your Claude plan', usd: 0 } : { cost: `About ${dollars(MONTH[family])} a month`, usd: MONTH[family] };
  };
  const claude = (family: Family, hint: string): ForesightChoice => {
    const writer = known[family], ready = known.haiku && writer;
    const name = writer?.name ?? `Claude ${family.charAt(0).toUpperCase()}${family.slice(1)}`;
    return {
      id: family, label: family === 'haiku' ? name : `Haiku looks, ${name} writes`, hint, ...cost(family),
      look: ready ? known.haiku!.value : '', write: ready && family !== 'haiku' ? writer.value : '', ...(ready ? {} : { needs: 'Needs Claude, by a plan or a key' }),
    };
  };
  const list: ForesightChoice[] = [
    { id: 'here', label: here ? `On this computer, ${here.models[0]!.label}` : 'On this computer', hint: 'Nothing leaves your PC. Uses your graphics card while it works.', cost: 'Free', usd: 0, look: here ? `${here.id}|${here.models[0]!.id}` : '', write: '', ...(here ? {} : { needs: 'Needs a model running on this computer' }) },
    claude('haiku', 'Quick, and good at short things'), claude('sonnet', 'Better writing'), claude('opus', 'The best writing'),
  ];
  // Without Claude, the model the person already chats with can do both.
  const chat = groups.find((g) => g.active && g.kind !== 'local' && g.models.some((m) => m.id === catalog.current)), model = chat?.models.find((m) => m.id === catalog.current);
  if (!known.haiku && chat && model) list.push({ id: 'chat', label: model.label, hint: 'The model you chat with', cost: chat.kind === 'subscription' ? `Part of ${chat.name}` : 'Cost depends on its price', usd: chat.kind === 'subscription' ? 0 : null, look: `${chat.id}|${model.id}`, write: '' });
  return list;
}

/** The choice in use, or null when nothing is chosen or it is not in the list any more. */
export const chosenOf = (choices: readonly ForesightChoice[], p: Pick<PreferencesSettings, 'foresightModel' | 'foresightWriter'>): ForesightChoice | null =>
  (p.foresightModel ? choices.find((c) => c.look === p.foresightModel && c.write === p.foresightWriter) ?? null : null);
/** What it starts with: Haiku, else the model the person chats with, else the one on this computer. */
export const usualOf = (choices: readonly ForesightChoice[]): ForesightChoice | null => ['haiku', 'chat', 'here'].map((id) => choices.find((c) => c.id === id && c.look)).find(Boolean) ?? null;

/** The choices, read when something shows them; null until they are known. */
export function useForesightChoices(): ForesightChoice[] | null {
  const [choices, setChoices] = useState<ForesightChoice[] | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.resolve(window.mobius.providers?.catalog()).catch(() => null).then((c) => { if (live) setChoices(foresightChoices(asCatalog(c))); });
    return () => { live = false; };
  }, []);
  return choices;
}
