import { WHO_VIEWS } from './ActivityApp';
import type { ActivityWho } from './activity-feed';
import { BAR_ICONS, OneBarTools } from '../../ui';

/** The bar of Mobius's own pages (Agents, Activity, Changes): New thread, and on Activity whose work is listed. */
export function MobiusBar({ onNew, who, onWho }: { onNew: () => void; who?: ActivityWho; onWho?: (who: ActivityWho) => void }) {
  const shown = WHO_VIEWS.find((w) => w.id === who)?.name ?? 'All';
  return (
    <OneBarTools app="agent" first={{ label: 'New thread', icon: BAR_ICONS.write, title: 'Start a new thread (Ctrl+N)', run: onNew }}
      groups={who && onWho ? [[{ label: shown, name: `Who did it: ${shown}`, icon: BAR_ICONS.people, menu: WHO_VIEWS.map((w) => ({ label: w.name, checked: w.id === who, run: () => onWho(w.id) })) }]] : []} />
  );
}
