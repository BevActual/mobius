import { serialDate } from '../../apps/sheets/sheets-view';
import type { ChartChange, SheetStyles, SheetView, TaskListInfo } from '@mobius/shared';

/**
 * What a first document, workbook, deck, note or list can start from, offered where an app has nothing open. Each says
 * in its own words what goes where, so it teaches the app while it is filled in. Nothing is made until one is chosen,
 * and it is then an ordinary file of the person's own. `{{date}}` becomes today.
 */
export interface PageStart { id: string; name: string; title: string; content: string }

export const DOC_STARTS: readonly PageStart[] = [
  { id: 'proposal', name: 'Proposal', title: 'Proposal', content: `# Proposal

{{date}}

## In short

Say what you want to do and why it matters, in two sentences. Many people read only this.

## The problem

What is wrong or missing today, and who it affects.

## What we would do

1. The first step, and what it gives
2. The next one
3. How we will know it worked

## Cost and time

| Part | Cost | Ready by |
| --- | --- | --- |
| Design |  |  |
| Build |  |  |
| **Total** |  |  |

## What we need from you

The one decision you are asking for, and by when.
` },
  { id: 'report', name: 'Report', title: 'Report', content: `# Report

{{date}}

> The main finding, in one sentence.

## Summary

- What you looked at
- What you found
- What should happen next

## What we found

Start with the finding that matters most, and say how you know.

### Detail

Numbers, quotes and pictures that back it up. Add › Picture adds one, and a table can come from Sheets.

## Recommendations

- [ ] The first thing to do, and who does it
- [ ] The second

## Sources

Where the facts came from.
` },
  { id: 'letter', name: 'Letter', title: 'Letter', content: `# Letter

Your name
Your address

{{date}}

Dear …,

Say why you are writing in the first line.

Then the detail: what happened, what you would like, and anything they need to know to help.

Thank you for your time.

Yours sincerely,

Your name
`.replace('Your name\nYour address', 'Your name  \nYour address') },
];

export const DECK_STARTS: readonly PageStart[] = [
  { id: 'pitch', name: 'Pitch', title: 'Pitch', content: `<!-- theme: {"palette":"ocean"} -->

<!-- style: accent -->
### Your name
# The idea in one line
Notes:
Say who you are and why you care about this.

---

### The problem
## What is hard today
- Who has this problem
- What they do about it now
- What it costs them

---

<!-- style: dark -->
### The idea
## How it works
- The one thing it does
- Why now
- Why you

---

### Proof
## It is already working
<!-- box: {"kind":"chart","x":50,"y":22,"w":44,"h":60,"chart":{"type":"column","labels":["Q1","Q2","Q3","Q4"],"series":[{"name":"Example","values":[4,7,12,19]}]}} -->
- Put your own numbers in the chart

---

<!-- style: warm -->
## What you are asking for
Notes:
End on the one thing you want them to do.
` },
  { id: 'update', name: 'Project update', title: 'Project update', content: `<!-- style: dark -->
### {{date}}
# Project update

---

### In short
## On track, and what changed
- The main news
- What moved since last time
- What you need from the room

---

### Plan
## What happens when
<!-- box: {"kind":"table","x":8,"y":45,"w":84,"h":40,"table":{"rows":[["Step","Who","By"],["First step","",""],["Next step","",""],["Finish","",""]],"header":true}} -->

---

### Risks
## What could slow us down
- The risk, and what you will do about it

---

<!-- style: accent -->
## Next steps
- Who does what, by when
` },
  { id: 'lesson', name: 'Lesson', title: 'Lesson', content: `<!-- theme: {"palette":"forest","heading":"serif"} -->

<!-- style: warm -->
### Lesson 1
# What we will learn today

---

### Start here
## What do you already know?
- A question to get people talking
- Another one

---

### The idea
## Explain it simply
- One point a slide
- A picture says more: Add › Picture

---

<!-- build -->
### Try it
## Your turn
- A small exercise
- The answer comes in with a click

---

<!-- style: accent -->
## What to remember
- The one thing
` },
];

export const NOTE_STARTS: readonly PageStart[] = [
  { id: 'meeting', name: 'Meeting', title: 'Meeting, {{date}}', content: '# Meeting, {{date}}\n\n**With:** \n\n## Agenda\n\n- \n\n## Notes\n\n\n\n## Decisions\n\n- \n\n## Next steps\n\n- [ ] \n' },
  { id: 'trip', name: 'Trip', title: 'Trip', content: '# Trip\n\n**When:** \n**Where:** \n\n## Getting there\n\n- Flight or train, and its number\n- Where you are staying\n\n## Do and see\n\n- \n\n## Pack\n\n- [ ] Passport or ID\n- [ ] Chargers\n- [ ] Something warm\n'.replace('**When:** \n', '**When:**  \n') },
  { id: 'recipe', name: 'Recipe', title: 'Recipe', content: '# Recipe\n\n**For:** 4 people, 40 minutes\n\n## You need\n\n- [ ] \n- [ ] \n\n## Do this\n\n1. \n2. \n\n## Next time\n\nWhat you would change.\n' },
];

export interface SheetStart { id: string; name: string; cells: readonly (readonly string[])[]; styles: SheetStyles; view: SheetView; charts?: readonly ChartChange[] }
const bold = (...cells: string[]): SheetStyles => Object.fromEntries(cells.map((c) => [c, { b: true }]));

/** Today, `days` on, as the day number formulas count with. */
const dayNumber = (days = 0) => { const now = new Date(); return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000 + 25_569 + days; };
/** A start's cell as it is written: `{{today}}` becomes the day it is made, which then stays that day. */
export const startCell = (text: string) => { const now = new Date(); return text === '{{today}}' ? `=DATE(${now.getFullYear()},${now.getMonth() + 1},${now.getDate()})` : text; };

export const SHEET_STARTS: readonly SheetStart[] = [
  {
    id: 'budget', name: 'Monthly budget',
    cells: [
      ['Example numbers: type over them', 'Planned', 'Spent', 'Left'],
      ['Rent', '1200', '1200', '=B2-C2'], ['Groceries', '450', '380', '=B3-C3'], ['Getting around', '120', '95', '=B4-C4'],
      ['Eating out', '150', '175', '=B5-C5'], ['Fun', '100', '40', '=B6-C6'], ['Savings', '300', '300', '=B7-C7'],
      ['Total', '=SUM(B2:B7)', '=SUM(C2:C7)', '=B8-C8'],
    ],
    styles: { ...bold('A8', 'B8', 'C8', 'D8') },
    view: { header: true, freeze: true, formats: { 1: 'currency', 2: 'currency', 3: 'currency' }, widths: { 0: 230 } },
    charts: [{ at: 'F2', kind: 'column', range: 'A1:C7', title: 'Planned and spent' }],
  },
  {
    id: 'plan', name: 'Project plan',
    cells: [
      ['Task', 'Who', 'Status', 'Days', 'Done'],
      ['Agree the goal', '', 'Done', '2', '=IF(C2="Done",D2,0)'], ['First draft', '', 'Doing', '5', '=IF(C3="Done",D3,0)'],
      ['Review', '', 'To do', '3', '=IF(C4="Done",D4,0)'], ['Finish', '', 'To do', '4', '=IF(C5="Done",D5,0)'],
      ['Total days', '', '', '=SUM(D2:D5)', '=SUM(E2:E5)'],
    ],
    styles: { ...bold('A6', 'D6', 'E6'), ...Object.fromEntries(['C2', 'C3', 'C4', 'C5'].map((c) => [c, { pick: ['To do', 'Doing', 'Done'] }])) },
    view: { header: true, freeze: true, widths: { 0: 200 } },
  },
  {
    id: 'invoice', name: 'Invoice',
    cells: [
      ['Invoice', '', 'Number', 'INV-001'],
      ['From: your name and address', '', 'Date', '{{today}}'],
      ['To: your customer’s name and address', '', 'Due', '=D2+30'],
      ['', '', '', ''],
      ['Item', 'Quantity', 'Price', 'Amount'],
      ['What you did or sold', '1', '100', '=B6*C6'], ['Another line', '2', '50', '=B7*C7'], ['', '', '', '=B8*C8'],
      ['', '', 'Subtotal', '=SUM(D6:D8)'], ['', '', 'Tax rate', '10%'], ['', '', 'Tax', '=D9*D10'], ['', '', 'To pay', '=D9+D11'],
      ['', '', '', ''],
      ['How to pay: your bank details', '', '', ''],
    ],
    styles: {
      ...bold('A1', 'C12', 'D12'), A5: { b: true, fill: 'stone', border: 'b' },
      ...Object.fromEntries(['B5', 'C5', 'D5'].map((c) => [c, { b: true, fill: 'stone', border: 'b', align: 'right' }])),
      ...Object.fromEntries(['D1', 'D2', 'D3'].map((c) => [c, { align: 'right' }])),
    },
    view: { header: false, widths: { 0: 280 } },
  },
];

/** The starts' few formulas worked out for their small pictures (a sum, a comparison, two cells put together), so each
 *  shows its numbers as Sheets will. Sheets itself works them out once the workbook is made. */
export function workedOut(cells: readonly (readonly string[])[]): string[][] {
  const typed = (at: string) => cells[Number(at.slice(1)) - 1]?.[at.charCodeAt(0) - 65] ?? '';
  const number = (at: string): number => {
    const t = typed(at);
    if (t.startsWith('=')) return value(t.slice(1));
    return t.endsWith('%') ? Number(t.slice(0, -1)) / 100 : Number(t) || 0;
  };
  const value = (f: string): number => {
    const sum = /^SUM\(([A-Z])(\d+):[A-Z](\d+)\)$/.exec(f);
    if (sum) { let all = 0; for (let r = Number(sum[2]); r <= Number(sum[3]); r++) all += number(`${sum[1]}${r}`); return all; }
    const when = /^IF\(([A-Z]\d+)="([^"]*)",([A-Z]\d+),0\)$/.exec(f);
    if (when) return typed(when[1]!) === when[2] ? number(when[3]!) : 0;
    const two = /^([A-Z]\d+)([-+*])([A-Z]\d+)$/.exec(f);
    if (!two) return NaN;
    const [a, b] = [number(two[1]!), number(two[3]!)];
    return two[2] === '-' ? a - b : two[2] === '+' ? a + b : a * b;
  };
  return cells.map((row) => row.map((t) => {
    const later = /^=([A-Z]\d+)\+(\d+)$/.exec(t);
    if (t === '{{today}}' || (later && typed(later[1]!) === '{{today}}')) return serialDate(dayNumber(Number(later?.[2] ?? 0)));
    const n = t.startsWith('=') ? value(t.slice(1)) : t !== '' && !Number.isNaN(Number(t)) ? Number(t) : null;
    return n === null ? t : n.toLocaleString('en-US');
  }));
}

export const TASK_STARTS: readonly { id: string; name: string; text: string }[] = [
  { id: 'week', name: 'This week', text: '## Must happen\n\n- [ ] The one thing this week is for (flagged)\n- [ ] Something you promised someone\n\n## If there is time\n\n- [ ] Something small\n\n## Waiting on others\n\n- [ ] Who, and what for\n' },
  { id: 'project', name: 'Project', text: '## Start\n\n- [ ] Write down what done looks like\n- [ ] List who needs to know\n\n## Do\n\n- [ ] The first piece\n  - [ ] A step of it\n- [ ] The next piece\n\n## Finish\n\n- [ ] Check it with someone else\n- [ ] Tell everyone it is done\n' },
  { id: 'move', name: 'Moving home', text: '## Before\n\n- [ ] Book the van\n- [ ] Tell the bank, work and the post office\n- [ ] Move the internet and power\n\n## On the day\n\n- [ ] Read the meters\n- [ ] Keep keys, chargers and kettle apart\n\n## After\n\n- [ ] Change the locks\n- [ ] Meet the neighbors\n' },
];

/** A database with one table in it: its first row names the columns, and a column's choices make it a pick list. */
export interface DatabaseStart { id: string; name: string; table: string; rows: readonly (readonly string[])[]; choices?: { column: string; values: readonly string[] } }
export const DATABASE_STARTS: readonly DatabaseStart[] = [
  {
    id: 'reading', name: 'Reading list', table: 'Books',
    rows: [
      ['Title', 'Author', 'Status', 'Pages', 'Rating'],
      ['Middlemarch', 'George Eliot', 'Reading', '880', ''], ['Frankenstein', 'Mary Shelley', 'Finished', '280', '5'], ['Walden', 'Henry David Thoreau', 'To read', '352', ''],
    ],
    choices: { column: 'Status', values: ['To read', 'Reading', 'Finished'] },
  },
  {
    id: 'home', name: 'Home inventory', table: 'Things',
    rows: [
      ['Item', 'Room', 'Bought', 'Price', 'Warranty until'],
      ['Example: washing machine', 'Laundry', '2026-03-14', '749', '2028-03-14'], ['Example: desk lamp', 'Office', '2026-09-02', '65', '2027-09-02'],
    ],
  },
  {
    id: 'clients', name: 'Clients', table: 'Clients',
    rows: [
      ['Name', 'Company', 'Stage', 'Value', 'Next step'],
      ['Example: Ana', 'Example Studio', 'Talking', '2400', 'Send a quote'], ['Example: Ben', 'Example Cafe', 'Won', '900', 'Plan the first day'],
    ],
    choices: { column: 'Stage', values: ['New', 'Talking', 'Won', 'Lost'] },
  },
];

/** `name`, or "name 2" and so on when a list or workbook has it already (case aside, as files are named). */
export function freeName(name: string, taken: readonly Pick<TaskListInfo, 'name'>[]): string {
  const has = new Set(taken.map((t) => t.name.toLowerCase()));
  for (let n = 1; ; n++) { const tried = n === 1 ? name : `${name} ${n}`; if (!has.has(tried.toLowerCase())) return tried; }
}

/** The first lines of a page or list as its small picture shows them. */
export type PreviewLine = { kind: 'title' | 'heading' | 'text' | 'point' | 'check' | 'row'; words: string };
export function previewLines(markdown: string, most = 14): PreviewLine[] {
  return markdown.split('\n').flatMap((line): PreviewLine[] => {
    const words = line.trim().replace(/,? ?\{\{date\}\}/g, '').replace(/\*\*/g, '').replace(/ \((?:flagged|due [^)]*|when [^)]*)\)/g, '');
    if (!words || /^\|[\s:|-]+\|$/.test(words)) return [];
    if (words.startsWith('# ')) return [{ kind: 'title', words: words.slice(2) }];
    if (/^##+ /.test(words)) return [{ kind: 'heading', words: words.replace(/^#+ /, '') }];
    if (/^- \[.\]/.test(words)) return [{ kind: 'check', words: words.slice(5).trim() }];
    if (/^(?:- |-$|\d+\. |\d+\.$)/.test(words)) return [{ kind: 'point', words: words.replace(/^(?:-|\d+\.)\s*/, '') }];
    if (words.startsWith('|')) return [{ kind: 'row', words: words.split('|').map((c) => c.trim()).filter(Boolean).join('   ') }];
    return [{ kind: 'text', words: words.replace(/^> /, '') }];
  }).slice(0, most);
}

/** A deck of cards to start from: a front and its back, or one line with a blank in it. */
export interface CardStart { id: string; name: string; cards: readonly (readonly [front: string, back?: string])[] }
export const CARD_STARTS: readonly CardStart[] = [
  { id: 'spanish', name: 'First Spanish words', cards: [
    ['hola', 'hello'], ['gracias', 'thank you'], ['por favor', 'please'], ['¿cuánto cuesta?', 'how much is it?'], ['la cuenta', 'the bill'], ['¿dónde está…?', 'where is…?'],
    ['hoy', 'today'], ['mañana', 'tomorrow'], ['agua', 'water'], ['lo siento', 'I’m sorry'], ['hablo un poco de español', 'I speak a little Spanish'], ['buenas noches', 'good night'],
  ] },
  { id: 'capitals', name: 'World capitals', cards: [
    ['Australia', 'Canberra'], ['Brazil', 'Brasília'], ['Canada', 'Ottawa'], ['Turkey', 'Ankara'], ['Switzerland', 'Bern'], ['Morocco', 'Rabat'],
    ['Vietnam', 'Hanoi'], ['Kenya', 'Nairobi'], ['New Zealand', 'Wellington'], ['Kazakhstan', 'Astana'], ['Pakistan', 'Islamabad'], ['Finland', 'Helsinki'],
  ] },
  { id: 'body', name: 'The human body', cards: [
    ['The heart has {{c1::four}} chambers.'], ['An adult has {{c1::206}} bones.'], ['Oxygen is carried by {{c1::red}} blood cells.'], ['The largest organ is the {{c1::skin}}.'],
    ['Insulin is made in the {{c1::pancreas}}.'], ['The longest bone is the {{c1::femur}}, in the thigh.'], ['Air reaches the blood through tiny sacs called {{c1::alveoli}}.'], ['The brain and the {{c1::spinal cord}} make up the central nervous system.'],
  ] },
];
