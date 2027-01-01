import { describe, expect, it } from 'vitest';
import { commandStarts, isMeant, rankApps, sectionsOf, settingNamed } from './Launcher';

describe('launcher', () => {
  it('where asking comes first, opens only what the words name', () => {
    const row = (kind: LauncherItem['kind'], label: string, id = label) => ({ id, kind, label });
    expect(isMeant(row('app', 'Finance'), 'budget')).toBe(false);
    expect(isMeant(row('app', 'Calendar'), 'cal')).toBe(true);
    expect(isMeant(row('place', 'Plan limits', 'set-1'), 'PLAN L')).toBe(false);
    expect(isMeant(row('place', 'Plan limits', 'set-1'), 'plan limits')).toBe(true);
    expect(isMeant(row('item', 'Plan the launch'), 'plan the')).toBe(true);
    expect(isMeant(row('item', 'What is due first'), 'what is due')).toBe(false);
    expect(isMeant(row('command', 'Juniper Law', 'cmd-space-1'), 'juniper')).toBe(true);
    expect(isMeant(row('item', 'Alder Cafe second quote'), 'second cafe')).toBe(true);
    expect(isMeant(row('item', 'Spring fair'), 'budget for the spring fair')).toBe(false);
    expect(isMeant(row('answer', '48'), '12*4')).toBe(true);
    // The same question another morning is asked again, not looked up; a few of a thread's words still find it.
    expect(isMeant({ ...row('item', 'Plan for today'), app: 'agent' }, 'plan for today')).toBe(false);
    expect(isMeant({ ...row('item', 'Compare the cell quotes'), app: 'agent' }, 'cell quotes')).toBe(true);
  });
  it('offers the apps used last first, and names that start with what was typed before others', () => {
    const apps = [{ id: 'browser', name: 'Browser' }, { id: 'notes', name: 'Notes' }, { id: 'reader', name: 'Reader' }, { id: 'research', name: 'Research' }] as const;
    expect(rankApps(apps, '', ['research', 'notes']).map((a) => a.id)).toEqual(['research', 'notes', 'browser', 'reader']);
    expect(rankApps(apps.filter((a) => a.name.toLowerCase().includes('re')), 're', []).map((a) => a.id)).toEqual(['reader', 'research']);
    expect(rankApps([{ id: 'browser', name: 'Browser' }, { id: 'reader', name: 'Reader' }] as const, 'r', []).map((a) => a.id)).toEqual(['reader', 'browser']);
  });
});

import { frequentSites } from '../apps/browser/StartPage';
describe('start page', () => {
  it('offers the sites visited most, once each', () => {
    const h = (url: string) => ({ url, title: url, at: 0 });
    expect(frequentSites([h('https://a.example/1'), h('https://www.b.example/'), h('https://a.example/2'), h('mobius:x')] as never).map((s) => s.site)).toEqual(['a.example', 'b.example']);
  });
});

import { pinnedApps, stepFrom, type LauncherItem } from './Launcher';
describe('launcher with nothing typed', () => {
  const kinds: LauncherItem['kind'][] = ['ask', 'pinned', 'pinned', 'pinned', 'recent', 'recent', 'place', 'place'];
  it('moves along the rows across and between rows, keeping the place in a row', () => {
    expect(stepFrom(kinds, 0, 'ArrowDown')).toBe(1);
    expect(stepFrom(kinds, 2, 'ArrowRight')).toBe(3);
    expect(stepFrom(kinds, 3, 'ArrowRight')).toBe(3);
    expect(stepFrom(kinds, 3, 'ArrowDown')).toBe(4);
    expect(stepFrom(kinds, 4, 'ArrowUp')).toBe(1);
    expect(stepFrom(kinds, 5, 'ArrowDown')).toBe(6);
    expect(stepFrom(kinds, 7, 'ArrowDown')).toBe(0);
    expect(stepFrom(kinds, 0, 'ArrowUp')).toBe(6);
    expect(stepFrom(kinds, 4, 'ArrowLeft')).toBe(4);
  });
  it('pins each app once, leaves Home to the places, and starts with the everyday apps', () => {
    expect(pinnedApps(['mail', 'agent', 'mail', 'notes'])).toEqual(['mail', 'notes']);
    expect(pinnedApps()).toContain('mail');
  });
});

describe('settings found from the launcher', () => {
  it('a single word must be in the setting’s name or place; a phrase may match its search words', () => {
    expect(settingNamed({ label: 'Typeface', where: 'Apps › Docs' }, 'Documents')).toBe(false);
    expect(settingNamed({ label: 'Typeface', where: 'Apps › Docs' }, 'typeface')).toBe(true);
    expect(settingNamed({ label: 'Week numbers', where: 'Apps › Calendar' }, 'calendar')).toBe(true);
    expect(settingNamed({ label: 'Theme', where: 'Appearance › Theme' }, 'dark mode')).toBe(true);
  });
});

describe('commands by the start of their name', () => {
  it('finds setup as one word or two', () => {
    const setup = { label: 'Set up Mobius', also: 'setup start over first run onboarding' };
    expect(commandStarts(setup, 'set up')).toBe(true);
    expect(commandStarts(setup, 'setup')).toBe(true);
    expect(commandStarts(setup, 'mobius')).toBe(false);
  });
});

describe('the order of the groups', () => {
  it('draws the group of the row Enter opens right after Ask Mobius', () => {
    expect(sectionsOf(['ask', 'command', 'place', 'item'], 'command')).toEqual(['ask', 'command', 'place', 'item']);
    expect(sectionsOf(['ask', 'command', 'place'], 'command', true)).toEqual(['command', 'ask', 'place']);
    expect(sectionsOf(['ask', 'app', 'place'], 'app')).toEqual(['ask', 'app', 'place']);
    // With no AI chosen there is no Ask row: the group comes first.
    expect(sectionsOf(['app', 'place', 'command'], 'app')).toEqual(['app', 'place', 'command']);
    expect(sectionsOf(['pinned', 'recent', 'place'], null)).toEqual(['pinned', 'recent', 'place']);
  });
});
