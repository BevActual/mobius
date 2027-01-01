/** A pull request's changes, read from its unified diff (`gh pr diff`). */

export interface PatchLine { kind: 'same' | 'add' | 'del' | 'hunk'; text: string; /** Its line in the new file (none for a removed line or a hunk's head). */ n: number | null }
export interface PatchFile { path: string; added: number; removed: number; lines: PatchLine[] }

export function parsePatch(patch: string): PatchFile[] {
  const files: PatchFile[] = [];
  let file: PatchFile | null = null;
  let n = 0;
  for (const raw of patch.split('\n')) {
    if (raw.startsWith('diff --git ')) {
      const m = / b\/(.+)$/.exec(raw);
      file = { path: m?.[1] ?? raw.slice(11), added: 0, removed: 0, lines: [] };
      files.push(file);
      continue;
    }
    if (!file) continue;
    if (raw.startsWith('+++ ')) { if (raw !== '+++ /dev/null') file.path = raw.slice(4).replace(/^b\//, ''); continue; }
    if (raw.startsWith('--- ') || raw.startsWith('index ') || raw.startsWith('new file') || raw.startsWith('deleted file') || raw.startsWith('similarity') || raw.startsWith('rename ') || raw.startsWith('Binary') || raw.startsWith('\\')) continue;
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(raw);
    if (hunk) { n = Number(hunk[1]); file.lines.push({ kind: 'hunk', text: hunk[2]!.trim(), n: null }); continue; }
    if (raw.startsWith('+')) { file.lines.push({ kind: 'add', text: raw.slice(1), n }); n += 1; file.added += 1; }
    else if (raw.startsWith('-')) { file.lines.push({ kind: 'del', text: raw.slice(1), n: null }); file.removed += 1; }
    else if (raw.startsWith(' ') || raw === '') { if (file.lines.length) { file.lines.push({ kind: 'same', text: raw.slice(1), n }); n += 1; } }
  }
  // A trailing empty line from the patch's own last newline is not a line of the file.
  for (const f of files) while (f.lines.at(-1)?.kind === 'same' && f.lines.at(-1)!.text === '') f.lines.pop();
  return files;
}
