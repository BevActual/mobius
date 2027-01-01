/**
 * Run a task (Code, Ctrl+Shift+B): the commands a project already names (its package.json scripts, Cargo's own
 * commands, its Makefile's targets), and the places in a command's output (`src/a.ts:3:5`, `src/a.ts(3,5)`, Rust's
 * `--> src/main.rs:3:5`) made into links to that line.
 */

export interface CodeTask {
  /** As the list shows it: `npm run build`, `cargo test`, `make lint`. */
  command: string;
  /** Where it comes from, said beside it. */
  from: 'package.json' | 'Cargo.toml' | 'Makefile' | '.vscode/tasks.json' | 'the open file';
  /** A task's own name, where its file gives one (VS Code's `label`). */
  label?: string;
  /** It keeps running (a dev server, a watcher): started to run alongside, with its output as it comes. */
  keep: boolean;
}

/** Scripts and commands that go on until stopped. */
const KEEPS = /^(dev|start|serve|watch|preview)(:|$)/;
const KEEP_COMMAND = /\b(--watch|watch|serve|vite(?!\s+build)|next dev|nodemon)\b/;

/** What runs a file on its own, by its ending. */
const RUNS: Record<string, string> = { js: 'node', mjs: 'node', cjs: 'node', py: 'python3', rb: 'ruby', php: 'php', go: 'go run', sh: 'bash' };

/** The open file run on its own (`node second.js`), or null for one that is not a program by itself. */
export function fileTask(path: string, windows = false): CodeTask | null {
  const ending = /\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
  const by = windows && ending === 'py' ? 'python' : RUNS[ending];
  // A name a shell would read as more than a name is left for the person to type.
  if (!by || /["'`$\\%!&|<>^;\n]/.test(path)) return null;
  const name = path.startsWith('-') ? `./${path}` : path;
  return { command: `${by} ${/^[\w./@+-]+$/.test(name) ? name : `"${name}"`}`, from: 'the open file', keep: false };
}

/** The package manager a project uses, from the lock file it keeps. */
export function packageManager(paths: readonly string[]): 'npm' | 'pnpm' | 'yarn' | 'bun' {
  const has = (f: string) => paths.includes(f);
  return has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lockb') || has('bun.lock') ? 'bun' : 'npm';
}

/** The project's tasks, from the files at its top (any of them may be missing or not what it says). */
export function projectTasks(files: { packageJson?: string | null; cargoToml?: string | null; makefile?: string | null; vscodeTasks?: string | null }, manager: 'npm' | 'pnpm' | 'yarn' | 'bun' = 'npm', windows = false): CodeTask[] {
  const tasks: CodeTask[] = files.vscodeTasks ? vscodeTasks(files.vscodeTasks, manager, windows) : [];
  if (files.packageJson) {
    try {
      const scripts = (JSON.parse(files.packageJson) as { scripts?: unknown }).scripts;
      if (scripts && typeof scripts === 'object') {
        for (const [name, body] of Object.entries(scripts as Record<string, unknown>).slice(0, 60)) {
          if (typeof body !== 'string' || !/^[\w:.@/-]+$/.test(name) || /^(pre|post)/.test(name)) continue;
          const run = manager === 'npm' ? `npm run ${name}` : manager === 'yarn' ? `yarn ${name}` : `${manager} run ${name}`;
          tasks.push({ command: run, from: 'package.json', keep: KEEPS.test(name) || KEEP_COMMAND.test(body) });
        }
      }
    } catch { /* Not JSON: no scripts from it. */ }
  }
  if (files.cargoToml && /^\s*\[(package|workspace)\]/m.test(files.cargoToml)) {
    for (const c of ['build', 'run', 'test', 'check', 'clippy']) tasks.push({ command: `cargo ${c}`, from: 'Cargo.toml', keep: false });
  }
  if (files.makefile) {
    const seen = new Set<string>();
    for (const m of files.makefile.matchAll(/^([A-Za-z0-9_][\w.-]*)\s*:(?!=)/gm)) {
      const name = m[1]!;
      if (seen.has(name) || seen.size >= 40) continue;
      seen.add(name);
      tasks.push({ command: `make ${name}`, from: 'Makefile', keep: false });
    }
  }
  return tasks;
}

/** JSON with comments and trailing commas, as VS Code's settings files are written. `null` when it is not even that. */
export function parseJsonc(text: string): unknown {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
    } else out += c;
  }
  try { return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1')); } catch { return null; }
}

/** A word for the shell, quoted when it has spaces or quotes. */
const shellWord = (w: string) => (/^[\w@%+=:,./-]+$/.test(w) ? w : `"${w.replace(/(["\\$`])/g, '\\$1')}"`);

/**
 * A project's VS Code tasks (`.vscode/tasks.json`): shell and process tasks as their command and arguments, npm tasks
 * as the script. The project's folder stands for `${workspaceFolder}`. A task that needs anything VS Code asks for
 * or works out (`${input:…}`, `${file}`) is left out, as is one that only runs others.
 */
export function vscodeTasks(text: string, manager: 'npm' | 'pnpm' | 'yarn' | 'bun' = 'npm', windows = false): CodeTask[] {
  const file = parseJsonc(text) as { tasks?: unknown } | null;
  if (!file || !Array.isArray(file.tasks)) return [];
  const out: CodeTask[] = [];
  for (const raw of file.tasks.slice(0, 60)) {
    if (!raw || typeof raw !== 'object') continue;
    const own = raw as Record<string, unknown>;
    const t = { ...own, ...(windows && own.windows && typeof own.windows === 'object' ? own.windows as Record<string, unknown> : {}) };
    const label = typeof t.label === 'string' ? t.label : undefined;
    const keep = t.isBackground === true;
    let command: string | null = null;
    if (t.type === 'npm' && typeof t.script === 'string') {
      command = manager === 'npm' ? `npm run ${t.script}` : manager === 'yarn' ? `yarn ${t.script}` : `${manager} run ${t.script}`;
    } else if ((t.type === 'shell' || t.type === 'process' || t.type === undefined) && typeof t.command === 'string') {
      const args = Array.isArray(t.args) ? t.args.map((a) => (typeof a === 'string' ? a : a && typeof a === 'object' && typeof (a as { value?: unknown }).value === 'string' ? (a as { value: string }).value : null)) : [];
      if (args.some((a) => a === null)) continue;
      command = [t.command, ...(args as string[]).map(shellWord)].join(' ');
    }
    if (!command) continue;
    command = command.replace(/\$\{(workspaceFolder|workspaceRoot|cwd)\}/g, '.');
    if (command.includes('${')) continue;
    out.push({ command, from: '.vscode/tasks.json', keep, ...(label ? { label } : {}) });
  }
  return out;
}

/** A place in a command's output that is a file in the project: its text as printed, and where it goes (from 0). */
export interface OutputPlace { text: string; path: string; line: number; character: number }
export type OutputPart = string | OutputPlace;

/** `file:line[:col]` or `file(line,col)`, where the file has an ending. */
const PLACE = /((?:[A-Za-z]:)?[\\/]?(?:[\w@.~-]+[\\/])*[\w@.~-]+\.[A-Za-z][\w]*)(?::(\d+)(?::(\d+))?|\((\d+),(\d+)\))/g;

/**
 * The project's own path for a path as a tool printed it: as it is, without a leading `./`, or (for one printed in
 * full) the longest project path it ends with. Null when it is not a file of the project. `within` is the project
 * folder it was printed from, when not the project's own.
 */
export function projectFile(printed: string, files: ReadonlySet<string>, within = ''): string | null {
  const p = printed.replace(/\\/g, '/').replace(/^\.\//, '');
  // Printed from a folder inside the project (a terminal there): relative to that folder first.
  if (within && !/^(?:[A-Za-z]:)?\//.test(p) && files.has(`${within}/${p}`)) return `${within}/${p}`;
  if (files.has(p)) return p;
  let best: string | null = null;
  for (const f of files) if (p.endsWith(`/${f}`) && (!best || f.length > best.length)) best = f;
  return best;
}

/** One line of output with the project's places in it as links. */
export function linkOutput(line: string, files: ReadonlySet<string>, within = ''): OutputPart[] {
  const parts: OutputPart[] = [];
  let last = 0;
  for (const m of line.matchAll(PLACE)) {
    const path = projectFile(m[1]!, files, within);
    if (!path) continue;
    const row = Number(m[2] ?? m[4]);
    const col = Number(m[3] ?? m[5] ?? 1);
    if (!(row >= 1)) continue;
    if (m.index > last) parts.push(line.slice(last, m.index));
    parts.push({ text: m[0], path, line: row - 1, character: Math.max(0, col - 1) });
    last = m.index + m[0].length;
  }
  if (last < line.length) parts.push(line.slice(last));
  return parts;
}
