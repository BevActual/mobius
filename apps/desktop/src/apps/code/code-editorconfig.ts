/** `.editorconfig` (editorconfig.org): how a project's files are indented and end, found by folder and glob. */

export interface FileStyle {
  /** Spaces or tabs for a new indent. */
  tabs: boolean;
  /** Columns an indent takes (and a tab shows as). */
  size: number;
  trimTrailing: boolean;
  finalNewline: boolean | null;
}

export const DEFAULT_STYLE: FileStyle = { tabs: false, size: 2, trimTrailing: false, finalNewline: null };

export interface EditorConfig { /** The folder it is in, inside the project ('' for the top). */ dir: string; root: boolean; sections: { glob: string; props: Record<string, string> }[] }

/** Reads one `.editorconfig` file. */
export function parseEditorConfig(text: string, dir: string): EditorConfig {
  const out: EditorConfig = { dir, root: false, sections: [] };
  let at: { glob: string; props: Record<string, string> } | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const head = /^\[(.*)\]$/.exec(line);
    if (head) { at = { glob: head[1]!, props: {} }; out.sections.push(at); continue; }
    const kv = /^([^=:]+)[=:](.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1]!.trim().toLowerCase();
    const value = kv[2]!.trim().toLowerCase();
    if (at) at.props[key] = value;
    else if (key === 'root') out.root = value === 'true';
  }
  return out;
}

/** An EditorConfig glob as a regular expression over a path relative to the file's folder. */
export function globRegex(glob: string): RegExp {
  // A glob with no slash matches the file's name in any folder below; with one, it is from the folder itself.
  const g = glob.includes('/') ? glob.replace(/^\//, '') : `**/${glob}`;
  let re = '';
  for (let i = 0; i < g.length; i += 1) {
    const c = g[i]!;
    if (c === '*') {
      if (g[i + 1] === '*') {
        i += 1;
        if (g[i + 1] === '/') { i += 1; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '[') {
      const close = g.indexOf(']', i);
      if (close < 0) re += '\\[';
      else { re += `[${g.slice(i + 1, close).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`; i = close; }
    } else if (c === '{') {
      const close = g.indexOf('}', i);
      const inner = close < 0 ? null : g.slice(i + 1, close);
      const range = inner ? /^(-?\d+)\.\.(-?\d+)$/.exec(inner) : null;
      if (inner === null) re += '\\{';
      else if (range) { re += '(?:' + Array.from({ length: Math.min(1000, Math.abs(Number(range[2]) - Number(range[1])) + 1) }, (_, k) => String(Math.min(Number(range[1]), Number(range[2])) + k)).join('|') + ')'; i = close; }
      else { re += '(?:' + inner.split(',').map((p) => p.replace(/[.+^$()|\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('|') + ')'; i = close; }
    } else re += c.replace(/[.+^$()|\\/]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** How a file (a path in the project) is to be written, from the project's `.editorconfig` files. */
export function styleFor(configs: readonly EditorConfig[], path: string): FileStyle {
  // The ones in the file's folder and above, nearest last so it wins; a root one stops the search upwards.
  const above = configs.filter((c) => c.dir === '' || path.startsWith(`${c.dir}/`)).sort((a, b) => a.dir.length - b.dir.length);
  const from = Math.max(0, ...above.map((c, i) => (c.root ? i : 0)));
  const props: Record<string, string> = {};
  for (const c of above.slice(from)) {
    const rel = c.dir ? path.slice(c.dir.length + 1) : path;
    for (const s of c.sections) if (globRegex(s.glob).test(rel)) Object.assign(props, s.props);
  }
  const style = { ...DEFAULT_STYLE };
  if (props.indent_style === 'tab') style.tabs = true;
  if (props.indent_style === 'space') style.tabs = false;
  const size = Number(props.indent_size === 'tab' ? props.tab_width : props.indent_size);
  const width = Number(props.tab_width);
  if (size > 0 && size <= 16) style.size = size;
  else if (width > 0 && width <= 16) style.size = width;
  if (props.trim_trailing_whitespace === 'true') style.trimTrailing = true;
  if (props.insert_final_newline === 'true') style.finalNewline = true;
  if (props.insert_final_newline === 'false') style.finalNewline = false;
  return style;
}

/** A file's text as `.editorconfig` asks it saved: trailing spaces trimmed, a final newline added or taken off. */
export function tidyForSave(text: string, style: FileStyle): string {
  let out = text;
  if (style.trimTrailing) out = out.replace(/[ \t]+$/gm, '');
  if (style.finalNewline === true && out.length > 0 && !out.endsWith('\n')) out += '\n';
  if (style.finalNewline === false) out = out.replace(/(?:\r?\n)+$/, '');
  return out;
}
