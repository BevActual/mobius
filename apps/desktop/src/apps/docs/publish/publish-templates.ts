/**
 * Page layout's templates (docs/design/publish.md, part 4): a flyer, a tri-fold brochure, a zine, a newsletter and a CV,
 * each a publication with its frames placed, sample words to write over and text styles to suit.
 */
import { addMaster, type PubItem, type Publication } from './publish-format';

export type TemplateId = 'flyer' | 'brochure' | 'zine' | 'newsletter' | 'cv';
export interface Template { id: TemplateId; name: string; line: string; make: () => Publication }

const r1 = (v: number) => Math.round(v * 10) / 10;
const base = (w: number, h: number, facing: boolean, m: number): Publication => ({
  version: 1, page: { w, h, facing, margins: { top: m, bottom: m, inside: facing ? m + 3 : m, outside: m }, bleed: 3 }, masters: [], pages: [], stories: {},
});
const text = (id: string, story: string, x: number, y: number, w: number, h: number, more: Partial<PubItem> = {}): PubItem => ({ id, kind: 'text', story, x: r1(x), y: r1(y), w: r1(w), h: r1(h), ...more });
const band = (id: string, x: number, y: number, w: number, h: number, fill: string): PubItem => ({ id, kind: 'shape', x: r1(x), y: r1(y), w: r1(w), h: r1(h), fill });
const picture = (id: string, x: number, y: number, w: number, h: number): PubItem => ({ id, kind: 'picture', x: r1(x), y: r1(y), w: r1(w), h: r1(h) });

function flyer(): Publication {
  const p = base(210, 297, false, 15);
  p.styles = { h1: { size: 44, color: '#ffffff', leading: 1 }, h2: { color: '#c2410c' }, h3: { size: 16, color: '#ffffff', bold: false }, body: { font: 'sans', size: 11 } };
  p.stories = {
    s1: '# Spring fair\n\n### Saturday 14 March · On the green',
    s2: '## Stalls, music and food\n\nFrom ten until four: local makers, a brass band at noon, games for children and a raffle at three.\n\n## Bring a friend\n\nEntry is free. Dogs on leads are welcome, and there is parking by the church.',
    s3: 'More at **springfair.example** · Ask at the post office',
  };
  p.pages.push({ items: [
    band('b1', -3, -3, 216, 93, '#ea580c'),
    text('t1', 's1', 15, 22, 180, 60),
    picture('p1', 15, 100, 180, 95),
    text('t2', 's2', 15, 203, 180, 62, { columns: 2, gutter: 8 }),
    band('b2', -3, 273, 216, 27, '#fed7aa'),
    text('t3', 's3', 15, 280, 180, 10),
  ] });
  return p;
}

function brochure(): Publication {
  const p = base(297, 210, false, 10);
  p.styles = { h1: { size: 30, color: '#0f766e' }, h2: { size: 14, color: '#0f766e' }, body: { size: 10 } };
  const panel = 297 / 3;
  const x = (i: number) => i * panel + 10;
  const w = panel - 20;
  p.stories = {
    s1: '## Who we are\n\nA few lines about the club: when it began, who comes, and why people stay.\n\n## What we do\n\nWalks every Sunday, a talk on the first Thursday of the month, and a trip each summer.\n\n## Joining\n\nThe first three visits are free. After that it is £20 a year.',
    s2: '## Find us\n\nThe Old School Hall, Mill Lane.\n\nOpen Tuesdays and Thursdays, 6 to 9 pm.\n\n**hello@club.example**',
    s3: '# The Walking Club\n\nOut on the hills every Sunday, whatever the weather.',
  };
  // Outside: the back panel (left), the back cover (middle) and the front cover (right), as it folds.
  p.pages.push({ items: [
    text('t4', 's2', x(0), 20, w, 170),
    picture('p2', x(1), 20, w, 100),
    band('b1', panel * 2, -3, panel + 3, 216, '#ccfbf1'),
    picture('p1', x(2), 20, w, 110),
    text('t5', 's3', x(2), 138, w, 52),
  ] });
  // Inside: three panels, one story through them.
  p.pages.push({ items: [0, 1, 2].map((i) => text(`t${i + 1}`, 's1', x(i), 15, w, 180)) });
  return p;
}

function zine(): Publication {
  const p = base(148, 210, true, 12);
  p.styles = { h1: { size: 34, font: 'mono' }, h2: { font: 'mono', size: 14 }, body: { size: 10, leading: 1.5 } };
  const a = addMaster(p, 'Body');
  p.masters[0]!.items.push({ id: 'n1', kind: 'number', x: 124, y: 200, w: 12, h: 6 });
  p.stories = {
    s1: '# Small Hours\n\nIssue one',
    s2: '## A note to start\n\nWrite here. A zine is yours to fill: stories, drawings, lists, letters, recipes.\n\nThe words carry on from page to page by themselves; add pages for more.\n\n## Next\n\nKeep going.',
  };
  p.pages.push({ items: [picture('p1', 12, 12, 124, 120), text('t1', 's1', 12, 140, 124, 58)] });
  for (let i = 1; i < 8; i += 1) {
    const inside = i % 2 === 0 ? 15 : 12;
    p.pages.push({ master: a, items: [text(`t${i + 1}`, 's2', inside, 12, 121, 184)] });
  }
  return p;
}

function newsletter(): Publication {
  const p = base(210, 297, true, 15);
  p.styles = { h1: { size: 36, color: '#1e3a8a' }, h2: { color: '#1e3a8a' }, body: { size: 10, align: 'justify' } };
  const a = addMaster(p, 'Inside');
  p.masters[0]!.items.push(
    { id: 'n1', kind: 'number', x: 183, y: 284, w: 12, h: 6 },
    { id: 'l1', kind: 'line', x: 18, y: 281, w: 177, h: 0, stroke: '#1e3a8a', weight: 0.75 },
    text('h1', 's9', 18, 282, 120, 8),
  );
  p.stories = {
    s1: '# The Mill Lane News\n\nWinter 2026 · Issue 12',
    s2: '## The hall gets a new roof\n\nAfter two winters of buckets, the work starts in January. Here is what it means for the clubs that meet there, and how you can help.\n\n## Market days\n\nThe Saturday market moves inside for the cold months, with the same stalls and a warm drink at the door.\n\n## Letters\n\nWrite to us with news, a photo or a question, and we will print what we can.',
    s3: '## What\'s on\n\n**Tuesdays** · Knitting circle, 7 pm\n\n**Thursdays** · Quiz night, 8 pm\n\n**First Saturday** · Repair café, 10 am to 1 pm\n\n**Sundays** · Walk from the green, 9 am',
    s9: 'The Mill Lane News · Winter 2026',
  };
  p.pages.push({ items: [
    band('b1', -3, -3, 216, 58, '#dbeafe'),
    text('t1', 's1', 18, 15, 177, 34),
    picture('p1', 18, 64, 177, 80),
    text('t2', 's2', 18, 152, 177, 127, { columns: 3, gutter: 5 }),
  ] });
  // The back page: the story carries on at the top, and a box for what's on.
  p.pages.push({ master: a, items: [
    text('t3', 's2', 15, 15, 177, 150, { columns: 3, gutter: 5 }),
    band('b2', 15, 172, 177, 105, '#eff6ff'),
    text('t4', 's3', 22, 179, 163, 91, { columns: 2, gutter: 8 }),
  ] });
  return p;
}

function cv(): Publication {
  const p = base(210, 297, false, 15);
  p.styles = { h1: { size: 30 }, h2: { size: 12, color: '#0369a1', space: 3 }, h3: { size: 10.5 }, body: { font: 'sans', size: 9.5, leading: 1.4 } };
  p.stories = {
    s1: '# Your Name\n\nWhat you do, in a line',
    s2: '## Contact\n\nyou@example.com\n\n+44 7700 900000\n\nTown, Country\n\n## Skills\n\n- One thing you do well\n- Another\n- A third\n\n## Languages\n\nEnglish, and any others',
    s3: '## About\n\nTwo or three lines about you: what you are good at, and what you want next.\n\n## Experience\n\n### Job title · Company · 2022 to now\n\nWhat you did and what came of it, in a sentence or two.\n\n### Job title · Company · 2019 to 2022\n\nWhat you did and what came of it.\n\n## Education\n\n### Course · Place · Year',
  };
  p.pages.push({ items: [
    band('b1', -3, -3, 73, 303, '#f1f5f9'),
    picture('p1', 15, 15, 40, 40),
    text('t2', 's2', 15, 63, 45, 219),
    text('t1', 's1', 78, 15, 117, 32),
    text('t3', 's3', 78, 52, 117, 230),
  ] });
  return p;
}

export const TEMPLATES: readonly Template[] = [
  { id: 'flyer', name: 'Flyer', line: 'One A4 page: a headline on a band of color, a picture and the details.', make: flyer },
  { id: 'brochure', name: 'Tri-fold brochure', line: 'A4 landscape, two sides of three panels, folded in three.', make: brochure },
  { id: 'zine', name: 'Zine', line: 'Eight A5 pages in spreads to fill: a cover, then pages numbered on a master.', make: zine },
  { id: 'newsletter', name: 'Newsletter', line: 'Two A4 sides in three columns: a masthead on the front, what’s on at the back.', make: newsletter },
  { id: 'cv', name: 'CV', line: 'One A4 page: your name, a side column for contact and skills, then your story.', make: cv },
];
