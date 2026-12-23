import type { ForesightAnswers, ForesightAsk } from '@mobius/shared';

/**
 * The preview's Foresight: what a model would answer about the preview's own mail and day, so what is ready can be
 * opened, changed, kept and discarded without one.
 */
const quoted = (prompt: string, sentence: RegExp) => sentence.exec(prompt)?.[0] ?? '';
const looked = (prompt: string) => {
  const load = quoted(prompt, /Could you send me the load figures[^?]*\?/), plan = quoted(prompt, /Can you confirm the build week[^?]*\?/);
  return load ? { worth: true, what: 'Reply to Sam about the load figures', quote: load, due: '', search: ['motor'] }
    : plan ? { worth: true, what: 'Reply to Priya with the build plan', quote: plan, due: '', search: ['build plan', 'build brief'] }
    : { worth: false, what: '', quote: '', due: '', search: [] };
};
const written = (prompt: string) => {
  const said = (body: string, used: number[] = [1]) => ({ ok: true, missing: '', body, used });
  if (/To write: One-page brief/.test(prompt)) return said('## Where it stands\n- The build runs the week of the 23rd at Northfield\n- Packs from Veltro take six weeks from order\n\n## Still open\n- Priya asked for the build week and the plan\n- Who drives the long trailer back\n\n## To settle\n- What everyone brings on the first day');
  if (/build plan/.test(prompt)) return said('Hi Priya,\n\nThe build week is the 23rd. Packs arrive six weeks from order, and the plan is to have two chassis on the sled by Friday afternoon.\n\nThe full plan is in the build brief. Say if Northfield needs anything else by Thursday.\n\nThanks', [1, 2]);
  if (/load figures/.test(prompt)) return said('Hi Sam,\n\nThe motor for the call is the Axion 150 kW unit, with the controller flashed to the build calibration. Axion can ship a loaner controller, and their lead time is four weeks.\n\nI will go through the load figures and the one-page brief before we talk.\n\nThanks');
  if (/A charge from/.test(prompt)) return said('Hello,\n\nMy price went up this month. Could I go back to the price I had before? If not, please tell me what changed.\n\nThank you', []);
  return { ok: false, missing: 'Nothing to go on', body: '', used: [] };
};

export const PREVIEW_FORESIGHT: Record<string, (...args: never[]) => unknown> = {
  'foresight.ask': ((r: ForesightAsk): ForesightAnswers => ({ ok: true, answers: r.items.map((i) => ({ id: i.id, text: JSON.stringify(r.step === 'look' ? looked(i.prompt) : written(i.prompt)) })) })) as never,
  'foresight.prices': ((models: string[]) => Object.fromEntries(models.map((m) => [m, null]))) as never,
  'foresight.spent': () => ({ usd: 0.08, todayUsd: 0.01, guessed: false }),
};
