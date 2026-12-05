import { describe, expect, it } from 'vitest';
import { parseDesign, writeDesign, type DesignDoc } from './design-format';
import { frameReact } from './design-react';
import { cssColour, literal, readComponents, reactToFrame } from './design-react-import';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };
const measure = (s: string, font: string) => s.length * Number(/(\d+)px/.exec(font)![1]) * 0.5;
const empty = (): DesignDoc => read({ version: 1, frames: [] });

describe('React to frame', () => {
  it('reads literals, objects with spreads, and colours', () => {
    expect(literal(`{ ...({ '--ink': '#1d1d1f' } as CSSProperties), position: 'absolute', left: 24, top: -2, ...style }`)).toEqual({ '--ink': '#1d1d1f', position: 'absolute', left: 24, top: -2 });
    expect(cssColour('rgba(0, 0, 0, 0.5)', new Map())).toBe('#00000080');
    expect(cssColour('#FFF', new Map())).toBe('#ffffff');
    expect(cssColour('var(--ink)', new Map([['--ink', 'Ink']]))).toBe('style:Ink');
    expect(cssColour('linear-gradient(90deg, #ff0000, #0000ff)', new Map())).toBe('#ff0000');
  });

  it('finds the components a file defines and the one it exports', () => {
    const { components, main } = readComponents(`const Badge = ({ n }: { n: number }) => <span>{n}</span>;\nexport default function Inbox() { return (<div><Badge n={2} /></div>); }`);
    expect([...components.keys()]).toEqual(['Badge', 'Inbox']);
    expect(main).toBe('Inbox');
  });

  it('brings a frame written as React back as the same layers, styles and all', () => {
    const doc = read({ version: 1, styles: [{ name: 'Ink', color: '#1d1d1f' }], frames: [{ id: 'f1', name: 'Home', w: 390, h: 844, fill: '#ffffff', children: [
      { id: 'n1', type: 'text', name: 'Title', x: 24, y: 96, w: 342, h: 40, text: 'Hello', size: 32, weight: 700, color: 'style:Ink' },
      { id: 'n2', type: 'rect', name: 'Card', x: 24, y: 160, w: 342, h: 180, fill: '#0a84ff', radius: 20 },
      { id: 'n3', type: 'ellipse', name: 'Dot', x: 24, y: 400, w: 80, h: 80, fill: '#ff9f0a' },
      { id: 'n8', type: 'path', name: 'Tick', x: 300, y: 400, w: 20, h: 10, points: [[0, 0], [0.5, 1], [1, 0]], stroke: '#000000', strokeWidth: 2 },
    ] }] });
    const code = frameReact(doc, doc.frames[0]!).text;
    const into = empty();
    const made = reactToFrame(into, code, { x: 500, y: 0 }, measure);
    if ('error' in made) throw new Error(made.error);
    const f = into.frames[0]!;
    expect([f.name, f.w, f.h, f.fill, f.x]).toEqual(['Home', 390, 844, '#ffffff', 500]);
    expect(into.styles).toEqual([{ name: 'Ink', color: '#1d1d1f' }]);
    const title = f.children.find((n) => n.type === 'text')!;
    expect([title.text, title.x, title.y, title.size, title.weight, title.color]).toEqual(['Hello', 24, 96, 32, 700, 'style:Ink']);
    const card = f.children.find((n) => n.name === 'Card')!;
    expect([card.type, card.x, card.y, card.w, card.h, card.fill, card.radius]).toEqual(['rect', 24, 160, 342, 180, '#0a84ff', 20]);
    expect(f.children.find((n) => n.name === 'Dot')!.type).toBe('ellipse');
    const tick = f.children.filter((n) => n.type === 'path');
    expect(tick.length).toBeGreaterThan(0);
    expect(Math.min(...tick.map((n) => n.x))).toBeGreaterThanOrEqual(297);
    expect(tick.every((n) => n.name === 'Tick')).toBe(true);
    // It saves and reads back as a design.
    expect('doc' in parseDesign(writeDesign(into))).toBe(true);
  });

  it('lays out a hand-written card with flexbox, padding, a button and a component the file defines', () => {
    const into = empty();
    const made = reactToFrame(into, `
      function Row({ label }: { label: string }) {
        return <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0' }}><span>{label}</span><span style={{ color: '#8e8e93' }}>On</span></div>;
      }
      export default function Settings() {
        return (
          <main style={{ width: 360, padding: 24, background: '#f2f2f7', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <h1 style={{ margin: 0 }}>Settings</h1>
            <Row label="Wi-Fi" />
            {items.map((i) => <Row label={i} />)}
            <button style={{ height: 48, borderRadius: 12, background: '#0a84ff', color: 'white', fontWeight: 600 }}>Save</button>
          </main>
        );
      }`, { x: 0, y: 0 }, measure);
    if ('error' in made) throw new Error(made.error);
    // The map is shown once, with its label left out: two parts it could not read.
    expect(made.skipped).toBe(2);
    const f = into.frames[0]!;
    expect([f.name, f.w, f.fill]).toEqual(['Settings', 360, '#f2f2f7']);
    const by = (t: string) => f.children.filter((n) => n.text === t);
    const h1 = by('Settings')[0]!;
    expect([h1.x, h1.y, h1.size, h1.weight, h1.w]).toEqual([24, 24, 32, 700, 312]);
    // Rows come after the heading and the gap, their two words at each end.
    const wifi = by('Wi-Fi')[0]!, on = by('On')[0]!;
    expect(wifi.y).toBe(24 + 40 + 16 + 12);
    expect(on.x + on.w).toBe(24 + 312);
    expect(on.color).toBe('#8e8e93');
    const button = f.children.find((n) => n.fill === '#0a84ff')!;
    expect([button.w, button.h, button.radius]).toEqual([312, 48, 12]);
    const save = by('Save')[0]!;
    expect([save.color, save.weight, save.align]).toEqual(['#ffffff', 600, 'center']);
    expect(save.y).toBe(button.y + (48 - 20) / 2);
    expect(f.h).toBe(button.y + 48 + 24);
    expect(f.groups?.some((g) => g.name === 'Save')).toBe(true);
  });

  it('says when a file has no component', () => {
    expect(reactToFrame(empty(), 'export const x = 1;', { x: 0, y: 0 }, measure)).toEqual({ error: 'No component returning JSX was found in that file.' });
  });
});
