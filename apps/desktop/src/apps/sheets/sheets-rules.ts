import type { RuleTone, RuleWhen, SheetRule } from '@mobius/shared';
import { worthOf, parseRange } from './sheets-view';

/** The colours a rule can paint with, in the order the Rules dialog offers them. */
export const RULE_TONES: readonly { id: RuleTone; name: string }[] = [
  { id: 'red', name: 'Red' }, { id: 'amber', name: 'Orange' }, { id: 'yellow', name: 'Yellow' }, { id: 'green', name: 'Green' },
  { id: 'teal', name: 'Teal' }, { id: 'blue', name: 'Blue' }, { id: 'violet', name: 'Purple' }, { id: 'pink', name: 'Pink' },
  { id: 'stone', name: 'Gray' }, { id: 'ink', name: 'Black' },
];

/** The kinds of rule, worded as the dialog shows them; `values` is how many values the rule asks for. */
export const RULE_KINDS: readonly { id: RuleWhen; name: string; values: 0 | 1 | 2 }[] = [
  { id: 'gt', name: 'Greater than', values: 1 }, { id: 'lt', name: 'Less than', values: 1 }, { id: 'between', name: 'Between', values: 2 },
  { id: 'eq', name: 'Equal to', values: 1 }, { id: 'neq', name: 'Not equal to', values: 1 }, { id: 'contains', name: 'Text contains', values: 1 },
  { id: 'blank', name: 'Is empty', values: 0 }, { id: 'notBlank', name: 'Is not empty', values: 0 }, { id: 'scale', name: 'Color scale', values: 0 },
];

/** The CSS colour of a tone. */
export const toneColour = (t: RuleTone) => (t === 'red' ? 'var(--red)' : t === 'ink' ? 'var(--ink)' : `var(--c-${t})`);

/** How a rule paints one cell: a fill at `strength` (0..1 of the tone) and maybe a text colour. */
export type Paint = { fill: RuleTone; strength: number; ink?: RuleTone; rule: string };

/** A rule in a sentence, as the Rules list shows it ("B2:B9 greater than 100"). */
export function ruleText(rule: Pick<SheetRule, 'range' | 'when' | 'value' | 'value2'>): string {
  const kind = RULE_KINDS.find((k) => k.id === rule.when);
  const what = (kind?.name ?? rule.when).toLowerCase();
  if (rule.when === 'between') return `${rule.range} between ${rule.value ?? ''} and ${rule.value2 ?? ''}`;
  if (kind?.values === 1) return `${rule.range} ${what} ${/^-?\d/.test(rule.value ?? '') ? rule.value : `“${rule.value ?? ''}”`}`;
  return `${rule.range} ${what}`;
}

/** Whether a shown value meets a condition rule (not a scale). */
export function meets(rule: Pick<SheetRule, 'when' | 'value' | 'value2'>, shown: string): boolean {
  const n = worthOf(shown);
  const v = rule.value ?? '';
  const a = worthOf(v) ?? Number(v);
  switch (rule.when) {
    case 'gt': return n !== null && n > a;
    case 'lt': return n !== null && n < a;
    case 'between': {
      const b = worthOf(rule.value2 ?? '') ?? Number(rule.value2 ?? '');
      return n !== null && n >= Math.min(a, b) && n <= Math.max(a, b);
    }
    case 'eq': return same(shown, v);
    case 'neq': return shown.trim() !== '' && !same(shown, v);
    case 'contains': return v !== '' && shown.toLowerCase().includes(v.toLowerCase());
    case 'blank': return shown.trim() === '';
    case 'notBlank': return shown.trim() !== '';
    default: return false;
  }
}

/** Equal as numbers when both are numbers, else as text without case. */
function same(shown: string, v: string): boolean {
  const n = worthOf(shown);
  const m = worthOf(v);
  if (n !== null && m !== null) return n === m;
  return shown.trim().toLowerCase() === v.trim().toLowerCase();
}

/**
 * Every painted cell of a sheet, keyed `r:c`, from its rules and its shown values. Earlier rules win, as in Excel's
 * list; a colour scale shades each number from faint (the smallest) to strong (the largest) in its range.
 */
export function paintCells(rules: readonly SheetRule[] | undefined, values: readonly (readonly string[])[]): Map<string, Paint> {
  const out = new Map<string, Paint>();
  for (const rule of rules ?? []) {
    const g = parseRange(rule.range);
    if (!g) continue;
    const r1 = Math.min(g.r1, values.length - 1);
    if (rule.when === 'scale') {
      const nums: { k: string; n: number }[] = [];
      for (let r = g.r0; r <= r1; r++) for (let c = g.c0; c <= g.c1; c++) {
        const n = worthOf(values[r]?.[c] ?? '');
        if (n !== null) nums.push({ k: `${r}:${c}`, n });
      }
      if (nums.length === 0) continue;
      const lo = Math.min(...nums.map((x) => x.n));
      const hi = Math.max(...nums.map((x) => x.n));
      for (const { k, n } of nums) if (!out.has(k)) out.set(k, { fill: rule.fill, strength: 0.08 + 0.5 * (hi === lo ? 1 : (n - lo) / (hi - lo)), rule: rule.id });
      continue;
    }
    for (let r = g.r0; r <= r1; r++) for (let c = g.c0; c <= g.c1; c++) {
      const k = `${r}:${c}`;
      if (out.has(k) || !meets(rule, values[r]?.[c] ?? '')) continue;
      out.set(k, { fill: rule.fill, strength: 0.24, ...(rule.ink ? { ink: rule.ink } : {}), rule: rule.id });
    }
  }
  return out;
}

/** The CSS variables a painted cell gets (sheets.css draws them under the selection's own colour). */
export function paintStyle(p: Paint): Record<string, string> {
  return {
    '--rule-fill': `color-mix(in srgb, ${toneColour(p.fill)} ${Math.round(p.strength * 100)}%, transparent)`,
    ...(p.ink ? { '--rule-ink': toneColour(p.ink) } : {}),
  };
}
