import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileGrammar, grammarLines, kindOfScope, toJsPattern, type GrammarFile } from './code-grammar';

/** A small grammar in the shape VS Code extensions carry, for a Lua-like language. */
const LUA: GrammarFile = {
  scopeName: 'source.demo',
  patterns: [{ include: '#comments' }, { include: '#strings' }, { include: '#function' }, { match: '\\b(local|end|if|then|return)\\b', name: 'keyword.control.demo' }, { match: '\\b\\d+(\\.\\d+)?\\b', name: 'constant.numeric.demo' }],
  repository: {
    comments: { patterns: [
      { begin: '--\\[(=*)\\[', end: '\\]\\1\\]', name: 'comment.block.demo' },
      { match: '(--)(.*)$', name: 'comment.line.demo', captures: { 1: { name: 'punctuation.definition.comment.demo' } } },
    ] },
    strings: { begin: '"', end: '"', name: 'string.quoted.double.demo', patterns: [{ match: '\\\\.', name: 'constant.character.escape.demo' }] },
    function: { match: '\\b(function)\\s+([A-Za-z_]\\w*)', captures: { 1: { name: 'storage.type.function.demo' }, 2: { name: 'entity.name.function.demo' } } },
  },
};

const kinds = (lines: string[]) => grammarLines(compileGrammar(LUA), lines).map((l) => l.map((t) => `${t.k}:${t.t}`));

describe('colours from a TextMate grammar', () => {
  it('colours matches, captures and nested rules', () => {
    expect(kinds(['local function add(a) return a + 1 end -- sum'])[0]).toEqual(['kw:local', 'plain: ', 'kw:function', 'plain: ', 'fn:add', 'plain:(a) ', 'kw:return', 'plain: a + ', 'num:1', 'plain: ', 'kw:end', 'plain: ', 'com:-- sum']);
    expect(kinds(['x = "a\\"b" .. 2'])[0]).toEqual(['plain:x = ', 'str:"a', 'num:\\"', 'str:b"', 'plain: .. ', 'num:2']);
  });

  it('carries a rule over lines, with its end made from what began it', () => {
    expect(kinds(['a --[==[ one', 'two ]] still', 'three ]==] if'])).toEqual([['plain:a ', 'com:--[==[ one'], ['com:two ]] still'], ['com:three ]==]', 'plain: ', 'kw:if']]);
  });

  it('turns Oniguruma patterns into JavaScript ones, or leaves them out', () => {
    expect(toJsPattern('\\h+')?.source).toBe('[0-9a-fA-F]+');
    expect(toJsPattern('a++b*+')?.source).toBe('a+b*');
    expect(toJsPattern('(?>ab)')?.source).toBe('(?:ab)');
    expect(toJsPattern('\\Gfoo')).toMatchObject({ source: 'foo', anchored: true });
    expect(toJsPattern('[[:alpha:]_]')?.source).toBe('[a-zA-Z_]');
    expect(toJsPattern('(?i)select')).toMatchObject({ source: 'select', flags: 'dgmi' });
    expect(toJsPattern('(?x) a  b # note\n c')?.source).toBe('abc');
    expect(toJsPattern('\\x{1F600}')?.source).toBe('');
    expect(toJsPattern('[a&&b]')).toBeNull();
    expect(kindOfScope('keyword.operator.lua')).toBeNull();
    expect(kindOfScope('punctuation.definition.string.begin')).toBeNull();
  });

  // Real grammars, when a folder of them is at hand (MOBIUS_TM_GRAMMARS, the tm-grammars package's grammars/).
  const dir = process.env.MOBIUS_TM_GRAMMARS;
  it.skipIf(!dir)('reads real grammars without stalling', () => {
    const samples: Record<string, string[]> = {
      lua: ['local function greet(name) -- say hi', '  return "Hello, " .. name .. 42', 'end'],
      yaml: ['name: demo # a comment', 'count: 42', 'items:', '  - "quoted"'],
      toml: ['[package]', 'name = "demo"', 'version = 3 # n'],
      ruby: ['def greet(name) # hi', '  puts "Hello #{name}"', 'end'],
      elixir: ['defmodule Demo do', '  def add(a, b), do: a + b # sum', 'end'],
      zig: ['const std = @import("std");', 'pub fn main() void { // go', '    const x: u32 = 42;', '}'],
      haskell: ['main :: IO ()', 'main = putStrLn "hi" -- go'],
      swift: ['func greet(_ name: String) -> String { // hi', '  return "Hello \\(name)"', '}'],
      markdown: ['# Title', 'Some `code` here', '```js', 'const a = 1', '```'],
    };
    for (const [name, lines] of Object.entries(samples)) {
      const file = JSON.parse(fs.readFileSync(path.join(dir!, `${name}.json`), 'utf8')) as GrammarFile;
      const t0 = performance.now();
      const out = grammarLines(compileGrammar(file), lines);
      const ms = performance.now() - t0;
      expect(out.map((l) => l.map((t) => t.t).join(''))).toEqual(lines);
      const shown = out.map((l) => l.filter((t) => t.k !== 'plain').map((t) => `${t.k}:${t.t.trim()}`).join(' | ')).join('\n    ');
      console.log(`${name} (${ms.toFixed(1)} ms)\n    ${shown}`);
      expect(out.flat().some((t) => t.k !== 'plain')).toBe(true);
    }
  });
});
