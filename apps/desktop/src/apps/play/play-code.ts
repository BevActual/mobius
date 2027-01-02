/**
 * A rule's steps as code, and code as steps again where it says no more than steps can. The code is the small part of
 * JavaScript that games have (crates/mobius-play/world/src/code), which reads and runs it; this only writes it down.
 */
import type { Do, When } from './play-format';
import { isChoice } from './play-rules';

const quoted = (words: string) => `'${words.replace(/\\/g, '\\\\').replace(/'/g, '\\\'').replace(/\n/g, '\\n')}'`;
const whom = (kind: string) => (kind === 'it' ? 'it' : quoted(kind));
const PLAIN: [string, string][] = [['go_back', 'goBack'], ['back_to_start', 'backToStart'], ['keep', 'keep'], ['lose_heart', 'loseHeart'], ['gain_heart', 'gainHeart'], ['win', 'win'], ['shake', 'shake']];
const ONE: [string, string][] = [['light', 'light'], ['dark', 'dark'], ['vanish', 'vanish'], ['runs_away', 'runAway'], ['play', 'play'], ['say', 'say'], ['count', 'add'], ['go_to', 'goTo'], ['hurt', 'hurt']];
const THINGS = ['light', 'dark', 'vanish', 'runs_away', 'hurt'];

const asks = (w: When): string => ('counted' in w ? `count(${quoted(w.counted.what)}) >= ${w.counted.reaches}` : 'lit' in w ? (w.lit === 'it' ? 'isLit(it)' : `allLit(${quoted(w.lit)})`) : 'all_lit' in w ? `allLit(${quoted(w.all_lit)})` : 'hearts_left' in w ? `hearts() <= ${w.hearts_left}` : 'chance' in w ? `random() < ${w.chance}` : 'true');
/** Steps as code, a line each. */
export function codeOf(steps: readonly Do[], deep = 0): string {
  const in_ = '  '.repeat(deep);
  return steps.map((d) => {
    if (typeof d === 'string') return `${in_}${PLAIN.find(([p]) => p === d)![1]}();\n`;
    if (isChoice(d)) {
      const { yes = [], no = [] } = d.choose;
      return `${in_}if (${asks(d.choose.if)}) {\n${codeOf(yes, deep + 1)}${in_}}${no.length ? ` else {\n${codeOf(no, deep + 1)}${in_}}` : ''}\n`;
    }
    if ('take' in d) return `${in_}take(${quoted(d.take.what)}, ${d.take.how_many});\n`;
    if ('make' in d) { const { what, at = 'it', most } = d.make, make = `make(${quoted(what)}, ${at === 'it' || at === 'you' ? at : `all(${quoted(at)})[Math.floor(random() * all(${quoted(at)}).length)]`});`; return most ? `${in_}if (howMany(${quoted(what)}) < ${most}) { ${make} }\n` : `${in_}${make}\n`; }
    if ('feels' in d) return `${in_}feel(${d.feels.who === 'you' ? 'you' : whom(d.feels.who)}, ${quoted(d.feels.mood)});\n`;
    if ('speaks' in d) return `${in_}speak(${d.speaks.who === 'you' ? 'you' : whom(d.speaks.who)}, ${quoted(d.speaks.words)});\n`;
    if ('wait' in d) return `${in_}wait(${d.wait});\n`;
    const [what, of] = Object.entries(d)[0] as [string, string], name = ONE.find(([p]) => p === what)?.[1];
    return name ? `${in_}${name}(${THINGS.includes(what) ? whom(of) : quoted(of)});\n` : '';
  }).join('');
}

export type Look = 'kw' | 'str' | 'num' | 'com' | 'fn' | 'it' | null;
const WORDS = /^(let|const|if|else|while|for|of|function|return|break|continue|true|false|null)$/;
const PART = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:\\.|[^'\\\n])*'?|"(?:\\.|[^"\\\n])*"?|`(?:\\.|[^`\\])*`?)|(\d[\w.]*)|([\p{L}_$][\p{L}\p{N}_$]*)|(\s+)|([<>=!]==?|&&|\|\||[+\-*/%]=|\+\+|--|.)/gsu;
/** A script in pieces, each with how it looks; put together they are the text. */
export function pieces(text: string): { text: string; look: Look }[] {
  return [...text.matchAll(PART)].map((m) => ({ text: m[0], look: m[1] ? 'com' : m[2] ? 'str' : m[3] ? 'num' : m[4] ? (WORDS.test(m[4]) ? 'kw' : m[4] === 'it' || m[4] === 'you' ? 'it' : /^\s*\(/.test(text.slice(m.index + m[0].length)) ? 'fn' : null) : null }));
}

/** Code as steps, or null when it says more than steps can, or is not whole yet. */
export function stepsOf(text: string): Do[] | null {
  const all = pieces(text).filter((p) => p.text.trim());
  if (all.some((p) => p.look === 'com')) return null;
  let i = 0;
  class More extends Error {}
  const is = (t: string) => all[i]?.text === t, want = (t: string) => { if (!is(t)) throw new More(); i++; };
  const words = (): string => { const p = all[i++]; if (p?.look !== 'str' || !/^(['"]).*\1$/s.test(p.text) || p.text.length < 2) throw new More(); return p.text.slice(1, -1).replace(/\\(.)/gs, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c)); };
  const num = (): number => { const p = all[i++], n = Number(p?.text); if (p?.look !== 'num' || !Number.isFinite(n)) throw new More(); return n; };
  const thing = (): string => { if (is('it')) { i++; return 'it'; } return words(); };
  const call = <T,>(inner: () => T): T => { want('('); const v = inner(); want(')'); return v; };
  const ask = (): When => {
    const name = all[i++]?.text;
    if (name === 'count') { const what = call(words); want('>='); return { counted: { what, reaches: num() } }; }
    if (name === 'isLit') { call(() => want('it')); return { lit: 'it' }; }
    if (name === 'allLit') return { all_lit: call(words) };
    if (name === 'hearts') { call(() => undefined); want('<='); return { hearts_left: num() }; }
    if (name === 'random') { call(() => undefined); want('<'); return { chance: num() }; }
    throw new More();
  };
  /** `make('slime', it)`, or from any of a kind, chosen by luck. */
  const made = (): Do => call(() => {
    const what = words();
    want(',');
    if (is('it') || is('you')) return { make: { what, at: all[i++]!.text } };
    want('all');
    const at = call(words);
    for (const t of ['[', 'Math', '.', 'floor', '(', 'random', '(', ')', '*', 'all', '(', quoted(at), ')', '.', 'length', ')', ']']) want(t);
    return { make: { what, at } };
  });
  const block = (): Do[] => { want('{'); const list: Do[] = []; while (!is('}')) list.push(step()); i++; return list; };
  const step = (): Do => {
    const name = all[i++]?.text;
    if (name === 'if') {
      if (all[i + 1]?.text === 'howMany') {
        // So many at most is part of the making.
        const [what, most] = call(() => { i++; const k = call(words); want('<'); return [k, num()] as const; }), [one, more] = block();
        if (!one || more || typeof one !== 'object' || !('make' in one) || one.make.what !== what || one.make.most || is('else')) throw new More();
        return { make: { ...one.make, most } };
      }
      const cond = call(ask), yes = block();
      let no: Do[] = [];
      if (is('else')) { i++; no = is('if') ? [step()] : block(); }
      return { choose: { if: cond, yes, no } };
    }
    const plain = PLAIN.find(([, c]) => c === name), one = ONE.find(([, c]) => c === name);
    let d: Do;
    if (plain) { call(() => undefined); d = plain[0] as Do; }
    else if (one) d = { [one[0]]: call(THINGS.includes(one[0]) ? thing : words) } as unknown as Do;
    else if (name === 'take') d = call(() => { const what = words(); if (!is(',')) return { take: { what, how_many: 1 } }; i++; return { take: { what, how_many: num() } }; });
    else if (name === 'make') d = made();
    else if (name === 'feel') d = call(() => { const who = is('you') ? all[i++]!.text : thing(); want(','); return { feels: { who, mood: words() } }; });
    else if (name === 'speak') d = call(() => { const who = is('you') ? all[i++]!.text : thing(); want(','); return { speaks: { who, words: words() } }; });
    else if (name === 'wait') d = { wait: call(num) };
    else throw new More();
    if (is(';')) i++;
    return d;
  };
  try {
    const list: Do[] = [];
    while (i < all.length) list.push(step());
    return list;
  } catch (e) { if (e instanceof More) return null; throw e; }
}
/** The script a rule runs, by its name. */
export const scriptOf = (steps: readonly Do[]): string | null => { const d = steps.find((x) => typeof x === 'object' && 'run' in x); return d && typeof d === 'object' && 'run' in d ? d.run : null; };

/** The words code has for the game, as they are shown beside it. */
export const SAYS: { group: string; all: [string, string][] }[] = [
  { group: 'Things', all: [['it', 'What the rule is about'], ['you', 'Who plays'], ['light(it)', 'Lights it'], ['dark(it)', 'Puts it out'], ['vanish(it)', 'Takes it away'], ['runAway(it)', 'Frightens it'], ['speak(it, \'Hello\')', 'It says something'], ['isLit(it)', 'Is it lit?'], ['allLit(\'lantern\')', 'Are they all lit?'], ['all(\'lantern\')', 'A list of them'], ['near(it, \'door\', 20)', 'The nearest, within 20 m'], ['make(\'coin\', it)', 'One more, where it is'], ['hurt(it)', 'Takes one of its hearts'], ['feel(it, \'angry\')', 'How its face looks: glad, sad, afraid…'], ['heartsOf(it)', 'How many it has left'], ['howMany(\'slime\')', 'How many there are']] },
  { group: 'Places', all: [['place(it)', 'Where it is: x, y, z'], ['put(it, {x, y, z})', 'Puts it there'], ['turn(it, 90)', 'Turns it, in degrees'], ['distance(it, you)', 'In meters'], ['launch(5)', 'Throws you 5 m up']] },
  { group: 'Counting', all: [['count(\'keys\')', 'How many there are'], ['add(\'keys\', 1)', 'One more'], ['take(\'keys\', 1)', 'One less'], ['set(\'keys\', 0)', 'Exactly this many'], ['hearts()', 'Hearts left'], ['loseHeart()', ''], ['gainHeart()', '']] },
  { group: 'Time', all: [['wait(2)', 'Goes on in 2 seconds'], ['wait()', 'Goes on in the next moment'], ['time()', 'Seconds in this level'], ['random()', 'From 0 to 1']] },
  { group: 'The game', all: [['say(\'Hello\')', ''], ['play(\'chime\')', 'Plays a sound'], ['shake()', 'Shakes the picture'], ['keep()', 'Going back starts here'], ['goBack()', ''], ['backToStart()', ''], ['goTo(\'level\')', ''], ['win()', '']] },
];
