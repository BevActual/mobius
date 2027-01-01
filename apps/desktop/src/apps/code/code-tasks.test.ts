import { describe, expect, it } from 'vitest';
import { fileTask, linkOutput, packageManager, parseJsonc, projectFile, projectTasks, vscodeTasks } from './code-tasks';

describe('Run a task', () => {
  it('runs the open file on its own where it is a program, and leaves a name a shell would misread', () => {
    expect(fileTask('second.js')).toEqual({ command: 'node second.js', from: 'the open file', keep: false });
    expect(fileTask('src/my tool.py')?.command).toBe('python3 "src/my tool.py"');
    expect(fileTask('a.py', true)?.command).toBe('python a.py');
    expect(fileTask('-x.sh')?.command).toBe('bash ./-x.sh');
    for (const other of ['readme.md', 'app.ts', 'style.css', 'js', '$(rm).js', 'a"b.js']) expect(fileTask(other)).toBeNull();
  });

  it('finds the scripts, Cargo commands and Makefile targets a project names', () => {
    const tasks = projectTasks({
      packageJson: JSON.stringify({ scripts: { build: 'tsc', dev: 'vite', test: 'vitest run', pretest: 'x', 'lint:fix': 'eslint --fix .', watch: 'tsc -w', bad: 3 } }),
      cargoToml: '[package]\nname = "x"\n',
      makefile: '.PHONY: all\nall: build\nbuild:\n\tcc x.c\nVAR := 1\nall: again\n',
    });
    expect(tasks.map((t) => `${t.command}${t.keep ? ' (keeps)' : ''}`)).toEqual([
      'npm run build', 'npm run dev (keeps)', 'npm run test', 'npm run lint:fix', 'npm run watch (keeps)',
      'cargo build', 'cargo run', 'cargo test', 'cargo check', 'cargo clippy',
      'make all', 'make build',
    ]);
    expect(projectTasks({ packageJson: '{ not json', cargoToml: '[dependencies]\n' })).toEqual([]);
    expect(projectTasks({ packageJson: '{"scripts":{"serve":"node s.js","go":"vite --port 3"}}' }, 'pnpm').map((t) => [t.command, t.keep])).toEqual([['pnpm run serve', true], ['pnpm run go', true]]);
    expect(projectTasks({ packageJson: '{"scripts":{"b":"vite build"}}' }, 'yarn')).toEqual([{ command: 'yarn b', from: 'package.json', keep: false }]);
    expect(packageManager(['src/a.ts', 'pnpm-lock.yaml'])).toBe('pnpm');
    expect(packageManager(['package.json'])).toBe('npm');
  });

  it('makes the project\'s places in output into links, however the tool printed them', () => {
    const files = new Set(['src/a.ts', 'src/main.rs', 'lib/util.js']);
    expect(projectFile('./src/a.ts', files)).toBe('src/a.ts');
    expect(projectFile('/home/me/proj/src/a.ts', files)).toBe('src/a.ts');
    expect(projectFile('C:\\code\\proj\\lib\\util.js', files)).toBe('lib/util.js');
    expect(projectFile('other.ts', files)).toBeNull();
    expect(linkOutput('src/a.ts(3,5): error TS2322: nope', files)).toEqual([{ text: 'src/a.ts(3,5)', path: 'src/a.ts', line: 2, character: 4 }, ': error TS2322: nope']);
    expect(linkOutput('  --> src/main.rs:12:9', files)).toEqual(['  --> ', { text: 'src/main.rs:12:9', path: 'src/main.rs', line: 11, character: 8 }]);
    expect(linkOutput('at f (/w/p/lib/util.js:4:1) and x.js:1:1 and src/a.ts:7', files)).toEqual([
      'at f (', { text: '/w/p/lib/util.js:4:1', path: 'lib/util.js', line: 3, character: 0 }, ') and x.js:1:1 and ', { text: 'src/a.ts:7', path: 'src/a.ts', line: 6, character: 0 },
    ]);
    expect(linkOutput('no places here', files)).toEqual(['no places here']);
    // From a terminal inside the project's src folder.
    expect(projectFile('a.ts', files, 'src')).toBe('src/a.ts');
    expect(linkOutput('a.ts:2:1 - error', files, 'src')).toEqual([{ text: 'a.ts:2:1', path: 'src/a.ts', line: 1, character: 0 }, ' - error']);
  });
});

describe('VS Code tasks', () => {
  const TASKS = `{
    // VS Code writes these with comments
    "version": "2.0.0",
    "tasks": [
      { "label": "Build site", "type": "shell", "command": "npm run build -- --out \${workspaceFolder}/dist", },
      { "label": "Serve", "type": "shell", "command": "python3", "args": ["-m", "http.server", "8080"], "isBackground": true },
      { "label": "lint", "type": "npm", "script": "lint" },
      { "label": "Pick", "type": "shell", "command": "echo \${input:name}" },
      { "label": "All", "dependsOn": ["Build site", "lint"] },
      { "label": "Greet", "type": "process", "command": "echo", "args": ["hello there", "/* not a comment */"], "windows": { "command": "cmd", "args": ["/c", "echo", "hi"] } },
    ],
  }`;
  it('reads comments and trailing commas', () => {
    expect(parseJsonc('{ "a": "x // y", /* gone */ "b": [1, 2,], }')).toEqual({ a: 'x // y', b: [1, 2] });
    expect(parseJsonc('{ nope')).toBeNull();
  });
  it('makes shell, process and npm tasks into commands, leaving out what VS Code would ask for', () => {
    expect(vscodeTasks(TASKS, 'pnpm')).toEqual([
      { command: 'npm run build -- --out ./dist', from: '.vscode/tasks.json', keep: false, label: 'Build site' },
      { command: 'python3 -m http.server 8080', from: '.vscode/tasks.json', keep: true, label: 'Serve' },
      { command: 'pnpm run lint', from: '.vscode/tasks.json', keep: false, label: 'lint' },
      { command: 'echo "hello there" "/* not a comment */"', from: '.vscode/tasks.json', keep: false, label: 'Greet' },
    ]);
    expect(vscodeTasks(TASKS, 'npm', true).at(-1)).toMatchObject({ command: 'cmd /c echo hi', label: 'Greet' });
    expect(projectTasks({ vscodeTasks: TASKS, makefile: 'test:\n\techo' }).map((t) => t.from)).toEqual(['.vscode/tasks.json', '.vscode/tasks.json', '.vscode/tasks.json', '.vscode/tasks.json', 'Makefile']);
    expect(vscodeTasks('not json')).toEqual([]);
  });
});
