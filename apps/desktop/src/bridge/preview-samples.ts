/**
 * Sample content for the apps that would otherwise open empty: a household's money book, a feedback form with answers,
 * flashcard decks with a review history, a typeface, a notebook, a newsletter, a retro board, a flat, a title
 * animation, a 3D scene, a part, contacts, PDFs, a password vault and a media library.
 *
 * It is plain data made with each app's own format code, so it is the same everywhere it is used: the preview bridge
 * (`npm run dev`, preview-store.ts) keeps it in memory, and the end-to-end screens write it into a test workspace
 * (e2e/window/screens.spec.ts, e2e/window/sample-data.spec.ts). Nothing here touches the DOM, so Node can run it too. Dates are worked
 * out from `today`, so this month always has something in it. Every name, address and number is made up.
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { Contact, MediaFound, PasswordCheck, PasswordListed } from '@mobius/shared';
import { STARTER_CATEGORIES, writeBook, writeYear, byYear, type Book, type Txn } from '../apps/money/money-format';
import { columnsOf, rowOf, writeCsv, writeForm, type Answers, type Form } from '../apps/database/forms/forms-format';
import { writeDeck, writeReviews, type Deck, type Review } from '../apps/notes/cards/cards-format';
import { review, type Memory, type Rating } from '../apps/notes/cards/fsrs';
import { starterFace, writeFace, type Face, type Glyph } from '../apps/design/type/type-format';
import { serializeNotebook, withChart, type NbCell, type Notebook } from '../apps/code/code-notebook';
import { TEMPLATES } from '../apps/docs/publish/publish-templates';
import { writePublication } from '../apps/docs/publish/publish-format';
import { writeBoard, type Board, type BoardItem } from '../apps/whiteboard/board-format';
import { DOOR, WINDOW, WALL_THICKNESS, writeHome, type Home } from '../apps/rooms/rooms-format';
import { writeComposition, type Composition } from '../apps/video/motion/motion-format';
import { writePart, type Part } from '../apps/cad/cad-format';
import { DEFAULT_MATERIAL, writeScene, type SceneDoc } from '../apps/3d/scene-format';
import { writeLibrary, type Library } from '../apps/media/media-format';

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysFrom = (today: Date, n: number) => { const d = new Date(today); d.setDate(d.getDate() + n); return d; };
/** The same numbers every time: a small linear congruential generator. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

// ---- Money ---------------------------------------------------------------------------------------------------------

export const MONEY_BOOK = 'Household/Home budget.json';
const BUDGETS: Record<string, number> = { rent: 165_000, utilities: 18_000, groceries: 60_000, 'eating-out': 20_000, transport: 12_000, shopping: 25_000, health: 8_000, fun: 15_000, subscriptions: 4_000, travel: 30_000 };

function moneyBook(today: Date): Book {
  const by = new Date(today.getFullYear(), today.getMonth() + 7, 1);
  return {
    version: 1, currency: 'USD',
    accounts: [
      { id: 'a1', name: 'Everyday account', kind: 'checking', opening: 240_000 },
      { id: 'a2', name: 'Rainy day savings', kind: 'savings', opening: 500_000 },
      { id: 'a3', name: 'Credit card', kind: 'credit', opening: 0 },
    ],
    categories: STARTER_CATEGORIES.map((c) => (BUDGETS[c.id] ? { ...c, budget: BUDGETS[c.id] } : { ...c })),
    rules: [],
    goals: [
      { id: 'g1', name: 'Summer trip to Lisbon', target: 180_000, by: `${by.getFullYear()}-${pad(by.getMonth() + 1)}`, saved: 72_000 },
      { id: 'g2', name: 'Emergency fund', target: 900_000, account: 'a2' },
    ],
  };
}

/** Four months of a household's spending: pay, rent, bills, subscriptions, shopping and a few left to file. */
function moneyTxns(today: Date): Txn[] {
  const rand = seeded(7);
  const out: Txn[] = [];
  let n = 0;
  const add = (d: Date, account: string, payee: string, cents: number, category: string, memo = '') => {
    if (d > today) return;
    out.push({ id: `t${++n}`, date: ymd(d), account, payee, amount: cents, category, memo, ref: '' });
  };
  for (let back = 3; back >= 0; back--) {
    const y = today.getFullYear(), m = today.getMonth() - back;
    const on = (day: number) => new Date(y, m, day);
    add(on(1), 'a1', 'Northway Payroll', 420_000, 'salary', 'Monthly pay');
    add(on(2), 'a1', 'Maple Lettings', -165_000, 'rent');
    add(on(4), 'a1', 'City Power & Water', -(9_800 + Math.round(rand() * 4_000)), 'utilities');
    add(on(6), 'a1', 'Rainy day savings', -30_000, 'transfer', 'Saving each month');
    add(on(6), 'a2', 'From Everyday account', 30_000, 'transfer');
    add(on(9), 'a3', 'Netflix', back === 0 ? -1_799 : -1_549, 'subscriptions');
    add(on(12), 'a3', 'Spotify', -1_199, 'subscriptions');
    add(on(15), 'a3', 'Cloud Photos 200 GB', -299, 'subscriptions');
    add(on(18), 'a1', 'Metro Transit', -8_600, 'transport', 'Monthly pass');
    for (const day of [3, 10, 17, 24]) add(on(day), 'a3', day === 17 ? 'Green Grocer' : 'Fresh Market', -(6_500 + Math.round(rand() * 5_000)), 'groceries');
    for (const day of [8, 21]) add(on(day), 'a3', day === 8 ? 'Corner Bakery' : 'Saffron Kitchen', -(1_800 + Math.round(rand() * 4_500)), 'eating-out');
    add(on(13), 'a3', 'Pharmacy Plus', -(1_200 + Math.round(rand() * 2_000)), 'health');
    add(on(19), 'a3', 'Cinema Royale', -2_800, 'fun');
    add(on(26), 'a3', 'Harbour Books', -(2_400 + Math.round(rand() * 2_000)), 'shopping');
    add(on(27), 'a1', 'Credit card payment', -(52_000 + Math.round(rand() * 8_000)), 'transfer');
  }
  // This month's last few: not filed yet, as after bringing in a new statement.
  add(daysFrom(today, -1), 'a3', 'Hilltop Hardware', -3_475, '');
  add(daysFrom(today, -2), 'a3', 'SQ *Riverside Market', -2_210, '');
  return out;
}

// ---- Forms ---------------------------------------------------------------------------------------------------------

export const FORM_PATH = 'Team/Offsite feedback.json';
const FEEDBACK: Form = {
  version: 1,
  description: 'Two minutes on the Lisbon offsite, so the next one is better. Answers are seen by the planning group only.',
  thanks: 'Thank you. We read every answer.',
  questions: [
    { id: 'q1', kind: 'text', title: 'Your name', required: true },
    { id: 'q2', kind: 'one', title: 'Which session was most useful?', choices: ['Roadmap planning', 'Customer stories', 'Design review', 'Hack afternoon'], required: true },
    { id: 'q3', kind: 'scale', title: 'How was the venue?', min: 1, max: 5, low: 'Poor', high: 'Excellent' },
    { id: 'q4', kind: 'many', title: 'What should we keep next time?', choices: ['Long lunches', 'Walking meetings', 'Team dinner', 'Free evening', 'Demo day'] },
    { id: 'q5', kind: 'yesno', title: 'Would you come to the next one?' },
    { id: 'q6', kind: 'long', title: 'Anything else we should know?' },
  ],
};
const VOLUNTEER: Form = {
  version: 1, description: 'Sign up to help at the spring fair. Pick the times that suit you.',
  questions: [
    { id: 'q1', kind: 'text', title: 'Name', required: true },
    { id: 'q2', kind: 'text', title: 'Email', required: true, check: { kind: 'email' } },
    { id: 'q3', kind: 'many', title: 'When can you help?', choices: ['Setting up (8 to 10)', 'Morning stalls', 'Afternoon stalls', 'Clearing up (4 to 6)'] },
    { id: 'q4', kind: 'one', title: 'T-shirt size', choices: ['S', 'M', 'L', 'XL'] },
  ],
};
const FEEDBACK_ANSWERS: Answers[] = [
  { q1: 'Priya Nair', q2: 'Roadmap planning', q3: '5', q4: ['Walking meetings', 'Team dinner'], q5: 'Yes', q6: 'More time for the roadmap, less for slides.' },
  { q1: 'Sam Okafor', q2: 'Hack afternoon', q3: '4', q4: ['Demo day', 'Free evening'], q5: 'Yes', q6: '' },
  { q1: 'Lena Fischer', q2: 'Customer stories', q3: '4', q4: ['Long lunches', 'Team dinner'], q5: 'Yes', q6: 'The customer call was the best hour of the week.' },
  { q1: 'Diego Alvarez', q2: 'Roadmap planning', q3: '3', q4: ['Walking meetings'], q5: 'Yes', q6: 'The room got hot after lunch.' },
  { q1: 'Mei Tanaka', q2: 'Design review', q3: '5', q4: ['Demo day', 'Walking meetings', 'Team dinner'], q5: 'Yes', q6: '' },
  { q1: 'Tom Becker', q2: 'Hack afternoon', q3: '4', q4: ['Free evening'], q5: 'No', q6: 'Hard to travel that week. Online next time?' },
  { q1: 'Aisha Rahman', q2: 'Customer stories', q3: '5', q4: ['Team dinner', 'Long lunches'], q5: 'Yes', q6: '' },
  { q1: 'Jonas Berg', q2: 'Roadmap planning', q3: '4', q4: ['Walking meetings', 'Demo day'], q5: 'Yes', q6: 'Please share the notes in Docs.' },
];

// ---- Cards ---------------------------------------------------------------------------------------------------------

export const DECK_PATH = 'Languages/Spanish basics.json';
const SPANISH: Deck = { version: 1, newPerDay: 10, cards: [
  ['Hello', 'Hola'], ['Thank you', 'Gracias'], ['Please', 'Por favor'], ['Good morning', 'Buenos días'],
  ['Where is the station?', '¿Dónde está la estación?'], ['How much is it?', '¿Cuánto cuesta?'], ['I would like a coffee', 'Quisiera un café'],
  ['The bill, please', 'La cuenta, por favor'], ['See you tomorrow', 'Hasta mañana'], ['I don\'t understand', 'No entiendo'],
  ['Left / right', 'Izquierda / derecha'], ['Water', 'Agua'], ['Bread', 'Pan'], ['Tomorrow', 'Mañana'],
].map(([front, back], i) => ({ id: `c${i + 1}`, front: front!, back: back!, tags: i < 4 ? ['greetings'] : i < 8 ? ['travel'] : ['everyday'] })) };
const CELLS: Deck = { version: 1, cards: [
  { id: 'c1', front: '{{c1::Mitochondria}} make most of the cell\'s {{c2::energy}}.', tags: ['cells'] },
  { id: 'c2', front: 'The {{c1::nucleus}} holds the cell\'s DNA.', tags: ['cells'] },
  { id: 'c3', front: 'What do ribosomes make?', back: 'Proteins, from the instructions in messenger RNA.', tags: ['cells'] },
  { id: 'c4', front: 'Plant cells have a {{c1::cell wall}} made of {{c2::cellulose}}.', tags: ['plants'] },
  { id: 'c5', front: 'Where does photosynthesis happen?', back: 'In the chloroplasts.', tags: ['plants'] },
] };
/** Two weeks of study: most cards seen a few times, some forgotten once, a few still new. */
function spanishReviews(today: Date): Review[] {
  const rand = seeded(11);
  const out: Review[] = [];
  const start = daysFrom(today, -14).getTime();
  for (const card of SPANISH.cards.slice(0, 10)) {
    let m: Memory | null = null;
    let at = start + Math.round(rand() * 2) * 86_400_000 + 9 * 3_600_000;
    for (let i = 0; i < 4 && at < today.getTime() - 3_600_000; i++) {
      const g = (rand() < 0.15 ? 1 : rand() < 0.2 ? 2 : rand() < 0.85 ? 3 : 4) as Rating;
      m = review(m, g, at);
      out.push({ key: card.id, at, rating: g, memory: m });
      at = Math.max(at + 3_600_000, Math.min(m.due, today.getTime() - 3_600_000 * (4 - i)));
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

// ---- Type ----------------------------------------------------------------------------------------------------------

export const FACE_PATH = 'Typefaces/Harbour Sans.json';
const box = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
function harbourSans(): Face {
  const f = starterFace();
  const more: Glyph[] = [
    { name: 'I', chars: 'I', advance: 260, contours: [box(85, 0, 175, 700)] },
    { name: 'L', chars: 'L', advance: 540, contours: [[[80, 0], [500, 0], [500, 80], [170, 80], [170, 700], [80, 700]]] },
    { name: 'T', chars: 'T', advance: 600, contours: [[[255, 0], [345, 0], [345, 620], [570, 620], [570, 700], [30, 700], [30, 620], [255, 620]]] },
    { name: 'E', chars: 'E', advance: 580, contours: [[[80, 0], [530, 0], [530, 80], [170, 80], [170, 310], [480, 310], [480, 390], [170, 390], [170, 620], [530, 620], [530, 700], [80, 700]]] },
    { name: 'V', chars: 'V', advance: 660, contours: [[[285, 0], [375, 0], [640, 700], [545, 700], [330, 105], [115, 700], [20, 700]]] },
    { name: 'l', chars: 'l', advance: 245, contours: [box(80, 0, 165, 740)] },
    { name: 'i', chars: 'i', advance: 245, contours: [box(80, 0, 165, 500), box(75, 590, 170, 690)] },
    { name: 'period', chars: '.', advance: 250, contours: [box(75, 0, 175, 100)] },
  ];
  return { ...f, family: 'Harbour Sans', style: 'Regular', glyphs: [...f.glyphs, ...more], kerning: [{ left: 'T', right: 'o', value: -70 }, { left: 'L', right: 'T', value: -60 }, { left: 'V', right: 'o', value: -50 }, { left: 'T', right: 'i', value: -20 }] };
}

// ---- Notebook ------------------------------------------------------------------------------------------------------

export const NOTEBOOK_PATH = 'Analysis/Spending by month.ipynb';
function spendingNotebook(): string {
  const cell = (type: NbCell['type'], source: string, count: number | null = null, outputs: NbCell['outputs'] = []): NbCell => ({ id: `s${source.length}${type}`, type, source, count, outputs, raw: {} });
  const months = [['Sep', 2140.5, 1650], ['Oct', 2310.2, 1650], ['Nov', 2045.8, 1650], ['Dec', 1288.4, 1650]] as const;
  const rows = months.map(([m, spent, rent]) => [m, spent, rent]);
  const table = { kind: 'table' as const, columns: ['month', 'spent', 'rent'], rows, total: rows.length, text: ['month   spent    rent', ...months.map(([m, s, r]) => `${m.padEnd(6)} ${s.toFixed(2).padStart(7)} ${r.toFixed(2).padStart(7)}`)].join('\n') };
  const nb: Notebook = {
    raw: { metadata: { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' }, language_info: { name: 'python' } }, nbformat: 4, nbformat_minor: 5 },
    cells: [
      cell('markdown', '# Spending by month\n\nWhere the household money went this autumn, from the **Home budget** book in Finance. Rent stays the same; groceries and eating out move most.'),
      cell('code', 'import pandas as pd\n\ntx = pd.read_csv("../../money/Household/Home budget files/2026.csv")\nspent = tx[tx.amount < 0]\nprint(f"{len(spent)} payments, {-spent.amount.sum():,.2f} in all")', 1, [{ kind: 'text', text: '68 payments, 7,784.90 in all\n' }]),
      withChart(cell('code', 'by_month = (spent.assign(month=pd.to_datetime(spent.date).dt.strftime("%b"))\n    .groupby("month", sort=False).amount.sum().abs().round(2))\nsummary = pd.DataFrame({"spent": by_month, "rent": 1650.0}).reset_index()\nsummary', 2, [table]), { kind: 'column', x: 'month', y: ['spent', 'rent'] }),
      cell('markdown', '## What stands out\n\n- October was the dearest month: two dinners out and a new pair of shoes.\n- December is only half over.'),
      cell('code', '', null),
    ],
  };
  return serializeNotebook(nb);
}

// ---- Board ---------------------------------------------------------------------------------------------------------

export const BOARD_PATH = 'Workshops/Offsite retro.json';
function retroBoard(): Board {
  const items: BoardItem[] = [
    { id: 'title', type: 'text', x: 0, y: -90, w: 900, h: 50, text: 'Lisbon offsite: retro', size: 32 },
    { id: 'sec1', type: 'section', x: 0, y: 0, w: 420, h: 520, color: 'green', text: 'Went well' },
    { id: 'sec2', type: 'section', x: 460, y: 0, w: 420, h: 520, color: 'pink', text: 'To improve' },
    { id: 'sec3', type: 'section', x: 920, y: 0, w: 420, h: 520, color: 'blue', text: 'Ideas for next time' },
  ];
  const stick = (id: string, x: number, y: number, color: 'yellow' | 'green' | 'pink' | 'blue' | 'orange' | 'purple', text: string, votes?: number) => items.push({ id, type: 'sticky', x, y, w: 170, h: 150, color, text, ...(votes ? { votes } : {}) });
  stick('a1', 30, 60, 'green', 'Customer call on day one set the tone', 4);
  stick('a2', 220, 60, 'green', 'Walking meetings by the river', 3);
  stick('a3', 30, 240, 'green', 'Roadmap agreed in one morning');
  stick('a4', 220, 240, 'yellow', 'Team dinner at the fish place', 2);
  stick('b1', 490, 60, 'pink', 'Too many slides on day two', 5);
  stick('b2', 680, 60, 'pink', 'Room too hot after lunch');
  stick('b3', 490, 240, 'orange', 'Flights booked late: dearer', 2);
  stick('c1', 950, 60, 'blue', 'Demo day on the last afternoon', 3);
  stick('c2', 1140, 60, 'purple', 'Pick the venue with the team');
  stick('c3', 950, 240, 'blue', 'Book flights 8 weeks ahead');
  items.push({ id: 'd1', type: 'shape', shape: 'diamond', x: 1035, y: 410, w: 180, h: 90, color: 'grey', text: 'Budget OK?' });
  items.push({ id: 'ar1', type: 'arrow', from: 'b3', to: 'c3', text: 'fix' });
  items.push({ id: 'ar2', type: 'arrow', from: 'c3', to: 'd1', text: '', line: 'dashed' });
  return { version: 1, items };
}

// ---- Rooms ---------------------------------------------------------------------------------------------------------

export const HOME_PATH = 'Homes/Garden flat.json';
/** A two-bedroom flat, 10 by 7 m: a living room and kitchen across the front, two bedrooms and a bathroom behind. */
function gardenFlat(): Home {
  const t = WALL_THICKNESS, L = 'l1';
  const w = (id: string, a: [number, number], b: [number, number], thickness = t) => ({ id, level: L, a, b, thickness });
  return {
    version: 1,
    levels: [{ id: L, name: 'Ground floor', z: 0, height: 2.7 }],
    walls: [
      w('w1', [0, 0], [10, 0]), w('w2', [10, 0], [10, 7]), w('w3', [10, 7], [0, 7]), w('w4', [0, 7], [0, 0]),
      w('w5', [0, 4], [10, 4], 0.1), w('w6', [6, 0], [6, 4], 0.1), w('w7', [4, 4], [4, 7], 0.1), w('w8', [7, 4], [7, 7], 0.1),
    ],
    openings: [
      { id: 'o1', wall: 'w1', kind: 'door', at: 8, ...DOOR },
      { id: 'o2', wall: 'w1', kind: 'window', at: 3, ...WINDOW, width: 1.8 },
      { id: 'o3', wall: 'w4', kind: 'window', at: 2, ...WINDOW },
      { id: 'o4', wall: 'w3', kind: 'window', at: 2, ...WINDOW },
      { id: 'o5', wall: 'w3', kind: 'window', at: 8.5, ...WINDOW },
      { id: 'o6', wall: 'w5', kind: 'door', at: 3, ...DOOR, width: 0.8, swing: 1 },
      { id: 'o7', wall: 'w5', kind: 'door', at: 5.5, ...DOOR, width: 0.8, swing: 1 },
      { id: 'o8', wall: 'w5', kind: 'door', at: 8.5, ...DOOR, width: 0.8, swing: 1 },
      { id: 'o9', wall: 'w6', kind: 'door', at: 2, ...DOOR },
    ],
    rooms: [
      { id: 'r1', level: L, name: 'Living room', at: [3, 2], floor: '#b98a5a' },
      { id: 'r2', level: L, name: 'Kitchen', at: [8, 2], floor: '#d9d6cf' },
      { id: 'r3', level: L, name: 'Main bedroom', at: [2, 5.5], floor: '#8c8f9a' },
      { id: 'r4', level: L, name: 'Bathroom', at: [5.5, 5.5], floor: '#d9d6cf' },
      { id: 'r5', level: L, name: 'Second bedroom', at: [8.5, 5.5], floor: '#8c8f9a' },
    ],
    stairs: [],
    furniture: [
      { id: 'f1', level: L, kind: 'sofa', at: [2.6, 0.6], w: 2, d: 0.9, h: 0.85, turn: 180 },
      { id: 'f2', level: L, kind: 'rug', at: [2.6, 1.9], w: 2, d: 1.4, h: 0.01, turn: 0 },
      { id: 'f3', level: L, kind: 'tv-unit', at: [2.6, 3.7], w: 1.6, d: 0.4, h: 0.5, turn: 0 },
      { id: 'f4', level: L, kind: 'counter', at: [8, 3.6], w: 2.4, d: 0.6, h: 0.9, turn: 0 },
      { id: 'f5', level: L, kind: 'fridge', at: [9.6, 2.6], w: 0.6, d: 0.65, h: 1.8, turn: 90 },
      { id: 'f6', level: L, kind: 'table', at: [7.6, 1.6], w: 1.6, d: 0.9, h: 0.75, turn: 0 },
      { id: 'f7', level: L, kind: 'double-bed', at: [2, 5.9], w: 1.6, d: 2, h: 0.9, turn: 0 },
      { id: 'f8', level: L, kind: 'wardrobe', at: [3.4, 4.4], w: 1, d: 0.6, h: 2.1, turn: 180 },
      { id: 'f9', level: L, kind: 'bath', at: [5.5, 6.55], w: 1.7, d: 0.75, h: 0.55, turn: 0 },
      { id: 'f10', level: L, kind: 'toilet', at: [6.65, 5.3], w: 0.4, d: 0.65, h: 0.8, turn: 90 },
      { id: 'f11', level: L, kind: 'basin', at: [4.35, 5.3], w: 0.55, d: 0.45, h: 0.85, turn: -90 },
      { id: 'f12', level: L, kind: 'bed', at: [8.6, 6], w: 0.9, d: 2, h: 0.9, turn: 0 },
      { id: 'f13', level: L, kind: 'desk', at: [9.2, 4.45], w: 1.4, d: 0.7, h: 0.75, turn: 180 },
    ],
  };
}

// ---- Motion --------------------------------------------------------------------------------------------------------

export const MOTION_PATH = 'Titles/Launch sting.json';
function launchSting(): Composition {
  const props = (x: number, y: number, w: number, h: number, fill: string) => ({ x, y, w, h, scale: 1, rotation: 0, opacity: 1, fill });
  return {
    version: 1, stage: { w: 1920, h: 1080, fps: 30, duration: 4, background: '#101418' },
    layers: [
      { id: 'bar', kind: 'rect', name: 'Accent bar', in: 0, out: 4, radius: 6, props: { ...props(960, 640, 0, 12, '#f59e0b'), w: [{ t: 0.3, v: 1, ease: 'out' }, { t: 1.1, v: 720 }] } },
      { id: 'title', kind: 'text', name: 'Title', in: 0, out: 4, text: 'Kestrel P2', size: 140, font: 'sans', bold: true, props: { ...props(960, 500, 1400, 180, '#ffffff'), opacity: [{ t: 0.5, v: 0, ease: 'out' }, { t: 1.2, v: 1 }], y: [{ t: 0.5, v: 560, ease: 'out' }, { t: 1.2, v: 500 }] } },
      { id: 'sub', kind: 'text', name: 'Subtitle', in: 0, out: 4, text: 'First drive · 23 June', size: 54, font: 'sans', props: { ...props(960, 720, 1200, 80, '#cbd5e1'), opacity: [{ t: 1.2, v: 0, ease: 'inout' }, { t: 1.8, v: 1 }, { t: 3.4, v: 1, ease: 'in' }, { t: 4, v: 0 }] } },
      { id: 'dot', kind: 'ellipse', name: 'Dot', in: 0, out: 4, props: { ...props(380, 500, 60, 60, '#f59e0b'), scale: [{ t: 0, v: 0, ease: 'out' }, { t: 0.6, v: 1.2, ease: 'inout' }, { t: 0.9, v: 1 }] } },
    ],
  };
}

// ---- Scene and CAD -------------------------------------------------------------------------------------------------

export const SCENE_PATH = 'Studio/Product shot.json';
function productShot(): SceneDoc {
  const m = (colour: string, metal = 0, rough = 0.5, emit?: number) => ({ ...DEFAULT_MATERIAL, colour, metal, rough, ...(emit ? { emit } : {}) });
  return {
    version: 1, world: { colour: '#2b2f36', strength: 0.8 }, camera: 'camera', animation: { fps: 24, start: 1, end: 96 },
    objects: [
      { id: 'floor', name: 'Floor', kind: 'plane', at: [0, 0, 0], turn: [0, 0, 0], scale: [8, 8, 1], material: m('#d7d2c8', 0, 0.9) },
      { id: 'body', name: 'Speaker', kind: 'cylinder', at: [0, 0, 1], turn: [0, 0, 0], scale: [0.8, 0.8, 1], smooth: true, material: m('#1f2937', 0.1, 0.35) },
      { id: 'ring', name: 'Top ring', kind: 'torus', at: [0, 0, 2.02], turn: [0, 0, 0], scale: [0.62, 0.62, 0.62], smooth: true, material: m('#c0a062', 1, 0.25) },
      { id: 'glow', name: 'Light strip', kind: 'cube', at: [0, -0.81, 0.4], turn: [0, 0, 0], scale: [0.5, 0.02, 0.04], material: m('#60a5fa', 0, 0.4, 4) },
      { id: 'ball', name: 'Pebble', kind: 'sphere', at: [1.8, 0.6, 0.35], turn: [0, 0, 0], scale: [0.45, 0.35, 0.35], smooth: true, material: m('#9ca3af', 0, 0.7) },
      { id: 'sun', name: 'Key light', kind: 'light', at: [4, -3, 6], turn: [35, 0, 50], scale: [1, 1, 1], light: { type: 'sun', power: 4, colour: '#fff4e0' } },
      { id: 'fill', name: 'Fill light', kind: 'light', at: [-4, -2, 3], turn: [0, 0, 0], scale: [1, 1, 1], light: { type: 'point', power: 600, colour: '#cfe3ff' } },
      { id: 'camera', name: 'Camera', kind: 'camera', at: [6.5, -6.2, 3.6], turn: [72, 0, 46.5], scale: [1, 1, 1], camera: { lens: 70 },
        keys: [{ frame: 1, at: [6.5, -6.2, 3.6], turn: [72, 0, 46.5], scale: [1, 1, 1] }, { frame: 96, at: [2.2, -8.2, 2.4], turn: [80, 0, 15], scale: [1, 1, 1] }] },
    ],
  };
}

export const PART_PATH = 'Parts/Phone stand.json';
function phoneStand(): Part {
  return { version: 1, params: [{ name: 'wall', expr: '4' }], shapes: [
    { id: 's1', name: 'Base', kind: 'box', size: [80, 70, 6], at: [0, 0, 0], op: 'add', round: 3 },
    { id: 's2', name: 'Back', kind: 'box', size: [80, 6, 90], at: [0, 18, 0], turn: [-18, 0, 0], op: 'add' },
    { id: 's3', name: 'Lip', kind: 'box', size: [80, 6, 14], at: [0, -28, 0], op: 'add' },
    { id: 's4', name: 'Cable hole', kind: 'cylinder', r: 7, h: 30, at: [0, -10, -5], op: 'cut' },
    { id: 's5', name: 'Feet holes', kind: 'cylinder', r: 2, h: 3, at: [32, 27, -1], op: 'cut', mirror: ['x', 'y'] },
    { id: 's6', name: 'Round edges', kind: 'fillet', r: 1, at: [0, 0, 0], op: 'add', edges: 'top' },
  ] } as Part;
}

// ---- Contacts ------------------------------------------------------------------------------------------------------

type Person = { id: string; name: string; email: string; phone: string; org: string; title: string; birthday?: string; city?: string; groups: string[]; note?: string; nickname?: string };
const PEOPLE: Person[] = [
  { id: 'priya-nair', name: 'Priya Nair', email: 'priya@northway.example', phone: '+1 415 555 0142', org: 'Northway', title: 'Program lead', birthday: '1988-03-14', city: 'San Francisco', groups: ['Work', 'Kestrel'] },
  { id: 'sam-okafor', name: 'Sam Okafor', email: 'sam@northway.example', phone: '+1 415 555 0178', org: 'Northway', title: 'Test engineer', groups: ['Work', 'Kestrel'], note: 'Runs the sled tests. Prefers calls before 10.' },
  { id: 'lena-fischer', name: 'Lena Fischer', email: 'lena.fischer@veltro.example', phone: '+49 30 5550 1123', org: 'Veltro Cells', title: 'Account manager', city: 'Berlin', groups: ['Suppliers'] },
  { id: 'diego-alvarez', name: 'Diego Alvarez', email: 'diego@axion.example', phone: '+1 312 555 0190', org: 'Axion Motors', title: 'Sales engineer', groups: ['Suppliers'] },
  { id: 'mei-tanaka', name: 'Mei Tanaka', email: 'mei.tanaka@mail.example', phone: '+81 3 5550 4410', org: '', title: '', birthday: `--${'12-29'}`, city: 'Tokyo', groups: ['Friends'], nickname: 'Mei' },
  { id: 'tom-becker', name: 'Tom Becker', email: 'tom.becker@mail.example', phone: '+44 20 7946 0321', org: 'Riverside Book Club', title: 'Organizer', groups: ['Book club'] },
  { id: 'aisha-rahman', name: 'Aisha Rahman', email: 'aisha@rahman.example', phone: '+1 646 555 0117', org: 'Rahman Design', title: 'Founder', birthday: '1991-01-05', city: 'New York', groups: ['Friends'] },
  { id: 'jonas-berg', name: 'Jonas Berg', email: 'jonas.berg@mail.example', phone: '+46 8 555 120 44', org: '', title: '', city: 'Stockholm', groups: ['Family'], note: 'Cousin. Allergic to nuts.' },
  { id: 'grace-lee', name: 'Dr Grace Lee', email: 'reception@harbourclinic.example', phone: '+1 415 555 0101', org: 'Harbour Clinic', title: 'GP', groups: [] },
  { id: 'omar-haddad', name: 'Omar Haddad', email: 'omar@haddadplumbing.example', phone: '+1 415 555 0166', org: 'Haddad Plumbing', title: '', groups: ['Home'], note: 'Fixed the boiler in March.' },
  { id: 'nora-walsh', name: 'Nora Walsh', email: 'nora.walsh@mail.example', phone: '+353 1 555 0199', org: '', title: '', birthday: '1979-12-24', city: 'Dublin', groups: ['Family'] },
  { id: 'kofi-mensah', name: 'Kofi Mensah', email: 'kofi@northway.example', phone: '+1 415 555 0133', org: 'Northway', title: 'Designer', groups: ['Work'] },
];
export const CONTACTS_BOOK = 'Contacts';
const vEsc = (s: string) => s.replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\n/g, '\\n');
function vcard(p: Person): string {
  const [first, ...rest] = p.name.replace(/^Dr /, '').split(' ');
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `UID:${p.id}`, `FN:${vEsc(p.name)}`, `N:${vEsc(rest.join(' '))};${vEsc(first ?? '')};;${p.name.startsWith('Dr ') ? 'Dr' : ''};`,
    `EMAIL;TYPE=${p.org ? 'work' : 'home'}:${p.email}`, `TEL;TYPE=cell:${p.phone}`];
  if (p.org) lines.push(`ORG:${vEsc(p.org)}`);
  if (p.title) lines.push(`TITLE:${vEsc(p.title)}`);
  if (p.birthday) lines.push(`BDAY:${p.birthday}`);
  if (p.city) lines.push(`ADR;TYPE=home:;;;${vEsc(p.city)};;;`);
  if (p.groups.length) lines.push(`CATEGORIES:${p.groups.map(vEsc).join(',')}`);
  if (p.nickname) lines.push(`NICKNAME:${vEsc(p.nickname)}`);
  if (p.note) lines.push(`NOTE:${vEsc(p.note)}`);
  lines.push('END:VCARD');
  return lines.join('\r\n') + '\r\n';
}
/** The people as Contacts' bridge gives them, for the preview. */
export function sampleContacts(): Contact[] {
  return PEOPLE.map((p) => ({
    book: CONTACTS_BOOK, id: p.id, name: p.name, emails: [{ label: p.org ? 'work' : 'home', value: p.email }], phones: [{ label: 'cell', value: p.phone }],
    org: p.org, title: p.title, note: p.note ?? '', birthday: p.birthday ?? '', addresses: p.city ? [{ label: 'home', value: p.city }] : [], urls: [], groups: p.groups,
    photo: '', ...(p.nickname ? { nickname: p.nickname } : {}), version: `v-${p.id}`,
  })).sort((a, b) => a.name.localeCompare(b.name));
}

// ---- Passwords (made up: no real site, user name or password) ------------------------------------------------------

export const SAMPLE_VAULT = 'Personal';
export const SAMPLE_GROUPS = [{ id: 'g-root', name: 'Personal', parent: null }, { id: 'g-web', name: 'Websites', parent: 'g-root' }, { id: 'g-home', name: 'Home', parent: 'g-root' }, { id: 'g-work', name: 'Work', parent: 'g-root' }];
const entry = (id: string, group: string, title: string, username: string, url: string, more: Partial<PasswordListed> = {}): PasswordListed =>
  ({ id, group, title, username, url, notes: '', tags: [], hasPassword: true, hasOtp: false, modified: '2026-11-02T10:00:00Z', expires: null, ...more });
export const SAMPLE_ENTRIES: PasswordListed[] = [
  entry('e1', 'g-web', 'Northway Bank', 'alex.sample', 'https://bank.example', { hasOtp: true, tags: ['money'] }),
  entry('e2', 'g-web', 'Mail', 'alex@mail.example', 'https://mail.example', { hasOtp: true }),
  entry('e3', 'g-web', 'Books & Co', 'alex.sample', 'https://books.example'),
  entry('e4', 'g-web', 'Streaming', 'alex@mail.example', 'https://stream.example', { tags: ['shared'] }),
  entry('e5', 'g-web', 'Travel bookings', 'alex@mail.example', 'https://travel.example'),
  entry('e6', 'g-home', 'Home Wi-Fi', '', '', { notes: 'Network: Garden Flat 5G' }),
  entry('e7', 'g-home', 'Alarm code', '', '', { notes: 'Front door panel' }),
  entry('e8', 'g-work', 'Northway VPN', 'asample', 'https://vpn.northway.example', { hasOtp: true, tags: ['work'] }),
  entry('e9', 'g-work', 'Design tool', 'alex@northway.example', 'https://design.example'),
];
/** Made-up passwords, shown only when asked: two are weak and two are the same, so the security check has finds. */
export const SAMPLE_SECRETS: Record<string, string> = { e1: 'tide-lantern-orbit-47', e2: 'Mosaic!Harbour9', e3: 'books2019', e4: 'Mosaic!Harbour9', e5: 'quiet-falcon-ridge-12', e6: 'garden-flat-sunny-88', e7: '4821', e8: 'Vx7#pQ2!mL9z', e9: 'paper-comet-silver-31' };
export const SAMPLE_CHECKS: PasswordCheck[] = [
  { id: 'e3', weak: true, reused: 0, breached: null }, { id: 'e7', weak: true, reused: 0, breached: null },
  { id: 'e2', weak: false, reused: 2, breached: null }, { id: 'e4', weak: false, reused: 2, breached: null },
];

// ---- Media ---------------------------------------------------------------------------------------------------------

export const SAMPLE_MEDIA_FOLDERS = [{ path: 'D:\\Media\\Films', name: 'Films' }, { path: 'D:\\Media\\Music', name: 'Music' }, { path: 'D:\\Media\\Audiobooks', name: 'Audiobooks' }];
export function sampleMedia(today: Date): { items: MediaFound[]; library: string } {
  const t = today.getTime();
  const v = (key: string, duration: number, more: Partial<MediaFound> = {}): MediaFound => ({ key, kind: 'video', size: 1_400_000_000, modified: t - 40 * 86_400_000, duration, ...more });
  const a = (key: string, title: string, artist: string, album: string, track: number, duration: number, year: number, genre = 'Jazz'): MediaFound =>
    ({ key, kind: 'audio', size: 9_000_000, modified: t - 90 * 86_400_000, title, artist, albumArtist: artist, album, track, year, genre, duration });
  const items: MediaFound[] = [
    v('0/The Lighthouse Keeper (2019).mp4', 6_240), v('0/Night Train to Porto (2022).mp4', 5_830), v('0/Paper Gardens (2016).mkv', 7_010),
    v('0/Harbour Lights/Harbour Lights S01E01.mp4', 2_880, { show: 'Harbour Lights' }), v('0/Harbour Lights/Harbour Lights S01E02.mp4', 2_760, { show: 'Harbour Lights' }), v('0/Harbour Lights/Harbour Lights S01E03.mp4', 2_940, { show: 'Harbour Lights' }),
    a('1/Blue Hour Trio/Late Ferry/01 Late Ferry.mp3', 'Late Ferry', 'Blue Hour Trio', 'Late Ferry', 1, 312, 2021), a('1/Blue Hour Trio/Late Ferry/02 Salt Air.mp3', 'Salt Air', 'Blue Hour Trio', 'Late Ferry', 2, 268, 2021),
    a('1/Blue Hour Trio/Late Ferry/03 Quayside.mp3', 'Quayside', 'Blue Hour Trio', 'Late Ferry', 3, 345, 2021), a('1/Blue Hour Trio/Late Ferry/04 Lanterns.mp3', 'Lanterns', 'Blue Hour Trio', 'Late Ferry', 4, 290, 2021),
    a('1/Mara Quell/Northern Lines/01 Compass.flac', 'Compass', 'Mara Quell', 'Northern Lines', 1, 241, 2023, 'Folk'), a('1/Mara Quell/Northern Lines/02 Birch.flac', 'Birch', 'Mara Quell', 'Northern Lines', 2, 223, 2023, 'Folk'),
    a('1/Mara Quell/Northern Lines/03 Low Tide.flac', 'Low Tide', 'Mara Quell', 'Northern Lines', 3, 259, 2023, 'Folk'),
    { key: '2/The Quiet Atlas.m4b', kind: 'audio', size: 310_000_000, modified: t - 20 * 86_400_000, title: 'The Quiet Atlas', artist: 'R. Ellison', album: 'The Quiet Atlas', genre: 'Audiobook', duration: 41_400 },
  ];
  const iso = (days: number) => new Date(t - days * 86_400_000).toISOString();
  const lib: Library = {
    version: 1,
    podcasts: [{ feed: 'https://podcasts.example/slow-build.xml', title: 'The Slow Build', author: 'Workshop Radio', checked: iso(0), episodes: [
      { id: 'sb-42', title: '42: Workshops that last', url: 'https://podcasts.example/sb-42.mp3', published: iso(3), duration: 2_940, about: 'How small teams keep a workshop going for years.' },
      { id: 'sb-41', title: '41: Tools we stopped using', url: 'https://podcasts.example/sb-41.mp3', published: iso(10), duration: 3_120 },
      { id: 'sb-40', title: '40: The case for paper', url: 'https://podcasts.example/sb-40.mp3', published: iso(17), duration: 2_610 },
    ] }],
    places: {
      '0/Harbour Lights/Harbour Lights S01E01.mp4': { at: 2_870, length: 2_880, done: true, played: iso(6) },
      '0/Harbour Lights/Harbour Lights S01E02.mp4': { at: 1_310, length: 2_760, played: iso(1) },
      '2/The Quiet Atlas.m4b': { at: 12_600, length: 41_400, played: iso(0) },
    },
    playlists: [{ name: 'Sunday morning', items: ['1/Blue Hour Trio/Late Ferry/02 Salt Air.mp3', '1/Mara Quell/Northern Lines/01 Compass.flac', '1/Blue Hour Trio/Late Ferry/04 Lanterns.mp3'] }],
  };
  return { items, library: writeLibrary(lib) };
}

// ---- PDF -----------------------------------------------------------------------------------------------------------

export const PDF_PATHS = ['Home/Flat lease.pdf', 'Receipts/Bike service.pdf'] as const;
/** The two PDFs, as bytes: a two-page lease with a form to fill and sign, and a one-page receipt. */
export async function samplePdfs(): Promise<Record<(typeof PDF_PATHS)[number], Uint8Array>> {
  const lease = await PDFDocument.create();
  lease.setTitle('Flat lease'); lease.setAuthor('Maple Lettings');
  const sans = await lease.embedFont(StandardFonts.Helvetica), bold = await lease.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.13, 0.16), grey = rgb(0.4, 0.42, 0.46);
  const page1 = lease.addPage([595, 842]);
  page1.drawText('Maple Lettings', { x: 56, y: 780, size: 11, font: bold, color: rgb(0.1, 0.35, 0.3) });
  page1.drawText('Assured shorthold tenancy agreement', { x: 56, y: 740, size: 20, font: bold, color: ink });
  const para = (page: typeof page1, y: number, lines: string[]) => lines.forEach((l, i) => page.drawText(l, { x: 56, y: y - i * 15, size: 10.5, font: sans, color: ink }));
  para(page1, 700, ['This agreement is between Maple Lettings (the landlord) and the tenant named below, for the flat at',
    '14 Garden Row, Riverside. The tenancy runs for twelve months from the start date, and then month to month.']);
  page1.drawText('1. Rent', { x: 56, y: 650, size: 12, font: bold, color: ink });
  para(page1, 630, ['The rent is $1,650 a month, paid on the 2nd of each month by bank transfer.', 'A deposit of $1,650 is held in a protected scheme and returned within ten days of the end of the tenancy.']);
  page1.drawText('2. Looking after the flat', { x: 56, y: 585, size: 12, font: bold, color: ink });
  para(page1, 565, ['The tenant keeps the flat clean and tells the landlord about repairs within a week.', 'The landlord fixes the boiler, wiring and plumbing, and visits only with 24 hours\' notice.']);
  page1.drawText('3. Pets and smoking', { x: 56, y: 520, size: 12, font: bold, color: ink });
  para(page1, 500, ['One cat or small dog is allowed with the landlord\'s written yes. No smoking inside.']);
  page1.drawText('Page 1 of 2', { x: 56, y: 40, size: 9, font: sans, color: grey });
  const page2 = lease.addPage([595, 842]);
  page2.drawText('4. The tenant', { x: 56, y: 780, size: 12, font: bold, color: ink });
  const form = lease.getForm();
  const field = (label: string, name: string, y: number, w = 300) => {
    page2.drawText(label, { x: 56, y: y + 6, size: 10.5, font: sans, color: ink });
    form.createTextField(name).addToPage(page2, { x: 200, y, width: w, height: 22, borderColor: grey });
  };
  field('Full name', 'tenant.name', 740);
  field('Email', 'tenant.email', 705);
  field('Start date', 'tenant.start', 670, 140);
  page2.drawText('I have read the agreement', { x: 82, y: 640, size: 10.5, font: sans, color: ink });
  form.createCheckBox('tenant.read').addToPage(page2, { x: 56, y: 636, width: 16, height: 16, borderColor: grey });
  page2.drawText('Signed', { x: 56, y: 580, size: 10.5, font: sans, color: ink });
  page2.drawLine({ start: { x: 200, y: 578 }, end: { x: 500, y: 578 }, thickness: 0.75, color: grey });
  page2.drawText('Page 2 of 2', { x: 56, y: 40, size: 9, font: sans, color: grey });

  const receipt = await PDFDocument.create();
  receipt.setTitle('Bike service receipt');
  const rs = await receipt.embedFont(StandardFonts.Helvetica), rb = await receipt.embedFont(StandardFonts.HelveticaBold);
  const r = receipt.addPage([420, 595]);
  r.drawText('Spoke & Chain Cycles', { x: 40, y: 540, size: 16, font: rb, color: ink });
  r.drawText('22 Mill Lane · Riverside', { x: 40, y: 522, size: 9.5, font: rs, color: grey });
  r.drawText('Receipt 10482', { x: 40, y: 486, size: 11, font: rb, color: ink });
  const rows: [string, string][] = [['Full service', '$85.00'], ['Brake pads (front and back)', '$32.00'], ['New chain', '$28.50'], ['Inner tube', '$9.00']];
  rows.forEach(([what, cost], i) => { r.drawText(what, { x: 40, y: 450 - i * 20, size: 10.5, font: rs, color: ink }); r.drawText(cost, { x: 320, y: 450 - i * 20, size: 10.5, font: rs, color: ink }); });
  r.drawLine({ start: { x: 40, y: 362 }, end: { x: 380, y: 362 }, thickness: 0.75, color: grey });
  r.drawText('Total', { x: 40, y: 342, size: 11, font: rb, color: ink });
  r.drawText('$154.50', { x: 320, y: 342, size: 11, font: rb, color: ink });
  r.drawText('Paid by card. Thank you, and ride safe.', { x: 40, y: 300, size: 9.5, font: rs, color: grey });
  return { 'Home/Flat lease.pdf': await lease.save(), 'Receipts/Bike service.pdf': await receipt.save() };
}

// ---- All the text files, by their place in the workspace -----------------------------------------------------------

/**
 * Every sample kept as text, by its path in the workspace (`money/…`, `forms/…`, `contacts/<book>/<id>.vcf`). The
 * PDFs, the vault and the media library are not files of the workspace's own: see samplePdfs, SAMPLE_ENTRIES and
 * sampleMedia.
 */
export function sampleFiles(today = new Date()): Record<string, string> {
  const files: Record<string, string> = {};
  const book = MONEY_BOOK.replace(/\.json$/, '');
  files[`money/${MONEY_BOOK}`] = writeBook(moneyBook(today));
  for (const [year, txns] of byYear(moneyTxns(today))) files[`money/${book} files/${year}.csv`] = writeYear(txns);

  files[`forms/${FORM_PATH}`] = writeForm(FEEDBACK);
  files[`forms/${FORM_PATH.replace(/\.json$/, '')} files/answers.csv`] = writeCsv([columnsOf(FEEDBACK), ...FEEDBACK_ANSWERS.map((a, i) => rowOf(FEEDBACK, a, `${ymd(daysFrom(today, -9 + Math.floor(i / 3)))} ${pad(9 + i)}:${pad((i * 17) % 60)}:00`))]);
  files['forms/Sign-ups/Spring fair volunteers.json'] = writeForm(VOLUNTEER);

  files[`cards/${DECK_PATH}`] = writeDeck(SPANISH);
  files[`cards/${DECK_PATH.replace(/\.json$/, '')} files/reviews.csv`] = writeReviews(spanishReviews(today));
  files['cards/Science/Cell biology.json'] = writeDeck(CELLS);

  files[`type/${FACE_PATH}`] = writeFace(harbourSans());
  files[`notebooks/${NOTEBOOK_PATH}`] = spendingNotebook();
  const newsletter = TEMPLATES.find((t) => t.id === 'newsletter')!.make();
  files['publish/Newsletters/Riverside news.json'] = writePublication(newsletter);
  files[`boards/${BOARD_PATH}`] = writeBoard(retroBoard());
  files[`rooms/${HOME_PATH}`] = writeHome(gardenFlat());
  files[`motion/${MOTION_PATH}`] = writeComposition(launchSting());
  files[`scene/${SCENE_PATH}`] = writeScene(productShot());
  files[`cad/${PART_PATH}`] = writePart(phoneStand());
  for (const p of PEOPLE) files[`contacts/${CONTACTS_BOOK}/${p.id}.vcf`] = vcard(p);
  return files;
}
