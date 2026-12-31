import { WHO_VIEWS } from './ActivityApp';
import type { ActivityWho } from './activity-feed';
import { BAR_ICONS, OneBarTools } from '../../ui';

/**
 * Home's one-row bar: New chat. Everything else on Home is the message box, so the bar stays short. On
 * Activity it also says whose work is listed. Ask is not here: the page itself is where you ask.
 */
export function HomeBar({ onNew, space, who, onWho }: { onNew: () => void; /** The space Home shows: what is started here is kept in it. */ space?: { name: string; onThread: () => void }; who?: ActivityWho; onWho?: (who: ActivityWho) => void }) {
  const shown = WHO_VIEWS.find((w) => w.id === who)?.name ?? 'All';
  return (
    <OneBarTools app="agent"
      first={space ? { label: 'New thread', icon: BAR_ICONS.write, title: `New thread in ${space.name}`, run: space.onThread } : { label: 'New thread', icon: BAR_ICONS.write, title: 'Start a new thread (Ctrl+N)', run: onNew }}
      groups={who && onWho ? [[{ label: shown, name: `Who did it: ${shown}`, icon: BAR_ICONS.people, menu: WHO_VIEWS.map((w) => ({ label: w.name, checked: w.id === who, run: () => onWho(w.id) })) }]] : []} />
  );
}
