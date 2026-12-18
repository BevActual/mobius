import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { callsTool, says, startModel, type ModelFixture } from './model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-terminal-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'code', 'site'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'code', 'site', 'hello.txt'), 'hello from the site\n');
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

test('commands run in the workspace, cd stays inside it, one keeps running until stopped, and Mobius explains output', async () => {
  model = await startModel([says(['It printed the file: one line of text.'])]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Terminal');
  await shell.keyboard.press('Enter');
  // Mobius's command blocks (Shell, the real terminals, is the other view).
  await shell.getByRole('radiogroup', { name: 'Terminal view' }).getByRole('radio', { name: 'Commands' }).click();

  const page = shell.getByRole('region', { name: 'Terminal' });
  const screen = page.getByRole('log', { name: 'Terminal output' });
  const line = page.getByRole('textbox', { name: 'Command' });
  const type = async (command: string) => { await expect(line).toBeEnabled(); await line.fill(command); await line.press('Enter'); };

  await type('cd code/site');
  await expect(page.locator('.term-input .term-prompt')).toHaveText('~/code/site $');
  await type(process.platform === 'win32' ? 'type hello.txt' : 'cat hello.txt');
  await expect(screen.locator('.term-out').last()).toHaveText('hello from the site');
  await type('cd ../../..');
  await expect(screen).toContainText('that is outside the workspace');
  await expect(page.locator('.term-input .term-prompt')).toHaveText('~/code/site $');
  // Earlier lines come back with the arrow keys.
  await line.press('ArrowUp');
  await expect(line).toHaveValue('cd ../../..');
  await line.press('ArrowUp');
  await expect(line).toHaveValue(process.platform === 'win32' ? 'type hello.txt' : 'cat hello.txt');
  await line.fill('');

  // Mobius reads the last output when asked.
  await shell.getByRole('button', { name: 'Explain this' }).click();
  await expect(shell.getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toContainText('one line of text');
  expect(JSON.stringify(model.requests[0]!.messages)).toContain('hello from the site');

  // A command that keeps running is listed with what it prints, and stops.
  await page.getByRole('checkbox', { name: 'Keep running' }).check();
  await type('node -e "setInterval(() => console.log(\'tick\'), 200)"');
  const running = shell.getByRole('list', { name: 'Running commands' });
  await expect(running.locator('li[data-running]')).toHaveCount(1);
  await running.getByRole('button', { name: /setInterval/ }).click();
  await expect(running.getByLabel(/Output of/)).toContainText('tick');
  await running.getByRole('button', { name: 'Stop' }).click();
  await expect(running.locator('li[data-running]')).toHaveCount(0);
});

test('the terminal is a bottom panel in Code too, with its places beside it, and Ctrl+K still opens it alone', async () => {
  model = await startModel([says(['Done.'])]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Code');
  await shell.keyboard.press('Enter');
  await shell.getByRole('tab', { name: 'View', exact: true }).click();
  await shell.getByRole('menubar', { name: 'Panels' }).getByRole('menuitem', { name: 'Panels', exact: true }).click();
  await shell.getByRole('menuitemcheckbox', { name: 'Terminal' }).click();
  await shell.getByRole('tab', { name: 'Home', exact: true }).click();
  const panel = shell.getByRole('region', { name: 'Terminal' }).filter({ has: shell.getByRole('log', { name: 'Terminal output' }) }).first();
  const line = panel.getByRole('textbox', { name: 'Command' });
  await line.fill('cd code/site');
  await line.press('Enter');
  await expect(panel.locator('.term-input .term-prompt')).toHaveText('~/code/site $');
  await expect(shell.locator('.term-panel').getByRole('list', { name: 'Places' })).toBeVisible();
  // The Terminal is no longer an app of its own in the list, but Ctrl+K opens it alone, where it was left.
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Terminal');
  await shell.keyboard.press('Enter');
  // Mobius's command blocks (Shell, the real terminals, is the other view).
  await shell.getByRole('radiogroup', { name: 'Terminal view' }).getByRole('radio', { name: 'Commands' }).click();
  await expect(shell.locator('.term-panel')).toHaveCount(0);
  await expect(shell.getByRole('region', { name: 'Terminal' }).locator('.term-input .term-prompt')).toHaveText('~/code/site $');
});

test('output shows its colours and progress lines; Tab completes names, → takes an earlier command, Ctrl+R finds one, Ctrl+F finds in the output, and a block folds', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Terminal');
  await shell.keyboard.press('Enter');
  // Mobius's command blocks (Shell, the real terminals, is the other view).
  await shell.getByRole('radiogroup', { name: 'Terminal view' }).getByRole('radio', { name: 'Commands' }).click();
  const page = shell.getByRole('region', { name: 'Terminal' });
  const screen = page.getByRole('log', { name: 'Terminal output' });
  const line = page.getByRole('textbox', { name: 'Command' });
  const type = async (command: string) => { await expect(line).not.toHaveAttribute('readonly'); await line.fill(command); await line.press('Enter'); };
  const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell.waitForTimeout(300); await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `terminal-${name}.png`) }); } };

  await type('cd code/site');
  // Tab completes the file name, and a space follows it.
  await expect(line).not.toHaveAttribute('readonly');
  await line.fill('cat hel');
  await line.press('Tab');
  await expect(line).toHaveValue('cat hello.txt ');
  await line.fill('');
  // A folder completes with a / and no space, to go on into it.
  await type('cd ~');
  await expect(page.locator('.term-input .term-prompt')).toHaveText('~ $');
  await line.fill('cd co');
  await line.press('Tab');
  await expect(line).toHaveValue('cd code/');
  await line.press('Enter');
  await type('cd site');
  await expect(page.locator('.term-input .term-prompt')).toHaveText('~/code/site $');

  // Colours from escape codes show as colours, and a progress line ends as its last state.
  await type('node -e "const e=String.fromCharCode(27);console.log(e+\'[31mred\'+e+\'[0m plain\');process.stdout.write(\'10%\'+String.fromCharCode(13)+\'100%\')"');
  const out = screen.locator('.term-out').last();
  await expect(out).toHaveText('red plain\n100%');
  await expect(out.locator('span', { hasText: 'red' })).toHaveCSS('color', 'rgb(197, 15, 31)');

  // The rest of an earlier command shows after what is typed; → takes it.
  await line.fill('cd s');
  await expect(page.locator('.term-ghost')).toHaveText('cd site');
  await line.press('ArrowRight');
  await expect(line).toHaveValue('cd site');
  await line.fill('');

  // Ctrl+R finds an earlier command by any part of it.
  await line.press('Control+r');
  const search = page.getByRole('dialog', { name: 'Search history' });
  await search.getByRole('textbox', { name: 'Search history' }).fill('code/');
  await expect(search.getByRole('list', { name: 'Commands found' }).getByRole('button')).toHaveText(['cd code/', 'cd code/site']);
  await shot('history');
  await search.getByRole('textbox', { name: 'Search history' }).press('Enter');
  await expect(line).toHaveValue('cd code/');
  await line.fill('');

  // Ctrl+F finds in what was printed.
  await line.press('Control+f');
  const find = page.getByRole('textbox', { name: 'Find in output' });
  await find.fill('plain');
  await expect(page.locator('.term-findcount')).toHaveText('1 of 1');
  await expect(screen.locator('mark.term-find[data-current]')).toHaveText('plain');
  await shot('find');
  await find.press('Escape');
  await expect(find).toBeHidden();

  // A block's output folds away and comes back.
  const block = screen.locator('.term-entry').last();
  await block.hover();
  await block.getByRole('button', { name: 'Fold output' }).click();
  await expect(block).toContainText('2 lines folded');
  await block.getByRole('button', { name: 'Show output' }).click();
  await expect(block.locator('.term-out')).toHaveText('red plain\n100%');
});

test('Shell: a real terminal in tabs runs a shell (with what it printed drawn again on return), a second tab, find, and close', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_TERMINAL_LOG: '1' } });
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Terminal');
  await shell.keyboard.press('Enter');
  await expect(shell.getByRole('radiogroup', { name: 'Terminal view' }).getByRole('radio', { name: 'Shell' })).toHaveAttribute('aria-checked', 'true');
  const page = shell.getByRole('region', { name: 'Terminal' });
  const tabs = page.getByRole('tablist', { name: 'Terminals' });
  await expect(tabs.getByRole('tab')).toHaveCount(1, { timeout: 10_000 });
  const rows = page.locator('.term-shell-box .xterm-rows');
  await expect(page.getByRole('textbox', { name: /^Terminal: / })).toBeFocused({ timeout: 10_000 });
  // The usual shell: PowerShell on Windows, a POSIX shell elsewhere; each line prints what the test looks for only when run.
  const windows = process.platform === 'win32';
  await shell.keyboard.type(windows ? '$e = [char]27; "made-$(40+2)"; "$e[32mgreen$e[0m"' : 'echo made-$((40+2)) && printf "\\033[32mgreen\\033[0m\\n"');
  await shell.keyboard.press('Enter');
  await expect(rows).toContainText('made-42', { timeout: 10_000 });
  await expect(rows.locator('span', { hasText: 'green' }).first()).toBeVisible();
  // A program that takes the whole screen (the alternate screen, as vim uses) and gives it back.
  await shell.keyboard.type(windows
    ? '[Console]::Write("$e[?1049h$e[2J$e[HWHOLE-$(6*7)"); Start-Sleep -Milliseconds 1000; [Console]::Write("$e[?1049l")'
    : 'printf "\\033[?1049h\\033[2J\\033[H%s" WHOLE-$((6*7)); sleep 1; printf "\\033[?1049l"');
  await shell.keyboard.press('Enter');
  await expect(rows).toContainText('WHOLE-42');
  await expect(rows).not.toContainText('WHOLE-42', { timeout: 5_000 });
  await expect(rows).toContainText('made-42');
  if (process.env.MOBIUS_SCREENS) { await shell.waitForTimeout(300); await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'terminal-shell.png') }); }
  // A second terminal; the first keeps running, and what it printed is drawn again when it comes back.
  await page.getByRole('button', { name: 'New terminal' }).click();
  await expect(tabs.getByRole('tab')).toHaveCount(2);
  await expect(tabs.getByRole('tab').nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(rows).not.toContainText('made-42');
  await shell.keyboard.type('echo second-tab');
  await shell.keyboard.press('Enter');
  await expect(rows).toContainText('second-tab');
  await shell.keyboard.press('Control+Shift+1');
  await expect(tabs.getByRole('tab').first()).toHaveAttribute('aria-selected', 'true');
  await expect(rows).toContainText('made-42');
  // Find in what it printed.
  await shell.keyboard.press('Control+Shift+F');
  await page.getByRole('textbox', { name: 'Find in terminal' }).fill('made');
  await expect(page.locator('.term-shell-box .xterm-decoration-top, .term-shell-box .xterm-find-result-decoration').first()).toBeAttached();
  await shell.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Find in terminal' })).toHaveCount(0);
  // exit ends the shell: the tab says so and offers another.
  await page.getByRole('textbox', { name: /^Terminal: / }).focus();
  // On the Windows runner the first key typed after find closes is lost ("xit 3"). The suspect is the focus report
  // (ESC [ I) the terminal sends when it takes the keys back, which the host log shows with MOBIUS_TERMINAL_LOG; until
  // that is settled a throwaway key goes first.
  await shell.keyboard.type(' ');
  await shell.keyboard.press('Backspace');
  await shell.waitForTimeout(300);
  await shell.keyboard.type('exit 3');
  // The shell has the whole line (it draws what is typed) before Enter goes: the Esc that closed find did not reach it,
  // or PowerShell would have read the 'e' as Alt+E and lost it.
  await expect(rows).toContainText('exit 3');
  await shell.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('ended (code 3)', { timeout: 10_000 });
  await page.getByRole('button', { name: /^Close / }).first().click();
  await expect(tabs.getByRole('tab')).toHaveCount(1);
});

test('a command that failed offers Fix with Mobius, which sends it with its output; Mobius can read the terminal but not type in it', async () => {
  fs.writeFileSync(path.join(userData, 'workspace', 'code', 'site', 'build.js'), "console.log('src/app.ts(3,5): error TS2322: Type string is not number.'); process.exit(2)\n");
  model = await startModel([callsTool('terminal-read', {}), says(['Line 3 of src/app.ts gives a string where a number goes.'])]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Terminal');
  await shell.keyboard.press('Enter');
  await shell.getByRole('radiogroup', { name: 'Terminal view' }).getByRole('radio', { name: 'Commands' }).click();
  const page = shell.getByRole('region', { name: 'Terminal' });
  const line = page.getByRole('textbox', { name: 'Command' });
  for (const command of ['cd code/site', 'node build.js']) {
    await expect(line).toBeEnabled();
    await line.fill(command);
    await line.press('Enter');
  }
  await expect(page.locator('.term-exit').last()).toHaveText('Exit code 2');
  await page.getByRole('button', { name: 'Fix with Mobius' }).click();
  const log = shell.getByRole('log', { name: 'Conversation' });
  await expect(log.locator('.msg.assistant')).toContainText('gives a string where a number goes');
  const sent = JSON.stringify(model.requests[0]!.messages);
  expect(sent).toContain('This command failed in my terminal with exit code 2, run in ~/code/site');
  expect(sent).toContain('Code project \\"site\\"');
  expect(sent).toContain('error TS2322');
  // terminal.read: what the prompt printed, as untrusted data.
  const read = JSON.stringify(model.requests[1]!.messages);
  expect(read).toContain('untrusted-data source=\\"terminal.read\\"');
  expect(read).toContain('$ node build.js (exit code 2)');
  // The model is offered no tool that types into a terminal.
  const offered = (model.requests[0]!.tools as Array<{ function: { name: string } }>).map((t) => t.function.name);
  expect(offered).toContain('terminal-read');
  expect(offered.filter((n) => n.startsWith('terminal-'))).toEqual(['terminal-read']);
});
