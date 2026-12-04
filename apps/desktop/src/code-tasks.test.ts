import { describe, expect, it } from 'vitest';
import { linkOutput, packageManager, projectFile, projectTasks } from './code-tasks';

describe('Run a task', () => {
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
