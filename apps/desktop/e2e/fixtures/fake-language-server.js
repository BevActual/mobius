// A stand-in language server for tests (crates/mobius-host/src/apps/code/code_lsp.rs and e2e/apps/code/code.spec.ts): it speaks the
// protocol over its input and output and answers from the text it was sent, without knowing any language.
// Problems: each line with TODO. Completion: toFixed and toString. Hover: `const <word>: number`. Definition: the
// word's first place. References and rename: every place of the word. Formatting: trailing spaces removed. Quick
// fixes for a TODO: "Mark as done" (with its change), "Remove this line" (its change asked for later), and a command
// of its own that an editor cannot run. Signature help: inside an open call on the line, two signatures of the word
// before its bracket, the parameter after as many commas as were typed. Highlights: every place of the word, a write
// where `=` follows it. Type definition: the word's last place. Implementations: every place but the first.
// Project symbols: each `function` and `const` in the open files whose name holds the words. Callers: every place
// of the function's name but its first.
import { existsSync, readFileSync } from 'node:fs';

const texts = new Map();
let buffer = Buffer.alloc(0);

function send(message) {
  const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }), 'utf8');
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  process.stdout.write(body);
}

function wordAt(text, line, character) {
  const row = text.split('\n')[line] ?? '';
  let from = character;
  let to = character;
  while (from > 0 && /\w/.test(row[from - 1])) from--;
  while (to < row.length && /\w/.test(row[to])) to++;
  return row.slice(from, to);
}

function places(text, word) {
  const found = [];
  text.split('\n').forEach((row, line) => {
    for (const m of row.matchAll(new RegExp(`\\b${word}\\b`, 'g'))) found.push({ start: { line, character: m.index }, end: { line, character: m.index + word.length } });
  });
  return found;
}

function signatureAt(text, line, character) {
  const row = (text.split('\n')[line] ?? '').slice(0, character);
  let depth = 0;
  let commas = 0;
  for (let i = row.length - 1; i >= 0; i--) {
    const c = row[i];
    if (c === ')') depth++;
    else if (c === '(' && depth > 0) depth--;
    else if (c === ',' && depth === 0) commas++;
    else if (c === '(') {
      const name = (row.slice(0, i).match(/(\w+)$/) ?? [])[1];
      if (!name) return null;
      return {
        activeSignature: 0, activeParameter: commas,
        signatures: [
          { label: `${name}(amount: number, places: number): string`, documentation: { kind: 'markdown', value: `Formats an amount with ${name}.` }, parameters: [{ label: 'amount', documentation: 'The amount, in cents.' }, { label: 'places', documentation: 'Digits after the point.' }] },
          { label: `${name}(amount: number): string`, parameters: [{ label: [name.length + 1, name.length + 7] }] },
        ],
      };
    }
  }
  return null;
}

function problems(uri) {
  const diagnostics = [];
  (texts.get(uri) ?? '').split('\n').forEach((row, line) => {
    const at = row.indexOf('TODO');
    if (at >= 0) diagnostics.push({ range: { start: { line, character: at }, end: { line, character: at + 4 } }, severity: 1, source: 'fake', message: 'Finish this TODO' });
  });
  send({ method: 'textDocument/publishDiagnostics', params: { uri, diagnostics } });
}

function answer(message) {
  const { id, method, params } = message;
  const text = params?.textDocument ? texts.get(params.textDocument.uri) ?? '' : '';
  const word = params?.position ? wordAt(text, params.position.line, params.position.character) : '';
  switch (method) {
    case 'initialize': return send({ id, result: { capabilities: { textDocumentSync: 1, completionProvider: { triggerCharacters: ['.'] }, hoverProvider: true, definitionProvider: true, renameProvider: true, documentFormattingProvider: true, referencesProvider: true, documentHighlightProvider: true, typeDefinitionProvider: true, implementationProvider: true, workspaceSymbolProvider: true, callHierarchyProvider: true, signatureHelpProvider: { triggerCharacters: ['(', ','] }, codeActionProvider: { resolveProvider: true }, inlayHintProvider: true, semanticTokensProvider: { legend: { tokenTypes: ['parameter', 'function'], tokenModifiers: ['declaration'] }, full: true } } } });
    case 'initialized': return;
    case 'textDocument/didOpen': texts.set(params.textDocument.uri, params.textDocument.text); return problems(params.textDocument.uri);
    case 'textDocument/didChange': texts.set(params.textDocument.uri, params.contentChanges.at(-1).text); return problems(params.textDocument.uri);
    case 'textDocument/didClose': texts.delete(params.textDocument.uri); return;
    case 'textDocument/completion': return send({ id, result: { isIncomplete: false, items: [
      { label: 'toFixed', kind: 2, detail: '(digits?: number) => string', insertTextFormat: 2, insertText: 'toFixed(${1:digits})', sortText: '0' },
      { label: 'toString', kind: 2, detail: '() => string', insertText: 'toString()', sortText: '1' },
    ] } });
    case 'textDocument/hover': return send({ id, result: word ? { contents: { kind: 'markdown', value: '```ts\nconst ' + word + ': number\n```' } } : null });
    case 'textDocument/signatureHelp': return send({ id, result: signatureAt(text, params.position.line, params.position.character) });
    case 'textDocument/documentHighlight': return send({ id, result: places(text, word).map((range) => ({ range, kind: /^\s*=[^=]/.test(text.split('\n')[range.start.line].slice(range.end.character)) ? 3 : 2 })) });
    case 'textDocument/typeDefinition': { const last = places(text, word).at(-1); return send({ id, result: last ? [{ uri: params.textDocument.uri, range: last }] : null }); }
    case 'textDocument/implementation': return send({ id, result: places(text, word).slice(1).map((range) => ({ uri: params.textDocument.uri, range })) });
    case 'workspace/symbol': {
      const q = String(params.query ?? '').toLowerCase();
      const found = [];
      for (const [uri, t] of texts) t.split('\n').forEach((row, line) => {
        for (const m of row.matchAll(/\b(function|const)\s+(\w+)/g)) {
          if (!m[2].toLowerCase().includes(q)) continue;
          const character = m.index + m[0].length - m[2].length;
          found.push({ name: m[2], kind: m[1] === 'function' ? 12 : 14, containerName: uri.split('/').pop(), location: { uri, range: { start: { line, character }, end: { line, character: character + m[2].length } } } });
        }
      });
      return send({ id, result: found });
    }
    case 'textDocument/prepareCallHierarchy': { const first = places(text, word)[0]; return send({ id, result: word && first ? [{ name: word, kind: 12, uri: params.textDocument.uri, range: first, selectionRange: first }] : null }); }
    case 'callHierarchy/incomingCalls': { const item = params.item; return send({ id, result: places(texts.get(item.uri) ?? '', item.name).slice(1).map((range) => ({ from: { name: 'caller', kind: 12, uri: item.uri, range, selectionRange: range }, fromRanges: [range] })) }); }
    case 'textDocument/definition': {
      // A name imported from a file above the project (`from '../../api/…'`) is defined there, as a library beside it.
      const from = word && text.split('\n').map((row) => new RegExp(`import .*\\b${word}\\b.* from '(\\.\\./\\.\\./[^']+)'`).exec(row)?.[1]).find(Boolean);
      const target = from ? new URL(from, params.textDocument.uri) : null;
      if (target && existsSync(target)) return send({ id, result: { uri: target.href, range: places(readFileSync(target, 'utf8'), word)[0] } });
      const first = places(text, word)[0]; return send({ id, result: first ? { uri: params.textDocument.uri, range: first } : null }); }
    case 'textDocument/references': return send({ id, result: places(text, word).map((range) => ({ uri: params.textDocument.uri, range })) });
    case 'textDocument/codeAction': if (params.context.only?.includes('source.organizeImports')) {
      // The file's first lines of imports, sorted.
      const rows = text.split('\n');
      let n = 0;
      while (n < rows.length && rows[n].startsWith('import ')) n += 1;
      const sorted = rows.slice(0, n).sort();
      return send({ id, result: n > 1 && sorted.join('\n') !== rows.slice(0, n).join('\n') ? [{ title: 'Organize imports', kind: 'source.organizeImports', edit: { changes: { [params.textDocument.uri]: [{ range: { start: { line: 0, character: 0 }, end: { line: n, character: 0 } }, newText: `${sorted.join('\n')}\n` }] } } }] : [] });
    } else return send({ id, result: params.context.diagnostics.filter((d) => d.message === 'Finish this TODO').flatMap((d) => [
      { title: 'Run the fake fixer', command: 'fake.fix' },
      { title: 'Remove this line', kind: 'quickfix', data: { uri: params.textDocument.uri, line: d.range.start.line } },
      { title: 'Mark as done', kind: 'quickfix', isPreferred: true, diagnostics: [d], edit: { changes: { [params.textDocument.uri]: [{ range: d.range, newText: 'DONE' }] } } },
    ]) });
    case 'codeAction/resolve': { const { uri, line } = params.data; return send({ id, result: { ...params, edit: { changes: { [uri]: [{ range: { start: { line, character: 0 }, end: { line: line + 1, character: 0 } }, newText: '' }] } } } }); }
    case 'textDocument/inlayHint': return send({ id, result: text.split('\n').flatMap((row, line) => {
      // A type after each `const name =`, and the first parameter's name in each call of splitTotal.
      const hints = [];
      for (const m of row.matchAll(/const (\w+) =/g)) hints.push({ position: { line, character: m.index + 6 + m[1].length }, label: ': number', kind: 1 });
      for (const m of row.matchAll(/(?<!function )splitTotal\(/g)) hints.push({ position: { line, character: m.index + m[0].length }, label: [{ value: 'total' }, { value: ':' }], kind: 2, paddingRight: true });
      return hints;
    }) });
    case 'textDocument/semanticTokens/full': {
      // Each use of `people` is a parameter: packed as the protocol has it, line and start relative to the one before.
      const data = [];
      let last = { line: 0, character: 0 };
      text.split('\n').forEach((row, line) => {
        for (const m of row.matchAll(/\bpeople\b/g)) {
          data.push(line - last.line, line === last.line ? m.index - last.character : m.index, 6, 0, 0);
          last = { line, character: m.index };
        }
      });
      return send({ id, result: { data } });
    }
    case 'textDocument/rename': return send({ id, result: { changes: { [params.textDocument.uri]: places(text, word).map((range) => ({ range, newText: params.newName })) } } });
    case 'textDocument/formatting': return send({ id, result: text.split('\n').flatMap((row, line) => {
      const kept = row.trimEnd().length;
      return kept < row.length ? [{ range: { start: { line, character: kept }, end: { line, character: row.length } }, newText: '' }] : [];
    }) });
    case 'shutdown': return send({ id, result: null });
    case 'exit': return process.exit(0);
    default: if (id !== undefined) send({ id, error: { code: -32601, message: `no ${method}` } });
  }
}

process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const end = buffer.indexOf('\r\n\r\n');
    if (end < 0) return;
    const length = Number(/Content-Length: *(\d+)/i.exec(buffer.subarray(0, end).toString())?.[1]);
    if (buffer.length < end + 4 + length) return;
    answer(JSON.parse(buffer.subarray(end + 4, end + 4 + length).toString('utf8')));
    buffer = buffer.subarray(end + 4 + length);
  }
});
process.stdin.on('end', () => process.exit(0));
