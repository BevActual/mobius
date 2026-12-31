import type { CodeProcess, TerminalSession } from '@mobius/shared';

/** The preview's terminals: two that have printed something already and take no keys, so Terminal can be looked at without the core. */
const E = '\u001b[';
const started = Date.now() - 1_200_000;
const PRINTED: Record<number, string> = {
  2: [
    `${E}38;5;105m~/code/site${E}0m ${E}32mmain${E}0m $ npm test`, '',
    `${E}1m RUN ${E}0m vitest`, '',
    ` ${E}32m✓${E}0m src/cart.test.ts ${E}2m(12 tests)${E}0m 41ms`,
    ` ${E}32m✓${E}0m src/prices.test.ts ${E}2m(8 tests)${E}0m 22ms`,
    ` ${E}31m✗${E}0m src/common/time/dates.test.ts ${E}2m(5 tests | 1 failed)${E}0m 18ms`, '',
    ` Tests  ${E}31m1 failed${E}0m | ${E}32m24 passed${E}0m`, '',
    `${E}38;5;105m~/code/site${E}0m ${E}32mmain${E}0m $ `,
  ].join('\r\n'),
  1: `${E}38;5;105m~${E}0m $ `,
};
const sessions: TerminalSession[] = [
  { id: 1, shell: 'bash', cwd: '', started, cols: 100, rows: 30, running: true, code: null },
  { id: 2, shell: 'bash', cwd: 'code/site', started: started + 60_000, cols: 100, rows: 30, running: true, code: null },
];

/** Commands typed at the prompt: what a few print, at once. */
const ANSWERS: Record<string, string> = { ls: 'code\ndocs\nnotes\nREADME.md', 'git status': `On branch main\nChanges not staged for commit:\n\n  ${E}31mmodified:   src/common/time/dates.ts${E}0m` };
const ran: CodeProcess[] = [];

export const PREVIEW_TERMINAL: Record<string, (...args: never[]) => unknown> = {
  'terminal.places': () => [{ cwd: '', name: 'Workspace' }, { cwd: 'code/site', name: 'site', within: 'code' }, { cwd: 'code/kestrel', name: 'kestrel', within: 'code' }],
  'terminal.processes': () => [],
  'terminal.resolve': ((cwd: string, to: string) => ({ ok: true, cwd: to.startsWith('/') ? to.slice(1) : cwd })) as never,
  'terminal.begin': ((_cwd: string, command: string) => {
    const known = ANSWERS[command];
    ran.push({ id: ran.length + 1, command, by: 'person', started: Date.now(), running: false, code: known === undefined ? 127 : 0, output: known ?? `bash: ${command}: command not found` });
    return { id: ran.length };
  }) as never,
  'terminal.output': ((id: number) => ran[id - 1]) as never,
  'terminal.sessions': () => [...sessions],
  'terminal.shells': () => [{ shell: 'bash', name: 'bash' }, { shell: 'pwsh', name: 'pwsh' }],
  'terminal.open': ((cwd: string, shell: string) => {
    const s: TerminalSession = { id: Math.max(0, ...sessions.map((x) => x.id)) + 1, shell: shell || 'bash', cwd, started: Date.now(), cols: 100, rows: 30, running: true, code: null };
    sessions.push(s);
    PRINTED[s.id] = PRINTED[1]!;
    return { ok: true, ...s };
  }) as never,
  'terminal.read': ((id: number) => { const s = sessions.find((x) => x.id === id); return s ? { ok: true, ...s, data: PRINTED[id] ?? '', end: (PRINTED[id] ?? '').length } : { ok: false, message: 'that terminal is not there' }; }) as never,
  'terminal.close': ((id: number) => { const at = sessions.findIndex((x) => x.id === id); if (at >= 0) sessions.splice(at, 1); }) as never,
};
