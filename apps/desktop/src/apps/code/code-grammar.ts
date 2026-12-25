import { useEffect, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import type { CommentMarks } from './code-edit';
import type { Token, TokenKind } from './code-view';

/**
 * Colours by language from a TextMate grammar, the kind VS Code extensions carry (installed from Open VSX by
 * code_extensions.rs, none of their code run). A small engine of our own: match rules, begin/end and begin/while
 * rules, captures, includes from the grammar's repository and itself. Grammars are written for Oniguruma; their
 * patterns are turned into JavaScript's own (`toJsPattern`), and a pattern that cannot be is left out rather than
 * guessed. Each token is coloured by its deepest scope that one of Code's six colours stands for.
 */

/** A grammar as its JSON file has it. */
export interface GrammarFile {
  scopeName?: string;
  patterns?: RawRule[];
  repository?: Record<string, RawRule>;
}
interface RawCapture { name?: string }
interface RawRule {
  name?: string;
  contentName?: string;
  match?: string;
  begin?: string;
  end?: string;
  while?: string;
  include?: string;
  captures?: Record<string, RawCapture>;
  beginCaptures?: Record<string, RawCapture>;
  endCaptures?: Record<string, RawCapture>;
  whileCaptures?: Record<string, RawCapture>;
  patterns?: RawRule[];
  repository?: Record<string, RawRule>;
  applyEndPatternLast?: boolean | number;
}

/** A pattern ready to run: JavaScript's regex, whether it must match where the scan is (`\G`), and its source. */
interface Pattern {
  re: RegExp | null;
  anchored: boolean;
  notAnchored?: boolean;
  /** For a `\G` inside the pattern (`(^|\G)`): the pattern as it is where the last match ended, tried there first. */
  atAnchor?: RegExp | null;
  source: string;
}

interface Rule {
  id: number;
  name?: string;
  contentName?: string;
  match?: Pattern;
  begin?: Pattern;
  /** The end (or while) pattern's source: it may refer to what begin caught (`\1`), so it is made per use. */
  end?: string;
  whileSrc?: string;
  captures?: Record<string, RawCapture>;
  beginCaptures?: Record<string, RawCapture>;
  endCaptures?: Record<string, RawCapture>;
  whileCaptures?: Record<string, RawCapture>;
  endLast: boolean;
  /** The rules inside, includes taken out; filled when first needed (grammars refer to themselves). */
  inner: () => Rule[];
}

// —— Oniguruma to JavaScript ——

const POSIX: Record<string, string> = { alpha: 'a-zA-Z', digit: '0-9', alnum: 'a-zA-Z0-9', upper: 'A-Z', lower: 'a-z', space: '\\s', xdigit: '0-9a-fA-F', word: '\\w', punct: '!-\\/:-@\\[-`{-~', blank: ' \\t', cntrl: '\\x00-\\x1f', print: '\\x20-\\x7e', graph: '\\x21-\\x7e' };
const SYNTAX = new Set([...'^$\\.*+?()[]{}|/']);

const G_MARK = '\uE000';

/**
 * An Oniguruma pattern as JavaScript takes it, with the flags it needs; null when it has no fair equivalent. `\G`
 * (where the last match ended) has none: at the very start it makes the pattern `anchored`; elsewhere the pattern
 * comes twice, with `\G` as nothing (`atAnchor`, tried only there) and as never.
 */
export function toJsPattern(source: string): { source: string; flags: string; anchored: boolean; notAnchored?: boolean; atAnchor?: string } | null {
  let src = source;
  // (?!\G) at the start: anywhere but where the last match ended.
  const notAnchored = src.startsWith('(?!\\G)');
  if (notAnchored) src = src.slice(6);
  let ignoreCase = false;
  // Extended mode, written as (?x) at the start: spaces and # comments are not part of the pattern.
  if (/^\(\?[imx]*x[imx]*\)/.test(src)) src = stripExtended(src.replace(/^\(\?([imx]*)\)/, (_, f: string) => (f.includes('i') ? '(?i)' : '')));
  if (src.includes('(?i)')) { ignoreCase = true; src = src.split('(?i)').join(''); }
  if (/\(\?[imx-]+[):]/.test(src)) src = src.replace(/\(\?([imx]*)-?[imx]*:/g, (_, f: string) => { if (f.includes('i')) ignoreCase = true; return '(?:'; }).replace(/\(\?[imx-]+\)/g, '');
  const unicode = /\\[pP]\{/.test(src);
  let out = '';
  let anchored = false;
  let inClass = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === '\\') {
      const n = src[i + 1] ?? '';
      i++;
      if (n === 'G') { if (out === '') anchored = true; else out += G_MARK; continue; }
      if (n === 'A') { out += inClass ? 'A' : '^'; continue; }
      if (n === 'z' || n === 'Z') { out += inClass ? n : '$'; continue; }
      if (n === 'h') { out += inClass ? '0-9a-fA-F' : '[0-9a-fA-F]'; continue; }
      if (n === 'H') { out += inClass ? '' : '[^0-9a-fA-F]'; continue; }
      if (n === 'x' && src[i + 1] === '{') {
        const close = src.indexOf('}', i);
        const hex = src.slice(i + 2, close);
        i = close;
        const code = parseInt(hex, 16);
        if (Number.isNaN(code)) return null;
        out += code <= 0xffff ? `\\u${code.toString(16).padStart(4, '0')}` : unicode ? `\\u{${hex}}` : '';
        continue;
      }
      if (n === 'Q' || n === 'K' || n === 'R' || n === 'X' || n === 'O') return null;
      if (unicode && !/[0-9a-zA-Z]/.test(n) && !SYNTAX.has(n) && !(inClass && n === '-')) { out += n; continue; }
      out += `\\${n}`;
      continue;
    }
    if (inClass) {
      if (c === '[' && src[i + 1] === ':') {
        const close = src.indexOf(':]', i);
        const name = close > 0 ? src.slice(i + 2, close) : '';
        const negate = name.startsWith('^');
        const cls = POSIX[negate ? name.slice(1) : name];
        if (cls && !negate) { out += cls; i = close + 1; continue; }
        return null;
      }
      if (c === '[') { inClass++; out += unicode ? '\\[' : '['; continue; }
      if (c === ']') { inClass--; out += ']'; continue; }
      if (c === '&' && src[i + 1] === '&') return null;
      out += c;
      continue;
    }
    if (c === '[') { inClass = 1; out += c; if (src[i + 1] === '^') { out += '^'; i++; } if (src[i + 1] === ']') { out += '\\]'; i++; } continue; }
    if (c === '(' && src[i + 1] === '?' && src[i + 2] === '>') { out += '(?:'; i += 2; continue; }
    if (c === '(' && src[i + 1] === '?' && src[i + 2] === '~') return null;
    // A possessive quantifier (a++, a*+, a?+, a{2}+) is taken as the plain one.
    if (c === '+' && /[*+?}]$/.test(out) && !/\\[*+?}]$/.test(out)) continue;
    out += c;
  }
  const marked = out.includes(G_MARK);
  return { source: out.split(G_MARK).join('(?!)'), flags: `dgm${ignoreCase ? 'i' : ''}${unicode ? 'u' : ''}`, anchored, ...(notAnchored ? { notAnchored } : {}), ...(marked ? { atAnchor: out.split(G_MARK).join('') } : {}) };
}

function stripExtended(src: string): string {
  let out = '';
  let inClass = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === '\\') { out += c + (src[i + 1] ?? ''); i++; continue; }
    if (inClass) { if (c === ']') inClass = false; out += c; continue; }
    if (c === '[') { inClass = true; out += c; continue; }
    if (c === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (/\s/.test(c)) continue;
    out += c;
  }
  return out;
}

const compiled = new Map<string, Pattern>();
function pattern(source: string): Pattern {
  const known = compiled.get(source);
  if (known) return known;
  let made: Pattern = { re: null, anchored: false, source };
  const js = toJsPattern(source);
  if (js) {
    try {
      made = { re: new RegExp(js.source, js.flags), anchored: js.anchored, ...(js.notAnchored ? { notAnchored: true } : {}), ...(js.atAnchor !== undefined ? { atAnchor: new RegExp(js.atAnchor, `${js.flags}y`) } : {}), source };
    } catch { /* Left out: never matches. */ }
  }
  if (compiled.size > 20_000) compiled.clear();
  compiled.set(source, made);
  return made;
}

// —— The grammar ——

export interface Grammar { scope: string; top: Rule; }

let nextId = 1;

/** A grammar file read into rules. */
export function compileGrammar(file: GrammarFile): Grammar {
  const grammarRepo = file.repository ?? {};
  const made = new Map<RawRule, Rule>();
  let top: Rule;
  const build = (raw: RawRule, repos: Record<string, RawRule>[]): Rule => {
    const known = made.get(raw);
    if (known) return known;
    const here = raw.repository ? [raw.repository, ...repos] : repos;
    let inner: Rule[] | null = null;
    const rule: Rule = {
      id: nextId++,
      ...(raw.name ? { name: raw.name } : {}),
      ...(raw.contentName ? { contentName: raw.contentName } : {}),
      ...(raw.match !== undefined ? { match: pattern(raw.match) } : {}),
      ...(raw.begin !== undefined ? { begin: pattern(raw.begin) } : {}),
      ...(raw.end !== undefined ? { end: raw.end } : {}),
      ...(raw.while !== undefined ? { whileSrc: raw.while } : {}),
      ...(raw.captures ? { captures: raw.captures } : {}),
      ...(raw.beginCaptures ?? raw.captures ? { beginCaptures: raw.beginCaptures ?? raw.captures } : {}),
      ...(raw.endCaptures ?? raw.captures ? { endCaptures: raw.endCaptures ?? raw.captures } : {}),
      ...(raw.whileCaptures ?? raw.captures ? { whileCaptures: raw.whileCaptures ?? raw.captures } : {}),
      endLast: Boolean(raw.applyEndPatternLast),
      inner: () => (inner ??= flatten(raw.patterns ?? [], here, new Set())),
    };
    made.set(raw, rule);
    return rule;
  };
  // A list of rules with each include replaced by what it names (a repository entry, or the grammar itself).
  const flatten = (list: RawRule[], repos: Record<string, RawRule>[], seen: Set<RawRule>): Rule[] => {
    const out: Rule[] = [];
    for (const raw of list) {
      if (raw.include !== undefined) {
        const inc = raw.include;
        if (inc === '$self' || inc === '$base') { out.push(...top.inner()); continue; }
        if (!inc.startsWith('#')) continue; // Another grammar: not here.
        const name = inc.slice(1);
        const target = repos.find((r) => r[name])?.[name] ?? grammarRepo[name];
        if (!target || seen.has(target)) continue;
        if (target.match === undefined && target.begin === undefined) {
          out.push(...flatten(target.patterns ?? [], target.repository ? [target.repository, ...repos] : repos, new Set([...seen, target])));
        } else out.push(build(target, repos));
        continue;
      }
      if (raw.match === undefined && raw.begin === undefined) {
        out.push(...flatten(raw.patterns ?? [], raw.repository ? [raw.repository, ...repos] : repos, seen));
        continue;
      }
      out.push(build(raw, repos));
    }
    return out;
  };
  top = build({ name: file.scopeName, patterns: file.patterns ?? [] }, [grammarRepo]);
  return { scope: file.scopeName ?? '', top };
}

// —— Scanning ——

/** One open rule: begun on an earlier line or earlier on this one, with its end made from what began it. */
interface Frame { rule: Rule; end: Pattern | null; whilePat: Pattern | null; scopes: readonly string[]; inner: readonly string[]; /** Its begin took the line's end, so `\G` holds at the start of the next. */ eol?: boolean }
/** What carries from a line to the next, compared by identity: the same stack is always the same object. */
export interface Stack { frames: readonly Frame[]; key: string }

const stacks = new Map<string, Stack>();
function stackOf(frames: readonly Frame[]): Stack {
  const key = frames.map((f) => `${f.rule.id}:${f.end?.source ?? ''}:${f.whilePat?.source ?? ''}${f.eol ? ':eol' : ''}`).join('|');
  let s = stacks.get(key);
  if (!s) { if (stacks.size > 5000) stacks.clear(); s = { frames, key }; stacks.set(key, s); }
  return s;
}

export function startStack(grammar: Grammar): Stack {
  return stackOf([{ rule: grammar.top, end: null, whilePat: null, scopes: grammar.scope ? [grammar.scope] : [], inner: grammar.scope ? [grammar.scope] : [] }]);
}

/** Which of Code's colours a scope is, if any. */
export function kindOfScope(scope: string): TokenKind | null {
  const is = (p: string) => scope === p || scope.startsWith(`${p}.`);
  if (is('comment')) return 'com';
  if (is('string') || is('markup.inline.raw') || is('markup.fenced_code')) return 'str';
  if (is('constant.numeric')) return 'num';
  if (is('constant.language') || is('constant.character.escape')) return 'num';
  if (is('keyword.operator')) return null;
  if (is('keyword') || is('storage') || is('entity.name.tag') || is('markup.heading') || is('variable.language')) return 'kw';
  if (is('entity.name.function') || is('support.function') || is('meta.function-call.name')) return 'fn';
  if (is('entity.name.type') || is('entity.name.class') || is('entity.name.namespace') || is('support.type') || is('support.class') || is('entity.other.inherited-class') || is('entity.other.attribute-name')) return 'type';
  return null;
}

function kindOf(scopes: readonly string[]): TokenKind {
  for (let i = scopes.length - 1; i >= 0; i--) {
    const k = kindOfScope(scopes[i]!);
    if (k) return k;
  }
  return 'plain';
}

/** The first place a pattern matches at or after `from`. */
function find(p: Pattern, text: string, from: number, anchor: number): RegExpExecArray | null {
  const re = p.re;
  if (!re) return null;
  if (p.anchored && from !== anchor) return null;
  if (p.atAnchor && from === anchor) {
    p.atAnchor.lastIndex = from;
    const here = p.atAnchor.exec(text);
    if (here) return here;
  }
  re.lastIndex = from;
  let m = re.exec(text);
  if (m && p.notAnchored && m.index === anchor) {
    if (anchor >= text.length) return null;
    re.lastIndex = anchor + 1;
    m = re.exec(text);
  }
  if (!m) return null;
  if (p.anchored && m.index !== from) return null;
  return m;
}

/** An end pattern with what began its rule put in for `\1`. */
function endPattern(source: string, begun: RegExpExecArray): Pattern {
  if (!/\\[1-9]/.test(source)) return pattern(source);
  return pattern(source.replace(/\\([1-9])/g, (_, n: string) => (begun[Number(n)] ?? '').replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')));
}

/** The scopes each character of a match wears, with its captures' names over the rule's own. */
function paint(push: (to: number, scopes: readonly string[]) => void, m: RegExpExecArray, base: readonly string[], captures: Record<string, RawCapture> | undefined) {
  const start = m.index;
  const endAt = start + m[0].length;
  const named = Object.entries(captures ?? {}).filter(([, c]) => c.name).map(([n, c]) => ({ n: Number(n), name: c.name! })).filter((c) => !Number.isNaN(c.n));
  if (named.length === 0) { push(endAt, base); return; }
  const spans = named.map((c) => ({ ...c, at: m.indices?.[c.n] })).filter((c): c is { n: number; name: string; at: [number, number] } => Boolean(c.at) && c.at![1] > c.at![0]);
  const cuts = new Set([start, endAt]);
  for (const s of spans) { cuts.add(Math.max(start, s.at[0])); cuts.add(Math.min(endAt, s.at[1])); }
  const sorted = [...cuts].filter((x) => x >= start && x <= endAt).sort((a, b) => a - b);
  for (let i = 0; i + 1 < sorted.length; i++) {
    const a = sorted[i]!;
    const scopes = [...base, ...spans.filter((s) => s.at[0] <= a && s.at[1] > a).sort((x, y) => x.n - y.n).map((s) => s.name)];
    push(sorted[i + 1]!, scopes);
  }
}

const MAX_LINE = 3000;

/** Colours one line, starting from what the line before left open, and says what this one leaves open. */
export function tokenizeLine(line: string, stack: Stack): { tokens: Token[]; stack: Stack } {
  if (line.length > MAX_LINE) return { tokens: [{ t: line, k: 'plain' }], stack };
  const text = `${line}\n`;
  let frames = [...stack.frames];
  const tokens: Token[] = [];
  let at = 0;
  const push = (to: number, scopes: readonly string[]) => {
    const end = Math.min(to, line.length);
    if (end <= at) { at = Math.max(at, to); return; }
    const k = kindOf(scopes);
    const t = line.slice(at, end);
    const last = tokens.at(-1);
    if (last && last.k === k) last.t += t; else tokens.push({ t, k });
    at = to;
  };
  // `\G` (where the last match ended) holds at a line's start only when the open rule's begin took the line before's end.
  let anchor = frames.at(-1)!.eol ? 0 : -1;
  // Begin/while rules hold only while their pattern matches at the start of each line.
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i]!;
    if (!f.whilePat) continue;
    const m = find(f.whilePat, text, at, anchor);
    if (!m || m.index !== at) { frames = frames.slice(0, i); break; }
    paint(push, m, f.scopes, f.rule.whileCaptures);
    anchor = at;
  }
  let guard = 0;
  // Rules begun here catching nothing: begun again at the same place, the scan steps past a character instead.
  const emptyBegins = new Set<string>();
  while (at <= line.length && guard++ < 2000) {
    const top = frames.at(-1)!;
    let bestM: RegExpExecArray | null = null;
    let bestRule: Rule | null = null;
    const consider = (m: RegExpExecArray | null, rule: Rule | null): boolean => {
      if (m && (!bestM || m.index < bestM.index)) { bestM = m; bestRule = rule; }
      return bestM !== null && (bestM as RegExpExecArray).index === at;
    };
    let done = false;
    if (top.end && !top.rule.endLast) done = consider(find(top.end, text, at, anchor), null);
    if (!done) {
      for (const r of top.rule.inner()) {
        const p = r.match ?? r.begin;
        if (p && consider(find(p, text, at, anchor), r)) break;
      }
    }
    if (top.end && top.rule.endLast) consider(find(top.end, text, at, anchor), null);
    const m = bestM as RegExpExecArray | null;
    const rule = bestRule as Rule | null;
    if (!m) { push(text.length, top.inner); break; }
    push(m.index, top.inner);
    const len = m[0].length;
    if (rule === null) {
      // The open rule ends here.
      paint(push, m, top.scopes, top.rule.endCaptures);
      if (frames.length > 1) frames = frames.slice(0, -1);
      anchor = m.index + len;
      if (len === 0 && at >= line.length) break;
      continue;
    }
    const scopes = rule.name ? [...top.inner, rule.name] : top.inner;
    if (rule.match) {
      paint(push, m, scopes, rule.captures);
      anchor = m.index + len;
      if (len === 0) { if (at >= line.length) break; push(at + 1, top.inner); }
      continue;
    }
    if (len === 0) {
      const key = `${rule.id}@${at}`;
      if (emptyBegins.has(key)) { if (at >= line.length) break; push(at + 1, top.inner); continue; }
      emptyBegins.add(key);
    }
    // A rule begins: what it catches, then everything up to its end wears its scope.
    paint(push, m, scopes, rule.beginCaptures);
    anchor = m.index + len;
    const inner = rule.contentName ? [...scopes, rule.contentName] : scopes;
    frames = [...frames, { rule, end: rule.end !== undefined ? endPattern(rule.end, m) : null, whilePat: rule.whileSrc !== undefined ? endPattern(rule.whileSrc, m) : null, scopes, inner, ...(m.index + len >= text.length ? { eol: true } : {}) }];
  }
  if (at < line.length) push(line.length, frames.at(-1)!.inner);
  return { tokens: tokens.length ? tokens : [{ t: line, k: 'plain' }], stack: stackOf(frames) };
}

const cache = new Map<string, { tokens: Token[]; stack: Stack }>();

/** Colours lines in order, each from where the one before left off; lines already coloured the same way are kept. */
export function grammarLines(grammar: Grammar, lines: readonly string[]): Token[][] {
  if (cache.size > 20_000) cache.clear();
  let stack = startStack(grammar);
  const out: Token[][] = [];
  for (const line of lines) {
    const key = `${grammar.scope}\u0001${stack.key}\u0001${line}`;
    let got = cache.get(key);
    if (!got) { got = tokenizeLine(line, stack); cache.set(key, got); }
    out.push(got.tokens);
    stack = got.stack;
  }
  return out;
}

/** Told when extensions are installed or removed, so open files look for their grammar again. */
export const EXTENSIONS_CHANGED = 'mobius:code-extensions-changed';

const grammars = new Map<string, Grammar>();

/** What installed extensions bring for a file's language: a grammar that colours it, and how it is commented. */
export interface LanguageExtras { grammar: Grammar | null; language: string; extension: string; comments: CommentMarks | null }

/** What installed extensions bring for a file's language; null while they bring nothing (or it is being read). */
export function useGrammar(path: string): LanguageExtras | null {
  const [got, setGot] = useState<(LanguageExtras & { path: string }) | null>(null);
  const [changed, setChanged] = useState(0);
  useEffect(() => {
    const on = () => setChanged((n) => n + 1);
    window.addEventListener(EXTENSIONS_CHANGED, on);
    return () => window.removeEventListener(EXTENSIONS_CHANGED, on);
  }, []);
  useEffect(() => {
    const api = window.mobius.code;
    if (!path || !api?.grammar) { setGot(null); return undefined; }
    let live = true;
    void api.grammar(path).then((r) => {
      if (!live) return;
      if (!r || isNotesFailure(r)) { setGot(null); return; }
      let grammar: Grammar | null = null;
      if (typeof r.grammar === 'object' && r.grammar !== null) {
        const key = `${r.extension ?? ''}\u0001${r.scope ?? ''}\u0001${changed}`;
        grammar = grammars.get(key) ?? compileGrammar(r.grammar as GrammarFile);
        grammars.set(key, grammar);
      }
      const comments = r.lineComment || r.blockComment ? { line: r.lineComment ?? null, block: r.blockComment ?? null } : null;
      setGot({ path, grammar, language: r.language, extension: r.extension ?? '', comments });
    }).catch(() => { if (live) setGot(null); });
    return () => { live = false; };
  }, [path, changed]);
  return got && got.path === path ? got : null;
}
