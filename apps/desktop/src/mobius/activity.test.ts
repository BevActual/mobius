import { describe, expect, it } from 'vitest';
import { activityOf, appOfTool, appOfTurn, sayOfTurn, sayWhileWaiting, toolLabel } from './activity';
import { describeAction, pastAction } from '../common/work/actions';
import { windowOfStep } from './ChatPanel';
import { initialConversation, type ConversationState, type Item } from './conversation';

const busy = (items: Item[]): ConversationState => ({ ...initialConversation('c'), items, busy: true });
const tool = (name: string, status: 'running' | 'waiting' | 'done', args?: unknown): Item => ({ kind: 'tool', id: name + status, callId: name, name, status, args });

describe('what the agent is doing', () => {
  it('is nothing while idle', () => {
    expect(activityOf({ ...busy([tool('tasks.add', 'running')]), busy: false })).toBeNull();
  });
  it('names the running tool and the app it works in', () => {
    expect(activityOf(busy([tool('browser.read', 'done'), tool('tasks.add', 'running')]))).toEqual({ label: 'Adding a task', app: 'tasks', needsYou: false });
    expect(activityOf(busy([tool('files.write', 'running', { path: 'notes\\Work\\Plan.md' })]))).toMatchObject({ label: 'Writing in Notes', app: 'notes' });
  });
  it('says Paused, and where Mobius stopped, once the person took over', () => {
    expect(activityOf({ ...busy([tool('files.write', 'running', { path: 'notes/A.md' })]), control: { step: 2, of: 4 } })).toEqual({ label: 'Paused', app: null, needsYou: false, paused: { step: 2, of: 4 } });
  });
  it('knows the app this turn last worked in, while it thinks between steps', () => {
    const user: Item = { kind: 'user', id: 'u', text: 'Tidy' } as Item;
    expect(appOfTurn(busy([tool('tasks.add', 'done'), user, tool('files.read', 'done', { path: 'notes/A.md' }), tool('clock.now', 'done')]))).toBe('notes');
    expect(appOfTurn(busy([tool('tasks.add', 'done'), user]))).toBeNull();
    expect(appOfTurn({ ...busy([tool('tasks.add', 'done')]), busy: false })).toBeNull();
  });
  it('puts waiting for the person first, and says where', () => {
    expect(activityOf(busy([tool('browser.open', 'waiting'), tool('tasks.list', 'running')]))).toEqual({ label: 'Waiting for you to allow it', app: 'browser', needsYou: true });
    expect(activityOf(busy([{ kind: 'question', id: 'q', callId: 'q', question: 'Which?', choices: [], status: 'open' }]))).toMatchObject({ label: 'Waiting for your answer', needsYou: true });
  });
  it('says Filling in on a site, and Your turn when a page waits for the person to sign in', () => {
    expect(activityOf(busy([tool('browser.act', 'running')]))).toMatchObject({ app: 'browser', word: 'Filling in' });
    expect(activityOf(busy([{ kind: 'question', id: 'q', callId: 'q', question: 'Sign in?', choices: ['I’m in', 'Stop the job'], status: 'open' }]))).toMatchObject({ needsYou: true, word: 'Your turn' });
  });
  it('says Writing while the answer streams, and Thinking otherwise', () => {
    expect(activityOf(busy([tool('tasks.add', 'done'), { kind: 'assistant', id: 'a', text: 'Hi', streaming: true }]))?.label).toBe('Writing');
    expect(activityOf(busy([{ kind: 'user', id: 'u', text: 'hi' }]))?.label).toBe('Thinking');
  });
  it('carries the plan progress', () => {
    const plan: Item = { kind: 'plan', id: 'p', items: [{ text: 'a', status: 'done' }, { text: 'b', status: 'in_progress' }, { text: 'c', status: 'pending' }] };
    expect(activityOf(busy([plan, tool('browser.read', 'running')]))?.step).toEqual({ done: 1, total: 3 });
  });
});

describe('tools and apps', () => {
  it('maps tools to apps, files by their folder', () => {
    expect(appOfTool('browser.tabs')).toBe('browser');
    expect(appOfTool('files.edit', { path: 'tasks/Inbox.md' })).toBe('tasks');
    expect(appOfTool('files.read', { path: 'other.md' })).toBeNull();
    expect(appOfTool('todo.write')).toBeNull();
  });
  it('labels tools in plain words, including ones from other servers', () => {
    expect(toolLabel('files.read', { path: 'notes/a.md' })).toBe('Reading a note');
    expect(toolLabel('mcp.github.create_issue')).toBe('Using github');
    expect(toolLabel('Edit notes.md')).toBe('Edit notes.md');
    expect(toolLabel('something.new')).toBe('Working');
  });
});

describe('Mobius in other programs', () => {
  it('names the program it is working in, and says what each step did', () => {
    expect(toolLabel('computer.click', { app: 'excel', window: 7, control: 'Bold' })).toBe('Clicking in Excel');
    expect(toolLabel('computer.windows', {})).toBe('Looking at your windows');
    expect(describeAction('computer.commit', { app: 'outlook', window: 3, control: 'Send' })).toBe('press “Send” in Outlook');
    expect(pastAction('computer.type', { app: 'notepad.exe', window: 3, text: 'hello' })).toBe('Typed “hello” in Notepad');
    expect(pastAction('computer.focus', { app: 'excel', window: 3 })).toBe('Brought Excel to the front');
    expect(windowOfStep('computer.click', { app: 'excel', window: 7 })).toEqual({ app: 'excel', window: 7 });
    expect(pastAction('computer.point', { app: 'excel', window: 3, control: 'Export', label: 'Here' })).toBe('Pointed at “Export” in Excel');
    expect(windowOfStep('computer.windows', {})).toBeNull();
    expect(windowOfStep('browser.click', { app: 'excel', window: 7 })).toBeNull();
  });
});

describe('Auto counting down', () => {
  it('is shown as going ahead, not as needing the person', () => {
    const counting: Item = { kind: 'tool', id: 't', callId: 'c', name: 'mail.send', status: 'waiting', requestId: 4, countdownUntil: Date.now() + 4000 };
    expect(activityOf(busy([counting]))).toMatchObject({ needsYou: false, label: 'Going ahead in a moment (Stop to cancel)' });
  });
});

describe('sayWhileWaiting', () => {
  const said = (text: string): Item => ({ kind: 'assistant', id: 'a' + text, text } as Item);
  it('says what a running step does, unless Mobius just said something itself', () => {
    expect(sayWhileWaiting([tool('computer.read', 'running', { app: 'excel' })])?.line).toMatch(/^Looking at .+\.$/);
    expect(sayWhileWaiting([said('Let me look.'), tool('computer.read', 'running', { app: 'excel' })])).toBeNull();
    expect(sayWhileWaiting([said('Let me look.'), tool('computer.read', 'done'), tool('computer.look', 'running', { app: 'excel' })])?.id).toBe('computer.lookrunning');
    expect(sayWhileWaiting([tool('mail.send', 'waiting')])?.line).toBe('I need your OK for this one.');
    expect(sayWhileWaiting([tool('computer.read', 'done')])).toBeNull();
    expect(sayWhileWaiting([])).toBeNull();
  });
});

describe('sayOfTurn', () => {
  it('says Mobius\'s words, and why when the request could not go or stopped', () => {
    expect(sayOfTurn([{ kind: 'error', id: 'e', text: 'No model is set up.' }])).toBe('No model is set up.');
    expect(sayOfTurn([{ kind: 'assistant', id: 'a', text: 'Let me look.', streaming: false }, tool('mail.search', 'done'), { kind: 'error', id: 'e', text: 'The model stopped.', failed: true }])).toBe('Let me look.\n\nThe model stopped.');
    expect(sayOfTurn([tool('mail.search', 'done')])).toBe('');
  });
});
