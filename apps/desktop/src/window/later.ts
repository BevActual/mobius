// What an earlier part of the main window calls in a later one. The parts run in order, so an earlier one cannot hold a
// later one's functions: it reads them here when they are needed (a click, a key, an effect, a list being
// drawn), which is after every part has run.
import { useRef, type RefObject } from 'react';
import type { Favourite } from '@mobius/shared';
import type { AppId } from '../apps';
import type { FoundItem } from '../launcher/Launcher';
import type { WorkProject } from './work-tabs';
import type { HubTarget } from '../common/work/search-hub';
import type { LauncherCommand } from '../launcher/launcher-sources';
import type { Suggestion } from '../mobius/surface';

export interface Parts {
  homeBecame: () => void;
  closeSettings: () => void;
  openTarget: (target: HubTarget, label?: string) => void;
  workProjects: WorkProject[];
  space: string;
  openSettings: () => void;
  launch: { find: (query: string) => readonly FoundItem[] | Promise<readonly FoundItem[]>; commands: LauncherCommand[]; openApp: (id: AppId) => void; activateTab: (id: string) => void; newTab: () => void; openRecent: (item: { app: AppId; ref: string; label: string; }) => void; places: { home: () => void; activity: () => void | undefined; changes: () => void | undefined; abilities: () => void | undefined; settings: () => void; }; openMobius: () => void; askAbout: (item: { app?: AppId; label: string; detail?: string; }) => void; ask: ((question: string) => void) | undefined; };
  showPage: (url: string) => void;
  togglePin: (fav: Favourite) => void;
  openSettingsAt: (section: 'connections' | 'keyboard' | 'about' | 'schedules' | 'profiles' | 'voice' | 'safety' | 'mail' | 'calendar' | 'messages' | 'browser' | 'providers') => void;
  startsFor: (id: AppId) => Suggestion[];
  startWithMobius: (prompt: string) => void;
  openFavourite: (fav: Favourite) => void;
  currentFavourite: string | null;
}

export type Later = RefObject<Parts>;

export const useLater = (): RefObject<Parts> => useRef<Parts>(null as unknown as Parts);
