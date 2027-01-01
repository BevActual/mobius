import type { AppId } from '../../apps';
import { SETTINGS, type SearchHit } from '../../settings/manifest';

/**
 * The Guide's tasks (docs/design/ease.md): how to set Mobius up and change it, a few short steps each. A step opens the
 * real place beside the Guide, so what you read is what you do. Steps name things by what they do, and each place is a
 * row of Settings' own list (manifest.ts), so a renamed or moved setting still opens and a removed one fails the test.
 */
export interface GuideStep { say: string; /** The setting it opens, by its row in Settings. */ setting?: string }
export interface GuideTask {
  id: string;
  title: string;
  detail: string;
  /** Its picture: line paths on a 20 grid, on this app's tile colour. */
  icon: string;
  colour: AppId;
  steps: readonly GuideStep[];
}

export const GUIDE_TASKS: readonly GuideTask[] = [
  {
    id: 'look', title: 'Change how it looks', detail: 'Light or dark, and size', colour: 'photo',
    icon: 'M2.5 10s2.8-4.8 7.5-4.8S17.5 10 17.5 10s-2.8 4.8-7.5 4.8S2.5 10 2.5 10zM10 7.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z',
    steps: [
      { say: 'Pick light, dark, or one that follows your computer. Mobius changes as you choose.', setting: 'theme' },
      { say: 'Make everything bigger or smaller.', setting: 'ui-zoom' },
      { say: 'Change only the size of what Mobius writes to you.', setting: 'chat-text' },
    ],
  },
  {
    id: 'mail', title: 'Add mail and calendar', detail: 'Google, Microsoft or iCloud', colour: 'mail',
    icon: 'M3 5.5h14v9H3zM3.5 6l6.5 5 6.5-5',
    steps: [
      { say: 'Add your mail account. Your mail stays with your provider.', setting: 'mail-accounts' },
      { say: 'Add your calendar, or a link to one.', setting: 'calendar-accounts' },
      { say: 'See every account in one place, and which ones need you to sign in again.', setting: 'connections' },
    ],
  },
  {
    id: 'ai', title: 'Choose your AI', detail: 'A plan you pay for, or a free one', colour: 'browser',
    icon: 'M10 2.8l6.2 3.6v7.2L10 17.2l-6.2-3.6V6.4zM3.8 6.4L10 10l6.2-3.6M10 10v7.2',
    steps: [
      { say: 'Use a plan you already pay for, or a key from any service.', setting: 'plans' },
      { say: 'Or set up a free model that runs on this computer.', setting: 'quick-setup' },
    ],
  },
  {
    id: 'trust', title: 'Decide what Mobius can do', detail: 'Everywhere, or one app at a time', colour: 'slides',
    icon: 'M10 2.8l6 2.2v4.5c0 3.6-2.5 6.3-6 7.7-3.5-1.4-6-4.1-6-7.7V5zM7.3 10l2 2 3.5-4',
    steps: [
      { say: 'Choose how much Mobius does before it asks you.', setting: 'approval-mode' },
      { say: 'Give one app its own rule, or keep Mobius out of it.', setting: 'app-access' },
      { say: 'See what you said to always allow, and take it back.', setting: 'always-allowed' },
    ],
  },
  {
    id: 'voice', title: 'Talk to Mobius', detail: 'Its voice, and when it speaks', colour: 'messages',
    icon: 'M7.5 5.5a2.5 2.5 0 0 1 5 0v4a2.5 2.5 0 0 1-5 0zM4.8 9.5a5.2 5.2 0 0 0 10.4 0M10 14.7v2.5',
    steps: [
      { say: 'Choose what listens to you. This computer can do it, free and private.', setting: 'listen-with' },
      { say: 'Choose the voice that answers.', setting: 'speak-pick' },
      { say: 'Let it speak when you speak, always, or never. The speaker in the message box changes this too.', setting: 'read-aloud' },
    ],
  },
  {
    id: 'browser', title: 'Bring your browser over', detail: 'Bookmarks and history', colour: 'calendar',
    icon: 'M10 3v9M6.5 8.8L10 12.3l3.5-3.5M3.5 13v3.5h13V13',
    steps: [{ say: 'Copy your bookmarks and history from another browser on this computer.', setting: 'bring-over' }],
  },
  {
    id: 'quiet', title: 'Keep it quiet', detail: 'Quiet hours and sounds', colour: 'studio',
    icon: 'M16 11.8A6.8 6.8 0 0 1 8.2 4a6.5 6.5 0 1 0 7.8 7.8z',
    steps: [
      { say: 'Choose the hours when nothing should reach you.', setting: 'quiet-hours' },
      { say: 'Let notifications arrive without a sound.', setting: 'mute-sounds' },
    ],
  },
  {
    id: 'reach', title: 'Get to things faster', detail: 'Keys, and the apps you use most', colour: 'tasks',
    icon: 'M3 6h14v8.5H3zM5.8 8.8h.1M8.6 8.8h.1M11.4 8.8h.1M14.2 8.8h.1M6.5 11.8h7',
    steps: [
      { say: 'Press Ctrl+K and type what you want: an app, a file, a setting or a question.' },
      { say: 'Pin the apps you use most.', setting: 'sidebar-apps' },
      { say: 'Change the keys for anything.', setting: 'shortcut-list' },
    ],
  },
  {
    id: 'memory', title: 'Change what it remembers', detail: 'Keep, correct or forget', colour: 'notes',
    icon: 'M6 3.5h8v13l-4-3-4 3z',
    steps: [{ say: 'Read what Mobius has learned about how you work. Change or forget any of it.', setting: 'remembered' }],
  },
];

/** Where a setting is, as Settings opens it; null when there is no such setting any more. */
export function settingAt(row: string): SearchHit | null {
  for (const section of SETTINGS) {
    for (const subpage of section.subpages) {
      const found = subpage.rows.find((r) => r.id === row);
      if (found) return { section: section.id, subpage: subpage.id, row, label: found.label, description: found.description, where: `${section.label} › ${subpage.label}` };
    }
  }
  return null;
}

/** The tasks a search finds, by anything they say. */
export function searchTasks(query: string): readonly GuideTask[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return GUIDE_TASKS.filter((t) => {
    const text = [t.title, t.detail, ...t.steps.flatMap((s) => [s.say, s.setting ? settingAt(s.setting)?.label ?? '' : ''])].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
