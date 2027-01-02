/**
 * A rule as steps: where each stands when they are drawn, which of them had their turn, and changing one of them. What a
 * rule can say is in crates/mobius-play/world/src/files.rs; nothing here draws.
 */
import { GROUND, cap, doWords, howMany, ifWords, nameOf, several, soundName, SOUNDS, whenWords, type Do, type Game, type Rule, type When } from './play-format';

/** The way to a list of steps: from the rule's own, into the step at a number, on its `yes` or its `no`. */
export type Way = readonly (readonly [number, 'yes' | 'no'])[];
type Choice = { choose: { if: When; yes?: Do[]; no?: Do[] } };
export const isChoice = (d: Do | undefined): d is Choice => typeof d === 'object' && 'choose' in d;
const clone = <T,>(v: T): T => structuredClone(v);

/** The steps at the end of a way. Made when they are not there, so only for a copy. */
function at(rule: Rule, way: Way): Do[] {
  let list = rule.do;
  for (const [n, side] of way) { const d = list[n]; if (!isChoice(d)) return []; list = d.choose[side] ??= []; }
  return list;
}
export const changed = (rule: Rule, way: Way, change: (steps: Do[]) => void): Rule => { const next = clone(rule); change(at(next, way)); return next; };

/** One card: the rule's when, its only-if, a step, a choice, or the place where a side has none yet. */
export interface Card { key: string; of: 'when' | 'only' | 'if' | 'do' | 'none'; tag: string; words: string; side: 'yes' | 'no' | null; way: Way; n: number; /** In columns and rows, from the top left; a row can be a half. */ x: number; y: number; /** Which choice of the rule it is. */ choice?: number }
/** A line from card to card, and what had to be so for the rule to go along it. */
export interface Line { from: string; to: string; when: readonly (readonly [number, boolean])[] }
/** What a rule last did, as the engine says it. */
export interface Ran { rule: number; not: boolean; chose: [number, boolean][]; waits: boolean; /** The lines of its code that had their turn. */ lines?: number[] }

/** Every card of a rule and how they hang together, left to right; the sides of a choice lie over each other. */
export function laid(g: Game, rule: Rule): { cards: Card[]; lines: Line[]; wide: number; high: number } {
  const cards: Card[] = [], lines: Line[] = [];
  let choices = 0;
  type Ends = { key: string; when: Line['when'] }[];
  const high = (list: readonly Do[]): number => Math.max(1, ...list.map((d) => (isChoice(d) ? high(d.choose.yes ?? []) + high(d.choose.no ?? []) : 1)));
  const join = (from: Ends, to: string) => { for (const f of from) lines.push({ from: f.key, to, when: f.when }); };
  /** Lays a list from column `x`, in rows `top` and down; gives the column after it, and what it ends in. */
  const list = (steps: readonly Do[], way: Way, x: number, top: number, from: Ends, side: 'yes' | 'no' | null, when: Line['when']): { x: number; ends: Ends } => {
    const mid = top + (high(steps) - 1) / 2, name = way.map(([n, s]) => `${n}${s}`).join('.');
    if (side && !steps.length) {
      const key = `${name}:none`;
      cards.push({ key, of: 'none', tag: cap(side), words: 'Nothing', side, way, n: 0, x, y: mid });
      join(from, key);
      return { x: x + 1, ends: [{ key, when }] };
    }
    let ends = from, tag = side ? cap(side) : 'Then';
    steps.forEach((d, n) => {
      const key = `${name}:${n}`;
      if (!isChoice(d)) {
        cards.push({ key, of: 'do', tag, words: doWords(g, d), side, way, n, x, y: mid });
        join(ends, key);
        ends = [{ key, when }]; x += 1;
      } else {
        const choice = choices++;
        cards.push({ key, of: 'if', tag: side && n === 0 ? `${cap(side)}, if` : 'If', words: cap(ifWords(g, d.choose.if)), side, way, n, x, y: mid, choice });
        join(ends, key);
        const yes = d.choose.yes ?? [], no = d.choose.no ?? [], first = top + (high(steps) - high([d])) / 2;
        const a = list(yes, [...way, [n, 'yes']], x + 1, first, [{ key, when: [...when, [choice, true]] }], 'yes', [...when, [choice, true]]);
        const b = list(no, [...way, [n, 'no']], x + 1, first + high(yes), [{ key, when: [...when, [choice, false]] }], 'no', [...when, [choice, false]]);
        ends = [...a.ends, ...b.ends]; x = Math.max(a.x, b.x);
      }
      tag = 'Then';
    });
    return { x, ends };
  };
  const rows = high(rule.do), y = (rows - 1) / 2;
  cards.push({ key: 'when', of: 'when', tag: 'When', words: cap(whenWords(g, rule.when).replace(/^When /, '')), side: null, way: [], n: 0, x: 0, y });
  let x = 1, from = 'when';
  if (rule.if) { cards.push({ key: 'only', of: 'only', tag: 'Only if', words: cap(ifWords(g, rule.if)), side: null, way: [], n: 0, x: 1, y }); lines.push({ from, to: 'only', when: [] }); from = 'only'; x = 2; }
  return { cards, lines, wide: list(rule.do, [], x, 0, [{ key: from, when: [] }], null, []).x, high: rows };
}
/** Whether the rule went along a line the last time. */
export const went = (line: Line, ran: Ran | null | undefined): boolean => !!ran && (ran.not ? line.to === 'only' : line.when.every(([n, yes]) => ran.chose.some(([c, was]) => c === n && was === yes)));
/** What happened the last time, in a few words. */
export function ranWords(g: Game, rule: Rule, ran: Ran, fresh: boolean): string {
  const when = fresh ? 'Happened just now' : 'The last time';
  if (ran.not) return `${when}, nothing came of it: it waits until ${ifWords(g, rule.if ?? rule.when)}`;
  const all = laid(g, rule).cards.filter((c) => c.of === 'if');
  if (ran.lines?.length) return `${when}${ran.waits ? '. It goes on in a moment' : ''}`;
  const said = ran.chose.map(([n, yes]) => { const c = all.find((x) => x.choice === n); return c && `${c.words.charAt(0).toLowerCase()}${c.words.slice(1)} (${yes ? 'yes' : 'no'})`; }).filter(Boolean);
  return `${when}${said.length ? `: ${said.join(', ')}` : fresh ? '' : ', all of it happened'}${ran.waits ? '. It goes on in a moment' : ''}`;
}

/** Something that can be chosen for a card, under the heading it is found by. */
export interface Offer<T> { group: string; words: string; value: T }
/** Everything a step can be in this game, in words. `it` is there when the rule meets somebody or something. */
export function stepsFor(g: Game, rule: Rule): Offer<Do>[] {
  const met = meets(rule), kinds = [...new Set(g.all.get(g.level)?.map((t) => t.kind) ?? [])].filter((k) => k !== g.file.play), light = (k: string) => g.kinds.get(k)?.look?.light, mind = (k: string) => g.kinds.get(k)?.mind;
  const whom = (is: (k: string) => unknown): string[] => [...(met && is(met) ? ['it'] : []), ...kinds.filter((k) => is(k) && !(k === met && howMany(g, k) === 1))];
  const you = g.file.play, face = (k: string) => { const { look, mind } = g.kinds.get(k) ?? {}; return look?.model && (look.person || mind); };
  const own = g.sounds.filter((s) => s !== g.file.music && !s.startsWith('step'));
  const all: [string, Do[]][] = [
    ['Things', [...whom(light).flatMap((k): Do[] => [{ light: k }, { dark: k }]), ...whom((k) => !/island|ground/i.test(k)).map((k): Do => ({ vanish: k })), ...whom(mind).map((k): Do => ({ runs_away: k })), ...whom((k) => g.kinds.get(k)?.hearts).map((k): Do => ({ hurt: k })), ...[...whom(face), ...(face(you) || g.kinds.get(you)?.look?.person ? ['you'] : [])].map((who): Do => ({ feels: { who, mood: 'glad' } })), ...[...whom((k) => mind(k) || g.kinds.get(k)?.voice || g.kinds.get(k)?.look?.person), 'you'].map((who): Do => ({ speaks: { who, words: 'Hello' } }))]],
    ['Something new', [...g.kinds.keys()].filter((k) => k !== g.file.play && !GROUND.test(k) && !/cloud/i.test(k)).flatMap((what): Do[] => [...(met ? [{ make: { what, at: 'it' } }] : []), { make: { what, at: 'you' } }])],
    ['Counting', countsOf(g, met).flatMap((what): Do[] => [{ count: what }, { take: { what, how_many: 1 } }])],
    ['You', [...(g.file.hearts ? ['lose_heart', 'gain_heart'] as const : []), 'keep', 'go_back', 'back_to_start']],
    ['Seen and heard', [{ say: 'Well done' }, 'shake', ...[...own, ...SOUNDS.filter((s) => !own.includes(s))].map((play): Do => ({ play }))]],
    ['The game', [{ wait: 1 }, ...g.levels.filter((l) => l.id !== (rule.in ?? g.level)).map((l): Do => ({ go_to: l.id })), 'win']],
  ];
  return all.flatMap(([group, does]) => does.map((value) => ({ group, words: typeof value === 'object' && 'play' in value ? `${soundName(value.play)} plays` : typeof value === 'object' && 'say' in value ? 'Say something' : typeof value === 'object' && 'speaks' in value ? `${value.speaks.who === 'you' ? 'You say' : `${value.speaks.who === 'it' ? 'It' : nameOf(g, value.speaks.who)} says`} something` : typeof value === 'object' && 'wait' in value ? 'Wait a moment' : doWords(g, value), value })));
}
/** Everything that can be asked. */
export function asksFor(g: Game, rule: Rule): Offer<When>[] {
  const met = meets(rule), lights = [...g.kinds.keys()].filter((k) => g.kinds.get(k)?.look?.light && howMany(g, k) > 0);
  return [
    ...countsOf(g, met).map((what): When => ({ counted: { what, reaches: 1 } })), ...(met && g.kinds.get(met)?.look?.light ? [{ lit: 'it' }] : []), ...lights.map((k): When => ({ all_lit: k })),
    ...(g.file.hearts ? [{ hearts_left: 1 }] : []), { chance: 0.5 },
  ].map((value) => ({ group: '', words: cap(ifWords(g, value)), value }));
}
/** The kind a rule meets, which `it` is. */
export const meets = (rule: Rule): string | null => ('touches' in rule.when ? rule.when.touches.what : 'lands_on' in rule.when ? rule.when.lands_on : 'sees' in rule.when ? rule.when.sees : 'hits' in rule.when ? rule.when.hits : 'runs_out' in rule.when ? rule.when.runs_out : null);
/** What is counted in the game, and what could be: the thing that is met. */
function countsOf(g: Game, met: string | null): string[] {
  const found = new Set<string>();
  const look = (list: readonly Do[]) => { for (const d of list) { if (isChoice(d)) { if ('counted' in d.choose.if) found.add(d.choose.if.counted.what); look(d.choose.yes ?? []); look(d.choose.no ?? []); } else if (typeof d === 'object' && 'count' in d) found.add(d.count); else if (typeof d === 'object' && 'take' in d) found.add(d.take.what); } };
  for (const r of g.rules) { if ('counted' in r.when) found.add(r.when.counted.what); look(r.do); }
  if (met) found.add(several(nameOf(g, met)).toLowerCase());
  return [...found];
}
/** A rule said as lines, each as deep as it lies in choices. */
export function saidOf(g: Game, rule: Rule): { deep: number; words: string; way: Way; n: number; of: Card['of'] }[] {
  const out: ReturnType<typeof saidOf> = [{ deep: 0, words: whenWords(g, rule.when), way: [], n: 0, of: 'when' }];
  if (rule.if) out.push({ deep: 0, words: `Only if ${ifWords(g, rule.if)}`, way: [], n: 0, of: 'only' });
  const list = (steps: readonly Do[], way: Way, deep: number) => steps.forEach((d, n) => {
    if (!isChoice(d)) { out.push({ deep, words: doWords(g, d), way, n, of: 'do' }); return; }
    out.push({ deep, words: `If ${ifWords(g, d.choose.if)}`, way, n, of: 'if' });
    for (const side of ['yes', 'no'] as const) {
      const steps_ = d.choose[side] ?? [];
      if (side === 'no' && steps_.length) out.push({ deep, words: 'Otherwise', way: [...way, [n, 'no']], n: -1, of: 'none' });
      list(steps_, [...way, [n, side]], deep + 1);
    }
  });
  list(rule.do, [], 1);
  return out;
}
