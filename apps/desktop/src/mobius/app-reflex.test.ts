import { describe, expect, it, vi } from 'vitest';
import { appReflex, setAppReflexes } from './app-reflex';

describe('reflexes in Mobius', () => {
  const ran: string[] = [];
  const command = (id: string, label: string) => ({ id, label, run: () => ran.push(id) });
  const openApp = vi.fn();
  setAppReflexes({ commands: [command('file-new-note', 'New note'), command('view-today', 'Today'), command('file-delete', 'Delete note'), command('a-print', 'Print'), command('b-print', 'Print'), command('db-form', 'Form')], openApp });

  it('runs the one command a plain message names', () => {
    appReflex('New note')?.run();
    appReflex('hey Mobius, today please')?.run();
    expect(ran).toEqual(['file-new-note', 'view-today']);
  });

  it('opens an app by its own name', () => {
    appReflex('open Calendar')?.run();
    appReflex('go to my mail')?.run();
    appReflex('show me the messages app')?.run();
    expect(appReflex('show me the chat app')).toBeNull();
    expect(openApp.mock.calls.map((c) => c[0])).toEqual(['calendar', 'mail', 'messages']);
    expect(appReflex('open calendar')?.label).toBe('Opened Calendar');
  });

  it('leaves requests, risky commands and choices to the model', () => {
    expect(appReflex('make a new note about the launch plan and add a task')).toBeNull();
    expect(appReflex('delete note')).toBeNull();
    expect(appReflex('print')).toBeNull();
    expect(appReflex('what is on today')).toBeNull();
    expect(appReflex('open the quarterly report')).toBeNull();
    expect(appReflex('open the form')).toBeNull();
    expect(appReflex('')).toBeNull();
  });
});
