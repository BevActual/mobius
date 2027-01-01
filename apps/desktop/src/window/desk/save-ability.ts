import { withSteps } from '@mobius/shared';
import { ABILITY_ITEM, abilityAsk, jobSteps, markSaved } from '../../apps/store/ability-offer';
import { readRuns, type BackgroundDone } from '../../mobius/background';
import type { DeskWindow } from './DeskLayer';

/** The run writes an Ability from a finished job: keeping it is what saves that job, so it is offered no more. */
export const abilityKept = (run: BackgroundDone): void => { if (run.item?.startsWith(ABILITY_ITEM) && !run.failed && !run.stopped) markSaved(run.item.slice(ABILITY_ITEM.length)); };

/** Save as Ability: Mobius writes it from the job's own steps, in a thread of its own; the new Ability then waits on the Desk to be kept, like any change. */
export async function saveAsAbility({ savingAbility, conversation, handoffs, setToast }: DeskWindow, run: BackgroundDone): Promise<void> {
  // Held before anything is awaited, so a second press starts nothing; once its run is listed, that run hides the offer
  // until it fails, is stopped, or is kept.
  const item = `${ABILITY_ITEM}${run.conversation}`, saving = savingAbility.current;
  const listed = readRuns().some((x) => x.item === item && !x.stopped && conversation.list.find((c) => c.id === x.conversation)?.activity !== 'failed');
  if (saving.has(run.conversation) || listed) return;
  saving.add(run.conversation);
  try {
    const job = jobSteps(await window.mobius.agent.history(run.conversation).catch(() => []));
    const result = await conversation.assign(withSteps(`Save “${run.ask.replace(/\s+/g, ' ').trim().slice(0, 80)}” as an Ability`, abilityAsk(run.ask, job)), [], 'skills', { tools: ['skills', 'files'] });
    if ('error' in result) { setToast(`Mobius could not save it: ${result.error}`); return; }
    handoffs.start(result.id, `Ability from ${run.ask}`, undefined, item);
    setToast('Mobius is writing it as an Ability. It will be on the Desk to keep.');
  } finally { saving.delete(run.conversation); }
}
