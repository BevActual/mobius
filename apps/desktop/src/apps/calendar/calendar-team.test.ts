import { describe, expect, it } from 'vitest';
import { teamCalendarFolder, teamCalendarNote } from './calendar-team';

describe('team calendars', () => {
  it('say whose they are and what the person may do', () => {
    expect(teamCalendarNote({ id: 's1', name: 'Team', role: 'owner', from: '' })).toBe('Yours, shared through your team');
    expect(teamCalendarNote({ id: 's2', name: 'Holidays', role: 'read', from: 'Ann Lee' })).toBe('Shared by Ann Lee. You can view it');
    expect(teamCalendarNote({ id: 's3', name: 'Rota', role: 'edit' })).toBe('You can add and change events');
  });
  it('are kept in a folder of their own name', () => {
    expect(teamCalendarFolder('On call')).toBe('calendar/On call');
  });
});
